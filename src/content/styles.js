// 浮窗 CSS（供 adoptedStyleSheets 使用）
// 设计约定：
//   1. 颜色全部走 CSS 变量，浅/深色各一套令牌，由 JS 解析 theme 设置后写到宿主元素上。
//   2. 结构分层：标题栏 → 上下文来源 → 上下文卡片 → 对话流 → 输入区。
//   3. 角色区分靠排版与对齐，不靠头像圆块。
(function() {
  if (!window.WP) window.WP = {};

  window.WP.styles = {
    css: `
/* ============ 宿主 & 设计令牌 ============ */
:host {
  all: initial;

  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 2147483647;
  pointer-events: none;

  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC',
               'Microsoft YaHei', 'Hiragino Sans GB', sans-serif;
  font-size: 14px;
  line-height: 1.6;
  letter-spacing: 0.01em;
  -webkit-font-smoothing: antialiased;

  color-scheme: light;
  color: var(--wp-text);
  user-select: auto;
  -webkit-user-select: auto;

  /* 浅色令牌 */
  --wp-accent: #4c6ef5;
  --wp-accent-hover: #3b5bdb;
  --wp-accent-ink: #ffffff;
  --wp-accent-soft: #eef2ff;
  --wp-accent-line: #c9d4fd;

  --wp-surface: #ffffff;
  --wp-surface-2: #f7f8fa;
  --wp-surface-3: #eceef2;
  --wp-surface-hover: #f2f4f7;

  --wp-border: #e4e7ec;
  --wp-border-strong: #d0d5dd;

  --wp-text: #101828;
  --wp-text-2: #475467;
  --wp-text-3: #98a2b3;

  --wp-danger: #d92d20;
  --wp-danger-soft: #fff4f3;
  --wp-danger-line: #fecdca;

  --wp-code-bg: #111827;
  --wp-code-fg: #e5e7eb;

  --wp-shadow: 0 1px 2px rgba(16, 24, 40, 0.06),
               0 18px 44px -14px rgba(16, 24, 40, 0.28);
  --wp-radius: 16px;
}

/* 深色令牌 */
:host([data-theme='dark']) {
  color-scheme: dark;

  --wp-accent: #8aa0fb;
  --wp-accent-hover: #a3b4fc;
  --wp-accent-ink: #0d1220;
  --wp-accent-soft: rgba(138, 160, 251, 0.14);
  --wp-accent-line: rgba(138, 160, 251, 0.32);

  --wp-surface: #15171c;
  --wp-surface-2: #1b1e24;
  --wp-surface-3: #23272e;
  --wp-surface-hover: #212530;

  --wp-border: #2a2e37;
  --wp-border-strong: #3b414c;

  --wp-text: #e7e9ee;
  --wp-text-2: #a3abb8;
  --wp-text-3: #6d7683;

  --wp-danger: #ff8f85;
  --wp-danger-soft: rgba(255, 143, 133, 0.12);
  --wp-danger-line: rgba(255, 143, 133, 0.28);

  --wp-code-bg: #0a0c10;
  --wp-code-fg: #dfe3ea;

  --wp-shadow: 0 1px 2px rgba(0, 0, 0, 0.45),
               0 20px 48px -16px rgba(0, 0, 0, 0.75);
}

/* ============ 面板外壳 ============ */
.wp-panel {
  position: fixed;
  right: 24px;
  bottom: 24px;
  width: 440px;
  max-width: calc(100vw - 32px);
  height: 640px;
  max-height: calc(100vh - 32px);

  display: flex;
  flex-direction: column;
  overflow: hidden;

  background: var(--wp-surface);
  border: 1px solid var(--wp-border);
  border-radius: var(--wp-radius);
  box-shadow: var(--wp-shadow);

  pointer-events: auto;
  user-select: auto;
  -webkit-user-select: auto;
}

.wp-panel.hidden,
.wp-bubble.hidden {
  display: none;
}

/* ============ 标题栏 ============ */
.wp-titlebar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 46px;
  padding: 0 8px 0 14px;
  background: var(--wp-surface);
  border-bottom: 1px solid var(--wp-border);
  cursor: move;
  user-select: none;
  -webkit-user-select: none;
}

.wp-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.wp-brand-mark {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  background: linear-gradient(140deg, var(--wp-accent), #8b5cf6);
  color: #fff;
  box-shadow: 0 2px 6px rgba(76, 110, 245, 0.28);
}

.wp-brand-mark svg {
  width: 14px;
  height: 14px;
}

.wp-brand-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--wp-text);
  white-space: nowrap;
}

.wp-model-chip {
  flex: 1;
  min-width: 0;
  display: flex;
  justify-content: flex-start;
}

.wp-model {
  max-width: 100%;
  padding: 3px 9px;
  border: 1px solid var(--wp-border);
  border-radius: 999px;
  background: var(--wp-surface-2);
  color: var(--wp-text-3);
  font-size: 11.5px;
  line-height: 1.5;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.wp-model:hover {
  color: var(--wp-text-2);
  border-color: var(--wp-border-strong);
}

.wp-titlebar-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.wp-icon-btn {
  width: 28px;
  height: 28px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--wp-text-3);
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}

.wp-icon-btn:hover {
  background: var(--wp-surface-hover);
  color: var(--wp-text);
}

.wp-icon-btn svg {
  width: 16px;
  height: 16px;
}

/* ============ 上下文来源分段控件 ============ */
.wp-modebar {
  flex-shrink: 0;
  display: flex;
  gap: 2px;
  margin: 10px 12px 0;
  padding: 3px;
  background: var(--wp-surface-2);
  border: 1px solid var(--wp-border);
  border-radius: 12px;
}

.wp-mode-btn {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 7px 4px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--wp-text-3);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, box-shadow 0.15s;
}

.wp-mode-btn svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
}

.wp-mode-btn:hover {
  color: var(--wp-text-2);
}

.wp-mode-btn.active {
  background: var(--wp-surface);
  color: var(--wp-accent);
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.08);
}

:host([data-theme='dark']) .wp-mode-btn.active {
  background: var(--wp-surface-3);
  box-shadow: none;
}

/* ============ 上下文卡片 ============ */
.wp-context {
  flex-shrink: 0;
  margin: 10px 12px 0;
  border: 1px solid var(--wp-accent-line);
  border-radius: 12px;
  background: var(--wp-accent-soft);
  overflow: hidden;
}

.wp-context[hidden] {
  display: none;
}

.wp-context-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
}

.wp-context-icon {
  flex-shrink: 0;
  display: flex;
  color: var(--wp-accent);
}

.wp-context-icon svg {
  width: 15px;
  height: 15px;
}

.wp-context-title {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--wp-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.wp-context-meta {
  flex-shrink: 0;
  font-size: 11.5px;
  color: var(--wp-text-3);
  font-variant-numeric: tabular-nums;
}

.wp-context-body {
  padding: 0 12px 10px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--wp-text-2);
}

.wp-context-body[hidden] {
  display: none;
}

.wp-context-preview {
  max-height: 64px;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  -webkit-box-orient: vertical;
  color: var(--wp-text-3);
  word-break: break-word;
}

.wp-context-action {
  margin-top: 8px;
  padding: 6px 12px;
  border: 1px solid var(--wp-accent-line);
  border-radius: 8px;
  background: var(--wp-surface);
  color: var(--wp-accent);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.15s;
}

.wp-context-action:hover {
  background: var(--wp-surface-hover);
}

/* ============ 对话流 ============ */
.wp-thread {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 12px 8px;
  display: flex;
  flex-direction: column;
  gap: 18px;
  scroll-behavior: smooth;
}

.wp-thread::-webkit-scrollbar {
  width: 8px;
}

.wp-thread::-webkit-scrollbar-track {
  background: transparent;
}

.wp-thread::-webkit-scrollbar-thumb {
  background: var(--wp-border-strong);
  border-radius: 4px;
  border: 2px solid transparent;
  background-clip: content-box;
}

.wp-thread::-webkit-scrollbar-thumb:hover {
  background: var(--wp-text-3);
  background-clip: content-box;
}

/* --- 用户消息 --- */
.wp-msg-user {
  display: flex;
  justify-content: flex-end;
}

.wp-msg-user .wp-msg-bubble {
  max-width: 86%;
  padding: 9px 13px;
  border-radius: 14px 14px 4px 14px;
  background: var(--wp-surface-hover);
  color: var(--wp-text);
  font-size: 13.5px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
}

/* --- AI 消息 --- */
.wp-msg-ai {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.wp-msg-ai-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--wp-text-3);
}

.wp-msg-ai-head svg {
  width: 13px;
  height: 13px;
  color: var(--wp-accent);
}

.wp-msg-ai-body {
  font-size: 13.5px;
  line-height: 1.72;
  color: var(--wp-text);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.wp-msg-actions {
  display: flex;
  gap: 2px;
  opacity: 0;
  transition: opacity 0.15s;
}

.wp-msg-ai:hover .wp-msg-actions,
.wp-msg-ai:focus-within .wp-msg-actions {
  opacity: 1;
}

.wp-msg-actions .wp-icon-btn {
  width: 24px;
  height: 24px;
}

.wp-msg-actions .wp-icon-btn svg {
  width: 14px;
  height: 14px;
}

/* --- 错误消息 --- */
.wp-msg-error {
  align-self: flex-start;
  max-width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 9px 12px;
  border: 1px solid var(--wp-danger-line);
  border-radius: 12px;
  background: var(--wp-danger-soft);
  color: var(--wp-danger);
  font-size: 12.5px;
  line-height: 1.6;
}

.wp-msg-error svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  margin-top: 2px;
}

/* ============ Markdown 渲染 ============ */
.wp-msg-ai-body > *:first-child { margin-top: 0; }
.wp-msg-ai-body > *:last-child { margin-bottom: 0; }

.wp-msg-ai-body h1,
.wp-msg-ai-body h2,
.wp-msg-ai-body h3,
.wp-msg-ai-body h4 {
  margin: 16px 0 6px;
  font-weight: 650;
  line-height: 1.4;
}

.wp-msg-ai-body h1 { font-size: 1.32em; }
.wp-msg-ai-body h2 { font-size: 1.18em; }
.wp-msg-ai-body h3 { font-size: 1.08em; }
.wp-msg-ai-body h4 { font-size: 1em; color: var(--wp-text-2); }

.wp-msg-ai-body p {
  margin: 8px 0;
}

.wp-msg-ai-body strong {
  font-weight: 650;
}

.wp-msg-ai-body a {
  color: var(--wp-accent);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.wp-msg-ai-body ul,
.wp-msg-ai-body ol {
  margin: 8px 0;
  padding-left: 22px;
}

.wp-msg-ai-body li {
  margin: 3px 0;
}

.wp-msg-ai-body blockquote {
  margin: 10px 0;
  padding: 2px 0 2px 12px;
  border-left: 2px solid var(--wp-accent-line);
  color: var(--wp-text-2);
}

.wp-msg-ai-body hr {
  margin: 14px 0;
  border: none;
  border-top: 1px solid var(--wp-border);
}

.wp-msg-ai-body pre {
  margin: 10px 0;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--wp-code-bg);
  color: var(--wp-code-fg);
  overflow-x: auto;
  font-size: 12.5px;
  line-height: 1.6;
}

.wp-msg-ai-body code {
  font-family: 'Cascadia Mono', 'Consolas', 'Monaco', monospace;
  font-size: 0.92em;
}

.wp-msg-ai-body pre code {
  font-size: inherit;
}

.wp-msg-ai-body :not(pre) > code {
  padding: 1.5px 5px;
  border-radius: 5px;
  background: var(--wp-surface-3);
  color: var(--wp-text);
}

.wp-msg-ai-body del {
  color: var(--wp-text-3);
}

/* 流式输出 */
.wp-stream {
  white-space: pre-wrap;
  word-break: break-word;
}

.wp-stream::after {
  content: '';
  display: inline-block;
  width: 2px;
  height: 1em;
  margin-left: 2px;
  vertical-align: -0.15em;
  background: var(--wp-accent);
  animation: wp-blink 1.05s steps(1) infinite;
}

@keyframes wp-blink {
  0%, 50% { opacity: 1; }
  50.01%, 100% { opacity: 0; }
}

/* ============ 空状态 / 首次引导 ============ */
.wp-empty {
  margin: auto;
  padding: 8px 4px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.wp-empty[hidden],
.wp-onboard[hidden] {
  display: none;
}

.wp-empty-mark {
  width: 44px;
  height: 44px;
  margin-bottom: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 14px;
  background: var(--wp-accent-soft);
  color: var(--wp-accent);
}

.wp-empty-mark svg {
  width: 22px;
  height: 22px;
}

.wp-empty-title {
  font-size: 15px;
  font-weight: 650;
  color: var(--wp-text);
}

.wp-empty-sub {
  margin-top: 4px;
  font-size: 12.5px;
  color: var(--wp-text-3);
}

.wp-quick-list {
  width: 100%;
  margin-top: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.wp-quick {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--wp-border);
  border-radius: 11px;
  background: var(--wp-surface);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}

.wp-quick:hover {
  border-color: var(--wp-accent-line);
  background: var(--wp-surface-2);
}

.wp-quick-icon {
  width: 30px;
  height: 30px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 9px;
  background: var(--wp-accent-soft);
  color: var(--wp-accent);
}

.wp-quick-icon svg {
  width: 16px;
  height: 16px;
}

.wp-quick-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.wp-quick-text b {
  font-size: 13px;
  font-weight: 600;
  color: var(--wp-text);
}

.wp-quick-text i {
  font-style: normal;
  font-size: 11.5px;
  color: var(--wp-text-3);
}

.wp-quick-arrow {
  flex-shrink: 0;
  color: var(--wp-text-3);
  opacity: 0;
  transition: opacity 0.15s, transform 0.15s;
}

.wp-quick-arrow svg {
  width: 15px;
  height: 15px;
}

.wp-quick:hover .wp-quick-arrow {
  opacity: 1;
  transform: translateX(2px);
}

.wp-empty-hint {
  margin-top: 16px;
  font-size: 11.5px;
  color: var(--wp-text-3);
}

.wp-empty-hint kbd {
  padding: 1px 5px;
  border: 1px solid var(--wp-border);
  border-bottom-width: 2px;
  border-radius: 5px;
  background: var(--wp-surface-2);
  font-family: inherit;
  font-size: 11px;
}

/* --- 首次使用引导 --- */
.wp-onboard {
  margin: auto;
  padding: 18px 16px;
  border: 1px solid var(--wp-accent-line);
  border-radius: 14px;
  background: var(--wp-accent-soft);
}

.wp-onboard-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--wp-accent);
  color: var(--wp-accent-ink);
  font-size: 11px;
  font-weight: 600;
}

.wp-onboard-title {
  margin-top: 9px;
  font-size: 15px;
  font-weight: 650;
  color: var(--wp-text);
}

.wp-onboard-sub {
  margin-top: 3px;
  font-size: 12.5px;
  color: var(--wp-text-2);
}

.wp-steps {
  margin: 14px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.wp-steps li {
  display: flex;
  align-items: flex-start;
  gap: 9px;
}

.wp-step-n {
  width: 19px;
  height: 19px;
  flex-shrink: 0;
  margin-top: 1px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--wp-surface);
  border: 1px solid var(--wp-accent-line);
  color: var(--wp-accent);
  font-size: 11px;
  font-weight: 700;
}

.wp-steps b {
  display: block;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--wp-text);
}

.wp-steps i {
  display: block;
  font-style: normal;
  font-size: 11.5px;
  color: var(--wp-text-2);
}

.wp-onboard-cta {
  width: 100%;
  margin-top: 15px;
  padding: 9px 16px;
  border: none;
  border-radius: 9px;
  background: var(--wp-accent);
  color: var(--wp-accent-ink);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s;
}

.wp-onboard-cta:hover {
  background: var(--wp-accent-hover);
}

/* ============ 状态条 / 错误条 ============ */
.wp-banner {
  flex-shrink: 0;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 12px;
  padding: 9px 11px;
  border: 1px solid var(--wp-danger-line);
  border-radius: 10px;
  background: var(--wp-danger-soft);
  color: var(--wp-danger);
  font-size: 12.5px;
  line-height: 1.55;
}

.wp-banner[hidden] {
  display: none;
}

.wp-banner svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  margin-top: 1px;
}

.wp-banner-close {
  margin-left: auto;
  flex-shrink: 0;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  opacity: 0.6;
  cursor: pointer;
  font-size: 15px;
  line-height: 1;
}

.wp-banner-close:hover {
  opacity: 1;
}

/* ============ 输入区 ============ */
.wp-composer {
  flex-shrink: 0;
  padding: 8px 12px 12px;
  border-top: 1px solid var(--wp-border);
  background: var(--wp-surface);
}

.wp-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.wp-chips:empty {
  display: none;
}

.wp-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 3px 9px;
  border: 1px solid var(--wp-accent-line);
  border-radius: 999px;
  background: var(--wp-accent-soft);
  color: var(--wp-accent);
  font-size: 11.5px;
  font-weight: 500;
}

.wp-chip svg {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
}

.wp-chip span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wp-status {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 18px;
  padding: 0 2px 6px;
  font-size: 11.5px;
  color: var(--wp-text-3);
}

.wp-status:empty {
  display: none;
}

.wp-spinner {
  width: 11px;
  height: 11px;
  flex-shrink: 0;
  border: 1.6px solid var(--wp-border-strong);
  border-top-color: var(--wp-accent);
  border-radius: 50%;
  animation: wp-spin 0.7s linear infinite;
}

@keyframes wp-spin {
  to { transform: rotate(360deg); }
}

.wp-input-shell {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 8px 8px 8px 12px;
  border: 1px solid var(--wp-border-strong);
  border-radius: 13px;
  background: var(--wp-surface);
  transition: border-color 0.15s, box-shadow 0.15s;
}

.wp-input-shell:focus-within {
  border-color: var(--wp-accent);
  box-shadow: 0 0 0 3px var(--wp-accent-soft);
}

.wp-input {
  flex: 1;
  min-width: 0;
  min-height: 22px;
  max-height: 132px;
  padding: 0;
  border: none;
  outline: none;
  resize: none;
  background: transparent;
  color: var(--wp-text);
  font-family: inherit;
  font-size: 13.5px;
  line-height: 1.6;
  pointer-events: auto;
  user-select: text;
  -webkit-user-select: text;
  cursor: text;
}

.wp-input::placeholder {
  color: var(--wp-text-3);
}

.wp-send {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 9px;
  background: var(--wp-accent);
  color: var(--wp-accent-ink);
  cursor: pointer;
  transition: background 0.15s, opacity 0.15s;
}

.wp-send:hover:not(:disabled) {
  background: var(--wp-accent-hover);
}

.wp-send:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.wp-send svg {
  width: 17px;
  height: 17px;
}

.wp-send.is-stop {
  background: var(--wp-surface-3);
  color: var(--wp-text-2);
}

.wp-send.is-stop:hover {
  background: var(--wp-border-strong);
}

.wp-composer-hint {
  margin-top: 7px;
  font-size: 11px;
  color: var(--wp-text-3);
  text-align: right;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.wp-composer-hint kbd {
  padding: 0 4px;
  border: 1px solid var(--wp-border);
  border-radius: 4px;
  font-family: inherit;
}

/* ============ 最小化气泡 ============ */
.wp-bubble {
  position: fixed;
  right: 24px;
  bottom: 24px;
  width: 50px;
  height: 50px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--wp-accent-line);
  border-radius: 50%;
  background: linear-gradient(140deg, var(--wp-accent), #8b5cf6);
  color: #fff;
  cursor: pointer;
  box-shadow: 0 6px 20px -4px rgba(76, 110, 245, 0.5);
  transition: transform 0.18s;
  pointer-events: auto;
}

.wp-bubble:hover {
  transform: scale(1.08);
}

.wp-bubble svg {
  width: 22px;
  height: 22px;
}

/* 打印时隐藏 */
@media print {
  .wp-panel, .wp-bubble {
    display: none !important;
  }
}
`
  };
})();
