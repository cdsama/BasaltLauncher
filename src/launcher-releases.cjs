const { appName, newerVersion, maxPayload } = require('./update-format.cjs');

const github = 'https://github.com';
const versionTag = /^v?((?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5}))$/;
const githubHeaders = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };

function launcherRepository(input) {
  let url;
  try { url = new URL(String(input ?? '').trim()); } catch { /* Show the same error for all invalid inputs. */ }
  const match = url?.origin === github && !url.username && !url.password && !url.search && !url.hash &&
    /^\/([a-z\d][a-z\d-]{0,38})\/([a-z\d_.-]{1,100})(?:\/releases(?:\/latest)?)?\/?$/i.exec(url.pathname);
  const name = match && match[2].replace(/\.git$/i, '');
  if (!name || name === '.' || name === '..') throw new Error('请输入公开的 GitHub 仓库地址。');
  return github + '/' + match[1] + '/' + name;
}

function updateRelease(repository, tag, date, arch) {
  const version = versionTag.exec(typeof tag === 'string' ? tag : '')?.[1];
  if (!version) throw new Error('GitHub Release 标签须使用 v主版本.次版本.修订号格式。');
  const page = repository + '/releases/tag/' + tag;
  const name = appName + '-' + version + '-windows-' + arch + '.zip';
  const url = repository + '/releases/download/' + tag + '/' + name;
  return { version, page, date: /^\d{4}-\d{2}-\d{2}/.exec(date ?? '')?.[0] || '', name, url };
}

async function fromApi(request, repository, arch) {
  const slug = new URL(repository).pathname;
  const response = await request('https://api.github.com/repos' + slug + '/releases/latest',
    { headers: githubHeaders, signal: AbortSignal.timeout(15000) });
  if (!response.ok) return null;
  const published = await response.json();
  if (published.draft || published.prerelease) return null;
  const { name, url, ...release } = updateRelease(repository, published.tag_name, published.published_at, arch);
  const asset = published.assets?.find(item => item.name === name && item.browser_download_url?.toLowerCase() === url.toLowerCase() &&
    Number.isSafeInteger(item.size) && item.size > 0 && item.size <= maxPayload);
  return { ...release, asset: asset ? { name, url, size: asset.size,
    sha256: /^sha256:([a-f\d]{64})$/i.exec(asset.digest)?.[1]?.toLowerCase() ?? '' } : null };
}

async function fromPage(request, repository, arch) {
  const latest = await request(repository + '/releases/latest', { signal: AbortSignal.timeout(15000) });
  if (latest.status === 404 || latest.url?.replace(/\/$/, '').toLowerCase() === (repository + '/releases').toLowerCase()) {
    await latest.body?.cancel();
    return null;
  }
  if (!latest.ok) throw new Error('GitHub Releases 返回 HTTP ' + latest.status + '。');
  const html = await latest.text();
  const canonical = /<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/i.exec(html)?.[1];
  const prefix = repository + '/releases/tag/';
  const tag = [latest.url, canonical].find(url => url?.toLowerCase().startsWith(prefix.toLowerCase()))?.slice(prefix.length);
  if (!tag) {
    if (latest.url?.toLowerCase() === (repository + '/releases/latest').toLowerCase() &&
        /no releases|there aren.t any releases/i.test(html)) return null;
    throw new Error('无法识别 GitHub Releases 的最新版本。');
  }
  const date = /<relative-time\b[^>]*datetime="([^"]+)"/i.exec(html)?.[1];
  const { name, url, ...release } = updateRelease(repository, tag, date, arch);
  const assets = await request(repository + '/releases/expanded_assets/' + tag, { signal: AbortSignal.timeout(15000) });
  if (!assets.ok) throw new Error('GitHub 发行资产列表返回 HTTP ' + assets.status + '。');
  const link = 'href="' + new URL(url).pathname.toLowerCase() + '"';
  const row = (await assets.text()).split('</li>').find(item => item.toLowerCase().includes(link));
  return { ...release, asset: row ? { name, url, size: 0,
    sha256: /sha256:([a-f\d]{64})/i.exec(row)?.[1]?.toLowerCase() ?? '' } : null };
}

async function checkLauncherRelease(request, source, current, arch = process.arch) {
  const repository = launcherRepository(source);
  let release;
  try { release = await fromApi(request, repository, arch); } catch { /* Use the release page if the API is unavailable. */ }
  release ??= await fromPage(request, repository, arch);
  if (!release) return { status: 'empty' };
  const { version, date, page, asset } = release;
  if (!newerVersion(version, current)) return { status: 'current', version, date, page };
  return { status: asset ? 'available' : 'no-package', version, date, page, asset };
}

module.exports = { launcherRepository, checkLauncherRelease };
