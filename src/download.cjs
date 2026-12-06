const { createReadStream, createWriteStream } = require('node:fs');
const { stat, mkdir, rm, rename } = require('node:fs/promises');
const { dirname } = require('node:path');
const { Transform, Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');

function createTransferMeter(previous, now = () => performance.now()) {
  const elapsedBefore = previous?.elapsedMs ?? 0;
  const bytesBefore = previous?.transferredBytes ?? 0;
  const samples = [];
  let startedAt;
  let initialBytes;
  let elapsedMs = elapsedBefore;
  let transferredBytes = bytesBefore;
  let averageSpeed = previous?.averageSpeed ?? null;

  return (phase, bytes, total) => {
    let currentSpeed = null;
    let remainingMs = null;
    if (phase === 'downloading') {
      const time = now();
      startedAt ??= time;
      initialBytes ??= bytes;
      elapsedMs = elapsedBefore + time - startedAt;
      transferredBytes = bytesBefore + Math.max(0, bytes - initialBytes);
      averageSpeed = elapsedMs > 0 && transferredBytes > 0 ? transferredBytes * 1000 / elapsedMs : null;

      samples.push({ time, bytes });
      while (samples.length > 2 && samples[1].time <= time - 4000) samples.shift();
      const oldest = samples[0];
      const sampleMs = time - oldest.time;
      if (sampleMs >= 500) currentSpeed = Math.max(0, (bytes - oldest.bytes) * 1000 / sampleMs);
      if (total > 0 && currentSpeed > 0) remainingMs = Math.max(0, total - bytes) * 1000 / currentSpeed;
    }
    return { elapsedMs, transferredBytes, averageSpeed, currentSpeed, remainingMs };
  };
}

async function fileSize(file) {
  try { return (await stat(file)).size; }
  catch (error) {
    if (error.code === 'ENOENT') return 0;
    throw error;
  }
}

async function verify(file, expected, signal) {
  if (!expected) return true;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { signal })) hash.update(chunk);
  return hash.digest('hex') === expected;
}

async function responseFor(request, url, headers, signal) {
  let target = new URL(url);
  let copiedHeaders = { ...headers };
  for (let i = 0; i < 10; i++) {
    const response = await request(target.href, { headers: copiedHeaders, signal, redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (!location) throw new Error('下载重定向缺少目标地址。');
    const next = new URL(location, target);
    if (next.protocol !== 'https:' || next.username || next.password) throw new Error('下载重定向地址无效。');
    if (next.origin !== target.origin) delete copiedHeaders.Authorization;
    target = next;
  }
  throw new Error('下载重定向次数过多。');
}

async function download(request, asset, destination, { headers = {}, signal, progress, maxSize = Infinity }) {
  await mkdir(dirname(destination), { recursive: true });
  signal.throwIfAborted();
  const existing = await fileSize(destination);
  if (existing && (asset.size ? asset.size === existing : asset.sha256)) {
    progress('verifying', existing, existing);
    if (await verify(destination, asset.sha256, signal)) return;
  }
  const partial = destination + '.part';
  let offset = await fileSize(partial);
  if (asset.size && offset > asset.size) {
    await rm(partial, { force: true });
    offset = 0;
  }

  // A pause during verification leaves a complete partial that can be verified on resume.
  if (!asset.size || offset !== asset.size) {
    const inactivity = new AbortController();
    const downloadSignal = AbortSignal.any([signal, inactivity.signal]);
    let timer;
    function resetTimeout() {
      clearTimeout(timer);
      timer = setTimeout(() => inactivity.abort(new Error('下载 90 秒无数据，请重试。')), 90000);
    }
    resetTimeout();
    try {
      const requestHeaders = { ...headers, 'Accept-Encoding': 'identity' };
      if (offset) requestHeaders.Range = 'bytes=' + offset + '-';
      const response = await responseFor(request, asset.url, requestHeaders, downloadSignal);
      const range = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(response.headers.get('content-range') ?? '');
      if (response.status === 416 && offset && response.headers.get('content-range') === 'bytes */' + offset) {
        await response.body?.cancel();
      } else if (response.status === 200 || (response.status === 206 && offset && range && Number(range[1]) === offset)) {
        if (response.status === 200) offset = 0;
        const length = Number(response.headers.get('content-length') ?? 0);
        const total = asset.size || (range?.[3] && Number(range[3])) || (length ? offset + length : 0);
        if (!response.body) throw new Error('下载响应没有文件内容。');
        const output = createWriteStream(partial, { flags: offset ? 'a' : 'w' });
        const report = () => progress('downloading', offset + output.bytesWritten, total);
        let receivedBytes = offset;
        const meter = new Transform({
          transform(chunk, _encoding, callback) {
            receivedBytes += chunk.length;
            if (receivedBytes > maxSize) {
              callback(new Error('下载文件超过大小上限。'));
              return;
            }
            resetTimeout();
            callback(null, chunk);
          }
        });
        report();
        const ticker = setInterval(report, 500);
        try {
          await pipeline(Readable.fromWeb(response.body), meter, output, { signal: downloadSignal });
        } finally {
          clearInterval(ticker);
          report();
        }
        const received = offset + output.bytesWritten;
        if (total && received !== total) {
          if (received > total) await rm(partial, { force: true });
          throw new Error('下载长度不完整，请重试。');
        }
        offset = received;
      } else {
        await response.body?.cancel();
        if (response.status === 416 && offset) await rm(partial, { force: true });
        throw new Error('下载服务器返回 HTTP ' + response.status + '。请重试。');
      }
    } catch (error) {
      if (inactivity.signal.aborted) throw inactivity.signal.reason;
      throw error;
    } finally { clearTimeout(timer); }
  }

  signal.throwIfAborted();
  if (!offset || (asset.size && offset !== asset.size)) throw new Error('下载文件长度不正确。');
  progress('verifying', offset, asset.size || offset);
  if (!await verify(partial, asset.sha256, signal)) {
    await rm(partial, { force: true });
    throw new Error('SHA-256 校验失败。请重新下载。');
  }
  signal.throwIfAborted();
  await rename(partial, destination);
}

module.exports = { createTransferMeter, download, fileSize, verify };
