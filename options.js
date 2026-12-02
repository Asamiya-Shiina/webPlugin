// 设置页逻辑
(function() {
  const DEFAULTS = window.WP_DEFAULTS;

  const form = document.getElementById('settingsForm');
  const testBtn = document.getElementById('testBtn');
  const clearKeyBtn = document.getElementById('clearKeyBtn');
  const status = document.getElementById('status');
  const tempValue = document.getElementById('tempValue');
  const tempSlider = document.getElementById('temperature');

  // 加载设置
  function loadSettings() {
    chrome.storage.local.get(DEFAULTS, (settings) => {
      document.getElementById('baseUrl').value = settings.baseUrl;
      document.getElementById('model').value = settings.model;
      document.getElementById('systemPrompt').value = settings.systemPrompt;
      document.getElementById('temperature').value = settings.temperature;
      document.getElementById('maxTokens').value = settings.maxTokens;
      document.getElementById('contextMaxChars').value = settings.contextMaxChars;
      document.getElementById('allowHttpLocalhost').checked = settings.allowHttpLocalhost;
      document.getElementById('theme').value = settings.theme;

      tempValue.textContent = settings.temperature;

      // Key 不回显，只显示是否已设置
      if (settings.apiKey) {
        document.getElementById('apiKey').placeholder = '已设置（留空保持不变）';
      }
    });
  }

  // 保存设置
  function saveSettings(e) {
    e.preventDefault();

    const baseUrl = document.getElementById('baseUrl').value.trim();
    const apiKey = document.getElementById('apiKey').value.trim();
    const model = document.getElementById('model').value.trim();

    // 校验
    if (!baseUrl || !model) {
      showStatus('error', '请填写必填项（API 地址和模型名称）');
      return;
    }

    try {
      new URL(baseUrl);
    } catch (_) {
      showStatus('error', 'API 地址格式不正确');
      return;
    }

    const settings = {
      baseUrl,
      model,
      systemPrompt: document.getElementById('systemPrompt').value.trim(),
      temperature: parseFloat(document.getElementById('temperature').value),
      maxTokens: parseInt(document.getElementById('maxTokens').value) || 0,
      contextMaxChars: parseInt(document.getElementById('contextMaxChars').value) || 8000,
      allowHttpLocalhost: document.getElementById('allowHttpLocalhost').checked,
      theme: document.getElementById('theme').value
    };

    // Key 留空表示不修改
    if (apiKey) {
      settings.apiKey = apiKey;
    }

    chrome.storage.local.set(settings, () => {
      showStatus('success', '✓ 设置已保存');
      document.getElementById('apiKey').value = '';
      if (apiKey) {
        document.getElementById('apiKey').placeholder = '已设置（留空保持不变）';
      }

      // 1 秒后隐藏提示
      setTimeout(() => {
        status.style.display = 'none';
      }, 2000);
    });
  }

  // 测试连接
  async function testConnection() {
    const baseUrl = document.getElementById('baseUrl').value.trim();
    const apiKey = document.getElementById('apiKey').value.trim();
    const model = document.getElementById('model').value.trim();

    if (!baseUrl || !model) {
      showStatus('error', '请先填写 API 地址和模型名称');
      return;
    }

    testBtn.disabled = true;
    testBtn.textContent = '测试中...';
    showStatus('info', '正在连接...');

    try {
      // 使用表单当前值（不是已保存的设置）
      const tempSettings = {
        baseUrl,
        model,
        apiKey: apiKey || undefined, // undefined 表示使用已保存的 key
        allowHttpLocalhost: document.getElementById('allowHttpLocalhost').checked
      };

      const response = await chrome.runtime.sendMessage({
        type: 'wp:test-connection',
        settings: tempSettings
      });

      if (response && response.ok) {
        showStatus('success', '✓ 连接成功');
      } else {
        showStatus('error', '✗ 连接失败：' + (response?.message || '未知错误'));
      }
    } catch (err) {
      showStatus('error', '✗ 测试失败：' + err.message);
    } finally {
      testBtn.disabled = false;
      testBtn.textContent = '测试连接';
    }
  }

  // 清除密钥
  function clearKey() {
    if (!confirm('确定要清除已保存的 API Key 吗？')) {
      return;
    }

    chrome.storage.local.set({ apiKey: '' }, () => {
      showStatus('success', '✓ API Key 已清除');
      document.getElementById('apiKey').placeholder = '留空表示不修改';
    });
  }

  // 显示状态
  function showStatus(type, message) {
    status.className = 'status ' + type;
    status.textContent = message;
    status.style.display = 'block';
  }

  // Temperature 滑块实时显示
  tempSlider.addEventListener('input', (e) => {
    tempValue.textContent = e.target.value;
  });

  // 事件绑定
  form.addEventListener('submit', saveSettings);
  testBtn.addEventListener('click', testConnection);
  clearKeyBtn.addEventListener('click', clearKey);

  // 初始化
  loadSettings();
})();
