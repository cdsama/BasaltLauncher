const { open, readFile, realpath } = require('node:fs/promises');
const { extname, isAbsolute, join, relative, sep } = require('node:path');
const { Worker } = require('node:worker_threads');
const MarkdownIt = require('markdown-it');

const md = new MarkdownIt({ html: true });
const escape = md.utils.escapeHtml;
const limit = 250;
const imageTypes = new Map([
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'], ['.webp', 'image/webp'], ['.avif', 'image/avif']
]);
const imageLimit = 5 * 1024 * 1024;

function lineAttrs(map) {
  return map ? ' data-doc-start="' + map[0] + '" data-doc-end="' + (map[1] - 1) + '"' : '';
}

function codeLines(text, start, map) {
  const lines = text.replace(/\n$/, '').split('\n');
  return '<pre' + lineAttrs(map) + '><code>' + lines.map((line, index) =>
    '<span data-doc-start="' + (start + index) + '" data-doc-end="' + (start + index) + '">' + escape(line || ' ') + '</span>'
  ).join('\n') + '</code></pre>\n';
}

md.renderer.rules.fence = (tokens, index) => codeLines(tokens[index].content, tokens[index].map[0] + 1, tokens[index].map);
md.renderer.rules.code_block = (tokens, index) => codeLines(tokens[index].content, tokens[index].map[0], tokens[index].map);
md.renderer.rules.html_block = (tokens, index) => {
  const { map, content } = tokens[index];
  return '<span data-doc-marker=""' + lineAttrs(map) + '></span>' + content;
};

async function documentImage(root, path) {
  if (typeof path !== 'string' || path.length > 500 || /[\\:\x00-\x1f]/.test(path)) return null;
  const parts = path.split('/');
  if (parts.some(part => !part || part.startsWith('.')) || (parts.length > 1 && !['assets', 'docs'].includes(parts[0]))) return null;
  const type = imageTypes.get(extname(path).toLowerCase());
  if (!type) return null;

  const base = await realpath(root);
  const file = await realpath(join(base, ...parts)).catch(error => {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  });
  if (!file) return null;
  const location = relative(base, file);
  if (!location || location === '..' || location.startsWith('..' + sep) || isAbsolute(location)) return null;
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || !info.size || info.size > imageLimit) return null;
    const buffer = Buffer.alloc(info.size);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead !== buffer.length) return null;
    return 'data:' + type + ';base64,' + buffer.toString('base64');
  } finally { await handle.close(); }
}

function renderDocument(source, path) {
  if (!/\.(?:md|markdown)$/i.test(path)) return codeLines(source, 0, [0, source.split(/\r?\n/).length]);
  const env = {};
  const tokens = md.parse(source, env);
  const used = new Set();
  for (const [index, token] of tokens.entries()) {
    if (token.map && token.tag && token.nesting >= 0) {
      token.attrSet('data-doc-start', String(token.map[0]));
      token.attrSet('data-doc-end', String(token.map[1] - 1));
    }
    if (token.type !== 'heading_open') continue;
    const title = md.renderer.renderInlineAsText(tokens[index + 1].children, md.options, env);
    const base = title.toLowerCase().trim().replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '').replace(/ /g, '-') || 'heading';
    let id = base;
    for (let suffix = 1; used.has(id); suffix++) id = base + '-' + suffix;
    used.add(id);
    token.attrSet('id', id);
  }
  return md.renderer.render(tokens, md.options, env);
}

let searchProgram;
async function searchDocuments(pages, input) {
  const query = String(input?.query ?? '').trim();
  if (!query) return { results: [], truncated: false };
  if (query.length > 500) throw new Error('搜索表达式最多 500 个字符。');
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = input?.exact ? '(?<![\\w-])(?:--(?:no-)?)?' + literal + '(?![\\w-])'
    : input?.regex ? query : literal;
  try { new RegExp(pattern, 'gimu'); }
  catch (error) { throw new Error('正则表达式无效。' + error.message); }
  if (input?.scope === 'current') pages = pages.filter(([path]) => path === input.path);
  else if (input?.scope && input.scope !== 'all') {
    const prefix = input.scope + '/';
    pages = pages.filter(([path]) => path.startsWith(prefix));
  }
  if (input?.exact) {
    const priority = path => /^docs\/configuration\/index\.(md|markdown)$/i.test(path) ? 0
      : path.startsWith('docs/configuration/') ? 1 : 2;
    pages = [...pages].sort(([first], [second]) => priority(first) - priority(second));
  }
  searchProgram ??= readFile(join(__dirname, 'documentation-search.cjs'), 'utf8');
  const worker = new Worker(await searchProgram, { eval: true, workerData: { pages, pattern, limit } });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      void worker.terminate();
      reject(new Error('搜索耗时过长，请缩小正则表达式的匹配范围。'));
    }, 1500);
    worker.once('message', value => { clearTimeout(timer); resolve(value); });
    worker.once('error', error => { clearTimeout(timer); reject(error); });
    worker.once('exit', code => {
      clearTimeout(timer);
      if (code) reject(new Error('文档搜索已中断。'));
    });
  });
}

function translationParts(source, budget) {
  const lines = source.split('\n');
  const parts = [];
  let previous = 0;
  let pending = '';
  function flush() {
    if (pending) parts.push({ text: pending, translate: Boolean(pending.trim()) });
    pending = '';
  }
  function append(text) {
    for (const block of text.split(/(?<=\n\n)/)) {
      if (pending.length + block.length > budget) flush();
      let offset = 0;
      while (block.length - offset > budget) {
        let end = block.lastIndexOf('\n', offset + budget);
        if (end <= offset) end = offset + budget;
        if (/[\uD800-\uDBFF]/.test(block[end - 1])) end--;
        parts.push({ text: block.slice(offset, end), translate: true });
        offset = end;
      }
      pending += block.slice(offset);
    }
  }
  for (const token of md.parse(source, {})) {
    if (!['fence', 'code_block'].includes(token.type)) continue;
    const [start, end] = token.map;
    append(lines.slice(previous, start).join('\n'));
    flush();
    parts.push({ text: lines.slice(start, end).join('\n'), translate: false });
    previous = end;
  }
  append(lines.slice(previous).join('\n'));
  flush();
  return parts;
}

function documentNames(pages) {
  const entries = new Map();
  for (const path of pages.keys()) {
    if (!path.startsWith('docs/') && !/^readme\.md$/i.test(path)) continue;
    const names = path.split('/');
    let directory = '';
    for (const name of names.slice(0, -1)) {
      directory += name + '/';
      entries.set(directory, { path: directory, label: name, suffix: '' });
    }
    const file = names.at(-1);
    const suffix = /\.[a-z][a-z0-9]*$/i.exec(file)?.[0] || '';
    entries.set(path, { path, label: suffix ? file.slice(0, -suffix.length) : file, suffix });
  }
  return [...entries.values()];
}

function translatedNames(output, entries) {
  const text = output.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let values;
  try { values = JSON.parse(text); } catch { throw new Error('模型没有返回有效的目录译名。可重试或更换模型。'); }
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('模型返回的目录译名格式不正确。');
  return Object.fromEntries(entries.flatMap((item, index) => {
    const label = values[String(index + 1)];
    return typeof label === 'string' && label.trim() && label.length <= 160
      ? [[item.path, label.trim().replace(/\s+/g, ' ') + item.suffix]] : [];
  }));
}

function documentContext(source, picked, line, limit) {
  if (source.length <= limit) return { scope: 'full document', text: source };
  if (!limit) return { scope: 'excerpt', text: '' };
  let offset = typeof picked === 'string' && picked.trim() ? source.indexOf(picked.trim()) : -1;
  if (offset < 0 && Number.isSafeInteger(line) && line >= 0) {
    offset = source.split('\n', line).reduce((length, row) => length + row.length + 1, 0);
  }
  if (offset <= 0) return { scope: 'excerpt', text: source.slice(0, limit) };
  const start = Math.min(Math.max(0, offset - Math.floor(limit / 3)), source.length - limit);
  return { scope: 'excerpt around the selected passage', text: source.slice(start, start + limit) };
}

module.exports = { renderDocument, documentImage, searchDocuments, translationParts, documentNames, translatedNames, documentContext };
