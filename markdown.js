// 轻量 Markdown 渲染器（纯 DOM，防 XSS）
(function() {
  if (!window.WP) window.WP = {};

  // 安全的 URL（协议白名单）
  function safeUrl(urlStr) {
    try {
      const url = new URL(urlStr, location.href);
      const allowed = ['http:', 'https:', 'mailto:'];
      return allowed.includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  // 判断是否是块级标记开始
  function isBlockStart(line) {
    return /^#{1,6}\s/.test(line) ||
           /^\s*```/.test(line) ||
           /^\s*[-*_]{3,}\s*$/.test(line) ||
           /^\s*>/.test(line) ||
           /^\s*[-*+]\s/.test(line) ||
           /^\s*\d+\.\s/.test(line);
  }

  // 渲染行内元素（粗体、斜体、代码、链接等）
  function renderInline(text, parent) {
    const patterns = [
      { re: /`([^`]+)`/g, tag: 'code' },              // `code`
      { re: /\*\*([^*]+)\*\*/g, tag: 'strong' },      // **bold**
      { re: /\*([^*]+)\*/g, tag: 'em' },              // *italic*
      { re: /~~([^~]+)~~/g, tag: 'del' },             // ~~strikethrough~~
      { re: /\[([^\]]+)\]\(([^)\s]+)\)/g, link: true } // [text](url)
    ];

    let tokens = [{ type: 'text', text }];

    for (const pattern of patterns) {
      const newTokens = [];

      for (const token of tokens) {
        if (token.type !== 'text') {
          newTokens.push(token);
          continue;
        }

        let lastIndex = 0;
        const matches = [...token.text.matchAll(pattern.re)];

        for (const match of matches) {
          // 前面的文本
          if (match.index > lastIndex) {
            newTokens.push({
              type: 'text',
              text: token.text.slice(lastIndex, match.index)
            });
          }

          // 匹配的部分
          if (pattern.link) {
            newTokens.push({
              type: 'link',
              text: match[1],
              url: match[2]
            });
          } else {
            newTokens.push({
              type: pattern.tag,
              text: match[1]
            });
          }

          lastIndex = match.index + match[0].length;
        }

        // 剩余文本
        if (lastIndex < token.text.length) {
          newTokens.push({
            type: 'text',
            text: token.text.slice(lastIndex)
          });
        }
      }

      tokens = newTokens;
    }

    // 转换为 DOM
    for (const token of tokens) {
      if (token.type === 'text') {
        parent.appendChild(document.createTextNode(token.text));
      } else if (token.type === 'link') {
        const a = document.createElement('a');
        a.textContent = token.text;
        const href = safeUrl(token.url);
        if (href) {
          a.href = href;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        } else {
          a.textContent = `[${token.text}](${token.url})`;
        }
        parent.appendChild(a);
      } else {
        const el = document.createElement(token.type);
        el.textContent = token.text;
        parent.appendChild(el);
      }
    }
  }

  // 渲染 Markdown 为 DocumentFragment
  function render(src) {
    const frag = document.createDocumentFragment();
    const lines = src.replace(/\r\n?/g, '\n').split('\n');
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // 空行
      if (!line.trim()) {
        i++;
        continue;
      }

      // 代码块
      if (line.startsWith('```')) {
        const lang = line.slice(3).trim();
        const codeLines = [];
        i++;

        while (i < lines.length && !lines[i].startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }

        i++; // 跳过结束的 ```

        const pre = document.createElement('pre');
        const code = document.createElement('code');
        if (lang) code.className = 'language-' + lang;
        code.textContent = codeLines.join('\n');
        pre.appendChild(code);
        frag.appendChild(pre);
        continue;
      }

      // 标题
      const heading = line.match(/^(#{1,6})\s+(.*)$/);
      if (heading) {
        const level = heading[1].length;
        const h = document.createElement('h' + level);
        renderInline(heading[2], h);
        frag.appendChild(h);
        i++;
        continue;
      }

      // 分隔线
      if (/^\s*[-*_]{3,}\s*$/.test(line)) {
        frag.appendChild(document.createElement('hr'));
        i++;
        continue;
      }

      // 引用块
      if (/^\s*>/.test(line)) {
        const blockquote = document.createElement('blockquote');
        const quoteLines = [];

        while (i < lines.length && /^\s*>/.test(lines[i])) {
          quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }

        const quoteText = quoteLines.join('\n');
        quoteText.split('\n').forEach((quoteLine) => {
          if (quoteLine.trim()) {
            const p = document.createElement('p');
            renderInline(quoteLine, p);
            blockquote.appendChild(p);
          }
        });

        frag.appendChild(blockquote);
        continue;
      }

      // 无序列表
      if (/^\s*[-*+]\s+/.test(line)) {
        const ul = document.createElement('ul');

        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          const li = document.createElement('li');
          const content = lines[i].replace(/^\s*[-*+]\s+/, '');
          renderInline(content, li);
          ul.appendChild(li);
          i++;
        }

        frag.appendChild(ul);
        continue;
      }

      // 有序列表
      if (/^\s*\d+\.\s+/.test(line)) {
        const ol = document.createElement('ol');

        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const li = document.createElement('li');
          const content = lines[i].replace(/^\s*\d+\.\s+/, '');
          renderInline(content, li);
          ol.appendChild(li);
          i++;
        }

        frag.appendChild(ol);
        continue;
      }

      // 段落：收集连续的非块级行
      const p = document.createElement('p');
      const paraLines = [line];
      i++;

      while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
        paraLines.push(lines[i]);
        i++;
      }

      renderInline(paraLines.join('\n'), p);
      frag.appendChild(p);
    }

    return frag;
  }

  // 导出
  window.WP.markdown = { render };
})();
