const { createHash } = require('node:crypto');
const { readFile, readdir } = require('node:fs/promises');
const { basename, isAbsolute, join } = require('node:path');
const { modelAssetLocation, releaseAssetLocation, releaseSource } = require('./catalog.cjs');
const { createTransferMeter, fileSize } = require('./download.cjs');

function modelKey({ repo, revision, path }) {
  return createHash('sha256').update(JSON.stringify([repo, revision, path])).digest('hex').slice(0, 24);
}

function modelFilename(id, path) {
  return id + '-' + path.split('/').at(-1).replace(/[<>:"/\\|?*]/g, '_').slice(-130);
}

function size(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function savedAsset(location, value) {
  if (!location || !value) return null;
  return {
    ...location, size: size(value.size),
    sha256: typeof value.sha256 === 'string' && /^[a-f\d]{64}$/i.test(value.sha256) ? value.sha256.toLowerCase() : ''
  };
}

async function savedBytes(path, fallback) {
  try { return await fileSize(path + '.part') || await fileSize(path); }
  catch { return size(fallback); }
}

async function restoreTransfer(record, { downloadsDir, modelDir, installed, models }) {
  if (!record || typeof record !== 'object') return null;
  const { id, kind, tag } = record;
  let asset;
  let destination;
  let label;
  let finished;
  if (kind === 'release') {
    const location = releaseAssetLocation(tag);
    if (!location || id !== 'release:' + tag) return null;
    asset = savedAsset(location, record.asset);
    if (asset && record.asset.url && record.asset.url !== location.url) {
      try {
        const source = releaseSource(record.asset.url);
        if (source.tag !== tag || source.official) return null;
        asset.url = source.url;
      } catch { return null; }
    }
    if (!asset?.sha256) asset = null;
    destination = join(downloadsDir, location.name);
    label = location.name;
    finished = installed.includes(tag);
  } else if(kind==='adapter'){
    if(!modelDir||!Array.isArray(record.asset?.files))return null;
    const files=record.asset.files.map(f=>savedAsset(modelAssetLocation(f.repo,f.revision,f.path,true),f));
    if(!files.length||files.some(f=>!f||!/(\.gguf$|^adapter_(config\.json|model\.safetensors)$)/i.test(basename(f.path)))||
      createHash('sha256').update(files[0].url).digest('hex')!==id)return null;
    destination=join(modelDir,'adapters',id);
    label='适配器 · '+files[0].path;
    asset={files,size:files.reduce((n,f)=>n+f.size,0)};
  } else if (kind === 'conversion') {
    const source = record.asset;
    if (!Array.isArray(source?.inputs) || typeof record.destination !== 'string' || !isAbsolute(record.destination)) return null;
    const inputs = source.inputs.map(f => savedAsset(modelAssetLocation(source.repo, source.revision, f.path, true), f));
    if (inputs.includes(null)) return null;
    [asset] = require('./conversion.cjs').plans(inputs);
    if (!asset || modelKey(asset) !== id || basename(record.destination) !== id + '-source') return null;
    if (source.sourceOnly) asset.sourceOnly = true;
    destination = record.destination;
    label = asset.path;
    finished = models.some(m => m.id === 'converted-' + id && !m.missing);
  } else if (kind === 'model') {
    if (typeof id !== 'string' || !/^[a-f\d]{24}$/.test(id) ||
        typeof record.destination !== 'string' || !isAbsolute(record.destination)) return null;
    const name = basename(record.destination);
    if (!name.startsWith(id + '-') || !/\.basalt$/i.test(name)) return null;
    const source = record.asset;
    const location = source && modelAssetLocation(source.repo, source.revision, source.path);
    if (location && (modelKey(location) !== id || modelFilename(id, location.path) !== name)) return null;
    asset = savedAsset(location, source);
    if (asset && Array.isArray(source.parts)) {
      const parts = source.parts.map(f=>savedAsset(modelAssetLocation(source.repo,source.revision,f.path),f));
      if (parts.includes(null)) return null;
      const [pack] = require('./model-parts.cjs').group(parts);
      if (!pack?.parts || pack.parts.length!==parts.length || pack.path!==asset.path) return null;
      asset=pack;
    }
    destination = record.destination;
    label = asset ? asset.path.split('/').at(-1) : name.slice(id.length + 1);
    finished = models.some(model => model.id === id && !model.missing);
  } else return null;

  const phase = finished || record.phase === 'done' ? 'done' : record.phase === 'error' ? 'error' : 'paused';
  const total = asset?.size || size(record.total);
  const bytes = phase === 'done' ? total || size(record.bytes)
    : ['adapter','conversion'].includes(kind) ? size(record.bytes) : await savedBytes(destination, record.bytes);
  const elapsedMs = Number.isFinite(record.metrics?.elapsedMs) ? Math.max(0, record.metrics.elapsedMs) : 0;
  const transferredBytes = size(record.metrics?.transferredBytes);
  const averageSpeed = elapsedMs > 0 && transferredBytes > 0 ? transferredBytes * 1000 / elapsedMs : null;
  return {
    id, kind, tag, phase, label, total, bytes, destination, asset,
    error: phase === 'error' ? String(record.error ?? '').slice(0, 1000) : '',
    metrics: createTransferMeter({ elapsedMs, transferredBytes, averageSpeed })(phase)
  };
}

async function partialNames(directory) {
  try {
    const names = await readdir(directory, { withFileTypes: true });
    return names.filter(item => item.isFile() && item.name.endsWith('.part')).map(item => item.name.slice(0, -5));
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) return [];
    throw error;
  }
}

async function legacyRecords({ downloadsDir, modelDir }) {
  const [archives, packs] = await Promise.all([partialNames(downloadsDir), partialNames(modelDir)]);
  return [
    ...archives.flatMap(name => {
      const tag = /^basalt-(v?\d+\.\d+\.\d+)-/.exec(name)?.[1];
      return releaseAssetLocation(tag)?.name === name ? [{ kind: 'release', id: 'release:' + tag, tag }] : [];
    }),
    ...packs.flatMap(name => {
      const id = /^([a-f\d]{24})-.+\.basalt$/i.exec(name)?.[1];
      return id ? [{ kind: 'model', id, destination: join(modelDir, name) }] : [];
    })
  ];
}

async function loadTransfers(path, directories) {
  let records;
  let migrated = false;
  try {
    records = JSON.parse(await readFile(path, 'utf8'));
    if (!Array.isArray(records)) throw new Error('下载任务记录格式无效。');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    records = await legacyRecords(directories);
    migrated = true;
  }
  const results = await Promise.all(records.map(record => restoreTransfer(record, directories)));
  return { entries: results.filter(Boolean), migrated };
}

module.exports = { loadTransfers, modelFilename, modelKey };
