// Electron's crypto backend lacks BLAKE2b. Minisign ED requires the full 64-byte digest.
const { blake2b } = require('blakejs');
const { createPublicKey, verify, randomUUID } = require('node:crypto');
const { writeFile, rm } = require('node:fs/promises');
const { join } = require('node:path');
const engine = require('./engine.cjs');
const catalog = require('./catalog.cjs');

const modern = tag => !!tag && catalog.compareVersions(tag, 'v0.8.0') >= 0;
const serverKeys = ['web-port','web-host','max-loaded-models','max-queue','queue-timeout'];
function adapt(config, tag) {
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
  '/api/pricing /api/totals-reset /api/docs/search /api/docs/read /api/salty/config /load /unload /sleep /wake /models/load ' +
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
async function signedAsset(request,tag) {
  const base = new URL('release.json',catalog.releaseAssetLocation(tag).url).href;
  const responses = await Promise.all(['','.minisig'].map(s => request(base+s,{signal:AbortSignal.timeout(30000)})));
  if (!responses.every(r=>r.ok)) throw new Error('无法获取官方签名清单，请检查网络和代理。');
  return verifyManifest(Buffer.from(await responses[0].arrayBuffer()),await responses[1].text(),tag);
}
async function inspect({root,config,custom,base,folder,dir,action,index=0,reclaim='',log}) {
  const exe = await engine.executableIn(root);
  if (!exe || !await engine.usesUv(root)) throw new Error('此功能需要 Basalt 0.8.0 或更高版本。');
  const opts = { cwd:root, env:await engine.engineEnvironment(),timeout:120000,accepted:[0,1,78] };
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
    return { ...await run(args), skipped, args };
  }
  if (!custom) await engine.preparePython(root,base,AbortSignal.timeout(900000),log);
  const file = join(dir,'check-'+randomUUID()+'.json');
  const args = action === 'doctor' ? ['doctor',...(config ? ['--config',file] : []),...(folder ? ['--models-dir',folder] : [])] : ['config','check',file];
  try {
    if (config) await writeFile(file,JSON.stringify(config),{mode:0o600});
    return await run([...args,'--json',...(custom ? ['--python',custom] : [])]);
  } finally { await rm(file,{force:true}); }
}
async function prometheus(runtime) {
  const r = await fetch(runtime.url+'/metrics?format=prometheus',{redirect:'error', headers:runtime.apiHeaders,
    signal:AbortSignal.any([runtime.controller.signal,AbortSignal.timeout(4000)])});
  if (!r.ok) return null;
  const totals = {};
  for (const line of (await r.text()).split('\n')) {
    const hit = /^basalt_(kv_cache_used_tokens|kv_cache_capacity_tokens|request_slots|requests_running|kv_refused_total|request_queue_time_seconds_sum|request_queue_time_seconds_count)(?:\{.*\})?\s+([\d.eE+-]+)/.exec(line);
    if (hit && Number.isFinite(+hit[2])) totals[hit[1]] = (totals[hit[1]] || 0) + Number(hit[2]);
  }
  return totals;
}
module.exports = { prometheus, modern, adapt, origin, inspect, signedAsset, verifyManifest, serverKeys };
