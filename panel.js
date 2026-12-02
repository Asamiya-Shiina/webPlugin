// 浮窗 UI（Shadow DOM、拖动、消息渲染）
//
// 信息架构（自上而下）：
//   标题栏  —— 品牌 / 当前模型 / 设置 / 最小化 / 关闭
//   来源栏  —— 4 种上下文来源的分段控件
//   上下文卡 —— 当前来源带上了什么（一句话摘要 + 预览）
//   对话流  —— 用户气泡（右）/ AI 排版流（左），带复制操作
//   输入区  —— 上下文 chip / 自适应输入框 / 发送-终止按钮
(function() {
  if (!window.WP) window.WP = {};

  // ============ 图标 ============
  const ICONS = {
    sparkle: '<path d="M12 3.2l1.75 5.05L18.8 10l-5.05 1.75L12 16.8l-1.75-5.05L5.2 10l5.05-1.75L12 3.2z"/><path d="M18.6 15.4l.72 2.08 2.08.72-2.08.72-.72 2.08-.72-2.08-2.08-.72 2.08-.72.72-2.08z"/>',
    chat: '<path d="M20.8 11.4a8.4 8.4 0 0 1-8.9 8.4 9.4 9.4 0 0 1-3.9-.85L3.2 20.4l1.45-4.6A8.4 8.4 0 1 1 20.8 11.4z"/>',
    select: '<path d="M4.2 7.4V4.8h2.6M19.8 7.4V4.8h-2.6M4.2 16.6v2.6h2.6M19.8 16.6v2.6h-2.6"/><path d="M8.6 9.4h6.8M8.6 12.6h4.8M8.6 15.8h3"/>',
    doc: '<path d="M14 3.2H7.4a2 2 0 0 0-2 2v13.6a2 2 0 0 0 2 2h9.2a2 2 0 0 0 2-2V8z"/><path d="M13.8 3.4v4.8H19"/><path d="M9 13h6M9 16.4h4"/>',
    crop: '<path d="M6.6 2.4v15h15"/><path d="M2.4 6.6h15v15"/>',
    terminal: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z"/><path d="m7.5 9 3 3-3 3M13.5 15h3"/>',
    minimize: '<path d="M6 12h12"/>',
    close: '<path d="M6.8 6.8l10.4 10.4M17.2 6.8L6.8 17.2"/>',
    send: '<path d="M12 19.2V5.2M5.6 11.6L12 5.2l6.4 6.4"/>',
    stop: '<rect x="7.4" y="7.4" width="9.2" height="9.2" rx="2.2"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2.2"/><path d="M15 5.6A2.2 2.2 0 0 0 12.8 3.4H5.6a2.2 2.2 0 0 0-2.2 2.2v7.2A2.2 2.2 0 0 0 5.6 15"/>',
    settings: '<path d="M4 6.5h6.2M14.4 6.5H20M4 12h2.2M10.4 12H20M4 17.5h9.2M17.4 17.5H20"/><circle cx="12.4" cy="6.5" r="2.1"/><circle cx="8.4" cy="12" r="2.1"/><circle cx="15.4" cy="17.5" r="2.1"/>',
    arrow: '<path d="M5 12h13.4M12.6 6.2L18.4 12l-5.8 5.8"/>',
    alert: '<path d="M12 9.2v4.6M12 17.4h.01"/><path d="M10.3 4.1L2.2 18.3a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 4.1a2 2 0 0 0-3.4 0z"/>'
  };

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.7');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = ICONS[name] || '';
    return svg;
  }

  // ============ DOM 引用 ============
  let shadow = null;
  let hostEl = null;
  let panel = null;
  let bubble = null;
  let threadEl = null;
  let emptyEl = null;
  let onboardEl = null;
  let contextEl = null;
  let contextIconEl = null;
  let contextTitleEl = null;
  let contextMetaEl = null;
  let contextBodyEl = null;
  let chipsEl = null;
  let inputEl = null;
  let sendBtn = null;
  let statusEl = null;
  let bannerEl = null;
  let bannerTextEl = null;
  let modelEl = null;

  // ============ 状态 ============
  let isMinimized = false;
  let currentMode = 'chat'; // chat / selection / fullpage / screenshot / local
  let contextInfo = '';
  let dragState = null;
  let localProvider = 'claude';
  let setupState = {
    ready: true,
    model: '',
    baseUrl: '',
    contextMaxChars: 8000,
    localProvider: 'claude',
    localBridgeUrl: 'http://127.0.0.1:3765'
  };

  const MODE_META = {
    chat: { label: '对话', icon: 'chat', chip: '不带页面上下文' },
    selection: { label: '选区', icon: 'select', chip: '选中的文字' },
    fullpage: { label: '全文', icon: 'doc', chip: '页面全文' },
    screenshot: { label: '截图', icon: 'crop', chip: '截图区域' },
    local: { label: '本地 CLI', icon: 'terminal', chip: '本机命令行' }
  };

  // ============ 工具 ============
  function el(tag, attrs = {}, ...children) {
    const element = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') element.className = v;
      else if (k === 'text') element.textContent = v;
      else if (k.startsWith('on')) element.addEventListener(k.slice(2), v);
      else element.setAttribute(k, v);
    }
    for (const child of children) {
      if (child == null) continue;
      if (typeof child === 'string') {
        element.appendChild(document.createTextNode(child));
      } else {
        element.appendChild(child);
      }
    }
    return element;
  }

  function iconBtn(name, title, onClick) {
    const btn = el('button', { class: 'wp-icon-btn', type: 'button', title });
    btn.appendChild(icon(name));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick(e);
    });
    return btn;
  }

  function hasMessages() {
    if (!threadEl) return false;
    return !!threadEl.querySelector('.wp-msg-user, .wp-msg-ai');
  }

  // ============ 创建 ============
  function create({ host, shadow: shadowRoot }) {
    shadow = shadowRoot;
    hostEl = host;

    // 注入样式
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(WP.styles.css);
      shadow.adoptedStyleSheets = [sheet];
    } catch (err) {
      console.warn('[WP] adoptedStyleSheets not supported:', err);
      const style = document.createElement('style');
      style.textContent = WP.styles.css;
      shadow.appendChild(style);
    }

    panel = buildPanel();
    shadow.appendChild(panel);

    bubble = buildBubble();
    shadow.appendChild(bubble);

    panel.classList.add('hidden');
    bubble.classList.add('hidden');

    protectInput();
    setupEvents();
    setMode('chat');
    applyTheme('light');

    console.log('[WP] Panel created');
  }

  // ============ 面板 DOM ============
  function buildPanel() {
    const p = el('div', { class: 'wp-panel' });

    // ---- 标题栏 ----
    const brandMark = el('div', { class: 'wp-brand-mark' });
    brandMark.appendChild(icon('sparkle'));

    modelEl = el('button', {
      class: 'wp-model',
      type: 'button',
      title: '点击打开设置页',
      text: '未配置模型',
      onclick: openOptions
    });

    const titlebar = el('div', { class: 'wp-titlebar' },
      el('div', { class: 'wp-brand' },
        brandMark,
        el('div', { class: 'wp-brand-name', text: '网页 AI 助手' })
      ),
      el('div', { class: 'wp-model-chip' }, modelEl),
      el('div', { class: 'wp-titlebar-actions' },
        iconBtn('settings', '设置', openOptions),
        iconBtn('minimize', '最小化', minimize),
        iconBtn('close', '关闭', close)
      )
    );

    // ---- 来源分段控件 ----
    const modebar = el('div', { class: 'wp-modebar' });
    for (const key of ['chat', 'selection', 'fullpage', 'screenshot', 'local']) {
      const meta = MODE_META[key];
      const btn = el('button', {
        class: 'wp-mode-btn',
        type: 'button',
        'data-mode': key,
        title: meta.label,
        onclick: () => setMode(key)
      });
      btn.appendChild(icon(meta.icon));
      btn.appendChild(el('span', { text: meta.label }));
      modebar.appendChild(btn);
    }

    // ---- 上下文卡片 ----
    contextIconEl = el('span', { class: 'wp-context-icon' });
    contextTitleEl = el('span', { class: 'wp-context-title', text: '' });
    contextMetaEl = el('span', { class: 'wp-context-meta', text: '' });
    contextBodyEl = el('div', { class: 'wp-context-body' });

    contextEl = el('div', { class: 'wp-context', hidden: true },
      el('div', { class: 'wp-context-head' },
        contextIconEl,
        contextTitleEl,
        contextMetaEl
      ),
      contextBodyEl
    );

    // ---- 对话流 ----
    threadEl = el('div', { class: 'wp-thread' });
    emptyEl = buildEmptyState();
    onboardEl = buildOnboarding();
    threadEl.appendChild(onboardEl);
    threadEl.appendChild(emptyEl);

    // ---- 提示条 ----
    bannerTextEl = el('span', { class: 'wp-banner-text' });
    bannerEl = el('div', { class: 'wp-banner', hidden: true });
    bannerEl.appendChild(icon('alert'));
    bannerEl.appendChild(bannerTextEl);
    bannerEl.appendChild(el('button', {
      class: 'wp-banner-close',
      type: 'button',
      title: '关闭',
      text: '×',
      onclick: () => { bannerEl.hidden = true; }
    }));

    // ---- 输入区 ----
    chipsEl = el('div', { class: 'wp-chips' });
    statusEl = el('div', { class: 'wp-status' });

    inputEl = el('textarea', {
      class: 'wp-input',
      rows: '1',
      placeholder: '问点什么…',
      tabindex: '0'
    });

    sendBtn = el('button', {
      class: 'wp-send',
      type: 'button',
      title: '发送（Enter）',
      disabled: true,
      onclick: onSendClick
    });
    sendBtn.appendChild(icon('send'));

    const inputShell = el('div', { class: 'wp-input-shell' },
      inputEl,
      sendBtn
    );

    const composer = el('div', { class: 'wp-composer' },
      chipsEl,
      statusEl,
      inputShell,
      el('div', { class: 'wp-composer-hint' },
        el('kbd', { text: 'Enter' }), ' 发送 · ', el('kbd', { text: 'Shift' }), '+', el('kbd', { text: 'Enter' }), ' 换行'
      )
    );

    p.appendChild(titlebar);
    p.appendChild(modebar);
    p.appendChild(contextEl);
    p.appendChild(threadEl);
    p.appendChild(bannerEl);
    p.appendChild(composer);

    return p;
  }

  // ---- 空状态 ----
  function buildEmptyState() {
    const mark = el('div', { class: 'wp-empty-mark' });
    mark.appendChild(icon('sparkle'));

    const list = el('div', { class: 'wp-quick-list' },
      quickAction('fullpage', 'doc', '总结本页', '读取标题、链接与正文后作答'),
      quickAction('selection', 'select', '解释选中内容', '先在页面上选中一段文字'),
      quickAction('chat', 'chat', '随便聊聊', '不带页面上下文的纯对话')
    );

    return el('div', { class: 'wp-empty' },
      mark,
      el('div', { class: 'wp-empty-title', text: '在当前页面调用 AI' }),
      el('div', { class: 'wp-empty-sub', text: '选一种上下文来源，或直接在下方提问' }),
      list,
      el('div', { class: 'wp-empty-hint' },
        el('kbd', { text: 'Alt' }), '+', el('kbd', { text: 'K' }), ' 唤出 · ',
        el('kbd', { text: 'Esc' }), ' 关闭'
      )
    );
  }

  function quickAction(mode, iconName, title, sub) {
    const iconBox = el('span', { class: 'wp-quick-icon' });
    iconBox.appendChild(icon(iconName));

    const arrow = el('span', { class: 'wp-quick-arrow' });
    arrow.appendChild(icon('arrow'));

    const btn = el('button', { class: 'wp-quick', type: 'button' },
      iconBox,
      el('span', { class: 'wp-quick-text' },
        el('b', { text: title }),
        el('i', { text: sub })
      ),
      arrow
    );

    btn.addEventListener('click', () => {
      if (mode !== 'chat') setMode(mode);
      if (mode === 'fullpage') {
        setInputText('总结这篇文章的要点');
      } else if (mode === 'selection') {
        setInputText('解释一下这段内容');
      }
      focusInput();
    });

    return btn;
  }

  // ---- 首次使用引导 ----
  function buildOnboarding() {
    const step = (n, title, sub) => el('li', {},
      el('span', { class: 'wp-step-n', text: String(n) }),
      el('span', {},
        el('b', { text: title }),
        el('i', { text: sub })
      )
    );

    return el('div', { class: 'wp-onboard', hidden: true },
      el('span', { class: 'wp-onboard-badge', text: '首次使用' }),
      el('div', { class: 'wp-onboard-title', text: '还差一步就能开始' }),
      el('div', { class: 'wp-onboard-sub', text: '配置一次，之后所有网页都能直接调用。' }),
      el('ol', { class: 'wp-steps' },
        step(1, '填写 API 地址与模型', '任何 OpenAI 兼容接口都可以'),
        step(2, '填入 API Key', '仅保存在本机浏览器，不会上传'),
        step(3, '点「测试连接」验证', '确认可用后回到网页继续')
      ),
      el('button', {
        class: 'wp-onboard-cta',
        type: 'button',
        text: '打开设置页',
        onclick: openOptions
      })
    );
  }

  // ---- 最小化气泡 ----
  function buildBubble() {
    const b = el('div', {
      class: 'wp-bubble hidden',
      title: '展开 AI 助手',
      onclick: restore
    });
    b.appendChild(icon('sparkle'));
    return b;
  }

  // ============ 事件 ============
  function setupEvents() {
    const titlebar = panel.querySelector('.wp-titlebar');

    // 点击面板任意位置时，通知 content.js 保存页面焦点
    panel.addEventListener('mousedown', () => {
      WP.onPanelActivated && WP.onPanelActivated();
    }, true);

    // 拖动
    titlebar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.wp-icon-btn, .wp-model')) return;

      const rect = panel.getBoundingClientRect();
      dragState = {
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top
      };

      titlebar.setPointerCapture(e.pointerId);
    });

    titlebar.addEventListener('pointermove', (e) => {
      if (!dragState) return;

      const x = e.clientX - dragState.offsetX;
      const y = e.clientY - dragState.offsetY;

      const maxX = window.innerWidth - panel.offsetWidth;
      const maxY = window.innerHeight - panel.offsetHeight;

      panel.style.left = Math.max(8, Math.min(maxX - 8, x)) + 'px';
      panel.style.top = Math.max(8, Math.min(maxY - 8, y)) + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    });

    titlebar.addEventListener('pointerup', () => {
      if (dragState) {
        dragState = null;
        savePosition();
      }
    });

    // 面板内的键盘事件不外泄到页面
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
      e.stopPropagation();
    }, false);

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
  }

  // ============ 输入框焦点保护 ============
  function protectInput() {
    // 让页面级键盘 / IME 处理器看不到面板输入框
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
      // 浮窗还开着却丢了焦点 → 页面在抢焦点，立即抢回来
      if (!panel.classList.contains('hidden')) {
        const relatedTarget = e.relatedTarget;
        if (!relatedTarget || !shadow.contains(relatedTarget)) {
          setTimeout(() => inputEl.focus(), 0);
        }
      }
    });

    inputEl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.target.focus();
      setTimeout(() => e.target.focus(), 10);
      setTimeout(() => e.target.focus(), 50);
    });

    inputEl.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.target.focus();
      setTimeout(() => e.target.focus(), 0);
    });

    // 自适应高度
    inputEl.addEventListener('input', () => {
      autoGrow();
      updateSendEnabled();
    });
  }

  function autoGrow() {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 132) + 'px';
  }

  function handleInputKeydown(e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendMessage();
      return;
    }

    // 页面可能在 keydown 阶段抢焦点或阻止默认输入，直接更新插件输入框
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

  function replaceInputSelection(text) {
    if (!inputEl) return;
    const start = inputEl.selectionStart ?? inputEl.value.length;
    const end = inputEl.selectionEnd ?? start;
    inputEl.setRangeText(text, start, end, 'end');
    autoGrow();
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
    autoGrow();
  }

  // ============ 显隐 ============
  function show({ focusInput = false } = {}) {
    panel.classList.remove('hidden');
    bubble.classList.add('hidden');
    isMinimized = false;

    // 每次召唤都以当前视口右下角为准，避免恢复旧坐标后跑出浏览器窗口。
    panel.style.left = 'auto';
    panel.style.top = 'auto';
    panel.style.right = '24px';
    panel.style.bottom = '24px';

    updateModeUI();

    WP.onPanelActivated && WP.onPanelActivated();

    if (focusInput) {
      setTimeout(() => inputEl.focus(), 50);
    }
  }

  function hide() {
    panel.classList.add('hidden');
    bubble.classList.add('hidden');
  }

  function minimize() {
    panel.classList.add('hidden');
    bubble.classList.remove('hidden');
    isMinimized = true;
  }

  function restore() {
    show({ focusInput: true });
  }

  function close() {
    hide();
    if (WP.onPanelClosed) {
      WP.onPanelClosed();
    }
  }

  function toggle() {
    if (panel.classList.contains('hidden') && bubble.classList.contains('hidden')) {
      show();
    } else if (!panel.classList.contains('hidden')) {
      close();
    } else {
      restore();
    }
  }

  // ============ 模式 ============
  function setMode(mode) {
    currentMode = mode;
    updateModeUI();
    updateContextInfo();
    updateChips();
    onboardEl.hidden = currentMode === 'local' || setupState.ready || hasMessages();
    emptyEl.hidden = currentMode === 'local' || !setupState.ready || hasMessages();

    if (WP.onSelectionModeSelected) {
      WP.onSelectionModeSelected(mode === 'selection');
    }

    // 进入截图模式即开始框选（与旧版一致）；按 Esc 取消后可点上下文卡片里的按钮重试
    if (mode === 'screenshot') {
      requestRegionSelection();
    }
  }

  function updateModeUI() {
    const buttons = panel.querySelectorAll('.wp-mode-btn');
    buttons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === currentMode);
    });
  }

  // 更新上下文卡片
  function updateContextInfo() {
    if (!contextEl) return;

    const meta = MODE_META[currentMode];

    contextBodyEl.innerHTML = '';
    contextIconEl.innerHTML = '';
    contextIconEl.appendChild(icon(meta.icon));
    contextTitleEl.textContent = '';
    contextMetaEl.textContent = '';

    if (currentMode === 'chat') {
      contextEl.hidden = true;
      contextInfo = '';
      return;
    }

    contextEl.hidden = false;

    if (currentMode === 'selection') {
      const sel = WP.extractor.getSelectionContext();
      contextTitleEl.textContent = '已选中的文字';

      if (sel.text) {
        const tokens = WP.extractor.estimateTokens(sel.text);
        contextMetaEl.textContent = `${sel.text.length} 字 · 约 ${tokens} tokens`;
        contextBodyEl.appendChild(el('div', {
          class: 'wp-context-preview',
          text: sel.text.slice(0, 300)
        }));
        contextInfo = `选中内容：\n${sel.text}`;
      } else {
        contextMetaEl.textContent = '未选中';
        contextBodyEl.appendChild(el('div', {
          class: 'wp-context-preview',
          text: '请先在页面上拖选一段文字，再回到这里发送。'
        }));
        contextInfo = '';
      }
      return;
    }

    if (currentMode === 'fullpage') {
      const ctx = WP.extractor.getFullPageContext(setupState.contextMaxChars || 8000);
      contextTitleEl.textContent = WP.extractor.getPageTitle() || '当前页面';
      contextMetaEl.textContent = `约 ${ctx.tokens} tokens${ctx.truncated ? '（已截断）' : ''}`;
      contextBodyEl.appendChild(el('div', {
        class: 'wp-context-preview',
        text: ctx.text.replace(/【页面标题】\n[\s\S]*?\n\n【正文内容】\n/, '')
      }));
      contextInfo = ctx.text;
      return;
    }

    if (currentMode === 'screenshot') {
      contextTitleEl.textContent = '截图区域';
      contextMetaEl.textContent = '需视觉模型';
      contextBodyEl.appendChild(el('button', {
        class: 'wp-context-action',
        type: 'button',
        text: '开始框选区域',
        onclick: requestRegionSelection
      }));
      contextInfo = '[截图模式]';
      return;
    }

    if (currentMode === 'local') {
      contextTitleEl.textContent = '本地 CLI';
      contextMetaEl.textContent = '不经过网页 API';

      const providerSelect = el('select', {
        class: 'wp-context-action',
        title: '选择本地 CLI'
      });
      providerSelect.appendChild(el('option', { value: 'claude', text: 'Claude Code' }));
      providerSelect.appendChild(el('option', { value: 'dsh', text: 'dsh' }));
      providerSelect.value = localProvider;
      providerSelect.addEventListener('change', () => {
        localProvider = providerSelect.value;
        updateChips();
      });
      contextBodyEl.appendChild(providerSelect);
      contextBodyEl.appendChild(el('div', {
        class: 'wp-context-preview',
        text: '需要先在本机启动 node tools/local-bridge.js'
      }));
      contextInfo = '[本地 CLI]';
    }
  }

  // 输入区上方的上下文 chip
  function updateChips() {
    if (!chipsEl) return;
    chipsEl.innerHTML = '';

    if (currentMode === 'chat') return;

    const meta = MODE_META[currentMode];
    const chip = el('span', { class: 'wp-chip' });
    chip.appendChild(icon(meta.icon));

    let text = meta.chip;
    if (currentMode === 'selection') {
      const sel = WP.extractor.getSelectionContext();
      text = sel.text ? `选区 ${sel.text.length} 字` : '选区（未选中）';
    } else if (currentMode === 'fullpage') {
      const ctx = WP.extractor.getFullPageContext(setupState.contextMaxChars || 8000);
      text = `页面全文 · 约 ${ctx.tokens} tokens`;
    } else if (currentMode === 'local') {
      text = localProvider === 'dsh' ? '本地 dsh' : '本地 Claude Code';
    }

    chip.appendChild(el('span', { text }));
    chipsEl.appendChild(chip);
  }

  // ============ 发送 ============
  function onSendClick() {
    if (sendBtn.classList.contains('is-stop')) {
      stopGeneration();
    } else {
      sendMessage();
    }
  }

  function sendMessage() {
    const text = inputEl.value.trim();
    if (!text) return;

    if (!setupState.ready && currentMode !== 'local') {
      showBanner('还没有配置 API Key，先到设置页完成配置才能发送。');
      return;
    }

    // 注意：不要在这里调用 updateContextInfo()
    // 页面选择可能已经消失（用户点击输入框后），contextInfo 在切换模式时已设置好

    addUserMessage(text);

    inputEl.value = '';
    autoGrow();

    setBusy(true, '正在思考…');

    if (WP.onSendMessage) {
      WP.onSendMessage({
        text,
        mode: currentMode,
        contextInfo,
        localProvider
      });
    } else {
      console.error('[WP] onSendMessage callback not set!');
    }
  }

  function stopGeneration() {
    WP.onStopGeneration && WP.onStopGeneration();
  }

  // ============ 消息渲染 ============
  function addUserMessage(content) {
    const msg = el('div', { class: 'wp-msg-user' },
      el('div', { class: 'wp-msg-bubble', text: content })
    );
    threadEl.appendChild(msg);
    afterMessageAdded();
  }

  function addAIMessage() {
    const head = el('div', { class: 'wp-msg-ai-head' });
    head.appendChild(icon('sparkle'));
    head.appendChild(el('span', { text: setupState.model || 'AI' }));

    const body = el('div', { class: 'wp-msg-ai-body' });

    const actions = el('div', { class: 'wp-msg-actions' });
    actions.appendChild(iconBtn('copy', '复制回复', () => copyText(body.textContent)));

    const msg = el('div', { class: 'wp-msg-ai' }, head, body, actions);
    threadEl.appendChild(msg);
    afterMessageAdded();
    return body;
  }

  function afterMessageAdded() {
    emptyEl.hidden = true;
    onboardEl.hidden = true;
    scrollToBottom();
  }

  // 开始流式消息
  function startStreamMessage() {
    const body = addAIMessage();
    const pre = el('pre', { class: 'wp-stream' });
    body.appendChild(pre);
    streamElements = { body, pre };
    streamBuffer = '';
    return streamElements;
  }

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

  function finishStreamMessage() {
    if (!streamElements) return;

    const text = streamBuffer;
    streamBuffer = '';

    const fragment = WP.markdown.render(text);
    streamElements.body.innerHTML = '';
    streamElements.body.appendChild(fragment);

    streamElements = null;
    setBusy(false, '');
    scrollToBottom();
  }

  // 立即终止本地流式渲染，并保留已经收到的内容。
  function stopStreamMessage() {
    if (streamElements) {
      const text = streamBuffer;
      streamBuffer = '';

      const body = streamElements.body;
      body.innerHTML = '';
      if (text) {
        body.appendChild(WP.markdown.render(text));
      }
      streamElements = null;
      scrollToBottom();
    } else {
      streamBuffer = '';
    }

    setBusy(false, '已终止');
  }

  // 兼容旧的 addMessage 接口
  function addMessage(role, content) {
    if (role === 'user') {
      addUserMessage(typeof content === 'string' ? content : content.textContent);
    } else {
      const body = addAIMessage();
      if (typeof content === 'string') {
        body.appendChild(WP.markdown.render(content));
      } else {
        body.appendChild(content);
      }
    }
  }

  // 错误：显示为行内提示条，而不是塞进对话流
  function showError(message) {
    showBanner(message);
    setBusy(false, '');
  }

  function showBanner(message) {
    if (!bannerEl) return;
    bannerTextEl.textContent = message;
    bannerEl.hidden = false;
  }

  // ============ 忙碌状态 ============
  function setBusy(busy, status = '') {
    if (busy) {
      sendBtn.classList.add('is-stop');
      sendBtn.title = '终止输出';
      sendBtn.innerHTML = '';
      sendBtn.appendChild(icon('stop'));
      sendBtn.disabled = false;
    } else {
      sendBtn.classList.remove('is-stop');
      sendBtn.title = '发送（Enter）';
      sendBtn.innerHTML = '';
      sendBtn.appendChild(icon('send'));
      updateSendEnabled();
    }

    statusEl.innerHTML = '';
    if (status) {
      if (busy) statusEl.appendChild(el('span', { class: 'wp-spinner' }));
      statusEl.appendChild(el('span', { text: status }));
    }
  }

  // ============ 辅助 ============
  function copyText(text) {
    if (!text) return;

    const done = () => showBanner('已复制到剪贴板');
    const fail = () => showBanner('复制失败，请手动选择文本');

    function fallbackCopy() {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        ok ? done() : fail();
      } catch (_) {
        fail();
      }
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  function scrollToBottom() {
    threadEl.scrollTop = threadEl.scrollHeight;
  }

  function setInputText(text) {
    if (!inputEl) return;
    inputEl.value = text || '';
    autoGrow();
    updateSendEnabled();
  }

  function updateSendEnabled() {
    if (!sendBtn || sendBtn.classList.contains('is-stop')) return;
    sendBtn.disabled = (!setupState.ready && currentMode !== 'local') || !inputEl.value.trim();
  }

  function focusInput() {
    if (inputEl) inputEl.focus();
  }

  function openOptions() {
    if (WP.onOpenOptions) {
      WP.onOpenOptions();
    }
  }

  // 触发页面框选（截图模式）
  function requestRegionSelection() {
    if (WP.onScreenshotModeSelected) {
      WP.onScreenshotModeSelected();
    }
  }

  // ============ 主题 ============
  function applyTheme(theme) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    if (hostEl) hostEl.setAttribute('data-theme', resolved);
  }

  // ============ 位置 ============
  function savePosition() {
    const rect = panel.getBoundingClientRect();
    chrome.storage.local.set({
      'wp.position': { left: rect.left, top: rect.top }
    });
  }

  function restorePosition() {
    chrome.storage.local.get('wp.position', (data) => {
      const pos = data['wp.position'];
      if (pos) {
        panel.style.left = pos.left + 'px';
        panel.style.top = pos.top + 'px';
        panel.style.right = 'auto';
        panel.style.bottom = 'auto';
      }
    });
  }

  // ============ 对外 API ============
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
    setInputText,
    setContextInfo: (info) => { contextInfo = info; },
    setBusy,
    focusInput,

    startStreamMessage: () => { streamElements = startStreamMessage(); },
    updateStreamMessage,
    finishStreamMessage,
    stopStreamMessage,
    showError,

    // 触发页框选（截图模式）
    requestRegionSelection,

    // 由 content.js 注入：配置状态、模型名
    setSetupState: (state) => {
      setupState = {
        ready: state.ready !== false,
        model: state.model || '',
        baseUrl: state.baseUrl || '',
        contextMaxChars: state.contextMaxChars || 8000,
        localProvider: state.localProvider || 'claude',
        localBridgeUrl: state.localBridgeUrl || 'http://127.0.0.1:3765'
      };
      localProvider = setupState.localProvider;

      if (modelEl) {
        modelEl.textContent = setupState.model || '本地 CLI';
      }

      // 未配置 → 显示引导；否则按有无消息显示空状态
      onboardEl.hidden = currentMode === 'local' || setupState.ready || hasMessages();
      emptyEl.hidden = currentMode === 'local' || !setupState.ready || hasMessages();

      updateSendEnabled();
    },

    setTheme: applyTheme
  };
})();
