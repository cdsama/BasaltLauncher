const GITHUB_API = 'https://api.github.com/repos/jesdga95/basalt/releases';
const GITHUB_DOWNLOAD = 'https://github.com/jesdga95/basalt/releases/download/';
const HF = 'https://huggingface.co';
const GITHUB_HEADERS = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };

const TARGETS = {
  'win32-x64': 'windows-x64.zip',
  'linux-x64': 'linux-x64.tar.gz',
  'linux-arm64': 'linux-arm64.tar.gz'
};

function versionParts(tag) {
  return /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag)?.slice(1).map(Number);
}

function releasePageUrl(tag) {
  const base = 'https://github.com/jesdga95/basalt/releases';
  if (tag == null) return base;
  if (typeof tag !== 'string' || !versionParts(tag)) throw new Error('引擎版本号无效。');
  return base + '/tag/' + (tag.startsWith('v') ? tag : 'v' + tag);
}

function compareVersions(a, b) {
  const first = versionParts(a) ?? [0, 0, 0];
  const second = versionParts(b) ?? [0, 0, 0];
  return first[0] - second[0] || first[1] - second[1] || first[2] - second[2];
}

function releaseAssetLocation(tag, target = TARGETS[process.platform + '-' + process.arch]) {
  if (typeof tag !== 'string' || !versionParts(tag) || !target) return null;
  const name = 'basalt-' + tag + '-' + target;
  return { tag, name, url: GITHUB_DOWNLOAD + tag + '/' + name };
}

function archiveLocation(name) {
  const tag = /^basalt-(v?\d+\.\d+\.\d+)-/i.exec(String(name))?.[1];
  const location = releaseAssetLocation(tag);
  return location?.name.toLowerCase() === String(name).toLowerCase() ? location : null;
}

function releaseSource(input) {
  let url;
  try { url = new URL(String(input ?? '').trim()); } catch { throw new Error('请输入有效的 HTTPS 发行链接。'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('发行链接须使用 HTTPS，且不包含账号密码。');
  const official = url.host === 'github.com' && /^\/jesdga95\/basalt\/releases(?:\/|$)/i.test(url.pathname);
  if (official) {
    const route = url.pathname.replace(/\/$/, '').split('/').slice(4);
    if (!route.length || route.join('/') === 'latest') return { latest: true, official: true };
    const [kind, tag, file] = route;
    const location = releaseAssetLocation(tag);
    if (location && ((kind === 'tag' && route.length === 2) ||
      (kind === 'download' && route.length === 3 && archiveLocation(file)?.tag === tag))) {
      return { ...location, official: true };
    }
    throw new Error('请选择与当前系统和架构匹配的 Basalt 官方 Release 链接。');
  }
  let name;
  try { name = decodeURIComponent(url.pathname.split('/').at(-1)); } catch { /* Invalid filename. */ }
  const location = archiveLocation(name);
  if (!location) throw new Error('镜像链接须直接指向保留原始文件名的当前平台 Basalt 发行包。');
  url.hash = '';
  return { ...location, url: url.href, official: false };
}

function parseReleases(entries, target = TARGETS[process.platform + '-' + process.arch]) {
  if (!target) throw new Error('上游未提供当前系统和架构的预编译发行包。');
  return entries.flatMap(release => {
    const location = releaseAssetLocation(release.tag_name, target);
    if (!location || release.draft || release.prerelease) return [];
    const asset = release.assets?.find(asset => asset.name === location.name);
    if (asset?.browser_download_url?.toLowerCase() !== location.url.toLowerCase()) return [];
    return [{
      ...location, size: asset.size || 0,
      sha256: /^sha256:([a-f\d]{64})$/i.exec(asset.digest)?.[1]?.toLowerCase() ?? '',
      published: release.published_at
    }];
  }).sort((a, b) => compareVersions(b.tag, a.tag));
}

async function json(request, url, headers = {}) {
  const response = await request(url, { headers, signal: AbortSignal.timeout(22000) });
  if (!response.ok) {
    const hint = response.status === 403 ? ' · 请检查访问权限或 API 请求频率' : '';
    throw new Error(new URL(url).hostname + ' 返回 HTTP ' + response.status + hint);
  }
  return { value: await response.json(), headers: response.headers };
}

async function getReleases(request) {
  if (!TARGETS[process.platform + '-' + process.arch]) return parseReleases([]);
  try {
    const { value } = await json(request, GITHUB_API + '?per_page=30', GITHUB_HEADERS);
    if (!Array.isArray(value)) throw new Error('GitHub 返回了意外的发行列表。');
    const releases = parseReleases(value);
    if (releases.length) return releases;
  } catch {
    // A shared proxy can run out of GitHub's anonymous API quota.
  }
  return releasesFromPage(request);
}

async function getRelease(request, tag) {
  const location = releaseAssetLocation(tag);
  if (!location) throw new Error('当前平台没有此版本的发行包。');
  try {
    const { value } = await json(request, GITHUB_API + '/tags/' + tag, GITHUB_HEADERS);
    const [asset] = parseReleases([value]);
    if (asset?.tag === tag && asset.sha256) return asset;
  } catch {
    // The official asset listing also includes the checksums.
  }
  const asset = await releaseFromPage(request, tag);
  if (!asset) throw new Error('GitHub Releases 中没有找到此版本带校验值的安装包。');
  return asset;
}

async function releasePage(request, path) {
  const base = 'https://github.com/jesdga95/basalt/releases';
  const response = await request(base + path, { signal: AbortSignal.timeout(22000) });
  if (!response.ok) throw new Error('GitHub Releases 返回 HTTP ' + response.status);
  return response;
}

async function releasesFromPage(request) {
  const tags = new Set();
  let html = '';
  try { html = await (await releasePage(request, '')).text(); }
  catch { /* The latest release can be reachable independently. */ }
  let start = 0;
  // Every card ends at its assets marker, including non-semver preview tags.
  for (const match of html.matchAll(/\/releases\/expanded_assets\/([^"']+)["']/g)) {
    const card = html.slice(start, match.index);
    start = match.index + match[0].length;
    if (!versionParts(match[1]) || />\s*Pre-?release\s*<\/span>/i.test(card)) continue;
    tags.add(match[1]);
  }
  if (!tags.size) {
    const latest = await releasePage(request, '/latest');
    const tagPattern = /\/releases\/tag\/(v?\d+\.\d+\.\d+)(?=["/?#]|$)/;
    const canonical = /<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/i.exec(await latest.text())?.[1] ?? '';
    const tag = tagPattern.exec(latest.url)?.[1] ?? tagPattern.exec(canonical)?.[1];
    if (tag) tags.add(tag);
  }
  const ordered = [...tags].sort((a,b)=>compareVersions(b,a)).slice(0,10);
  const results = await Promise.allSettled(ordered.map(tag => releaseFromPage(request, tag)));
  if (results[0]?.status==='rejected') throw new Error(ordered[0]+' 发行包检查失败 · '+results[0].reason.message);
  const releases = results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
  if (!releases.length) throw new Error('GitHub Releases 中没有找到带 SHA-256 的当前平台发行包。');
  return releases.sort((a, b) => compareVersions(b.tag, a.tag));
}

async function releaseFromPage(request, tag) {
  if (compareVersions(tag,'v0.8.0')>=0) {
    try {
      const {size,sha256} = await require('./engine-tools.cjs').signedAsset(request,tag);
      return {...releaseAssetLocation(tag),size,sha256};
    } catch (err) {
      // Installation independently enforces the official signature.
      const asset = await expandedAsset(request,tag).catch(()=>null);
      if (!asset) throw err;
      return asset;
    }
  }
  return expandedAsset(request,tag);
}

async function expandedAsset(request, tag) {
  const location = releaseAssetLocation(tag);
  const assets = await (await releasePage(request, '/expanded_assets/' + tag)).text();
  const expectedPath = new URL(location.url).pathname;
  const row = assets.split('</li>').find(row => row.includes('href="' + expectedPath + '"'));
  const sha256 = row && /sha256:([a-f\d]{64})/i.exec(row)?.[1]?.toLowerCase();
  if (!sha256) return null;
  const sizeLabel = />([\d.]+)\s*(KB|MB|GB)<\/span>/i.exec(row)?.[0].slice(1, -7);
  return { ...location, sha256, size: 0, sizeLabel, published: /<relative-time datetime="([^"]+)"/.exec(row)?.[1] };
}

function validRepo(repo) {
  return typeof repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(repo)
    && repo.split('/').every(part => part !== '.' && part !== '..');
}

function validPack(file) {
  return typeof file === 'string' && /\.basalt$/i.test(file)
    && !/[\\\x00-\x1f]/.test(file)
    && file.split('/').every(part => part && part !== '.' && part !== '..');
}

function modelAssetLocation(repo, revision, path, input = false) {
  if (!validRepo(repo) || typeof revision !== 'string' || !/^[a-f\d]{40}$/i.test(revision) || !(input ? require('./conversion.cjs').safeInput(path) : validPack(path))) return null;
  return { repo, revision, path, url: HF + '/' + repo + '/resolve/' + revision + '/' + path.split('/').map(encodeURIComponent).join('/') };
}

function hfHeaders(token) {
  return token ? { Authorization: 'Bearer ' + token } : {};
}

async function searchModels(request, query, token, adapters=false) {
  const term = query.trim();
  if (validRepo(term)) {
    const { value } = await json(request, HF + '/api/models/' + term, hfHeaders(token));
    return [{ id: term, downloads: value.downloads, gated: value.gated }];
  }
  // Repository search is by name. The file picker verifies the actual pack format.
  const terms = adapters ? [term||'lora'] : term && !/basalt/i.test(term) ? [term + ' basalt', term] : [term || 'basalt'];
  const lists = await Promise.all(terms.map(async search => {
    const params = new URLSearchParams({ search, limit: '40', sort: 'downloads', direction: '-1' });
    if(adapters) params.set('filter','peft');
    const { value } = await json(request, HF + '/api/models?' + params, hfHeaders(token));
    return value;
  }));
  const items = new Map();
  for (const model of lists.flat()) {
    const id = model.id || model.modelId;
    if (validRepo(id) && !items.has(id)) items.set(id, { id, downloads: model.downloads, gated: model.gated });
  }
  return [...items.values()].slice(0, 40);
}

async function getModelFiles(request, repo, token, adapters=false) {
  if (!validRepo(repo)) throw new Error('请输入作者/模型仓库名。');
  const headers = hfHeaders(token);
  const { value: info } = await json(request, HF + '/api/models/' + repo, headers);
  if (!/^[0-9a-f]{40}$/i.test(info.sha)) throw new Error('Hugging Face 未返回有效的模型提交。');
  const files = [];
  let url = HF + '/api/models/' + repo + '/tree/' + info.sha + '?recursive=true';
  const seen = new Set();
  while (url && !seen.has(url)) {
    seen.add(url);
    const { value, headers: responseHeaders } = await json(request, url, headers);
    for (const entry of value) {
      if (entry.type !== 'file') continue;
      const location = modelAssetLocation(repo, info.sha, entry.path, !validPack(entry.path));
      if (!location) continue;
      files.push({
        ...location, size: entry.lfs?.size ?? entry.size ?? 0,
        sha256: /^[a-f\d]{64}$/i.test(entry.lfs?.oid) ? entry.lfs.oid.toLowerCase() : ''
      });
    }
    const next = /<([^>]+)>;\s*rel="next"/.exec(responseHeaders.get('link') ?? '')?.[1];
    const nextUrl = next ? new URL(next, url) : null;
    url = nextUrl?.origin === HF && nextUrl.pathname.startsWith('/api/models/') ? nextUrl.href : null;
  }
  if(adapters) return files.flatMap(file=>{
    if(/\.gguf$/i.test(file.path)) return [[file]];
    if(!/(^|\/)adapter_model\.safetensors$/i.test(file.path)) return [];
    const config=files.find(f=>f.path===file.path.replace(/adapter_model\.safetensors$/i,'adapter_config.json'));
    return config?[[file,config]]:[];
  });
  return [...require('./model-parts.cjs').group(files.filter(f => validPack(f.path))).sort((a,b) => a.path.localeCompare(b.path)), ...require('./conversion.cjs').plans(files)];
}

module.exports = {
  TARGETS, releasePageUrl, compareVersions, parseReleases, getReleases, getRelease, releaseAssetLocation,
  archiveLocation, releaseSource, searchModels, getModelFiles, modelAssetLocation, hfHeaders
};
