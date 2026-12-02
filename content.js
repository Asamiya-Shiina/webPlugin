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
  let regionSelector = null;
  let ocrBuffer = '';

  // 上次处理浮窗开关的时间戳（用于去重重复派发的开关指令）
  let lastToggleAt = 0;

  // 焦点保存
  let savedFocus = null;
  let panelFocusLock = false;
  let pageSelectionStyle = null;
  let pageSelectionEnabled = false;

  // 界面设置
  let themeSetting = 'auto';
  let localEnabled = false;
  let localProvider = 'claude';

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
    WP.onClearContext = handleClearContext;
    WP.onPanelClosed = handlePanelClosed;
    WP.onPanelActivated = handlePanelActivated;
    WP.onSelectionModeSelected = handleSelectionModeSelected;
    WP.onScreenshotModeSelected = handleScreenshotModeSelected;
    WP.onOpenOptions = handleOpenOptions;
    installFocusGuard();

    // 建立 Port 连接
    connectPort();

    // 读取配置状态（首次引导 / 主题）
    loadSetupState();

    // 设置变化时刷新浮窗
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local') loadSetupState();
    });

    // 跟随系统配色
    const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');
    if (darkMedia.addEventListener) {
      darkMedia.addEventListener('change', applyResolvedTheme);
    }

    console.log('[WP] Initialized');
  }

  // === 配置状态 ===

  async function loadSetupState() {
    let settings = null;
    try {
      settings = await chrome.storage.local.get(window.WP_DEFAULTS);
    } catch (err) {
      console.warn('[WP] 读取设置失败:', err);
      return;
    }
    if (!settings) return;

    themeSetting = settings.theme || 'auto';
    localEnabled = !!settings.localEnabled;

    WP.panel.setSetupState({
      ready: hasUsableCredential(settings) || localEnabled,
      model: settings.model || '',
      baseUrl: settings.baseUrl || '',
      contextMaxChars: settings.contextMaxChars || 8000,
      localEnabled,
      localProvider: settings.localProvider || 'claude',
      localBridgeUrl: settings.localBridgeUrl || 'http://127.0.0.1:3765'
    });
    localProvider = settings.localProvider || 'claude';

    applyResolvedTheme();
  }

  function applyResolvedTheme() {
    const resolved = (themeSetting === 'dark' || themeSetting === 'light')
      ? themeSetting
      : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    WP.panel.setTheme(resolved);
  }

  // 本地 HTTP 服务（如 Ollama）可不填 Key
  function isLocalHttp(urlStr) {
    try {
      const url = new URL(urlStr);
      if (url.protocol !== 'http:') return false;
      const host = url.hostname.toLowerCase();
      return host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
    } catch {
      return false;
    }
  }

  function hasUsableCredential(settings) {
    if (settings.apiKey) return true;
    return !!(settings.allowHttpLocalhost && isLocalHttp(settings.baseUrl || ''));
  }

  function handleOpenOptions() {
    sendToBackground({ type: 'wp:open-options' });
  }

  // === 焦点保存/恢复 ===

  function handlePanelActivated() {
    panelFocusLock = true;
    savePageFocus();
  }

  function handlePanelClosed() {
    panelFocusLock = false;
    disablePageSelection();
    console.log('[WP] savedFocus:', savedFocus);
    restorePageFocus();
  }

  function handleSelectionModeSelected(enabled) {
    if (enabled) {
      enablePageSelection();
    } else {
      disablePageSelection();
    }
  }

  function enablePageSelection() {
    if (pageSelectionEnabled) return;

    pageSelectionEnabled = true;
    pageSelectionStyle = document.createElement('style');
    pageSelectionStyle.id = 'wp-force-page-selection';
    pageSelectionStyle.textContent = [
      'html.wp-force-page-selection,',
      'html.wp-force-page-selection body,',
      'html.wp-force-page-selection *:not(#webplugin-floating-root) {',
      '  user-select: text !important;',
      '  -webkit-user-select: text !important;',
      '}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(pageSelectionStyle);
    document.documentElement.classList.add('wp-force-page-selection');

    window.addEventListener('selectstart', stopPageSelectionBlocker, true);
    document.addEventListener('selectstart', stopPageSelectionBlocker, true);
  }

  function disablePageSelection() {
    if (!pageSelectionEnabled) return;

    pageSelectionEnabled = false;
    window.removeEventListener('selectstart', stopPageSelectionBlocker, true);
    document.removeEventListener('selectstart', stopPageSelectionBlocker, true);
    document.documentElement.classList.remove('wp-force-page-selection');
    pageSelectionStyle?.remove();
    pageSelectionStyle = null;
  }

  function stopPageSelectionBlocker(event) {
    if (!pageSelectionEnabled) return;

    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (host && path.includes(host)) return;
    event.stopImmediatePropagation();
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
      case 'wp:toggle': {
        // 同一个快捷键可能从多个来源重复派发（扩展命令 + 页面脚本 / 连按），
        // 短时间内只响应一次，避免面板被「打开后立刻关闭」而看起来毫无反应
        const now = Date.now();
        if (now - lastToggleAt < 300) break;
        lastToggleAt = now;

        // 快捷键触发时立即保存焦点（在浮窗出现之前）
        savePageFocus();
        WP.panel.toggle();
        break;
      }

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

      case 'wp:ocr-chunk':
        if (msg.id === currentStreamId) {
          ocrBuffer += msg.text || '';
        }
        break;

      case 'wp:ocr-done':
        if (msg.id === currentStreamId) {
          if (msg.reason === 'aborted') {
            ocrBuffer = '';
            currentStreamId = null;
            WP.panel.setBusy(false, '');
          } else {
            handleOcrDone();
          }
        }
        break;

      case 'wp:ocr-error':
        if (msg.id === currentStreamId) {
          handleOcrError(msg.message);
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

  function handleScreenshotModeSelected() {
    if (regionSelector || currentStreamId) return;
    const id = generateId();
    currentStreamId = id;
    startRegionSelection('', id);
  }
  function startRegionSelection(text, id) {
    cancelRegionSelection();
    currentStreamId = id;
    WP.panel.setBusy(true, '请拖拽选择截图区域，按 Esc 取消');

    const overlay = document.createElement('div');
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:2147483647',
      'cursor:crosshair',
      'background:rgba(15,23,42,0.12)',
      'user-select:none',
      '-webkit-user-select:none'
    ].join(';');

    const tip = document.createElement('div');
    tip.textContent = '拖拽选择截图区域，按 Esc 取消';
    tip.style.cssText = [
      'position:fixed',
      'top:20px',
      'left:50%',
      'transform:translateX(-50%)',
      'padding:8px 14px',
      'border-radius:8px',
      'background:#111827',
      'color:#fff',
      'font:14px/1.4 sans-serif',
      'box-shadow:0 4px 16px rgba(0,0,0,0.25)',
      'pointer-events:none'
    ].join(';');

    const box = document.createElement('div');
    box.style.cssText = [
      'position:fixed',
      'display:none',
      'border:2px solid #667eea',
      'background:rgba(102,126,234,0.12)',
      'box-shadow:0 0 0 9999px rgba(15,23,42,0.28)',
      'pointer-events:none'
    ].join(';');

    overlay.appendChild(tip);
    overlay.appendChild(box);
    document.documentElement.appendChild(overlay);

    let startX = 0;
    let startY = 0;
    let selecting = false;

    const updateBox = (x, y) => {
      const left = Math.min(startX, x);
      const top = Math.min(startY, y);
      const width = Math.abs(x - startX);
      const height = Math.abs(y - startY);
      box.style.display = 'block';
      box.style.left = left + 'px';
      box.style.top = top + 'px';
      box.style.width = width + 'px';
      box.style.height = height + 'px';
      return { left, top, width, height };
    };

    const cleanup = () => {
      document.removeEventListener('keydown', onKeyDown, true);
      overlay.removeEventListener('pointerdown', onPointerDown);
      overlay.removeEventListener('pointermove', onPointerMove);
      overlay.removeEventListener('pointerup', onPointerUp);
      overlay.remove();
      regionSelector = null;
    };

    const cancel = () => {
      cleanup();
      delete window.__WP_PENDING_SCREENSHOT;
      currentStreamId = null;
      WP.panel.setBusy(false, '');
      WP.panel.focusInput();
    };

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }
    };

    const onPointerDown = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      startX = event.clientX;
      startY = event.clientY;
      selecting = true;
      overlay.setPointerCapture?.(event.pointerId);
      updateBox(startX, startY);
    };

    const onPointerMove = (event) => {
      if (!selecting) return;
      event.preventDefault();
      updateBox(event.clientX, event.clientY);
    };

    const onPointerUp = (event) => {
      if (!selecting) return;
      event.preventDefault();
      selecting = false;
      const rect = updateBox(event.clientX, event.clientY);
      if (rect.width < 4 || rect.height < 4) return;

      cleanup();
      window.__WP_PENDING_SCREENSHOT = {
        id,
        text,
        rect: {
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight
        }
      };
      WP.panel.setBusy(true, '正在截图...');
      sendToBackground({ type: 'wp:screenshot', id });
    };

    overlay.addEventListener('pointerdown', onPointerDown);
    overlay.addEventListener('pointermove', onPointerMove);
    overlay.addEventListener('pointerup', onPointerUp);
    document.addEventListener('keydown', onKeyDown, true);
    regionSelector = { cancel };
  }

  function cancelRegionSelection() {
    if (regionSelector) {
      regionSelector.cancel();
    }
  }

  function handleOcrDone() {
    const text = ocrBuffer.trim();
    ocrBuffer = '';
    currentStreamId = null;

    if (!text) {
      WP.panel.showError('OCR 未识别到文字');
      return;
    }

    WP.panel.setMode('chat');
    WP.panel.setBusy(false, 'OCR 完成，请确认后发送');
    WP.panel.setInputText(text);
    WP.panel.focusInput();
  }

  function handleOcrError(message) {
    ocrBuffer = '';
    currentStreamId = null;
    WP.panel.showError('OCR 失败：' + message);
  }
  // === 消息发送 ===

  function clearPageTextSelection() {
    const selection = window.getSelection?.();
    if (selection && selection.rangeCount > 0) {
      selection.removeAllRanges();
    }
  }

  function handleSendMessage({ text, mode, contextInfo, localProvider: requestedProvider }) {
    if (mode === 'screenshot') {
      if (!regionSelector && !currentStreamId) {
        const id = generateId();
        currentStreamId = id;
        startRegionSelection(text, id);
      }
      return;
    }

    // 生成 stream ID
    currentStreamId = generateId();

    const provider = requestedProvider || localProvider || 'claude';

    // 组装消息
    let userContent = text;

    if (mode === 'selection' && contextInfo) {
      userContent = `${contextInfo}\n\n---\n\n${text}`;
    } else if (mode === 'fullpage' && contextInfo) {
      userContent = `${contextInfo}\n\n---\n\n${text}`;
    }

    // 添加到历史
    conversationHistory.push({
      role: 'user',
      content: userContent
    });

    if (mode === 'selection') {
      clearPageTextSelection();
    }

    // 裁剪历史
    trimHistory();

    // 开始流式消息
    WP.panel.startStreamMessage();

    // 发送到 background
    sendToBackground({
      type: localEnabled ? 'wp:local' : 'wp:chat',
      id: currentStreamId,
      messages: conversationHistory,
      localProvider: provider
    });
  }

  function handleStopGeneration() {
    if (regionSelector) {
      cancelRegionSelection();
      return;
    }

    if (!currentStreamId) return;

    const streamId = currentStreamId;
    currentStreamId = null;
    ocrBuffer = '';

    // 先停止本地渲染，避免等待后台 Abort 消息造成继续输出。
    WP.panel.stopStreamMessage?.();
    WP.panel.setBusy(false, '已终止');

    sendToBackground({
      type: 'wp:cancel',
      id: streamId
    });
  }

  function handleClearContext() {
    const streamId = currentStreamId;
    if (regionSelector) cancelRegionSelection();
    currentStreamId = null;
    ocrBuffer = '';
    delete window.__WP_PENDING_SCREENSHOT;
    conversationHistory = [];

    WP.panel.stopStreamMessage?.();
    WP.panel.setBusy(false, '');
    WP.panel.clearConversation?.();

    if (streamId) {
      sendToBackground({
        type: 'wp:cancel',
        id: streamId
      });
    }
  }

  // 截图结果处理：裁剪选区后交给视觉模型 OCR。
  function handleScreenshotResult(dataUrl) {
    const pending = window.__WP_PENDING_SCREENSHOT;
    if (!pending || pending.id !== currentStreamId) return;

    delete window.__WP_PENDING_SCREENSHOT;
    WP.panel.setBusy(true, '正在裁剪截图...');

    const streamId = pending.id;
    WP.extractor.cropImageDataUrl(dataUrl, pending.rect)
      .then((croppedUrl) => WP.extractor.resizeImageDataUrl(croppedUrl, 1600, 0.9))
      .then((imageUrl) => {
        if (currentStreamId !== streamId) return;
        ocrBuffer = '';
        WP.panel.setBusy(true, '正在 OCR 识别...');
        sendToBackground({
          type: localEnabled ? 'wp:local-ocr' : 'wp:ocr',
          id: streamId,
          messages: [{
            role: 'user',
            content: [
              {
                type: 'text',
                text: '请识别图片中的所有文字。只输出识别到的原文，保留合理的换行和标点，不要解释，不要添加 Markdown 代码块。'
              },
              {
                type: 'image_url',
                image_url: { url: imageUrl }
              }
            ]
          }]
        });
      })
      .catch((err) => {
        if (currentStreamId !== streamId) return;
        WP.panel.showError('处理截图失败：' + err.message);
        currentStreamId = null;
        ocrBuffer = '';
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
