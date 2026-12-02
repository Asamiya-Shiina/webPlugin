// 浮窗 CSS（供 adoptedStyleSheets 使用）
(function() {
  if (!window.WP) window.WP = {};

  window.WP.styles = {
    css: `
/* Host 样式：阻断页面继承、固定定位、不挡点击 */
:host {
  all: initial;
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 2147483647;
  pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', sans-serif;
  font-size: 14px;
  line-height: 1.6;
  color: #333;
  color-scheme: light dark;
  /* 关键：允许文本选择和输入 */
  user-select: auto;
  -webkit-user-select: auto;
}

/* 面板和气泡可点击和输入 */
.wp-panel, .wp-bubble {
  pointer-events: auto;
  user-select: auto;
  -webkit-user-select: auto;
}

/* 主面板 */
.wp-panel {
  position: fixed;
  right: 24px;
  bottom: 24px;
  width: 420px;
  max-width: calc(100vw - 48px);
  height: 600px;
  max-height: calc(100vh - 48px);
  background: white;
  border-radius: 12px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.15);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.wp-panel.hidden {
  display: none;
}

/* Header */
.wp-header {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
  padding: 12px 16px;
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: move;
  user-select: none;
  flex-shrink: 0;
}

.wp-title {
  flex: 1;
  font-weight: 600;
  font-size: 15px;
}

.wp-header-btn {
  width: 28px;
  height: 28px;
  border: none;
  background: rgba(255, 255, 255, 0.2);
  border-radius: 6px;
  color: white;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.2s;
  padding: 0;
  font-size: 16px;
}

.wp-header-btn:hover {
  background: rgba(255, 255, 255, 0.3);
}

/* Body */
.wp-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #f9fafb;
}

/* 消息列表 */
.wp-messages {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.wp-message {
  display: flex;
  gap: 10px;
  animation: slideIn 0.2s ease-out;
}

@keyframes slideIn {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.wp-message.user {
  flex-direction: row-reverse;
}

.wp-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  background: #e5e7eb;
}

.wp-message.assistant .wp-avatar {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
}

.wp-message.user .wp-avatar {
  background: #10b981;
  color: white;
}

.wp-content {
  flex: 1;
  min-width: 0;
}

.wp-bubble-msg {
  padding: 10px 14px;
  border-radius: 12px;
  word-wrap: break-word;
  overflow-wrap: break-word;
}

.wp-message.user .wp-bubble-msg {
  background: #667eea;
  color: white;
  border-bottom-right-radius: 4px;
  margin-left: 32px;
}

.wp-message.assistant .wp-bubble-msg {
  background: white;
  color: #333;
  border: 1px solid #e5e7eb;
  border-bottom-left-radius: 4px;
  margin-right: 32px;
}

/* 流式渲染中的消息 */
.wp-stream {
  font-family: inherit;
  white-space: pre-wrap;
  margin: 0;
  position: relative;
}

.wp-stream::after {
  content: '▊';
  animation: blink 1s infinite;
  margin-left: 2px;
}

@keyframes blink {
  0%, 49% { opacity: 1; }
  50%, 100% { opacity: 0; }
}

/* Markdown 样式 */
.wp-bubble-msg h1, .wp-bubble-msg h2, .wp-bubble-msg h3,
.wp-bubble-msg h4, .wp-bubble-msg h5, .wp-bubble-msg h6 {
  margin: 12px 0 8px;
  font-weight: 600;
}

.wp-bubble-msg h1 { font-size: 1.5em; }
.wp-bubble-msg h2 { font-size: 1.3em; }
.wp-bubble-msg h3 { font-size: 1.1em; }

.wp-bubble-msg p {
  margin: 8px 0;
}

.wp-bubble-msg pre {
  background: #1f2937;
  color: #f3f4f6;
  padding: 12px;
  border-radius: 6px;
  overflow-x: auto;
  margin: 8px 0;
}

.wp-bubble-msg code {
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 0.9em;
}

.wp-bubble-msg pre code {
  background: none;
  padding: 0;
}

.wp-bubble-msg :not(pre) > code {
  background: rgba(0, 0, 0, 0.05);
  padding: 2px 6px;
  border-radius: 3px;
}

.wp-message.user .wp-bubble-msg :not(pre) > code {
  background: rgba(255, 255, 255, 0.2);
}

.wp-bubble-msg ul, .wp-bubble-msg ol {
  margin: 8px 0;
  padding-left: 24px;
}

.wp-bubble-msg li {
  margin: 4px 0;
}

.wp-bubble-msg blockquote {
  border-left: 3px solid #667eea;
  padding-left: 12px;
  margin: 8px 0;
  color: #666;
}

.wp-bubble-msg hr {
  border: none;
  border-top: 1px solid #e5e7eb;
  margin: 12px 0;
}

.wp-bubble-msg a {
  color: #667eea;
  text-decoration: underline;
}

.wp-bubble-msg a:hover {
  color: #5568d3;
}

/* 上下文栏 */
.wp-context-bar {
  padding: 12px 16px;
  background: white;
  border-top: 1px solid #e5e7eb;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.wp-mode-btn {
  padding: 6px 12px;
  border: 1px solid #d1d5db;
  background: white;
  border-radius: 6px;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s;
  display: flex;
  align-items: center;
  gap: 6px;
}

.wp-mode-btn:hover {
  background: #f3f4f6;
  border-color: #9ca3af;
}

.wp-mode-btn.active {
  background: #667eea;
  color: white;
  border-color: #667eea;
}

.wp-context-info {
  font-size: 12px;
  color: #6b7280;
  padding: 6px 0;
  flex-basis: 100%;
}

/* Composer */
.wp-composer {
  padding: 16px;
  background: white;
  border-top: 1px solid #e5e7eb;
  flex-shrink: 0;
}

.wp-input {
  width: 100%;
  min-height: 60px;
  max-height: 150px;
  padding: 10px 12px;
  border: 1px solid #d1d5db;
  border-radius: 8px;
  font-family: inherit;
  font-size: 14px;
  resize: vertical;
  outline: none;
  transition: border-color 0.2s;
  /* 确保可以输入 */
  pointer-events: auto;
  user-select: text;
  -webkit-user-select: text;
  cursor: text;
}

.wp-input:focus {
  border-color: #667eea;
}

.wp-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 10px;
}

.wp-status {
  font-size: 12px;
  color: #6b7280;
}

.wp-actions {
  display: flex;
  gap: 8px;
}

.wp-btn {
  padding: 8px 16px;
  border: none;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.wp-btn-primary {
  background: #667eea;
  color: white;
}

.wp-btn-primary:hover:not(:disabled) {
  background: #5568d3;
}

.wp-btn-secondary {
  background: #e5e7eb;
  color: #374151;
}

.wp-btn-secondary:hover:not(:disabled) {
  background: #d1d5db;
}

.wp-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* 最小化气泡 */
.wp-bubble {
  position: fixed;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  cursor: pointer;
  box-shadow: 0 4px 16px rgba(102, 126, 234, 0.4);
  transition: transform 0.2s;
}

.wp-bubble:hover {
  transform: scale(1.1);
}

.wp-bubble.hidden {
  display: none;
}

/* 打印时隐藏 */
@media print {
  .wp-panel, .wp-bubble {
    display: none !important;
  }
}

/* 滚动条美化 */
.wp-messages::-webkit-scrollbar {
  width: 8px;
}

.wp-messages::-webkit-scrollbar-track {
  background: transparent;
}

.wp-messages::-webkit-scrollbar-thumb {
  background: #d1d5db;
  border-radius: 4px;
}

.wp-messages::-webkit-scrollbar-thumb:hover {
  background: #9ca3af;
}
`
  };
})();
