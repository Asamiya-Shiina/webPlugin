'use strict';

const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const { StringDecoder } = require('string_decoder');

const HOST = process.env.WP_BRIDGE_HOST || '127.0.0.1';
const PORT = Number(process.env.WP_BRIDGE_PORT || 3765);
const MAX_BODY = 8 * 1024 * 1024;
const activeRuns = new Map();

function writeJson(res, status, value) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(value));
}

function writeEvent(res, event) {
  if (res.writableEnded || res.destroyed) return;
  res.write(JSON.stringify(event) + '\n');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > MAX_BODY) {
        reject(new Error('请求内容过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('请求 JSON 格式不正确'));
      }
    });
    req.on('error', reject);
  });
}

function findOnPath(name) {
  if (process.platform !== 'win32') return name;
  const pathEntries = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const candidates = [name, name + '.cmd', name + '.exe', name + '.bat', name + '.ps1'];
  for (const directory of pathEntries) {
    for (const candidate of candidates) {
      const fullPath = path.join(directory, candidate);
      if (fs.existsSync(fullPath)) return fullPath;
    }
  }
  return null;
}

function resolveWindowsCli(provider) {
  const commandName = provider === 'dsh' ? 'dsh' : 'claude';
  const shim = findOnPath(commandName);
  if (!shim) throw new Error(`找不到 ${commandName}，请确认已安装并加入 PATH`);

  const shimPath = shim.replace(/\r$/, '');
  const shimDir = path.dirname(shimPath);
  if (provider === 'claude') {
    const executable = path.join(shimDir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    if (!fs.existsSync(executable)) {
      throw new Error('找不到 Claude Code 可执行文件：' + executable);
    }
    return { command: executable, args: [], shell: false };
  }

  const electron = path.resolve(shimDir, '..', '..', '..', '..', 'DeepSeek Harness.exe');
  const cli = path.resolve(shimDir, '..', '..', '..', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js');
  if (!fs.existsSync(electron)) {
    throw new Error('找不到 dsh 的本地运行文件，请重新安装 DeepSeek Harness');
  }
  return {
    command: electron,
    args: ['--expose-internals', cli],
    shell: false
  };
}

function resolveCli(provider) {
  if (provider !== 'claude' && provider !== 'dsh') {
    throw new Error('不支持的本地 CLI：' + provider);
  }
  if (process.platform === 'win32') return resolveWindowsCli(provider);
  return { command: provider, args: [], shell: false };
}

function contentToText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return String(content || '');
  return content
    .filter((part) => part && part.type === 'text')
    .map((part) => part.text || '')
    .join('');
}

function imageDataUrls(messages) {
  const urls = [];
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!Array.isArray(message?.content)) continue;
    for (const part of message.content) {
      if (part?.type !== 'image_url') continue;
      const value = part.image_url;
      const url = typeof value === 'string' ? value : value?.url;
      if (typeof url === 'string' && url.startsWith('data:image/')) urls.push(url);
    }
  }
  return urls;
}

function saveImageDataUrl(dataUrl, workingDirectory) {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([\s\S]+)$/i.exec(dataUrl);
  if (!match) return null;

  const extension = match[1].toLowerCase() === 'image/jpeg' || match[1].toLowerCase() === 'image/jpg'
    ? 'jpg'
    : match[1].split('/')[1];
  const imageRoot = path.resolve(workingDirectory, 'Temp', 'OcrImages');
  fs.mkdirSync(imageRoot, { recursive: true });
  const directory = fs.mkdtempSync(path.join(imageRoot, 'run-'));
  const filePath = path.join(directory, 'screenshot.' + extension);
  fs.writeFileSync(filePath, Buffer.from(match[2], 'base64'));
  return { directory, filePath };
}

function cleanupTempDirectories(directories) {
  for (const directory of directories) {
    try {
      fs.rmSync(directory, { recursive: true, force: true });
    } catch {}
  }
}

function messagesToPrompt(messages, systemPrompt, imagePaths = []) {
  const parts = [];
  if (systemPrompt) parts.push('[system]\n' + systemPrompt);
  for (const message of Array.isArray(messages) ? messages : []) {
    const role = message?.role || 'user';
    const text = contentToText(message?.content);
    if (text) parts.push('[' + role + ']\n' + text);
  }
  if (imagePaths.length) {
    parts.push('[image attachments]\n' +
      '请读取下面的本地图片文件并根据用户要求处理图片内容：\n' +
      imagePaths.map((filePath) => '- ' + filePath).join('\n'));
  }
  return parts.join('\n\n');
}

function emitClaudeLine(record, line) {
  const value = line.trim();
  if (!value) return;

  let event;
  try {
    event = JSON.parse(value);
  } catch {
    return;
  }

  const streamEvent = event.type === 'stream_event' ? event.event : event;
  const deltaText = streamEvent?.delta?.text || streamEvent?.content_block_delta?.text;
  if (typeof deltaText === 'string' && deltaText) {
    record.emittedText = true;
    writeEvent(record.res, { type: 'chunk', text: deltaText });
    return;
  }

  if (event.type === 'assistant' && !record.emittedText) {
    const text = contentToText(event.message?.content);
    if (text) {
      record.emittedText = true;
      writeEvent(record.res, { type: 'chunk', text });
    }
    return;
  }

  if (event.type === 'result') {
    record.resultText = typeof event.result === 'string' ? event.result : '';
  }
}

function emitDshOutput(record, text) {
  if (!text) return;
  record.emittedText = true;
  writeEvent(record.res, { type: 'chunk', text });
}

function terminateChild(record) {
  if (!record || !record.child || record.child.killed) return;
  record.canceled = true;
  if (process.platform === 'win32') {
    execFile('taskkill.exe', ['/PID', String(record.child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  } else {
    try {
      process.kill(-record.child.pid, 'SIGTERM');
    } catch {
      record.child.kill('SIGTERM');
    }
    setTimeout(() => {
      if (!record.child.killed) {
        try {
          process.kill(-record.child.pid, 'SIGKILL');
        } catch {
          record.child.kill('SIGKILL');
        }
      }
    }, 1500).unref();
  }
}

function runCli(request, res) {
  const id = String(request.id || '');
  if (!id) return writeJson(res, 400, { error: '缺少请求 id' });
  if (activeRuns.has(id)) return writeJson(res, 409, { error: '请求 id 已在运行' });

  const provider = request.provider === 'dsh' ? 'dsh' : 'claude';
  let cli;
  try {
    cli = resolveCli(provider);
  } catch (err) {
    return writeJson(res, 400, { error: err.message });
  }

  const workingDirectory = request.cwd ? path.resolve(request.cwd) : process.cwd();
  const tempDirectories = [];
  const imagePaths = [];
  try {
    for (const dataUrl of imageDataUrls(request.messages)) {
      const saved = saveImageDataUrl(dataUrl, workingDirectory);
      if (saved) {
        tempDirectories.push(saved.directory);
        imagePaths.push(saved.filePath);
      }
    }
  } catch (err) {
    cleanupTempDirectories(tempDirectories);
    return writeJson(res, 400, { error: '处理图片失败：' + err.message });
  }

  const prompt = messagesToPrompt(request.messages, request.systemPrompt, imagePaths);
  if (!prompt.trim()) {
    cleanupTempDirectories(tempDirectories);
    return writeJson(res, 400, { error: '提示词不能为空' });
  }

  const args = provider === 'claude'
    ? [...cli.args, '--print', '--verbose', '--permission-mode', 'acceptEdits', '--output-format', 'stream-json', '--include-partial-messages', prompt]
    : [...cli.args, 'headless', prompt];

  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type'
  });

  const record = {
    id,
    provider,
    res,
    child: null,
    canceled: false,
    finished: false,
    emittedText: false,
    resultText: '',
    stderr: '',
    stdoutDecoder: new StringDecoder('utf8'),
    tempDirectories
  };
  activeRuns.set(id, record);

  try {
    const childEnv = { ...process.env, NO_COLOR: '1' };
    if (provider === 'dsh' && process.platform === 'win32') {
      childEnv.ELECTRON_RUN_AS_NODE = '1';
    }
    record.child = spawn(cli.command, args, {
      cwd: workingDirectory,
      env: childEnv,
      shell: cli.shell,
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (err) {
    activeRuns.delete(id);
    cleanupTempDirectories(tempDirectories);
    writeEvent(res, { type: 'error', message: '启动本地 CLI 失败：' + err.message });
    res.end();
    return;
  }

  let stdoutBuffer = '';
  record.child.stdout.on('data', (chunk) => {
    if (provider === 'dsh') {
      emitDshOutput(record, record.stdoutDecoder.write(chunk));
      return;
    }
    stdoutBuffer += record.stdoutDecoder.write(chunk);
    let index;
    while ((index = stdoutBuffer.indexOf('\n')) >= 0) {
      emitClaudeLine(record, stdoutBuffer.slice(0, index));
      stdoutBuffer = stdoutBuffer.slice(index + 1);
    }
  });

  record.child.stderr.on('data', (chunk) => {
    record.stderr = (record.stderr + chunk.toString('utf8')).slice(-4000);
  });

  record.child.on('error', (err) => {
    if (record.finished) return;
    record.finished = true;
    activeRuns.delete(id);
    cleanupTempDirectories(record.tempDirectories);
    writeEvent(res, { type: 'error', message: '本地 CLI 启动失败：' + err.message });
    res.end();
  });

  record.child.on('close', (code) => {
    if (record.finished) return;
    record.finished = true;
    activeRuns.delete(id);

    const stdoutTail = record.stdoutDecoder.end();
    if (provider === 'dsh') {
      if (stdoutTail) emitDshOutput(record, stdoutTail);
    } else {
      stdoutBuffer += stdoutTail;
      if (stdoutBuffer) emitClaudeLine(record, stdoutBuffer);
    }
    if (provider === 'claude' && !record.emittedText && record.resultText) {
      record.emittedText = true;
      writeEvent(res, { type: 'chunk', text: record.resultText });
    }

    if (!record.canceled && code !== 0) {
      const detail = record.stderr.trim();
      writeEvent(res, {
        type: 'error',
        message: '本地 CLI 退出失败（' + code + ')' + (detail ? '：' + detail.slice(-1000) : '')
      });
    } else if (!record.canceled) {
      writeEvent(res, { type: 'done' });
    }
    cleanupTempDirectories(record.tempDirectories);
    res.end();
  });

  res.on('close', () => {
    if (!record.finished && !record.canceled) terminateChild(record);
  });
}

function cancelRun(request, res) {
  const id = String(request.id || '');
  const record = activeRuns.get(id);
  if (record) terminateChild(record);
  writeJson(res, 200, { ok: true, found: !!record });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS'
    });
    return res.end();
  }

  if (req.method === 'GET' && req.url === '/health') {
    return writeJson(res, 200, { ok: true, service: 'webplugin-local-bridge' });
  }

  if (req.method !== 'POST' || (req.url !== '/run' && req.url !== '/cancel')) {
    return writeJson(res, 404, { error: 'Not found' });
  }

  try {
    const body = await readBody(req);
    if (req.url === '/run') return runCli(body, res);
    return cancelRun(body, res);
  } catch (err) {
    writeJson(res, 400, { error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[WP] Local CLI bridge listening at http://${HOST}:${PORT}`);
});

server.on('error', (err) => {
  console.error('[WP] Local CLI bridge failed:', err.message);
  process.exitCode = 1;
});
