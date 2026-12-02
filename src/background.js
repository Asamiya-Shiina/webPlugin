// Background Service Worker
importScripts('shared/defaults.js');

const DEFAULTS = self.WP_DEFAULTS;
const ports = new Map(); // tabId -> port
const pending = new Map(); // streamId -> { controller, tabId }

// Port 连接管理
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'wp') return;

  const tabId = port.sender?.tab?.id;
  if (tabId == null) return;

  console.log('[WP] Port connected from tab', tabId);
  ports.set(tabId, port);

  port.onMessage.addListener((msg) => onMessage(tabId, port, msg));

  port.onDisconnect.addListener(() => {
    console.log('[WP] Port disconnected from tab', tabId);
    ports.delete(tabId);

    // 取消该 tab 的所有 pending 请求
    for (const [id, rec] of pending) {
      if (rec.tabId === tabId) {
        rec.controller.abort();
        if (rec.local) cancelLocalRun(rec.bridgeUrl, id);
        pending.delete(id);
      }
    }
  });
});

// 消息路由
async function onMessage(tabId, port, msg) {
  console.log('[WP] Message from tab', tabId, msg.type);

  try {
    switch (msg.type) {
      case 'wp:chat':
        if ((await getSettings()).localEnabled) {
          await startLocalChat(tabId, msg);
        } else {
          await startChat(tabId, port, msg);
        }
        break;
      case 'wp:local':
        await startLocalChat(tabId, msg);
        break;
      case 'wp:local-ocr':
        await startLocalChat(tabId, msg, 'ocr');
        break;
      case 'wp:ocr':
        if ((await getSettings()).localEnabled) {
          await startLocalChat(tabId, msg, 'ocr');
        } else {
          await startChat(tabId, port, msg, 'ocr');
        }
        break;
      case 'wp:cancel':
        cancelChat(msg.id);
        break;
      case 'wp:screenshot':
        await captureScreenshot(tabId, port, msg);
        break;
      case 'wp:open-options':
        // 浮窗里的「打开设置页」按钮
        chrome.runtime.openOptionsPage();
        break;
      case 'wp:hidden':
        // 截图流程的确认消息，不需要处理
        break;
      default:
        console.warn('[WP] Unknown message type:', msg.type);
    }
  } catch (err) {
    console.error('[WP] Error handling message:', err);
    sendToTab(tabId, {
      type: (msg.type === 'wp:ocr' || msg.type === 'wp:local-ocr') ? 'wp:ocr-error' : 'wp:error',
      id: msg.id,
      message: '处理消息时出错：' + err.message
    });
  }
}

// 读取设置
async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(DEFAULTS, resolve);
  });
}

// 构建 API endpoint
function buildEndpoint(settings) {
  let base = settings.baseUrl.trim();
  if (base.endsWith('/')) base = base.slice(0, -1);
  return base + '/chat/completions';
}

// 校验 URL（强制 HTTPS，仅 allowHttpLocalhost 时放行本地）
function validateUrl(urlStr, allowLocal) {
  try {
    const url = new URL(urlStr);
    if (url.protocol === 'https:') return true;
    if (url.protocol === 'http:' && allowLocal) {
      const host = url.hostname.toLowerCase();
      return host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
    }
    return false;
  } catch {
    return false;
  }
}

// 本地 HTTP 服务通常不需要 API Key；远程服务必须配置 Key。
function isLocalHttpUrl(urlStr) {
  try {
    const url = new URL(urlStr);
    if (url.protocol !== 'http:') return false;
    const host = url.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  } catch {
    return false;
  }
}

// 友好的错误提示
function friendlyHttpError(status, body) {
  const messages = {
    400: '请求参数错误（400）',
    401: '认证失败，请检查 API Key（401）',
    403: '无权访问（403）',
    404: '模型或接口不存在，请检查配置（404）',
    429: '请求过于频繁，请稍后再试（429）',
    500: '服务器内部错误（500）',
    502: '网关错误（502）',
    503: '服务暂时不可用（503）'
  };

  let msg = messages[status] || `HTTP ${status} 错误`;

  // 尝试解析错误详情（不暴露 key）
  try {
    const json = JSON.parse(body);
    if (json.error?.message) {
      msg += '：' + json.error.message.replace(/sk-[a-zA-Z0-9]+/g, 'sk-***');
    }
  } catch {}

  return msg;
}

function friendlyNetworkError(err) {
  if (err.name === 'TypeError' && err.message.includes('fetch')) {
    return '网络连接失败，请检查 API 地址和网络';
  }
  if (err.message.includes('timeout')) {
    return '请求超时，请稍后重试';
  }
  return '网络错误：' + err.message;
}

// SSE 流式解析
async function readSSE(response, onChunk) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // 按 \n\n 分割事件
      let boundaryIndex;
      while ((boundaryIndex = buffer.indexOf('\n\n')) >= 0) {
        const rawEvent = buffer.slice(0, boundaryIndex);
        buffer = buffer.slice(boundaryIndex + 2);

        // 解析事件（提取 data: 行）
        const lines = rawEvent.replace(/\r/g, '').split('\n');
        const dataLines = lines
          .filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart());

        if (dataLines.length === 0) continue;

        const data = dataLines.join('\n');

        // OpenAI 的流结束标记
        if (data === '[DONE]') {
          return;
        }

        // 解析 JSON
        try {
          const json = JSON.parse(data);
          const delta = json.choices?.[0]?.delta?.content || '';
          if (delta) {
            onChunk(delta);
          }

          // 检查是否有错误
          if (json.error) {
            throw new Error(json.error.message || 'API 返回错误');
          }
        } catch (parseErr) {
          // 忽略无法解析的事件
          console.warn('[WP] SSE parse error:', parseErr, 'data:', data);
        }
      }
    }

    // 处理残余 buffer
    const tail = decoder.decode();
    if (tail) buffer += tail;

    if (buffer.trim()) {
      // 尝试解析残余
      const lines = buffer.replace(/\r/g, '').split('\n');
      const dataLines = lines
        .filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).trimStart());

      if (dataLines.length > 0) {
        const data = dataLines.join('\n');
        if (data && data !== '[DONE]') {
          try {
            const json = JSON.parse(data);
            const delta = json.choices?.[0]?.delta?.content || '';
            if (delta) onChunk(delta);
          } catch {}
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

// 开始对话（SSE 流式）
async function startChat(tabId, port, msg, kind = 'chat') {
  const settings = await getSettings();
  const eventPrefix = kind === 'ocr' ? 'wp:ocr-' : 'wp:';

  // 校验
  const endpoint = buildEndpoint(settings);
  if (!settings.apiKey && !(settings.allowHttpLocalhost && isLocalHttpUrl(endpoint))) {
    sendToTab(tabId, {
      type: eventPrefix + 'error',
      id: msg.id,
      message: '未设置 API Key，请先在设置页配置'
    });
    return;
  }

  if (!validateUrl(endpoint, settings.allowHttpLocalhost)) {
    sendToTab(tabId, {
      type: eventPrefix + 'error',
      id: msg.id,
      message: 'API 地址必须使用 HTTPS（本地地址需启用"允许本地 HTTP"）'
    });
    return;
  }

  // 准备请求
  const controller = new AbortController();
  pending.set(msg.id, { controller, tabId });

  const timeout = setTimeout(() => controller.abort(), 300000); // 5 分钟超时

  try {
    const body = {
      model: settings.model,
      messages: msg.messages,
      stream: true,
      temperature: settings.temperature
    };

    if (settings.systemPrompt) {
      body.messages = [
        { role: 'system', content: settings.systemPrompt },
        ...msg.messages
      ];
    }

    if (settings.maxTokens > 0) {
      body.max_tokens = settings.maxTokens;
    }

    const headers = { 'Content-Type': 'application/json' };
    if (settings.apiKey) {
      headers['Authorization'] = 'Bearer ' + settings.apiKey;
    }

    console.log('[WP] Fetching', endpoint);

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });

    if (!res.ok) {
      const text = await res.text();
      sendToTab(tabId, {
        type: eventPrefix + 'error',
        id: msg.id,
        message: friendlyHttpError(res.status, text)
      });
      return;
    }

    const contentType = res.headers.get('content-type') || '';

    // SSE 流式
    if (contentType.includes('text/event-stream')) {
      await readSSE(res, (text) => {
        sendToTab(tabId, { type: eventPrefix + 'chunk', id: msg.id, text });
      });
    }
    // 非流式 JSON 兼容
    else {
      const json = await res.json();
      const content = json.choices?.[0]?.message?.content || json.choices?.[0]?.delta?.content || '';
      if (content) {
        sendToTab(tabId, { type: eventPrefix + 'chunk', id: msg.id, text: content });
      }
    }

    sendToTab(tabId, { type: eventPrefix + 'done', id: msg.id });

  } catch (err) {
    if (err.name === 'AbortError') {
      sendToTab(tabId, { type: eventPrefix + 'done', id: msg.id, reason: 'aborted' });
    } else {
      console.error('[WP] Chat error:', err);
      sendToTab(tabId, {
        type: eventPrefix + 'error',
        id: msg.id,
        message: friendlyNetworkError(err)
      });
    }
  } finally {
    clearTimeout(timeout);
    pending.delete(msg.id);
  }
}


// 读取本地桥接服务返回的 NDJSON 流。
async function readNDJSON(response, onMessage) {
  if (!response.body) throw new Error('本地桥接服务没有返回数据');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  function consumeLine(line) {
    const value = line.trim();
    if (!value) return;
    try {
      onMessage(JSON.parse(value));
    } catch (err) {
      console.warn('[WP] Local bridge JSON parse error:', err);
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        consumeLine(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
      }
    }
    buffer += decoder.decode();
    consumeLine(buffer);
  } finally {
    reader.releaseLock();
  }
}

function getLocalBridgeBase(settings) {
  const raw = (settings.localBridgeUrl || DEFAULTS.localBridgeUrl || '').trim().replace(/\/+$/, '');
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('本地桥接地址格式不正确');
  }

  const host = url.hostname.toLowerCase();
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  if (!isLoopback || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    throw new Error('本地桥接地址必须是 127.0.0.1、localhost 或 [::1]');
  }
  return raw;
}

async function cancelLocalRun(bridgeUrl, id) {
  if (!bridgeUrl || !id) return;
  try {
    await fetch(bridgeUrl + '/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(2000)
    });
  } catch {
    // 后台请求已经取消时，桥接服务可能也随之关闭连接。
  }
}

// 通过本机桥接服务运行 Claude Code / dsh。
async function startLocalChat(tabId, msg, kind = 'chat') {
  const settings = await getSettings();
  const eventPrefix = kind === 'ocr' ? 'wp:ocr-' : 'wp:';
  let bridgeUrl;
  try {
    bridgeUrl = getLocalBridgeBase(settings);
  } catch (err) {
    sendToTab(tabId, { type: eventPrefix + 'error', id: msg.id, message: err.message });
    return;
  }

  const controller = new AbortController();
  pending.set(msg.id, { controller, tabId, local: true, bridgeUrl });
  const timeout = setTimeout(() => controller.abort(), 300000);
  let terminal = null;

  try {
    const response = await fetch(bridgeUrl + '/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: msg.id,
        provider: msg.localProvider || settings.localProvider || 'claude',
        messages: msg.messages || [],
        systemPrompt: settings.systemPrompt || '',
        cwd: settings.localCwd || ''
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error('本地桥接服务错误（' + response.status + '）：' + text.slice(0, 300));
    }

    await readNDJSON(response, (event) => {
      if (event.type === 'chunk' && event.text) {
        sendToTab(tabId, { type: eventPrefix + 'chunk', id: msg.id, text: event.text });
      } else if (event.type === 'error') {
        terminal = 'error';
        sendToTab(tabId, { type: eventPrefix + 'error', id: msg.id, message: event.message || '本地 CLI 执行失败' });
      } else if (event.type === 'done') {
        terminal = 'done';
      }
    });

    if (terminal !== 'error') {
      sendToTab(tabId, { type: eventPrefix + 'done', id: msg.id });
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      sendToTab(tabId, { type: eventPrefix + 'done', id: msg.id, reason: 'aborted' });
    } else {
      console.error('[WP] Local CLI error:', err);
      const message = err.name === 'TypeError' || /fetch failed|network/i.test(err.message || '')
        ? '无法连接本地桥接服务，请先运行 node tools/local-bridge.js'
        : (err.message || '本地 CLI 执行失败');
      sendToTab(tabId, { type: eventPrefix + 'error', id: msg.id, message });
    }
  } finally {
    clearTimeout(timeout);
    pending.delete(msg.id);
  }
}

// 取消对话
function cancelChat(id) {
  const rec = pending.get(id);
  if (rec) {
    rec.controller.abort();
    if (rec.local) cancelLocalRun(rec.bridgeUrl, id);
    pending.delete(id);
  }
}

// 截图
async function captureScreenshot(tabId, port, msg) {
  let hideConfirmed = false;

  try {
    // 1. 请求隐藏浮窗
    sendToTab(tabId, { type: 'wp:hide' });

    // 2. 等待隐藏确认（最多 600ms）
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        console.warn('[WP] Hide timeout, capturing anyway');
        resolve();
      }, 600);

      // 临时监听 wp:hidden
      const originalOnMessage = port.onMessage.hasListeners() ?
        port.onMessage.listeners : null;

      const hideListener = (confirmMsg) => {
        if (confirmMsg.type === 'wp:hidden') {
          hideConfirmed = true;
          clearTimeout(timeout);
          resolve();
        }
      };

      port.onMessage.addListener(hideListener);

      // 清理函数
      setTimeout(() => {
        port.onMessage.removeListener(hideListener);
      }, 700);
    });

    // 3. 获取 tab 信息
    const tab = await new Promise((resolve) => {
      chrome.tabs.get(tabId, resolve);
    });

    if (!tab || !tab.active) {
      throw new Error('请在当前活动标签页中使用截图功能');
    }

    // 4. 截图
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
      format: 'jpeg',
      quality: 85
    });

    // 5. 返回结果
    sendToTab(tabId, {
      type: 'wp:screenshot-result',
      id: msg.id,
      dataUrl
    });

  } catch (err) {
    console.error('[WP] Screenshot error:', err);
    sendToTab(tabId, {
      type: 'wp:screenshot-error',
      id: msg.id,
      message: err.message || '截图失败'
    });
  } finally {
    // 6. 恢复显示
    sendToTab(tabId, { type: 'wp:show' });
  }
}

// 发送消息到 tab
function sendToTab(tabId, msg) {
  const port = ports.get(tabId);
  if (port) {
    try {
      console.log('[WP] sendToTab', msg.type, '-> tab', tabId, 'via port');
      port.postMessage(msg);
      return;
    } catch (err) {
      console.warn('[WP] Port postMessage failed:', err);
    }
  }

  // 回退到 tabs.sendMessage
  console.log('[WP] sendToTab', msg.type, '-> tab', tabId, 'via tabs.sendMessage');
  chrome.tabs.sendMessage(tabId, msg).catch(() => {
    console.warn('[WP] tabs.sendMessage failed for tab', tabId);
  });
}

// 命令：toggle 浮窗
chrome.commands.onCommand.addListener((cmd) => {
  console.log('[WP] command fired:', cmd);
  if (cmd === 'toggle-panel') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        sendToTab(tabs[0].id, { type: 'wp:toggle' });
      }
    });
  }
});

// 图标点击：同样 toggle
chrome.action.onClicked.addListener((tab) => {
  console.log('[WP] action clicked, tab:', tab?.id);
  sendToTab(tab.id, { type: 'wp:toggle' });
});

// 右键菜单（第 9 步实现）
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'wp-send-selection',
    title: '发送给网页助手',
    contexts: ['selection']
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'wp-send-selection' && tab) {
    sendToTab(tab.id, { type: 'wp:use-selection' });
  }
});

// 测试连接（options 页用）
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'wp:test-connection') {
    testConnection(msg.settings || {})
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, message: err.message }));
    return true; // 异步 sendResponse
  }
});

async function testConnection(tempSettings) {
  const settings = await getSettings();

  // 合并临时设置
  const merged = { ...settings, ...tempSettings };

  // 若临时 apiKey 为 undefined，使用已保存的
  if (tempSettings.apiKey === undefined) {
    merged.apiKey = settings.apiKey;
  }

  const endpoint = buildEndpoint(merged);
  if (!merged.apiKey && !(merged.allowHttpLocalhost && isLocalHttpUrl(endpoint))) {
    throw new Error('未设置 API Key');
  }

  if (!validateUrl(endpoint, merged.allowHttpLocalhost)) {
    throw new Error('API 地址必须使用 HTTPS');
  }

  const headers = { 'Content-Type': 'application/json' };
  if (merged.apiKey) {
    headers['Authorization'] = 'Bearer ' + merged.apiKey;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: merged.model,
      messages: [{ role: 'user', content: 'hi' }],
      stream: false,
      max_tokens: 1
    }),
    signal: AbortSignal.timeout(10000)
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(friendlyHttpError(res.status, text));
  }

  return { ok: true };
}

console.log('[WP] Background service worker loaded');
