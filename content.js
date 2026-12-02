// Content Script 主入口
(function() {
  // 防止重复注入
  if (window.__WP_BOOTSTRAPPED) return;
  window.__WP_BOOTSTRAPPED = true;

  console.log('[WP] Content script loaded');

  let port = null;
  let host = null;
  let shadow = null;

  // 对话历史（内存中，不持久化）
  let conversationHistory = [];
  const MAX_HISTORY_ROUNDS = 10;

  // 当前流 ID
  let currentStreamId = null;

  // 焦点保存
  let savedFocus = null;
  let panelFocusLock = false;

  // === 初始化 ===

  function init() {
    // 创建 host
    host = document.createElement('div');
    host.id = 'webplugin-floating-root';
    host.tabIndex = -1; // 允许通过脚本聚焦，但不参与 tab 顺序
    document.documentElement.appendChild(host);

    // 创建 closed shadow with delegatesFocus
    shadow = host.attachShadow({ mode: 'closed', delegatesFocus: true });

    // 创建面板
    WP.panel.create({ host, shadow });

    // 绑定面板回调
    WP.onSendMessage = handleSendMessage;
    WP.onStopGeneration = handleStopGeneration;
    WP.onPanelClosed = handlePanelClosed;
    WP.onPanelActivated = handlePanelActivated;
    installFocusGuard();

    // 建立 Port 连接
    connectPort();

    console.log('[WP] Initialized');
  }

  // === 焦点保存/恢复 ===

  function handlePanelActivated() {
    panelFocusLock = true;
    savePageFocus();
  }

  function handlePanelClosed() {
    panelFocusLock = false;
    console.log('[WP] savedFocus:', savedFocus);
    restorePageFocus();
  }

  function installFocusGuard() {
    document.addEventListener('focusin', (event) => {
      if (!panelFocusLock || !host || host.style.display === 'none') return;
      if (typeof WP.panel.isOpen === 'function' && !WP.panel.isOpen()) return;

      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (path.includes(host)) return;

      const target = event.target;
      if (!target || typeof target.matches !== 'function' ||
          !target.matches('input, textarea, select, [contenteditable="true"], [role="textbox"]')) {
        return;
      }
      event.stopImmediatePropagation();
      target.blur();

      setTimeout(() => {
        if (panelFocusLock && shadow && !shadow.activeElement) {
          WP.panel.focusInput();
        }
      }, 0);
    }, true);
  }

  function savePageFocus() {
    // 如果已经保存过焦点，不要再保存（保留第一次的记录）
    if (savedFocus) {
      console.log('[WP] Focus already saved, keeping it');
      return;
    }

    // 如果浮窗已经有焦点，不要保存（但这不应该发生在第一次）
    if (shadow && shadow.activeElement) {
      return;
    }

    const el = document.activeElement;
    if (!el || el === document.body || el === host) {
      return;
    }

    const record = {
      el,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      selectionStart: null,
      selectionEnd: null,
      range: null
    };

    // 保存输入框选区
    if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') &&
        typeof el.selectionStart === 'number') {
      record.selectionStart = el.selectionStart;
      record.selectionEnd = el.selectionEnd;
    }
    // 保存 contenteditable 选区
    else if (el.isContentEditable) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        record.range = sel.getRangeAt(0).cloneRange();
      }
    }

    savedFocus = record;

    // 关键：让页面元素失焦，阻止它继续抢焦点
    el.blur();

    // 更激进：临时禁用页面元素
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      el.setAttribute('data-wp-disabled', 'true');
      el.disabled = true;
    }
  }

  // === Port 连接 ===

  function connectPort() {
    try {
      port = chrome.runtime.connect({ name: 'wp' });

      port.onMessage.addListener(handlePortMessage);

      port.onDisconnect.addListener(() => {
        console.log('[WP] Port disconnected');
        port = null;

        // 检查是否是扩展上下文失效
        if (chrome.runtime.lastError && chrome.runtime.lastError.message.includes('Extension context invalidated')) {
          console.warn('[WP] 扩展已重新加载，请刷新此页面（Ctrl+R）');
          return; // 不重连，等待用户刷新
        }

        // 自动重连（300ms 后）
        setTimeout(() => {
          if (!port) connectPort();
        }, 300);
      });

      console.log('[WP] Port connected');
    } catch (err) {
      console.error('[WP] Failed to connect port:', err);

      // 如果是上下文失效，提示用户
      if (err.message && err.message.includes('Extension context invalidated')) {
        console.warn('[WP] 扩展已重新加载，请刷新此页面（Ctrl+R）');
      }
    }
  }

  // 发送消息到 background
  function sendToBackground(msg) {
    if (port) {
      try {
        port.postMessage(msg);
      } catch (err) {
        console.warn('[WP] Port send failed:', err);
        // 回退到 runtime.sendMessage
        chrome.runtime.sendMessage(msg).catch(() => {});
      }
    } else {
      chrome.runtime.sendMessage(msg).catch(() => {});
    }
  }

  // 处理来自 background 的消息
  function handlePortMessage(msg) {
    console.log('[WP] Received:', msg.type, msg);

    switch (msg.type) {
      case 'wp:toggle':
        // 快捷键触发时立即保存焦点（在浮窗出现之前）
        savePageFocus();
        WP.panel.toggle();
        break;

      case 'wp:use-selection':
        handleUseSelection();
        break;

      case 'wp:hide':
        // 截图前隐藏浮窗
        host.style.display = 'none';
        // 两帧后确认
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            sendToBackground({ type: 'wp:hidden' });
          });
        });
        break;

      case 'wp:show':
        // 截图后恢复
        host.style.display = '';
        break;

      case 'wp:chunk':
        console.log('[WP] Chunk received, id:', msg.id, 'currentStreamId:', currentStreamId);
        if (msg.id === currentStreamId) {
          console.log('[WP] Calling updateStreamMessage with:', msg.text);
          WP.panel.updateStreamMessage(msg.text);
        }
        break;

      case 'wp:done':
        console.log('[WP] Done received, id:', msg.id);
        if (msg.id === currentStreamId) {
          WP.panel.finishStreamMessage();
          currentStreamId = null;
        }
        break;

      case 'wp:error':
        console.log('[WP] Error received:', msg.message);
        if (msg.id === currentStreamId) {
          WP.panel.showError(msg.message);
          currentStreamId = null;
        }
        break;

      case 'wp:screenshot-result':
        if (msg.id === currentStreamId) {
          handleScreenshotResult(msg.dataUrl);
        }
        break;

      case 'wp:screenshot-error':
        if (msg.id === currentStreamId) {
          WP.panel.showError('截图失败：' + msg.message);
          currentStreamId = null;
        }
        break;
    }
  }

  function restorePageFocus() {
    console.log('[WP] restorePageFocus called, savedFocus:', savedFocus);

    if (!savedFocus) {
      console.warn('[WP] No saved focus to restore');
      return;
    }

    const record = savedFocus;
    savedFocus = null;

    const target = record.el;
    console.log('[WP] Target element:', target?.tagName, target?.id, target);

    if (!target || !target.isConnected) {
      console.warn('[WP] Target element not found or not connected');
      return;
    }

    try {
      // 重新启用之前禁用的元素
      if (target.hasAttribute('data-wp-disabled')) {
        target.disabled = false;
        target.removeAttribute('data-wp-disabled');
        console.log('[WP] Re-enabled page input');
      }

      if (target.disabled) {
        console.warn('[WP] Target is disabled, skipping focus restore');
        return; // 如果本身就是 disabled，不恢复焦点
      }

      console.log('[WP] Focusing target element...');
      target.focus({ preventScroll: true });
      console.log('[WP] Focused, activeElement:', document.activeElement?.tagName);

      // 恢复选区
      if (record.selectionStart != null && target.setSelectionRange) {
        target.setSelectionRange(record.selectionStart, record.selectionEnd);
        console.log('[WP] Restored selection:', record.selectionStart, record.selectionEnd);
      } else if (record.range) {
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(record.range);
        console.log('[WP] Restored range');
      }

      // 恢复滚动位置
      if (window.scrollX !== record.scrollX || window.scrollY !== record.scrollY) {
        window.scrollTo(record.scrollX, record.scrollY);
        console.log('[WP] Restored scroll position');
      }

      console.log('[WP] Restored page focus successfully');
    } catch (err) {
      console.error('[WP] Failed to restore focus:', err);
    }
  }

  // === 消息发送 ===

  function handleSendMessage({ text, mode, contextInfo }) {
    // 生成 stream ID
    currentStreamId = generateId();

    // 组装消息
    let userContent = text;

    if (mode === 'selection' && contextInfo) {
      userContent = `${contextInfo}\n\n---\n\n${text}`;
    } else if (mode === 'fullpage' && contextInfo) {
      userContent = `${contextInfo}\n\n---\n\n${text}`;
    } else if (mode === 'screenshot') {
      // 请求截图（异步）
      sendToBackground({
        type: 'wp:screenshot',
        id: currentStreamId
      });
      // 临时存储用户输入，等截图回来后发送
      window.__WP_PENDING_SCREENSHOT = { text, id: currentStreamId };
      return;
    }

    // 添加到历史
    conversationHistory.push({
      role: 'user',
      content: userContent
    });

    // 裁剪历史
    trimHistory();

    // 开始流式消息
    WP.panel.startStreamMessage();

    // 发送到 background
    sendToBackground({
      type: 'wp:chat',
      id: currentStreamId,
      messages: conversationHistory
    });
  }

  function handleStopGeneration() {
    if (currentStreamId) {
      sendToBackground({
        type: 'wp:cancel',
        id: currentStreamId
      });
      currentStreamId = null;
    }
  }

  // 截图结果处理
  function handleScreenshotResult(dataUrl) {
    const pending = window.__WP_PENDING_SCREENSHOT;
    if (!pending || pending.id !== currentStreamId) return;

    delete window.__WP_PENDING_SCREENSHOT;

    // 缩放截图
    WP.extractor.resizeImageDataUrl(dataUrl, 1280, 0.82)
      .then((resizedUrl) => {
        const title = WP.extractor.getPageTitle();
        const url = WP.extractor.getPageUrl();

        // 多模态消息
        const userMessage = {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `${pending.text}\n\n【页面标题】\n${title}\n\n【页面地址】\n${url}`
            },
            {
              type: 'image_url',
              image_url: { url: resizedUrl }
            }
          ]
        };

        // 添加到历史（但只保留文本部分，避免历史膨胀）
        conversationHistory.push({
          role: 'user',
          content: `${pending.text}\n\n【页面标题】\n${title}`
        });

        trimHistory();

        // 开始流式消息
        WP.panel.startStreamMessage();

        // 发送（这次要用包含图片的完整消息）
        sendToBackground({
          type: 'wp:chat',
          id: currentStreamId,
          messages: [...conversationHistory.slice(0, -1), userMessage]
        });
      })
      .catch((err) => {
        WP.panel.showError('处理截图失败：' + err.message);
        currentStreamId = null;
      });
  }

  // 右键菜单：使用选中文本
  function handleUseSelection() {
    console.log('[WP] Handle use selection');
    const sel = WP.extractor.getSelectionContext();
    console.log('[WP] Selection text:', sel.text);

    if (!sel.text) {
      console.warn('[WP] No text selected');
      return;
    }

    // 显示浮窗（不自动聚焦输入框）
    WP.panel.show({ focusInput: false });

    // 切换到选中文本模式
    WP.panel.setMode('selection');

    // 更新上下文信息
    WP.panel.updateContextInfo();

    // 在输入框预填充默认提示
    WP.panel.setInputText('解释一下这段内容');

    // 聚焦输入框，让用户可以修改或直接发送
    setTimeout(() => {
      WP.panel.focusInput();
    }, 100);

    console.log('[WP] Use selection setup complete');
  }

  // === 工具函数 ===

  function generateId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return 'msg-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  }

  function trimHistory() {
    // 保留最近 N 轮对话
    while (conversationHistory.length > MAX_HISTORY_ROUNDS * 2) {
      conversationHistory.shift();
    }

    // 可选：按 token 估算裁剪
    let totalTokens = 0;
    for (const msg of conversationHistory) {
      const content = typeof msg.content === 'string' ? msg.content : msg.content[0]?.text || '';
      totalTokens += WP.extractor.estimateTokens(content);
    }

    // 如果超过 8000 tokens，从头部删除
    while (totalTokens > 8000 && conversationHistory.length > 2) {
      const removed = conversationHistory.shift();
      const content = typeof removed.content === 'string' ? removed.content : removed.content[0]?.text || '';
      totalTokens -= WP.extractor.estimateTokens(content);
    }
  }

  // === 启动 ===

  // 确保 DOM 已加载
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
