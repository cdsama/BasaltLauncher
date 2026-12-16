const { join, dirname } = require('node:path');
const { constants } = require('node:fs');
const { copyFile, lstat, unlink, readFile, mkdir, writeFile, rename, mkdtemp, rm } = require('node:fs/promises');
const { createHash } = require('node:crypto');
const repo = 'jesdga95/basalt';
const entry = 'tools/convert/convert.py';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const allowed = path => /^(?:tools\/(?:gguf_reader|gguf_writer|ggufq|model_file|resplit|tokenizer)\.py|tools\/convert\/(?:arch\/)?(?!test_|glm5next_tiny_pack|mtp_fetch|qwen4_expert_stats)\w+\.py|tools\/convert\/qwen4?-[\w.-]+\.txt|data\/draft-vocab\/qwen4-mtp\.txt)$/.test(path);

async function get(request,url,signal) {
  for (let attempt=0; ; attempt++) {
    signal.throwIfAborted();
    try { return await readAsset(request,url,signal); }
    catch (error) {
      if (attempt >= 2 || /HTTP 4(?!29)/.test(error.message)) throw new Error(url.split('/').at(-1) + ' · ' + error.message);
    }
  }
}

async function readAsset(request, url, signal) {
  const response = await request(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
    redirect:'error', credentials:'omit' });
  if (!response.ok) throw new Error('GitHub HTTP ' + response.status + ' · ' + url);
  const body = Buffer.from(await response.arrayBuffer());
  if (!body.length || body.length > 12*1024*1024 || /^\s*<(?:html|!doctype)/i.test(body.toString('utf8',0,100)))
    throw new Error('下载内容异常：' + url);
  return body;
}

async function inventory(tag, request, signal) {
  try {
    const tree = JSON.parse(await get(request, 'https://api.github.com/repos/' + repo + '/git/trees/' + tag + '?recursive=1',signal));
    if (tree.truncated || !tree.tree?.some(f=>f.path===entry)) throw new Error('目录不完整');
    return { ref:tag, files:tree.tree.filter(f=>f.type==='blob' && allowed(f.path)) };
  } catch {
    signal.throwIfAborted();
    // GitHub public directory pages remain available when the unauthenticated API is rate limited.
    let ref = tag;
    const files = [];
    for (const dir of ['tools/convert','tools/convert/arch','tools','data/draft-vocab']) {
      const response = await request('https://github.com/' + repo + '/tree/' + ref + '/' + dir,
        { signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),credentials:'omit',redirect:'error' });
      if (response.status === 404 && dir !== 'tools/convert') continue;
      if (!response.ok) throw new Error('无法读取官方转换目录 ' + tag + ' · HTTP ' + response.status);
      const html = await response.text();
      const oid = /"currentOid":"([a-f0-9]{40})"/.exec(html)?.[1];
      if (!oid || ref !== tag && oid !== ref) throw new Error('无法确认转换脚本版本。');
      ref = oid;
      const paths = new Set([...html.matchAll(/"path":"([^"]+)"/g)].map(m=>m[1]));
      for (const path of paths) if (dirname(path).replaceAll('\\','/') === dir && allowed(path)) files.push({path});
    }
    return {ref,files};
  }
}

const manifest = '.basalt-launcher-converter.json';

async function existing(path) {
  try { return await lstat(path); }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}

async function checkPath(root,path) {
  if (!allowed(path)) throw new Error('无效的转换文件路径。');
  let current = root;
  for (const part of path.split('/')) {
    current = join(current,part);
    const info = await existing(current);
    if (info?.isSymbolicLink()) throw new Error('转换文件路径包含链接：'+current);
  }
  return current;
}

// Keep files supplied by the engine. Only repair files created by this installer.
async function install(root,source,record,signal) {
  const marker = join(root,manifest);
  const previous = await readFile(marker,'utf8').then(JSON.parse).catch(err=>{
    if (err.code !== 'ENOENT') throw err;
  });
  if (previous && previous.tag !== record.tag) throw new Error('该引擎目录已有其他版本的转换脚本。');
  const hashes = {};
  const owned = [];
  const changes = [];
  for (const [path,hash] of Object.entries(record.hashes)) {
    const dest = await checkPath(root,path);
    const src = await checkPath(source,path);
    if (digest(await readFile(src)) !== hash) throw new Error('转换文件校验失败：'+path);
    const present = await existing(dest);
    const managed = previous?.owned?.includes(path);
    if (present && !managed) {
      hashes[path] = digest(await readFile(dest));
      continue;
    }
    hashes[path] = hash;
    owned.push(path);
    changes.push({src,dest,replace:Boolean(present),path});
  }
  const staging = await mkdtemp(join(root,'.converter-install-'));
  const created = [];
  try {
    // Publish convert.py last so a partial installation cannot be mistaken for a ready tool.
    changes.sort((a,b)=>Number(a.path===entry)-Number(b.path===entry));
    for (const {src,dest,replace,path} of changes) {
      signal?.throwIfAborted();
      await mkdir(dirname(dest),{recursive:true});
      if (replace) {
        const temp = join(staging,'repair');
        await copyFile(src,temp);
        await rename(temp,dest);
      } else {
        await copyFile(src,dest,constants.COPYFILE_EXCL);
        created.push(dest);
      }
      if (digest(await readFile(dest)) !== hashes[path]) throw new Error('安装后校验失败：'+path);
    }
    const tmp = join(staging,'manifest.json');
    await writeFile(tmp,JSON.stringify({tag:record.tag,ref:record.ref,hashes,owned}));
    await rename(tmp,marker);
  } catch (err) {
    for (const path of created) await unlink(path).catch(()=>{});
    throw err;
  } finally { await rm(staging,{recursive:true,force:true}); }
}

async function validCache(folder,tag) {
  try {
    const previous = JSON.parse(await readFile(join(folder,manifest),'utf8'));
    if (previous.tag !== tag || !previous.hashes?.[entry]) return false;
    if (require('./engine-tools.cjs').modern(tag) && !previous.hashes['tools/resplit.py']) return false;
    const entries = Object.entries(previous.hashes);
    const checks = await Promise.all(entries.map(async ([path,hash]) =>
      allowed(path) && digest(await readFile(join(folder,path))) === hash));
    return checks.every(Boolean);
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return false;
    throw error;
  }
}

async function manualFiles(folder,tag,request) {
  if (!/^v?\d+\.\d+\.\d+$/.test(tag)) throw new Error('请先选择引擎版本。');
  let paths;
  if (tag === 'v0.7.3') paths = require('./converter-files-v0.7.3.json');
  else {
    try {
      const cached = JSON.parse(await readFile(join(folder,manifest),'utf8'));
      if (cached.tag === tag && cached.hashes?.[entry]) paths = Object.keys(cached.hashes).filter(allowed);
    } catch { /* Fetch the official list on a cache miss. */ }
    if (!paths) paths = (await inventory(tag,request,AbortSignal.timeout(45000))).files.map(f=>f.path);
  }
  if (!paths.includes(entry)) throw new Error('此版本未找到 convert.py。');
  return paths.sort((a,b)=>a===entry?-1:b===entry?1:a.localeCompare(b));
}

async function ensureConverter(folder, tag, request, signal, report = ()=>{}) {
  if (!/^v?\d+\.\d+\.\d+$/.test(tag)) throw new Error('请先选择官方引擎版本。');
  if (await validCache(folder,tag)) return join(folder,entry);
  report('读取官方脚本清单 ' + tag);
  const {ref,files} = await inventory(tag,request,signal);
  if (!files.some(f=>f.path===entry) || files.length>150) throw new Error('该版本缺少可用的官方转换工具。');
  const staging = await mkdtemp(join(folder,'.download-'));
  const hashes = {};
  let count = 0;
  const queue = [...files];
  async function worker() {
    while (queue.length) {
      signal.throwIfAborted();
      const {path,sha} = queue.shift();
      const bytes = await get(request,'https://raw.githubusercontent.com/' + repo + '/' + ref + '/' + path,signal);
      if (sha && createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') !== sha)
        throw new Error('Git 文件校验失败：'+path);
      await mkdir(dirname(join(staging,path)),{recursive:true});
      await writeFile(join(staging,path),bytes);
      hashes[path] = digest(bytes);
      report('下载转换工具 ' + (++count) + '/' + files.length);
    }
  }
  try {
    const results = await Promise.allSettled(Array.from({length:3},worker));
    const failure = results.find(r=>r.status==='rejected');
    if (failure) throw failure.reason;
    signal.throwIfAborted();
    await install(folder,staging,{tag,ref,hashes},signal);
    return join(folder,entry);
  } finally { await rm(staging,{recursive:true,force:true}); }
}

module.exports = { ensureConverter, allowed, validCache, manualFiles, manifest };
