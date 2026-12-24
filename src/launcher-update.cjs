const { spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const { createWriteStream, promises } = require('original-fs');
const { readFile } = require('node:fs/promises');
const { copyFile, lstat, mkdir, mkdtemp, open, realpath, rm, writeFile } = promises;
const { basename, dirname, extname, isAbsolute, join } = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout: delay } = require('node:timers/promises');
const yauzl = require('yauzl');
const format = require('./update-format.cjs');
const { download } = require('./download.cjs');
const notes = require('../release-notes.json');

const workerPrefix = '.basalt-launcher-update-';
const manifestLimit = 512 * 1024;

async function archiveEntries(zip) {
  if (zip.entryCount > format.maxEntries) throw new Error('更新包包含过多文件。');
  const all = new Map();
  let size = 0;
  for await (const entry of zip.eachEntry()) {
    const directory = entry.fileName.endsWith('/');
    const path = format.packagePath(entry.fileName.replace(/\/$/, ''));
    const type = (entry.externalFileAttributes >>> 16) & 0o170000;
    if ((type && type !== (directory ? 0o040000 : 0o100000)) || (entry.externalFileAttributes & 0x400) ||
        all.has(path.toLowerCase()) || (size += entry.uncompressedSize) > format.maxPayload) {
      throw new Error('更新包包含重复、超限或不受支持的项目。');
    }
    all.set(path.toLowerCase(), { path, entry, directory });
  }

  const wrapper = format.appName + '-' + process.platform + '-' + process.arch;
  const prefix = all.has(format.releaseManifest) ? '' : wrapper + '/';
  const files = new Map();
  for (const { path, entry, directory } of all.values()) {
    if (directory && prefix && path === wrapper) continue;
    if (!path.startsWith(prefix)) throw new Error('更新包目录结构无效。');
    if (!directory) files.set(path.slice(prefix.length), entry);
  }
  return files;
}

async function validateExecutable(path) {
  const file = await open(path, 'r');
  try {
    const header = Buffer.alloc(64);
    const pe = Buffer.alloc(6);
    const { bytesRead } = await file.read(header, 0, header.length, 0);
    if (bytesRead !== header.length || header.toString('ascii', 0, 2) !== 'MZ') throw new Error('更新包中的启动器格式无效。');
    const offset = header.readUInt32LE(60);
    const { bytesRead: length } = await file.read(pe, 0, pe.length, offset);
    if (length !== pe.length || pe.readUInt32LE(0) !== 0x4550 ||
        pe.readUInt16LE(4) !== { x64: 0x8664, arm64: 0xaa64, ia32: 0x014c }[process.arch]) {
      throw new Error('更新包中的启动器架构无效。');
    }
  } finally { await file.close(); }
}

async function verifyAppMetadata(dir, manifest) {
  await validateExecutable(join(dir, format.executable));
  let packageInfo, changes;
  try {
    const app = join(dir, format.packedApp);
    packageInfo = JSON.parse(await readFile(join(app, 'package.json'), 'utf8'));
    changes = format.validateNotes(JSON.parse(await readFile(join(app, 'release-notes.json'), 'utf8')), manifest.version);
  } catch { throw new Error('更新包中的应用版本或更新日志无效。'); }
  if (packageInfo.name !== format.product || packageInfo.version !== manifest.version ||
      packageInfo.main !== 'src/main.cjs' || changes.date !== manifest.date ||
      JSON.stringify(changes.changes) !== JSON.stringify(manifest.changes)) {
    throw new Error('应用标识、版本或更新日志与发布清单不符。');
  }
}

async function unpackUpdate(path, dir, current, expectedVersion) {
  if (typeof path !== 'string' || !isAbsolute(path) || extname(path).toLowerCase() !== '.zip') {
    throw new Error('请选择 Basalt Launcher 的 ZIP 更新包。');
  }
  const info = await lstat(path);
  if (!info.isFile() || info.size > format.maxPayload) throw new Error('更新 ZIP 无法读取或文件过大。');
  const zip = await yauzl.openPromise(path, { lazyEntries: true, autoClose: false, strictFileNames: true });
  try {
    const entries = await archiveEntries(zip);
    const metadata = entries.get(format.releaseManifest);
    if (!metadata || metadata.uncompressedSize > manifestLimit) throw new Error('ZIP 缺少 Basalt Launcher 更新清单。');
    const stream = await zip.openReadStreamPromise(metadata);
    const buffers = [];
    for await (const chunk of stream) buffers.push(chunk);
    const raw = Buffer.concat(buffers);
    let source;
    try { source = JSON.parse(raw.toString('utf8')); }
    catch { throw new Error('无法读取 ZIP 中的更新清单。'); }
    const manifest = format.validateManifest(source, process.platform, process.arch);
    if (expectedVersion && manifest.version !== expectedVersion) throw new Error('ZIP 版本与 GitHub Release 标签不符。');
    if (!format.newerVersion(manifest.version, current)) {
      throw new Error('更新包版本 v' + manifest.version + ' 须高于当前版本 v' + current + '。');
    }
    if (entries.size !== manifest.files.length + 1 || manifest.files.some(file =>
      entries.get(file.path)?.uncompressedSize !== file.size)) throw new Error('ZIP 内容与发布清单不符。');

    for (const file of manifest.files) {
      const dest = join(dir, file.path);
      await mkdir(dirname(dest), { recursive: true });
      const hash = createHash('sha256');
      const check = new Transform({ transform(chunk, _encoding, done) { hash.update(chunk); done(null, chunk); } });
      await pipeline(await zip.openReadStreamPromise(entries.get(file.path)), check, createWriteStream(dest, { flags: 'wx' }));
      if (hash.digest('hex') !== file.sha256) throw new Error('文件完整性校验失败：' + file.path);
    }
    await verifyAppMetadata(dir, manifest);
    await writeFile(join(dir, format.releaseManifest), raw, { flag: 'wx' });
    return { ...manifest, manifestFile: { path: format.releaseManifest, size: raw.length,
      sha256: createHash('sha256').update(raw).digest('hex') } };
  } finally { zip.close(); }
}

async function startWorker(host, script, plan, work) {
  const worker = spawn(host, [script, plan], { detached: true, windowsHide: true, stdio: 'ignore', cwd: dirname(work) });
  await new Promise((resolve, reject) => {
    worker.once('spawn', resolve);
    worker.once('error', reject);
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await lstat(join(work, 'waiting')).catch(() => null)) {
      worker.unref();
      return;
    }
    if (worker.exitCode != null && worker.exitCode !== 0) break;
    await delay(100);
  }
  if (worker.exitCode == null) worker.kill();
  const detail = (await readFile(join(work, 'host-error.txt'), 'utf8').catch(() => '')).trim().slice(-1200);
  throw new Error('无法启动 Windows 更新程序。' + (detail ? '\n' + detail :
    worker.exitCode ? '退出状态 ' + worker.exitCode : '等待启动超时。'));
}

function launcherUpdater(app, dataDir) {
  const resultFile = join(dataDir, 'launcher-update-result.json');
  const version = app.getVersion();
  const canUpdate = app.isPackaged && process.platform === 'win32' &&
    basename(process.execPath).toLowerCase() === format.executable.toLowerCase();
  let candidate;
  let busy = false;
  let online;

  async function cancel() {
    const previous = candidate;
    candidate = undefined;
    if (previous) await rm(previous.dir, { recursive: true, force: true }).catch(() => {});
  }

  async function info() {
    let lastResult;
    try { lastResult = JSON.parse(await readFile(resultFile, 'utf8')); } catch { /* First launch. */ }
    return { ...format.validateNotes(notes, version), canUpdate, lastResult };
  }

  async function prepare(path, expectedVersion) {
    const dir = await mkdtemp(join(app.getPath('temp'), 'basalt-launcher-preview-'));
    try {
      const manifest = await unpackUpdate(path, dir, version, expectedVersion);
      const id = randomUUID();
      candidate = { id, dir, manifest };
      return { id, version: manifest.version, date: manifest.date, changes: manifest.changes, name: basename(path) };
    } catch (error) {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
  }

  function assertAvailable() {
    if (!canUpdate) throw new Error('请从解压后的 Windows 便携版打开更新窗口。');
    if (busy) throw new Error('正在处理另一个更新包。');
  }

  async function inspect(path) {
    assertAvailable();
    busy = true;
    try {
      await cancel();
      return await prepare(path);
    } finally { busy = false; }
  }

  async function downloadRelease(release, request, progress) {
    assertAvailable();
    busy = true;
    const controller = new AbortController();
    const promise = (async () => {
      await cancel();
      const dir = await mkdtemp(join(app.getPath('temp'), 'basalt-launcher-download-'));
      try {
        const path = join(dir, release.asset.name);
        await download(request, release.asset, path, { signal: controller.signal, progress, maxSize: format.maxPayload });
        controller.signal.throwIfAborted();
        progress('checking', 0, 0);
        return await prepare(path, release.version);
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    })();
    online = { controller, promise };
    try { return await promise; }
    finally { online = undefined; busy = false; }
  }

  function stopDownload() {
    online?.controller.abort(new Error('已取消下载更新包。'));
  }

  async function shutdown() {
    stopDownload();
    await online?.promise.catch(() => {});
    await cancel();
  }

  async function apply(id) {
    if (busy || !candidate || id !== candidate.id) throw new Error('请重新校验更新包。');
    busy = true;
    const { dir, manifest } = candidate;
    let work;
    try {
      const root = dirname(await realpath(process.execPath));
      let previous;
      try {
        const installed = JSON.parse(await readFile(join(root, format.releaseManifest), 'utf8'));
        previous = format.validateManifest(installed, process.platform, process.arch);
        if (previous.version !== version) throw new Error('版本不符');
      } catch { throw new Error('当前安装缺少匹配的版本清单。请先解压并运行完整的便携版。'); }
      work = await mkdtemp(join(root, workerPrefix));
      const payload = join(work, 'payload');
      const files = [...manifest.files, manifest.manifestFile];
      for (const file of files) {
        const dest = join(payload, file.path);
        await mkdir(dirname(dest), { recursive: true });
        await copyFile(join(dir, file.path), dest);
        await format.verifyFile(dest, file);
      }
      const plan = join(work, 'plan.json');
      const script = join(work, 'apply.ps1');
      await writeFile(script, await readFile(join(__dirname, 'apply-launcher-update.ps1')));
      await writeFile(plan, JSON.stringify({ root, pid: process.pid, resultFile, version: manifest.version, files,
        oldFiles: [...previous.files.map(file => file.path), format.releaseManifest] }));
      await startWorker(join(root, format.updateHost), script, plan, work);
      await cancel();
      setImmediate(() => app.quit());
    } catch (error) {
      if (work) await rm(work, { recursive: true, force: true }).catch(() => {});
      throw error;
    } finally { busy = false; }
  }

  const flag = '--basalt-launcher-update-ready=';
  const token = process.argv.find(value => value.startsWith(flag))?.slice(flag.length);
  const updating = canUpdate && /^\.basalt-launcher-update-[a-z0-9]{6,32}$/i.test(token || '');
  const diagnosticFile = join(dataDir,'launcher-update-startup.log');
  function progress(step) {
    if (!updating) return;
    try {
      require('original-fs').appendFileSync(diagnosticFile,new Date().toISOString()+' '+version+' '+step+'\n',{mode:0o600});
    } catch { /* Diagnostics must not block startup. */ }
  }
  progress('process started');
  async function acknowledge() {
    if (!updating) return;
    for (let attempt=0; attempt<12; attempt++) {
      try {
        const root = dirname(await realpath(process.execPath));
        const stage = join(root,token);
        if ((await lstat(stage)).isSymbolicLink()) throw new Error('更新目录不允许为链接。');
        const plan = JSON.parse(await readFile(join(stage,'plan.json'),'utf8'));
        if (typeof plan.root!=='string' || root.toLowerCase()!==plan.root.toLowerCase() || plan.version!==version)
          throw new Error('更新目录或目标版本不匹配。');
        const ready = join(stage,'ready');
        try { await writeFile(ready,version,{flag:'wx'}); }
        catch (error) {
          if (error.code!=='EEXIST' || await readFile(ready,'utf8')!==version) throw error;
        }
        progress('ready confirmed');
        return;
      } catch (error) {
        progress('confirmation '+(attempt+1)+' failed · '+(error.code || error.name));
        if (attempt===11 || !['EBUSY','EPERM','EACCES','ENOENT','EMFILE'].includes(error.code)) throw error;
        await delay(350);
      }
    }
  }

  return { progress, updating, info, inspect, downloadRelease, stopDownload, shutdown, cancel: () => busy ? Promise.resolve() : cancel(), apply, acknowledge };
}

module.exports = { launcherUpdater };
