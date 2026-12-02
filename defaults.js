// 默认设置（content/options/background 共用）
(function() {
  const DEFAULTS = {
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    systemPrompt: '你是一个有帮助的 AI 助手。',
    temperature: 0.7,
    maxTokens: 0, // 0 表示不发送该字段
    contextMaxChars: 8000,
    allowHttpLocalhost: true, // 允许 http://127.0.0.1 / localhost（Ollama/LM Studio）
    localEnabled: false,
    localProvider: 'claude', // claude / dsh
    localBridgeUrl: 'http://127.0.0.1:3765',
    localCwd: '',
    theme: 'auto' // auto / dark / light
  };

  // 挂载到全局
  if (typeof window !== 'undefined') {
    window.WP_DEFAULTS = DEFAULTS;
  }
  if (typeof self !== 'undefined') {
    self.WP_DEFAULTS = DEFAULTS;
  }
})();
