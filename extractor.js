// 上下文提取：选区、正文、token 估算、截图缩放
(function() {
  if (!window.WP) window.WP = {};

  // Token 估算（CJK 按字符，其余按 1/4）
  function estimateTokens(text) {
    if (!text) return 0;
    const cjk = (text.match(/[㐀-鿿豈-﫿぀-ゟ゠-ヿ가-힯]/g) || []).length;
    return Math.ceil(cjk + (text.length - cjk) / 4);
  }

  // 获取选中文本及其上下文
  function getSelectionContext(maxChars = 1500) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) {
      return { text: '', context: '' };
    }

    const text = sel.toString().trim();
    if (!text) return { text: '', context: '' };

    // 尝试找到所在段落/容器
    const node = sel.anchorNode;
    const el = node && node.nodeType === Node.ELEMENT_NODE ? node : node && node.parentElement;

    if (!el) return { text, context: '' };

    // 向上找最近的块级容器
    const block = el.closest('p, article, section, div, li, td, dd, blockquote, main, aside');

    let context = '';
    if (block) {
      context = normalizeWhitespace(block.innerText || block.textContent || '').slice(0, maxChars);
    }

    return { text, context };
  }

  // 提取页面正文
  function extractBodyText() {
    if (!document.body) return '';

    // 克隆 body 避免影响原页面
    const clone = document.body.cloneNode(true);

    // 移除干扰元素
    clone.querySelectorAll(
      'script, style, noscript, svg, iframe, ' +
      'nav, footer, aside, header[role="banner"], ' +
      'form, button, input, select, textarea, ' +
      '[aria-hidden="true"], [role="navigation"], [role="banner"], [role="contentinfo"], ' +
      '.ad, .advertisement, #comments'
    ).forEach(n => n.remove());

    // 启发式评分：找文本密度最高的容器
    let best = null;
    let bestScore = 0;

    for (const candidate of clone.querySelectorAll('article, main, section, div, [role="main"]')) {
      const paragraphs = candidate.querySelectorAll('p, li, td, pre, blockquote, h1, h2, h3, h4, h5, h6');

      let textLen = 0;
      for (const p of paragraphs) {
        const t = (p.innerText || p.textContent || '').trim();
        textLen += t.length;
      }

      if (textLen < 200) continue; // 太短不考虑

      // 计算链接密度（链接越多越不像正文）
      let linkLen = 0;
      for (const a of candidate.querySelectorAll('a')) {
        linkLen += (a.innerText || a.textContent || '').trim().length;
      }

      const linkDensity = textLen > 0 ? linkLen / textLen : 1;
      const score = textLen * (1 - Math.min(0.9, linkDensity));

      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }

    // 提取文本
    const raw = best ? (best.innerText || best.textContent) : (clone.innerText || clone.textContent || '');
    return normalizeWhitespace(raw);
  }

  // 获取页面标题
  function getPageTitle() {
    return document.title || '';
  }

  // 获取页面 URL
  function getPageUrl() {
    return location.href;
  }

  // 组装"页面全文"上下文
  function getFullPageContext(maxChars = 8000) {
    const title = getPageTitle();
    const url = getPageUrl();
    const body = extractBodyText();

    let text = `【页面标题】\n${title}\n\n【页面地址】\n${url}\n\n【正文内容】\n${body}`;

    const tokens = estimateTokens(text);
    let truncated = false;

    if (text.length > maxChars) {
      // 保留标题和 URL，截断正文
      const header = `【页面标题】\n${title}\n\n【页面地址】\n${url}\n\n【正文内容】\n`;
      const bodyMaxLen = maxChars - header.length - 50;

      if (bodyMaxLen > 100) {
        text = header + body.slice(0, bodyMaxLen) + '\n\n…（正文已截断）';
        truncated = true;
      }
    }

    return {
      text,
      tokens: estimateTokens(text),
      truncated
    };
  }

  // 标准化空白字符
  function normalizeWhitespace(text) {
    return text
      .replace(/\r\n?/g, '\n')
      .replace(/\t/g, ' ')
      .replace(/[  ]+/g, ' ') // 合并空格和 &nbsp;
      .replace(/\n{3,}/g, '\n\n') // 最多两个连续换行
      .trim();
  }

  // 缩放截图 dataURL（canvas）
  function resizeImageDataUrl(dataUrl, maxDim = 1280, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const img = new Image();

      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;

        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);

        resolve(canvas.toDataURL('image/jpeg', quality));
      };

      img.onerror = () => reject(new Error('图片加载失败'));
      img.src = dataUrl;
    });
  }

  // 按视口坐标裁剪截图，兼容高 DPI 和浏览器缩放。
  function cropImageDataUrl(dataUrl, rect, quality = 0.9) {
    return new Promise((resolve, reject) => {
      const img = new Image();

      img.onload = () => {
        const viewportWidth = rect.viewportWidth || window.innerWidth;
        const viewportHeight = rect.viewportHeight || window.innerHeight;
        const scaleX = img.width / viewportWidth;
        const scaleY = img.height / viewportHeight;
        const sx = Math.max(0, Math.round(rect.x * scaleX));
        const sy = Math.max(0, Math.round(rect.y * scaleY));
        const sw = Math.min(img.width - sx, Math.round(rect.width * scaleX));
        const sh = Math.min(img.height - sy, Math.round(rect.height * scaleY));

        if (sw <= 0 || sh <= 0) {
          reject(new Error('截图区域无效'));
          return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = sw;
        canvas.height = sh;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };

      img.onerror = () => reject(new Error('图片加载失败'));
      img.src = dataUrl;
    });
  }

  // 导出
  window.WP.extractor = {
    estimateTokens,
    getSelectionContext,
    extractBodyText,
    getPageTitle,
    getPageUrl,
    getFullPageContext,
    normalizeWhitespace,
    resizeImageDataUrl,
    cropImageDataUrl
  };
})();
