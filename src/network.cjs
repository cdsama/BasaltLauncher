function proxySettings(input = {}) {
  const mode = input.mode || 'system';
  if (!['system', 'direct', 'custom'].includes(mode)) throw new Error('请选择有效的代理模式。');
  if (mode !== 'custom') return { mode, address: '', bypass: '' };
  const address = String(input.address ?? '').trim();
  let url;
  try { url = new URL(address.includes('://') ? address : 'http://' + address); } catch { /* Validated below. */ }
  if (!url || !['http:', 'https:', 'socks5:'].includes(url.protocol) || !url.hostname ||
      url.username || url.password || (url.pathname && url.pathname !== '/') || url.search || url.hash) {
    throw new Error('请输入 HTTP、HTTPS 或 SOCKS5 代理地址，例如 http://127.0.0.1:7890。地址只包含主机和端口。');
  }
  return { mode, address: url.protocol + '//' + url.host,
    bypass: String(input.bypass ?? '').split(/[;,\r\n]+/).map(rule => rule.trim()).filter(Boolean).join(';').slice(0, 2048) };
}

function proxyConfig(settings, env = process.env) {
  let config = settings;
  if (config.mode === 'system') {
    const address = env.https_proxy || env.HTTPS_PROXY || env.http_proxy || env.HTTP_PROXY || env.all_proxy || env.ALL_PROXY;
    if (address) {
      try { config = proxySettings({ mode: 'custom', address, bypass: env.no_proxy || env.NO_PROXY }); }
      catch { return { mode: 'system' }; }
    }
  }
  return config.mode === 'custom' ? {
    mode: 'fixed_servers', proxyRules: config.address, proxyBypassRules: config.bypass
  } : { mode: config.mode };
}

module.exports = { proxySettings, proxyConfig };
