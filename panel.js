// 浮窗 UI（Shadow DOM、拖动、消息渲染）
(function() {
  if (!window.WP) window.WP = {};

  let shadow = null;
  let panel = null;
  let bubble = null;
  let messagesContainer = null;
  let inputEl = null;
  let sendBtn = null;
  let stopBtn = null;
  let statusEl = null;

  // 状态
  let isMinimized = false;
  let currentMode = 'chat'; // chat / selection / fullpage / screenshot
  let contextInfo = '';
  let dragState = null;

  // 创建元素辅助函数
  function el(tag, attrs = {}, ...children) {
    const element = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') element.className = v;
      else if (k === 'text') element.textContent = v;
      else if (k.startsWith('on')) element.addEventListener(k.slice(2), v);
      else element.setAttribute(k, v);
    }
    for (const child of children) {
      if (child) element.appendChild(child);
    }
    return element;
  }

  // 创建浮窗
  function create({ host, shadow: shadowRoot }) {
    shadow = shadowRoot;

    // 注入样式
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(WP.styles.css);
      shadow.adoptedStyleSheets = [sheet];
    } catch (err) {
      console.warn('[WP] adoptedStyleSheets not supported:', err);
      // 降级：用 <style> 标签
      const style = document.createElement('style');
      style.textContent = WP.styles.css;
      shadow.appendChild(style);
    }

    // 构建面板
    panel = buildPanel();
    shadow.appendChild(panel);

    // 构建气泡
    bubble = buildBubble();
    shadow.appendChild(bubble);

    // 初始隐藏
    panel.classList.add('hidden');
    bubble.classList.add('hidden');

    // 绑定事件
    setupEvents();

    // 恢复位置
    restorePosition();

    // 初始化默认模式
    setMode('chat');

    console.log('[WP] Panel created');
  }

  // 构建面板 DOM
  function buildPanel() {
    const p = el('div', { class: 'wp-panel' });

    // Header
    const header = el('div', { class: 'wp-header' },
      el('div', { class: 'wp-title', text: 'AI 助手' }),
      el('button', {
        class: 'wp-header-btn',
        title: '最小化',
        onclick: minimize
      }, document.createTextNode('−')),
      el('button', {
        class: 'wp-header-btn',
        title: '关闭',
        onclick: close
      }, document.createTextNode('✕'))
    );

    // Body
    const body = el('div', { class: 'wp-body' });

    // 消息列表
    messagesContainer = el('div', { class: 'wp-messages' });
    body.appendChild(messagesContainer);

    // 上下文栏
    const contextBar = el('div', { class: 'wp-context-bar' },
      el('button', {
        class: 'wp-mode-btn',
        'data-mode': 'chat',
        onclick: () => setMode('chat')
      }, document.createTextNode('💬 对话')),
      el('button', {
        class: 'wp-mode-btn',
        'data-mode': 'selection',
        onclick: () => setMode('selection')
      }, document.createTextNode('📝 选中文本')),
      el('button', {
        class: 'wp-mode-btn',
        'data-mode': 'fullpage',
        onclick: () => setMode('fullpage')
      }, document.createTextNode('📄 页面全文')),
      el('button', {
        class: 'wp-mode-btn',
        'data-mode': 'screenshot',
        onclick: () => setMode('screenshot')
      }, document.createTextNode('📷 截图'))
    );

    const contextInfoEl = el('div', { class: 'wp-context-info' });
    contextBar.appendChild(contextInfoEl);
    body.appendChild(contextBar);

    // Composer
    const composer = el('div', { class: 'wp-composer' });

    inputEl = el('textarea', {
      class: 'wp-input',
      placeholder: '输入消息...',
      tabindex: '0' // 确保可聚焦
    });

    // 手动绑定事件（避免 el() 函数的 on 前缀问题）
    // Keep page-level keyboard and IME handlers from seeing panel input.
    const inputEventTypes = [
      'keydown', 'keypress', 'keyup',
      'beforeinput', 'input',
      'compositionstart', 'compositionupdate', 'compositionend'
    ];
    inputEventTypes.forEach((type) => {
      inputEl.addEventListener(type, (e) => e.stopPropagation());
    });
    inputEl.addEventListener('keydown', handleInputKeydown);

    inputEl.addEventListener('blur', (e) => {

      // 如果浮窗还打开着，并且焦点不是转移到浮窗内其他元素（如按钮）
      // 那么说明页面在抢焦点，立即抢回来
      if (!panel.classList.contains('hidden')) {
        const relatedTarget = e.relatedTarget;
        // 如果焦点转移到了浮窗外部（shadow 外），抢回来
        if (!relatedTarget || !shadow.contains(relatedTarget)) {
          setTimeout(() => {
            inputEl.focus();
          }, 0);
        }
      }
    });

    inputEl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      // 多次尝试聚焦
      e.target.focus();

      setTimeout(() => {
        e.target.focus();
      }, 10);

      setTimeout(() => {
        e.target.focus();
      }, 50);
    });
    inputEl.addEventListener('mousedown', (e) => {
      e.preventDefault(); // 阻止默认行为
      e.stopPropagation(); // 阻止冒泡到 panel

      // 立即聚焦
      e.target.focus();

      setTimeout(() => {
        e.target.focus();
      }, 0);
    });

    const footer = el('div', { class: 'wp-footer' });
    statusEl = el('div', { class: 'wp-status' });

    const actions = el('div', { class: 'wp-actions' });

    stopBtn = el('button', {
      class: 'wp-btn wp-btn-secondary',
      title: '立即终止当前输出',
      text: '终止',
      onclick: stopGeneration
    });
    stopBtn.style.display = 'none';

    sendBtn = el('button', {
      class: 'wp-btn wp-btn-primary',
      text: '发送',
      onclick: sendMessage
    });

    actions.appendChild(stopBtn);
    actions.appendChild(sendBtn);

    footer.appendChild(statusEl);
    footer.appendChild(actions);

    composer.appendChild(inputEl);
    composer.appendChild(footer);
    body.appendChild(composer);

    p.appendChild(header);
    p.appendChild(body);

    return p;
  }

  // 构建气泡
  function buildBubble() {
    return el('div', {
      class: 'wp-bubble hidden',
      title: '展开 AI 助手',
      onclick: restore
    }, document.createTextNode('🤖'));
  }

  // 设置事件
  function setupEvents() {
    const header = panel.querySelector('.wp-header');

    // 点击面板任何地方时，通知 content.js 保存页面焦点
    panel.addEventListener('mousedown', (e) => {
      WP.onPanelActivated && WP.onPanelActivated();
    }, true); // 捕获阶段

    // 拖动
    header.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.wp-header-btn')) return;

      const rect = panel.getBoundingClientRect();
      dragState = {
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top
      };

      header.setPointerCapture(e.pointerId);
    });

    header.addEventListener('pointermove', (e) => {
      if (!dragState) return;

      const x = e.clientX - dragState.offsetX;
      const y = e.clientY - dragState.offsetY;

      // Clamp 到视口内
      const maxX = window.innerWidth - panel.offsetWidth;
      const maxY = window.innerHeight - panel.offsetHeight;

      panel.style.left = Math.max(8, Math.min(maxX - 8, x)) + 'px';
      panel.style.top = Math.max(8, Math.min(maxY - 8, y)) + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    });

    header.addEventListener('pointerup', () => {
      if (dragState) {
        dragState = null;
        savePosition();
      }
    });

    // Do not let panel keyboard events reach the host page.
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
      e.stopPropagation();
    }, false); // 改为冒泡阶段，不用捕获

    // 窗口 resize 时重新 clamp
    window.addEventListener('resize', () => {
      if (!panel.classList.contains('hidden')) {
        const rect = panel.getBoundingClientRect();
        const maxX = window.innerWidth - panel.offsetWidth;
        const maxY = window.innerHeight - panel.offsetHeight;

        if (rect.left > maxX || rect.top > maxY) {
          panel.style.left = Math.max(8, Math.min(maxX - 8, rect.left)) + 'px';
          panel.style.top = Math.max(8, Math.min(maxY - 8, rect.top)) + 'px';
        }
      }
    });

    // 测试输入框

  }

  // 显示面板
  function show({ focusInput = false } = {}) {
    panel.classList.remove('hidden');
    bubble.classList.add('hidden');
    isMinimized = false;

    updateModeUI();

    // 打开浮窗时立即保存页面焦点（在任何点击之前）
    console.log('[WP] Calling onPanelActivated from show()');
    WP.onPanelActivated && WP.onPanelActivated();

    if (focusInput) {
      // 延迟聚焦，确保面板已显示
      setTimeout(() => {
        inputEl.focus();
      }, 50);
    }
  }

  // 隐藏面板
  function hide() {
    panel.classList.add('hidden');
    bubble.classList.add('hidden');
  }

  // 最小化
  function minimize() {
    panel.classList.add('hidden');
    bubble.classList.remove('hidden');
    isMinimized = true;
  }

  // 恢复
  function restore() {
    show({ focusInput: true });
  }

  // 关闭
  function close() {
    console.log('[WP Panel] Closing panel');
    hide();
    // 通知 content.js 恢复页面焦点
    if (WP.onPanelClosed) {
      console.log('[WP Panel] Calling onPanelClosed callback');
      WP.onPanelClosed();
    } else {
      console.error('[WP Panel] onPanelClosed callback not set!');
    }
  }

  // Toggle
  function toggle() {
    if (panel.classList.contains('hidden') && bubble.classList.contains('hidden')) {
      show();
    } else if (!panel.classList.contains('hidden')) {
      close();
    } else {
      restore();
    }
  }

  // 设置模式
  function setMode(mode) {
    currentMode = mode;
    updateModeUI();
    updateContextInfo();
    if (WP.onSelectionModeSelected) {
      WP.onSelectionModeSelected(mode === 'selection');
    }
    if (mode === 'screenshot' && WP.onScreenshotModeSelected) {
      WP.onScreenshotModeSelected();
    }
  }

  // 更新模式 UI
  function updateModeUI() {
    const buttons = panel.querySelectorAll('.wp-mode-btn');
    buttons.forEach(btn => {
      if (btn.dataset.mode === currentMode) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
  }

  // 更新上下文信息
  function updateContextInfo() {
    const infoEl = panel.querySelector('.wp-context-info');
    if (!infoEl) return;

    if (currentMode === 'chat') {
      infoEl.textContent = '';
      contextInfo = '';
    } else if (currentMode === 'selection') {
      const sel = WP.extractor.getSelectionContext();
      if (sel.text) {
        const tokens = WP.extractor.estimateTokens(sel.text);
        infoEl.textContent = `已选中 ${sel.text.length} 字符（约 ${tokens} tokens）`;
        contextInfo = `选中内容：\n${sel.text}`;
      } else {
        infoEl.textContent = '请先选中网页文本';
        contextInfo = '';
      }
    } else if (currentMode === 'fullpage') {
      const ctx = WP.extractor.getFullPageContext();
      infoEl.textContent = `页面内容约 ${ctx.tokens} tokens${ctx.truncated ? '（已截断）' : ''}`;
      contextInfo = ctx.text;
    } else if (currentMode === 'screenshot') {
      infoEl.textContent = '拖拽选择区域，截图后 OCR 文字';
      contextInfo = '[截图模式]';
    }
  }

  function replaceInputSelection(text) {
    if (!inputEl) return;

    const start = inputEl.selectionStart ?? inputEl.value.length;
    const end = inputEl.selectionEnd ?? start;
    inputEl.setRangeText(text, start, end, 'end');
  }

  function deleteInputSelection(backward) {
    if (!inputEl) return;

    let start = inputEl.selectionStart ?? 0;
    let end = inputEl.selectionEnd ?? start;
    if (start === end) {
      if (backward && start > 0) start -= 1;
      if (!backward && end < inputEl.value.length) end += 1;
    }
    inputEl.setRangeText('', start, end, 'end');
  }

  // 输入框键盘事件
  function handleInputKeydown(e) {

    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendMessage();
      return;
    }

    // 网页可能在 keydown 阶段抢焦点或阻止默认输入，直接更新插件输入框。
    if (!e.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        replaceInputSelection('\n');
      } else if (e.key.length === 1) {
        e.preventDefault();
        replaceInputSelection(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        deleteInputSelection(true);
      } else if (e.key === 'Delete') {
        e.preventDefault();
        deleteInputSelection(false);
      }
    }
  }

  // 发送消息
  function sendMessage() {
    const text = inputEl.value.trim();
    console.log('[WP] Send message, text:', text);
    if (!text) {
      console.log('[WP] Text is empty, not sending');
      return;
    }

    // 注意：不要在这里调用 updateContextInfo()！
    // 因为页面选择可能已经消失（用户点击输入框后）
    // contextInfo 应该在切换模式时就已经设置好了

    console.log('[WP] Current mode:', currentMode);
    console.log('[WP] Context info:', contextInfo ? contextInfo.substring(0, 100) + '...' : '(empty)');

    // 添加用户消息
    addMessage('user', text);

    // 清空输入框
    inputEl.value = '';

    // 禁用发送按钮，显示停止按钮
    sendBtn.disabled = true;
    stopBtn.style.display = 'inline-block';
    statusEl.textContent = '正在思考...';

    // 通知 content.js 发送
    if (WP.onSendMessage) {
      console.log('[WP] Calling onSendMessage callback');
      WP.onSendMessage({
        text,
        mode: currentMode,
        contextInfo
      });
    } else {
      console.error('[WP] onSendMessage callback not set!');
    }
  }

  // 停止生成
  function stopGeneration() {
    WP.onStopGeneration && WP.onStopGeneration();
  }

  // 添加消息
  function addMessage(role, content) {
    const msg = el('div', { class: `wp-message ${role}` });

    const avatar = el('div', { class: 'wp-avatar' });
    avatar.textContent = role === 'user' ? '👤' : '🤖';

    const contentDiv = el('div', { class: 'wp-content' });
    const bubbleMsg = el('div', { class: 'wp-bubble-msg' });

    if (typeof content === 'string') {
      bubbleMsg.textContent = content;
    } else {
      bubbleMsg.appendChild(content);
    }

    contentDiv.appendChild(bubbleMsg);

    msg.appendChild(avatar);
    msg.appendChild(contentDiv);

    messagesContainer.appendChild(msg);
    scrollToBottom();
  }

  // 开始流式消息
  function startStreamMessage() {
    const msg = el('div', { class: 'wp-message assistant' });

    const avatar = el('div', { class: 'wp-avatar' });
    avatar.textContent = '🤖';

    const contentDiv = el('div', { class: 'wp-content' });
    const bubbleMsg = el('div', { class: 'wp-bubble-msg' });
    const pre = el('pre', { class: 'wp-stream' });

    bubbleMsg.appendChild(pre);
    contentDiv.appendChild(bubbleMsg);

    msg.appendChild(avatar);
    msg.appendChild(contentDiv);

    messagesContainer.appendChild(msg);
    scrollToBottom();

    return { msg, pre };
  }

  // 更新流式消息
  let streamBuffer = '';
  let streamElements = null;
  let rafScheduled = false;

  function updateStreamMessage(text) {
    streamBuffer += text;

    if (!rafScheduled) {
      rafScheduled = true;
      requestAnimationFrame(() => {
        rafScheduled = false;
        if (streamElements && streamElements.pre) {
          streamElements.pre.textContent = streamBuffer;
          scrollToBottom();
        }
      });
    }
  }

  // 完成流式消息
  function finishStreamMessage() {
    if (!streamElements) return;

    const text = streamBuffer;
    streamBuffer = '';

    // 渲染 Markdown
    const fragment = WP.markdown.render(text);
    const bubbleMsg = streamElements.pre.parentElement;
    bubbleMsg.innerHTML = '';
    bubbleMsg.appendChild(fragment);

    streamElements = null;

    // 恢复发送按钮
    sendBtn.disabled = false;
    stopBtn.style.display = 'none';
    statusEl.textContent = '';

    scrollToBottom();
  }

  // 立即停止本地流式渲染，并保留已经收到的内容。
  function stopStreamMessage() {
    if (!streamElements) {
      streamBuffer = '';
      sendBtn.disabled = false;
      stopBtn.style.display = 'none';
      statusEl.textContent = '已终止';
      return;
    }

    const text = streamBuffer;
    streamBuffer = '';
    const bubbleMsg = streamElements.pre.parentElement;
    bubbleMsg.innerHTML = '';
    if (text) {
      bubbleMsg.appendChild(WP.markdown.render(text));
    }
    streamElements = null;

    sendBtn.disabled = false;
    stopBtn.style.display = 'none';
    statusEl.textContent = '已终止';
    scrollToBottom();
  }

  // 显示错误
  function showError(message) {
    addMessage('assistant', '❌ ' + message);

    sendBtn.disabled = false;
    stopBtn.style.display = 'none';
    statusEl.textContent = '';
  }

  // 滚动到底部
  function scrollToBottom() {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }

  // 保存位置
  function savePosition() {
    const rect = panel.getBoundingClientRect();
    chrome.storage.local.set({
      'wp.position': {
        left: rect.left,
        top: rect.top
      }
    });
  }

  // 恢复位置
  function restorePosition() {
    chrome.storage.local.get('wp.position', (data) => {
      if (data['wp.position']) {
        const pos = data['wp.position'];
        panel.style.left = pos.left + 'px';
        panel.style.top = pos.top + 'px';
        panel.style.right = 'auto';
        panel.style.bottom = 'auto';
      }
    });
  }

  // 导出 API
  window.WP.panel = {
    create,
    show,
    hide,
    toggle,
    minimize,
    isOpen: () => !!panel && !panel.classList.contains('hidden'),
    restore,
    close,
    setMode,
    updateContextInfo,
    addMessage,
    setInputText: (text) => {
      if (inputEl) {
        inputEl.value = text;
      }
    },
    setContextInfo: (info) => {
      contextInfo = info;
      console.log('[WP Panel] Set context info, length:', info ? info.length : 0);
    },
    setBusy: (busy, status = '') => {
      if (sendBtn) sendBtn.disabled = busy;
      if (stopBtn) stopBtn.style.display = busy ? 'inline-block' : 'none';
      if (statusEl) statusEl.textContent = status;
    },
    focusInput: () => {
      if (inputEl) {
        inputEl.focus();
      }
    },
    startStreamMessage: () => {
      console.log('[WP Panel] Starting stream message');
      streamElements = startStreamMessage();
      streamBuffer = '';
      console.log('[WP Panel] Stream elements:', streamElements);
    },
    updateStreamMessage: (text) => {
      console.log('[WP Panel] Update stream, text length:', text.length);
      updateStreamMessage(text);
    },
    finishStreamMessage: () => {
      console.log('[WP Panel] Finishing stream, buffer length:', streamBuffer.length);
      finishStreamMessage();
    },
    stopStreamMessage,
    showError
  };
})();

