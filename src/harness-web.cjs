const { lookup } = require('node:dns/promises');
const { get: getHttp } = require('node:http');
const { get: getHttps } = require('node:https');
const { BlockList, isIP } = require('node:net');

const entityNames = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
function decodeEntities(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] !== '#') return entityNames[entity.toLowerCase()] ?? match;
    const hex = /^#x/i.test(entity);
    const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : match;
  });
}

function plain(text = '') {
  return decodeEntities(text.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function publicLink(raw, base) {
  try {
    let url = new URL(decodeEntities(raw.trim()), base);
    if (url.hostname.endsWith('duckduckgo.com') && url.pathname === '/l/') url = new URL(url.searchParams.get('uddg'));
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    return url.href;
  } catch { return ''; }
}

function searchEntries(raw, provider, limit) {
  const results = [];
  if (provider === 'DuckDuckGo') {
    const anchors = [...raw.matchAll(/<a\b([^>]*\bclass\s*=\s*["'][^"']*\bresult__a\b[^"']*["'][^>]*)>([\s\S]*?)<\/a>/gi)];
    for (const [index, anchor] of anchors.entries()) {
      const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(anchor[1])?.[1];
      if (!href) continue;
      const tail = raw.slice(anchor.index + anchor[0].length, anchors[index + 1]?.index ?? raw.length);
      const snippet = /<(?:a|div)\b[^>]*class\s*=\s*["'][^"']*\bresult__snippet\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div)>/i.exec(tail)?.[1];
      results.push({ title: plain(anchor[2]), url: publicLink(href, 'https://duckduckgo.com'), snippet: plain(snippet) });
    }
  } else {
    for (const entry of raw.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
      const tag = name => new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i').exec(entry[1])?.[1]?.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1') || '';
      const published = plain(tag('pubDate'));
      results.push({ title: plain(tag('title')), url: publicLink(tag('link')), snippet: plain(tag('description')),
        ...(published ? { published: published.slice(0, 60) } : {}) });
    }
  }
  const seen = new Set();
  return results.filter(result => result.url && result.url.length <= 1200 && result.title && !seen.has(result.url) && seen.add(result.url))
    .slice(0, limit).map(result => ({ ...result, title: result.title.slice(0, 160), snippet: result.snippet.slice(0, 300) }));
}

async function boundedBody(body, limit) {
  if (!body) throw new Error('服务器没有返回正文。');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of body) {
    const buffer = Buffer.from(chunk);
    const left = limit - bytes;
    if (buffer.length > left) {
      if (left) chunks.push(buffer.subarray(0, left));
      return { buffer: Buffer.concat(chunks), truncated: true };
    }
    chunks.push(buffer);
    bytes += buffer.length;
  }
  return { buffer: Buffer.concat(chunks), truncated: false };
}

async function searchResponse(start, provider, request, signal) {
  const allowed = provider === 'Bing' ? ['https://www.bing.com', 'https://cn.bing.com'] : ['https://html.duckduckgo.com'];
  let url = start;
  for (let hop = 0; hop < 3; hop++) {
    const response = await request(url.href, { signal, redirect: 'manual', credentials: 'omit',
      headers: { Accept: 'text/html,application/rss+xml' } });
    if (response.ok) return response;
    const target = response.status >= 300 && response.status < 400 ? response.headers.get('location') : '';
    void response.body?.cancel().catch(() => {});
    if (!target) {
      if (response.type === 'opaqueredirect' && provider === 'Bing' && url.hostname === 'www.bing.com') {
        url = new URL(url.href);
        url.hostname = 'cn.bing.com';
        continue;
      }
      return null;
    }
    url = new URL(target, url);
    if (!allowed.includes(url.origin) || url.username || url.password || url.pathname !== start.pathname) return null;
  }
  return null;
}

async function webSearch({ query, limit = 5, freshness }, { locale, request, signal }) {
  const ddg = new URL('https://html.duckduckgo.com/html/');
  ddg.searchParams.set('q', query);
  ddg.searchParams.set('kl', { 'zh-CN': 'cn-zh', ja: 'jp-jp', en: 'us-en' }[locale] ?? 'wt-wt');
  if (freshness) ddg.searchParams.set('df', { day: 'd', week: 'w', month: 'm', year: 'y' }[freshness]);
  const bing = new URL('https://www.bing.com/search');
  const market = { 'zh-CN': 'zh-CN', ja: 'ja-JP', en: 'en-US' }[locale] || 'en-US';
  bing.search = new URLSearchParams({ format: 'rss', q: query, mkt: market, setlang: market });
  let reached = false;
  const providers = freshness ? [['DuckDuckGo', ddg], ['Bing', bing]] : [['Bing', bing], ['DuckDuckGo', ddg]];
  for (const [provider, url] of providers) {
    try {
      const response = await searchResponse(url, provider, request, AbortSignal.any([signal, AbortSignal.timeout(6500)]));
      if (!response) continue;
      const { buffer } = await boundedBody(response.body, 640 * 1024);
      const raw = buffer.toString('utf8');
      if (/anomaly\.js|captcha-form|challenge-form/i.test(raw)) continue;
      const results = searchEntries(raw, provider, limit);
      if (results.length) return { provider, query, freshnessApplied: Boolean(freshness && provider === 'DuckDuckGo'), results };
      reached ||= /no-results|<rss\b/i.test(raw);
    } catch { signal.throwIfAborted(); }
  }
  if (reached) return { query, results: [] };
  throw new Error('网页搜索服务暂时不可用。请稍后重试，或在有明确链接时使用 web_fetch。');
}

const localAddresses = new BlockList();
for (const [address, bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],
  ['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]]) localAddresses.addSubnet(address, bits, 'ipv4');
for (const [address, bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]]) localAddresses.addSubnet(address, bits, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

function isPublicAddress({ address, family }) {
  return family === 4 ? !localAddresses.check(address, 'ipv4')
    : family === 6 && globalV6.check(address, 'ipv6') && !localAddresses.check(address, 'ipv6');
}

function publicUrl(value, base) {
  const url = new URL(value, base);
  const host = url.hostname.replace(/\.$/, '');
  if (!['https:', 'http:'].includes(url.protocol) || url.port || url.username || url.password || !host.includes('.') ||
      isIP(host.replace(/^\[|\]$/g, '')) || /(?:^|\.)(?:localhost|local|internal|lan|home|onion|invalid|test)$/i.test(host)) {
    throw new Error('网页读取仅支持公网 HTTP 或 HTTPS 页面。');
  }
  url.hash = '';
  return url;
}

function fetchPage(url, addresses, signal) {
  return new Promise((resolve, reject) => {
    // Resolve before connecting, then pin that validated DNS response for the socket.
    const options = { agent: false, signal, autoSelectFamily: false,
      lookup: (_host, options, done) => options.all ? done(null, addresses) : done(null, addresses[0].address, addresses[0].family),
      headers: { Accept: 'text/html, text/plain, text/markdown, application/json', 'Accept-Encoding': 'identity', 'User-Agent': 'BasaltLauncher-WebReader' } };
    const get = url.protocol === 'https:' ? getHttps : getHttp;
    get(url, options, resolve).once('error', reject);
  });
}

async function resolvePublicHost(host, signal, resolveHost) {
  signal.throwIfAborted();
  let abort;
  try {
    const canceled = new Promise((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
    });
    const addresses = await Promise.race([resolveHost(host, { all: true }), canceled]);
    if (!addresses.length || addresses.some(address => !isPublicAddress(address))) throw new Error('网页目标解析到了内网或保留网络。');
    return addresses;
  } finally { signal.removeEventListener('abort', abort); }
}

function pageText(source) {
  const title = plain(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(source)?.[1]);
  const content = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(source)?.[1] ||
    /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(source)?.[1] || /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(source)?.[1] || source;
  const text = decodeEntities(content.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|template|nav|footer|header|aside|head)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(?:br|p|h[1-6]|ul|li|ol|table|tr|div|section|blockquote)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' '))
    .split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  return { title, text };
}

async function webFetch({ url: rawUrl, max_chars = 7400, find }, { signal, automatic = false, resolveHost = lookup, fetchResponse = fetchPage }) {
  let url = publicUrl(rawUrl);
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(16000)]);
  for (let hop = 0; hop < 5; hop++) {
    const addresses = await resolvePublicHost(url.hostname, timeout, resolveHost);
    const response = await fetchResponse(url, addresses, timeout);
    if ((response.statusCode ?? 0) >= 300 && response.statusCode < 400 && response.headers.location) {
      response.destroy();
      const next = publicUrl(response.headers.location, url);
      if (automatic && next.origin !== url.origin) throw new Error('跨站重定向需要重新确认 · ' + next.href);
      url = next;
      continue;
    }
    const media = String(response.headers['content-type'] ?? '').toLowerCase();
    if (response.statusCode !== 200 || !/^(?:text\/(?:html|plain|markdown)|application\/(?:json|xhtml\+xml))(?:\s*;|$)/.test(media)) {
      response.destroy();
      throw new Error('网页读取失败 · HTTP ' + response.statusCode + ' · ' + (media || '未知内容格式'));
    }
    const { buffer, truncated } = await boundedBody(response, 768 * 1024);
    const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(media)?.[1] ||
      /<meta\b[^>]*charset\s*=\s*["']?([\w-]+)/i.exec(buffer.subarray(0, 2500).toString('latin1'))?.[1] || 'utf-8';
    let source;
    try { source = new TextDecoder(charset).decode(buffer); } catch { source = buffer.toString('utf8'); }
    const page = /html/.test(media) ? pageText(source) : { title: '', text: source.trim() };
    if (!page.text) throw new Error('此页面没有可读取的正文。');
    const match = find ? page.text.toLowerCase().indexOf(find.trim().toLowerCase()) : -1;
    const start = Math.max(0, Math.min(match - Math.floor(max_chars / 4), page.text.length - max_chars));
    return { url: url.href, title: page.title.slice(0, 170), text: page.text.slice(start, start + max_chars),
      ...(find ? { match: match >= 0 } : {}), truncated: truncated || page.text.length > max_chars };
  }
  throw new Error('网页重定向次数过多。');
}

module.exports = { webSearch, webFetch, publicUrl };
