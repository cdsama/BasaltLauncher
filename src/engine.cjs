const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { stat, readdir, mkdir, rm, rename, writeFile } = require('node:fs/promises');
const { createServer } = require('node:net');
const { delimiter, join } = require('node:path');
const { performance } = require('node:perf_hooks');
const { setTimeout: delay } = require('node:timers/promises');
const { buildTestBody, normalizeToolLimits } = require('./test-request.cjs');

const windows = process.platform === 'win32';
const binary = windows ? 'basalt.exe' : 'basalt';

async function isFile(path) {
  try { return (await stat(path)).isFile(); } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
}

function run(program, args, { cwd, log, signal, timeout, env, includeStderr = false, capture = Infinity, accepted = [0] } = {}) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let expired = false;
    const child = spawn(program, args, {
      cwd, env, windowsHide: true, shell: false, detached: !windows, stdio: ['ignore', 'pipe', 'pipe']
    });
    const abort = () => { void terminate(child); };
    signal?.addEventListener('abort', abort, { once: true });
    const timer = timeout && setTimeout(() => { expired = true; abort(); }, timeout);
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout = (stdout + chunk).slice(-capture); log?.(chunk); });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-capture); log?.(chunk); });
    child.once('error', reject);
    child.once('close', (code, endingSignal) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) reject(signal.reason);
      else if (expired) reject(new Error(program + ' 执行超时。'));
      else if (accepted.includes(code)) resolve(includeStderr ? stdout + '\n' + stderr : stdout);
      else reject(new Error((code===78 ? '引擎拒绝配置（78）。请在启动配置中运行检查配置和显存规划。\n' : '') +
        (program+' 退出，状态 '+(code??endingSignal)+' · '+(stderr||stdout).trim().split(/\r?\nbasalt serve --config/)[0].slice(-1800))));
    });
  });
}

async function engineEnvironment() {
  if (!windows) return undefined;
  const roots = [process.env.CUDA_PATH, ...Object.entries(process.env)
    .filter(([key]) => /^CUDA_PATH_V13_/i.test(key)).map(([, value]) => value)].filter(Boolean);
  const runtimePaths = [];
  for (const root of new Set(roots)) {
    for (const directory of [join(root, 'bin', 'x64'), join(root, 'bin')]) {
      if (await isFile(join(directory, 'cublas64_13.dll')) && await isFile(join(directory, 'cublasLt64_13.dll'))) runtimePaths.push(directory);
    }
  }
  if (!runtimePaths.length) return undefined;
  const env = { ...process.env };
  const key = Object.keys(env).find(name => name.toLowerCase() === 'path') || 'Path';
  env[key] = [...runtimePaths, env[key] || ''].join(delimiter);
  return env;
}

async function terminate(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (windows) {
    const utility = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    await new Promise(resolve => {
      const killer = spawn(utility, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      killer.once('error', () => { child.kill(); resolve(); });
      killer.once('exit', code => {
        if (code !== 0) child.kill();
        resolve();
      });
    });
    return;
  }
  try { process.kill(-child.pid, 'SIGTERM'); } catch { return; }
  await delay(1800);
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* The process group has exited. */ }
}

async function usesUv(root) {
  return await isFile(join(root, 'uv.lock')) && await isFile(join(root, 'pyproject.toml'));
}

async function executableIn(root) {
  const executable = join(root, 'bin', binary);
  return await isFile(executable) && (await usesUv(root) || await isFile(join(root, 'requirements.txt'))) ? executable : null;
}

async function extractRelease(archive, destination, signal, log) {
  const staging = destination + '.staging';
  const tar = windows ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  try {
    const entries = (await run(tar, ['-tf', archive], { signal, timeout: 120000 })).split(/\r?\n/).filter(Boolean);
    if (!entries.length || entries.some(entry => {
      const name = entry.replaceAll('\\', '/');
      return name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.split('/').includes('..');
    })) throw new Error('发行包目录结构无效。');
    await run(tar, ['-xf', archive, '-C', staging], { signal, log, timeout: 180000 });
    let root = staging;
    if (!await executableIn(root)) {
      const contents = await readdir(staging, { withFileTypes: true });
      for (const entry of contents) {
        if (entry.isDirectory() && await executableIn(join(staging, entry.name))) {
          root = join(staging, entry.name);
          break;
        }
      }
    }
    if (!await executableIn(root)) throw new Error('发行包中缺少 bin/basalt 或依赖文件（uv.lock + pyproject.toml / requirements.txt）。');
    signal.throwIfAborted();
    await rename(root, destination);
    return join(destination, 'bin', binary);
  } finally { await rm(staging, { recursive: true, force: true }); }
}

async function findPython(customPath, signal) {
  const candidates = customPath ? [[customPath, []]] : windows
    ? [['py.exe', ['-3']], ['python.exe', []]]
    : [['python3', []], ['python3.12', []], ['python3.13', []], ['python3.14', []]];
  for (const [exe, prefix] of candidates) {
    try {
      const output = await run(exe, [...prefix, '-c', 'import sys; print(int(sys.version_info >= (3,12)))'],
        { signal, timeout: 7000 });
      if (output.trim() === '1') return [exe, prefix];
    } catch { signal?.throwIfAborted(); }
  }
  throw new Error('找不到 Python 3.12 或更高版本。安装 Python 后重试，或在设置中选择 python 可执行文件。');
}

async function preparePython(root, customPath, signal, log) {
  const environment = join(root, '.venv');
  const python = windows ? join(environment, 'Scripts', 'python.exe') : join(environment, 'bin', 'python');
  const ready = join(environment, '.basalt-desktop-ready');
  if (await usesUv(root)) {
    const { readFile } = require('node:fs/promises');
    const digest = require('node:crypto').createHash('sha256').update(await readFile(join(root,'uv.lock')))
      .update(await readFile(join(root,'pyproject.toml'))).update(customPath || '').digest('hex');
    if (await isFile(python) && await readFile(ready,'utf8').catch(()=>'') === digest) return;
    const local = join(root,'.launcher-uv',windows ? 'bin/uv.exe' : 'bin/uv');
    const scripts = join(root,'.launcher-uv','Scripts','uv.exe');
    const localUv = async () => await isFile(local) ? local : windows && await isFile(scripts) ? scripts : null;
    let uv = await localUv() || 'uv';
    const options = {cwd:root,signal,log,timeout:900000};
    try { await run(uv,['--version'],{signal,timeout:10000}); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const [program,prefix] = await findPython(customPath,signal);
      log('正在为此引擎安装 uv…\n');
      await run(program,[...prefix,'-m','pip','install','--target',join(root,'.launcher-uv'),'uv'],options);
      uv = await localUv();
      if (!uv) throw new Error('未找到 uv，请安装 uv 后重试。');
    }
    log('正在按 uv.lock 同步独立环境…\n');
    await run(uv,['sync','--frozen',...(customPath ? ['--python',customPath] : [])],
      {...options, env:{...process.env, UV_PROJECT_ENVIRONMENT:environment}});
    if (!await isFile(python)) throw new Error('uv 未创建引擎 Python 环境。');
    await writeFile(ready,digest);
    return;
  }
  if (await isFile(python) && await isFile(ready)) return;
  const [program, prefix] = await findPython(customPath, signal);
  log('正在初始化 Basalt 的 Python 环境…\n');
  await run(program, [...prefix, '-m', 'venv', environment], { cwd: root, signal, log, timeout: 120000 });
  await run(python, ['-m', 'pip', '--disable-pip-version-check', 'install', '-r', 'requirements.txt'],
    { cwd: root, signal, log, timeout: 900000 });
  await writeFile(ready, '');
}

function checkPort(host, port) {
  return new Promise((resolve, reject) => {
    const socket = createServer();
    socket.once('error', error => reject(new Error(
      error.code === 'EADDRINUSE' ? '端口 ' + port + ' 已被占用。请更换端口。' : '无法监听端口 ' + port + ' · ' + error.code)));
    socket.listen({ host, port, exclusive: true }, () => socket.close(resolve));
  });
}

async function apiJson(runtime, path, signal) {
  const response = await fetch(runtime.url + path, {
    headers: runtime.apiHeaders, signal: AbortSignal.any([signal, AbortSignal.timeout(2100)]), redirect: 'error'
  });
  if (!response.ok && !(path === '/health' && response.status === 503)) {
    const error = new Error('HTTP ' + response.status);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function readServiceMetrics(runtime) {
  const metrics = await apiJson(runtime, '/metrics', runtime.controller.signal);
  const gpu = metrics.hardware?.gpus?.[0];
  const vram = Number.isFinite(gpu?.mem_used) && gpu.mem_used >= 0 && Number.isFinite(gpu.mem_total) && gpu.mem_total > 0
    ? { name: gpu.name || '', used: gpu.mem_used, total: gpu.mem_total } : null;
  const rawLimit = metrics.engine?.max_context;
  const contextLimit = Number.isSafeInteger(rawLimit) && rawLimit > 0 ? rawLimit : null;
  return { vram, contextLimit };
}

async function modelList(runtime,signal) {
  const result = await apiJson(runtime,'/models',signal).catch(error=>{
    if (error.status !== 404) throw error;
    return apiJson(runtime,'/v1/models',signal);
  });
  const rows = Array.isArray(result) ? result : result.data ?? result.models;
  if (!Array.isArray(rows)) throw new Error('模型列表格式无效。');
  return rows.filter(m=>typeof m?.id==='string' && m.id).map(m=>({
    ...(Array.isArray(m.architecture?.input_modalities)?{inputs:m.architecture.input_modalities}:{}),
    ...(Array.isArray(m.kv?.supported)?{kv:m.kv.supported,defaultKv:m.kv.default}:{}),
    id:m.id, ...(m.reasoning ? {reasoning:m.reasoning} : {}), ...(m.asleep ? {asleep:true} : {}), ...(m.basalt?.gpu_ids ? {gpus:m.basalt.gpu_ids} : {}), status:typeof m.status==='string' ? m.status : m.status?.value || '',
    contextLength:Number.isSafeInteger(m.context_length) ? m.context_length : null,
    error:String(m.status?.error || m.error?.message || m.error || '').slice(0,500)
  }));
}

async function loadModel(runtime,id) {
  const signal = AbortSignal.any([runtime.controller.signal,AbortSignal.timeout(900000)]);
  const headers = {...runtime.apiHeaders,'Content-Type':'application/json'};
  for (const path of ['/models/load','/v1/load']) {
    const response = await fetch((runtime.webUrl || runtime.url)+path,{method:'POST',headers,body:JSON.stringify({model:id}),signal,redirect:'error'});
    if (response.status===404 && path==='/models/load') continue;
    const data = await response.json().catch(()=>null);
    if (!response.ok || data?.error) throw new Error(String(data?.error?.message || data?.error || '加载模型失败 · HTTP '+response.status).slice(0,500));
    break;
  }
  // Some servers acknowledge the swap before loading finishes.
  while (true) {
    const rows = await modelList(runtime,signal);
    const target = rows.find(m=>m.id===id);
    if (!target || target.status==='failed') throw new Error(target?.error || '模型不存在或加载失败。');
    if (target.status==='loaded' || !target.status) return rows;
    await delay(700,null,{signal});
  }
}

function selectModel(models,health,runtime) {
  const loaded = models.find(m=>m.id===runtime.alias && m.status==='loaded') || models.find(m=>m.id===health.model && m.status==='loaded') ||
    models.find(m=>m.status==='loaded') ||
    (health.loaded && !health.loading && models.find(m=>m.id===health.model || (!health.model && models.length===1)));
  const model = loaded || models.find(m=>m.status==='loading') ||
    models.find(m=>m.id===runtime.alias && m.status!=='failed') ||
    models.find(m=>m.id===runtime.configuredAlias && m.status!=='failed') ||
    models.find(m=>m.status!=='failed') || models[0];
  return {model,loaded};
}

async function watchEngine(runtime, update) {
  const { signal } = runtime.controller;
  let misses = 0;
  while (!signal.aborted) {
    try {
      const revision = runtime.modelRevision;
      const models = await modelList(runtime,signal);
      const health = await apiJson(runtime, '/health', signal).catch(() => ({}));
      signal.throwIfAborted();
      const {model,loaded} = selectModel(models,health,runtime);
      if (!model) throw new Error('模型列表中没有当前模型。');
      const status = model.status;
      const ready = !['starting','failed','loading'].includes(status) &&
        (health.loaded !== false || runtime.lazy || status === 'loaded');
      if (revision === runtime.modelRevision && !runtime.switchingTo) {
        runtime.alias = model.id;
        runtime.loadedAlias = loaded?.id || '';
        update({
          phase: status === 'failed' ? 'error' : ready ? 'running' : 'loading',
          ...(health.queue_limits ? {queue:health.queue_limits} : {}), reachable:true, availableModels:models, testAlias:model.id, loadedModel:runtime.loadedAlias,
          detail:status==='failed' ? model.error || '模型检查失败，请查看日志。' : '',
          load:Number.isFinite(health.load?.percent) ? health.load.percent : null
        });
      }
      misses = 0;
    } catch {
      if (signal.aborted) return;
      if (!runtime.switchingTo && ++misses >= 3) {
        runtime.loadedAlias = '';
        update({ phase: 'loading', reachable:false, availableModels:[], testAlias:'', loadedModel: '', detail: '正在等待 Basalt API 响应。', load: null });
      }
    }
    await delay(1400, null, { signal }).catch(() => {});
  }
}

async function streamTest(runtime, input, signal, emit) {
  const body = await buildTestBody(runtime, input, signal);
  const started = performance.now();
  let first = null;
  let thinkingStart = null;
  let thinkingDuration = 0;
  function finishThinking(now) {
    if (thinkingStart === null) return;
    thinkingDuration += now - thinkingStart;
    thinkingStart = null;
  }
  let output = '';
  let reasoning = '';
  let usage, timings;
  let finish;
  const toolCalls = new Map();
  const mergedDelta = {};
  let choiceIndex;
  const { maxToolReply, maxToolArgKi } = normalizeToolLimits(input.toolLimits);
  const maxArgumentChars = maxToolArgKi * 1024;
  let omittedToolCalls = false;
  const response = await fetch(runtime.url + '/v1/chat/completions', {
    method: 'POST', headers: { ...runtime.apiHeaders, 'Content-Type': 'application/json' }, signal, redirect: 'error', body
  });
  if (!response.ok) {
    const retry = response.headers.get('retry-after');
    const queue = response.status===429 ? '服务排队已满' : response.status===503 && retry ? '服务排队超时' : '';
    throw new Error(['HTTP '+response.status,queue,retry && 'Retry-After '+retry,await response.text()].filter(Boolean).join(' · ').slice(0,900));
  }
  if (!response.body) throw new Error('Basalt 未返回流式响应。');
  let buffer = '';
  const decoder = new TextDecoder();
  function consume(line) {
    if (!line.startsWith('data:')) return;
    const value = line.slice(5).trim();
    if (!value || value === '[DONE]') return;
    const data = JSON.parse(value);
    if (data.error) throw new Error(data.error.message || String(data.error));
    const choice = data.choices?.[0];
    const delta = choice?.delta;
    choiceIndex ??= choice?.index;
    for (const key of ['role', 'content', 'reasoning_content', 'reasoning']) {
      if (!delta || !Object.hasOwn(delta, key)) continue;
      const part = delta[key];
      if (typeof part === 'string' && key !== 'role') mergedDelta[key] = (mergedDelta[key] ?? '') + part;
      else if (mergedDelta[key] == null) mergedDelta[key] = part;
    }
    if (Array.isArray(delta?.tool_calls)) mergedDelta.tool_calls = [];
    const content = delta?.content || '';
    const thought = delta?.reasoning_content || delta?.reasoning || '';
    const fragments = Array.isArray(delta?.tool_calls) ? delta.tool_calls : [];
    for (const [position, call] of fragments.entries()) {
      if (!call || typeof call !== 'object') continue;
      const index = Number.isSafeInteger(call.index) && call.index >= 0 ? call.index : position;
      if (!toolCalls.has(index)) {
        if (toolCalls.size >= maxToolReply) { omittedToolCalls = true; continue; }
        toolCalls.set(index, { id: '', type: 'function', function: { name: '', arguments: '' } });
      }
      const item = toolCalls.get(index);
      if (item.problem) continue;
      if (typeof call.id === 'string' && call.id !== item.id) item.id += call.id;
      if (typeof call.function?.name === 'string' && call.function.name !== item.function.name) item.function.name += call.function.name;
      const nextArgs = typeof call.function?.arguments === 'string' ? call.function.arguments : '';
      if (item.id.length > 128 || item.function.name.length > 64 || item.function.arguments.length + nextArgs.length > maxArgumentChars) {
        item.problem = 'Tool call exceeds the configured argument limit. Split the action into smaller calls.';
        item.id = item.id.slice(0, 128);
        item.function.name = item.function.name.slice(0, 64);
        item.function.arguments = '{}';
      } else item.function.arguments += nextArgs;
    }
    if (content || thought || fragments.length || choice?.finish_reason) {
      const now = performance.now();
      if (content || thought || fragments.length) first ??= now;
      if (thought) thinkingStart ??= now;
      if (content || fragments.length || choice?.finish_reason) finishThinking(now);
    }
    if (content || thought) {
      output += content;
      reasoning += thought;
      emit({ content, reasoning: thought, ttft: first - started });
    }
    usage = data.usage || usage;
    if (data.timings) timings = {...timings,...data.timings};
    finish = choice?.finish_reason || finish;
  }
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n')) !== -1) {
      consume(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
    }
  }
  consume(buffer + decoder.decode());
  if (!output && !reasoning && !toolCalls.size && !omittedToolCalls) throw new Error('Basalt 未返回正文、思考或工具调用 · finish_reason='+(finish || '未知')+(finish==='length'?'，已达到生成限制，未完成的工具调用可能被引擎丢弃。':''));
  // Keep the model's arguments and IDs before validation or generating fallback IDs.
  if (mergedDelta.tool_calls) {
    for (const [index, call] of toolCalls) {
      mergedDelta.tool_calls.push({ index, id: call.id, type: call.type,
        function: { name: call.function.name, arguments: call.problem ? '[omitted: argument limit]' : call.function.arguments } });
    }
  }
  const mergedResponse = { choices: [{ index: choiceIndex, delta: mergedDelta, finish_reason: finish }], usage, ...(timings?{timings}:{}) };
  const seenIds = new Set();
  const calls = [...toolCalls.values()].map(call => {
    if (!/^[\w-]+$/.test(call.id) || seenIds.has(call.id)) call.id = 'call_' + randomUUID();
    seenIds.add(call.id);
    if (finish==='length') call.problem='生成达到长度限制，已阻止执行可能不完整的工具调用。';
    if (!/^[\w-]{1,64}$/.test(call.function.name)) {
      call.function.name = 'unknown_tool';
      call.function.arguments = '{}';
      call.problem ||= 'Invalid tool name. Choose an available tool and retry.';
    }
    call.function.arguments ||= '{}';
    if (!call.problem) {
      try { JSON.parse(call.function.arguments); } catch {
        call.problem = 'The arguments were incomplete or not valid JSON. Retry with fewer or smaller arguments.';
        call.function.arguments = '{}';
      }
    }
    return call;
  });
  const ended = performance.now();
  finishThinking(ended);
  return {
    timings, thinkingDuration, mergedResponse, output, reasoning, finish, toolCalls: calls, omittedToolCalls, duration: ended - started, ttft: first === null ? null : first - started,
    promptTokens: usage?.prompt_tokens ?? null, completionTokens: usage?.completion_tokens ?? null,
    rate: usage?.completion_tokens > 1 && ended > first ? (usage.completion_tokens - 1) * 1000 / (ended - first) : null
  };
}

module.exports = {
  isFile, run, terminate, executableIn, extractRelease,
  usesUv, findPython, preparePython, checkPort, modelList, loadModel, selectModel, watchEngine, readServiceMetrics, streamTest, engineEnvironment
};
