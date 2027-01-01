// Electron's crypto backend lacks BLAKE2b. Minisign ED requires the full 64-byte digest.
const { blake2b } = require('blakejs');
const { createPublicKey, verify, randomUUID } = require('node:crypto');
const { writeFile, rm } = require('node:fs/promises');
const { join } = require('node:path');
const engine = require('./engine.cjs');
const catalog = require('./catalog.cjs');

const modern = tag => !!tag && catalog.compareVersions(tag, 'v0.8.0') >= 0;
const serverKeys = ['web-port','web-host','max-loaded-models','max-queue','queue-timeout'];
const since = {
  '0.12.0':['terse','late-edit-checkpoint','log-colors'],
  '0.9.0':['pool-spread','conversation-idle-seconds','no-prompt-split'],
  '0.11.0':['vision-cache-mib','kv-disk','conversation-cache-park-mode','conversation-cache-page-lock','reasoning-wrap-up','listen-fd','diag-tensor-link']
};
function features(tag) {
  return Object.fromEntries(Object.keys(since).concat('0.10.0').map(v=>[v, catalog.compareVersions(tag,v)>=0]));
}
function adapt(config, tag) {
  const enabled = features(tag);
  if(!enabled['0.12.0']){
    config.models=config.models.filter(m=>!m.base);
    for(const b of [config.engine,...config.models]){
      delete b.adapter;
      if(['auto','host'].includes(b['kv-resident'])) delete b['kv-resident'];
    }
  }
  else {
    for(const block of [config.engine,...config.models]) for(const k of require('./adapters.cjs').legacy) delete block[k];
    const bases=config.models.filter(m=>m.model);
    for(const a of config.models.filter(m=>m.base)){
      if(bases.filter(m=>m.alias===a.base).length!==1 || bases.some(m=>m.alias===a.alias))
        throw Error('请检查适配器 '+a.alias+' 的基础模型是否启用且别名唯一 · '+a.base);
    }
  }
  for (const [version,keys] of Object.entries(since)) if (!enabled[version])
    for (const block of [config.server,config.engine,...config.models]) for (const key of keys) delete block[key];
  if (config.server['listen-fd']!=null) throw new Error('桌面启动无法传递监听文件描述符，请清除 listen-fd。');
  for (const model of config.models) {
    const cfg = {...config.engine,...model};
    const reserve = cfg['peer-reserve-mib'];
    const cards = String(cfg.gpu ?? '').split(',');
    if (Array.isArray(reserve)) {
      if (!enabled['0.9.0']) throw new Error('旧版引擎的 peer-reserve-mib 仅支持单个整数。');
      if (cards.length>1 && reserve.length!==cards.length-1) throw new Error('peer-reserve-mib 请按 GPU 顺序为每张副卡填写一个数值。');
    }
    if (cfg['kv-disk'] && (cfg.kv!=='int8' || !(cfg['kv-resident']>=20480) || cfg['max-running']>1))
      throw new Error('kv-disk 需要 kv=int8、kv-resident ≥ 20480 和单会话。请在启动配置中应用磁盘缓存参数。');
    if (enabled['0.11.0'] && cfg['gpu-mode']==='tensor' && cfg.gpu!=='all' && cards.length!==2)
      throw new Error('tensor 模式需要指定两张 GPU，仅支持 Qwen4-35B-A3B 和 Mistral 5 Nano。');
    if (cfg['diag-tensor-link'] && cfg['gpu-mode']!=='tensor') throw new Error('diag-tensor-link 仅用于 tensor 模式。');
  }
  const current = modern(tag);
  if (!current) for (const key of serverKeys) delete config.server[key];
  for (const block of [config.engine,...config.models]) {
    if (!current) delete block['dmtp-weights'];
    const pool = block['kv-pool'];
    if (current && pool === false) throw new Error('此版本不支持 kv-pool=false，请清除该设置或使用 full。');
    if (!current && pool != null && typeof pool !== 'boolean') throw new Error('旧版引擎仅支持布尔型 kv-pool，请切换设置。');
    if (current && block.kv === 'q4_0') throw new Error('当前版本已移除 kv=q4_0 别名，请检查模型并改用 nvfp4。');
  }
  return config;
}
const webPaths = new Set(('/ /api-monitor /status /api/state/stream /api/logs /api/logs/stream /api/monitor /api/monitor/clear ' +
  '/api/pricing /api/totals-reset /api/docs/search /api/docs/read /api/salty/config /api/salty/propose /api/salty/save /api/config/read /api/config/check /api/config/merge /api/config/save /pause /load /unload /sleep /wake /models/load ' +
  '/models/unload /v1/load /v1/unload /v1/vram /v1/trace /v1/cache/clear').split(' '));
const origin = (runtime,path) => webPaths.has(path) ? runtime.webUrl || runtime.url : runtime.url;

function verifyManifest(bytes, signature, tag) {
  const raw = Buffer.from('RWRhA2IaIZdjqpYwsI09d0kn79OedZqql6BE0BIpxuM49IRvLdET+a65','base64');
  const key = createPublicKey({ format:'der', type:'spki', key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'), raw.subarray(10)]) });
  const [,line,comment,global] = signature.trim().split(/\r?\n/);
  const packet = Buffer.from(line || '', 'base64');
  const sig = packet.subarray(10);
  if (packet.length !== 74 || packet.toString('ascii',0,2) !== 'ED' || !packet.subarray(2,10).equals(raw.subarray(2,10)) ||
      !verify(null,Buffer.from(blake2b(bytes, null, 64)),key,sig) || !comment?.startsWith('trusted comment: ') ||
      !verify(null,Buffer.concat([sig,Buffer.from(comment.slice(17))]),key,Buffer.from(global || '','base64'))) throw new Error('Basalt 官方签名验证失败。');
  const manifest = JSON.parse(bytes.toString('utf8'));
  const item = manifest.assets?.find(a => a.name === catalog.releaseAssetLocation(tag).name);
  if (manifest.tag !== tag || !item || !/^[a-f0-9]{64}$/.test(item.sha256)) throw new Error('官方清单没有匹配的发行包。');
  return { ...item, minDriver: manifest.min_driver };
}
async function signedAsset(request,tag,signal) {
  const base = new URL('release.json',catalog.releaseAssetLocation(tag).url).href;
  const timeout=AbortSignal.timeout(30000);
  const requestSignal=signal ? AbortSignal.any([signal,timeout]) : timeout;
  const responses = await Promise.all(['','.minisig'].map(s => request(base+s,{signal:requestSignal})));
  if (!responses.every(r=>r.ok)) throw new Error('无法获取官方签名清单，请检查网络和代理。');
  return verifyManifest(Buffer.from(await responses[0].arrayBuffer()),await responses[1].text(),tag);
}
function visionFlag(value){
  if(value==='off'||value===false)return null;
  return value==='dynamic'||value===true?'--vision':'--vision-external';
}

async function inspect({root,config,custom,base,folder,dir,action,index=0,reclaim='',log,signal}) {
  const exe = await engine.executableIn(root);
  if (!exe || !await engine.usesUv(root)) throw new Error('此功能需要 Basalt 0.8.0 或更高版本。');
  const opts = { signal, cwd:root, env:await engine.engineEnvironment(),timeout:120000,accepted:[0,1,78] };
  const run = async args => {
    const text = await engine.run(exe,args,opts);
    try { return JSON.parse(text); } catch { throw new Error(text.slice(-1000) || '引擎未返回 JSON。'); }
  };
  if (action === 'plan') {
    const entry = config.models[index];
    if (!entry) throw new Error('请选择需要规划的模型。');
    const flags = new Set((await engine.run(exe,['--list-flags'],opts)).trim().split(/\s+/));
    const args = ['--model',entry.model,'--serve','--gpu-plan'];
    const skipped = [];
    for (const [key,v] of Object.entries({...config.engine,...entry})) {
      if (['model','alias'].includes(key)) continue;
      // The server translates vision modes to bare engine flags. Terse only edits prompts.
      if(key==='terse') continue;
      if(key==='vision'){
        const flag=visionFlag(v);
        if(flag){
          if(flags.has(flag)) args.push(flag);
          else skipped.push(key);
        }
        continue;
      }
      if(key==='adapter'){skipped.push(key);continue;}
      const flag = '--'+key;
      if (!flags.has(flag) || /^(diag-|dump-|gpu-plan|plan-reclaim-mib|serve|help|version|list-flags)/.test(key)) { skipped.push(key); continue; }
      if (key==='kv-pool') args.push(flag,v===true?'on':String(v));
      else if (typeof v === 'boolean') {
        if (v) args.push(flag);
        else if (flags.has('--no-'+key)) args.push('--no-'+key);
        else skipped.push(key);
      } else args.push(flag,String(v));
    }
    if (reclaim) {
      if (!/^\d+:\d+(,\d+:\d+)*$/.test(reclaim)) throw new Error('回收显存格式为 0:2048,1:1024');
      args.push('--plan-reclaim-mib',reclaim);
    }
    const result = await run(args);
    if (process.platform==='win32') {
      const script = 'Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory | Select-Object AvailableBytes,CommitLimit,CommittedBytes | ConvertTo-Json -Compress';
      const windows = await engine.run(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
        ['-NoProfile','-NonInteractive','-Command',script],{signal,timeout:12000}).then(text=>JSON.parse(text.trim())).catch(error=>{log?.('系统内存计数器不可用 · '+error.message+'\n');return null;});
      if (windows?.CommitLimit>0) result.windows=windows;
    }
    return { ...result, skipped, args };
  }
  if (!custom) await engine.preparePython(root,base,signal?AbortSignal.any([signal,AbortSignal.timeout(900000)]):AbortSignal.timeout(900000),log);
  const file = join(dir,'check-'+randomUUID()+'.json');
  const args = action === 'doctor' ? ['doctor',...(config ? ['--config',file] : []),...(folder ? ['--models-dir',folder] : [])] : ['config','check',file];
  try {
    if (config) await writeFile(file,JSON.stringify(config),{mode:0o600});
    return await run([...args,'--json',...(custom ? ['--python',custom] : [])]);
  } finally { await rm(file,{force:true}); }
}
async function prometheus(runtime,onSample) {
  const r = await fetch(runtime.url+'/metrics?format=prometheus',{redirect:'error', headers:runtime.apiHeaders,
    signal:AbortSignal.any([runtime.controller.signal,AbortSignal.timeout(4000)])});
  if (!r.ok) return null;
  const totals = {};
  const text=await r.text();
  onSample?.(text);
  for (const line of text.split('\n')) {
    const hit = /^basalt_(kv_cache_used_tokens|kv_cache_capacity_tokens|request_slots|requests_running|conversation_cache_locked_bytes|conversation_cache_lock_skipped_bytes_total|conversation_parking_decisions_total|kv_refused_total|request_queue_time_seconds_sum|request_queue_time_seconds_count)(?:\{.*\})?\s+([\d.eE+-]+)/.exec(line);
    if (hit && Number.isFinite(+hit[2])) totals[hit[1]] = (totals[hit[1]] || 0) + Number(hit[2]);
  }
  return totals;
}
module.exports = { visionFlag, since, features, prometheus, modern, adapt, origin, inspect, signedAsset, verifyManifest, serverKeys };
