const {randomUUID,createHash} = require('node:crypto');
const {runHarness,harnessSettings} = require('./harness.cjs');
const {normalizeProfile} = require('./launch-profile.cjs');
const {fields} = require('./profile-options.cjs');

// No commands, paths, server settings or model bindings are accepted from the model.
const keys = ['ple-io','conversation-cache-mib','conversation-cache-slots','conversation-cache-prefault-mib','checkpoint-pool-mib','terse','max-context','kv','spec','max-running','kv-pool','prefill','vram-reserve-mib','kv-resident'];
const limits = {'conversation-cache-mib':[0,65536],'conversation-cache-slots':[1,64],'conversation-cache-prefault-mib':[0,32768],'checkpoint-pool-mib':[256,32768],'max-context':[512,4194304],spec:[0,64],'max-running':[1,64],
  'vram-reserve-mib':[128,65536],'kv-resident':[0,4194304]};
const pick = block=>Object.fromEntries(keys.filter(k=>block?.[k]!=null).map(k=>[k,block[k]]));
const signature = value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

function proposal(text,profile,id,scan,allowed) {
  const parsed=JSON.parse(text.trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,''));
  const patch=parsed?.changes;
  if (!patch || typeof patch!=='object' || Array.isArray(patch)) throw new Error('请只返回包含 changes 对象的 JSON。');
  const next=structuredClone(profile);
  const block=next.models[id] ??= {};
  const changes=[];
  for(const [key,v] of Object.entries(patch)) {
    if (!allowed.includes(key) || !keys.includes(key) || !['number','string','boolean'].includes(typeof v) || String(v).length>30)
      throw new Error('不允许修改 '+key);
    if (limits[key]) {
      const [min,max]=limits[key];
      if (!/^\d+$/.test(String(v)) || +v<min || +v>max) throw new Error(key+' 必须在 '+min+'–'+max+' 之间。');
    }
    if (key==='kv-pool' && !/^(true|full|[1-9]\d{0,6}[kKmM]?)$/.test(String(v))) throw new Error('kv-pool 参数无效。');
    const scratch={engine:{[key]:v}};
    const value=normalizeProfile(scratch,[],scan).engine[key];
    const old=block[key] ?? profile.engine[key];
    if (old===value) continue;
    changes.push({key,old:old??null,value,source:block[key]!=null?'模型':old!=null?'全局':'引擎默认'});
    block[key]=value;
  }
  if (!changes.length) throw new Error('模型没有提出有效变化。请明确目标参数或换一个优化目标。');
  return {next,changes,reason:String(parsed.reason||'').slice(0,1800)};
}
function summary(plan) {
  const m=plan?.memory;
  return {verdict:m?.verdict||'unknown',why:[plan?.error,plan?.warning,m?.why,plan?.reason].filter(Boolean).join(' · '),
    kv:m?.kv,context:m?.context,host:m?.host?.total,available:m?.host?.available,
    cards:(m?.cards||[]).map(({device,used,free,total})=>({device,used,free,total})),
    skipped:plan?.skipped||[]};
}
function restore(profile,undo) {
  const next=structuredClone(profile);
  const block=next.models[undo.id]||{};
  for (const c of undo.changes) {
    if (!keys.includes(c.key) || block[c.key]!==c.value) throw new Error('调参后相关参数已被修改。请在启动配置的历史快照中核对后恢复。');
    if (c.source==='模型') block[c.key]=c.old;
    else delete block[c.key];
  }
  if (!undo.hadBlock && !Object.keys(block).length) delete next.models[undo.id];
  return next;
}

function tunableKeys({model,qwen4,tag,scan}){
  return keys.filter(k=>!scan?.unavailable?.includes(k) &&
    (k!=='conversation-cache-prefault-mib'||require('./catalog.cjs').compareVersions(tag,'0.11.0')>=0) &&
    (k!=='ple-io'||qwen4||/qwen4|deepseek|hy4/i.test(model)) &&
    (k!=='terse'||((qwen4??/qwen4/i.test(model))&&require('./catalog.cjs').compareVersions(tag,'0.12.0')>=0)));
}
async function generate({runtime,locked=[],profile,id,model,qwen4,tag,hardware,live,goal,scan,inspect,stream,signal,notify,previous}) {
  notify('正在读取当前配置并规划显存');
  const baseline=await inspect(profile,'plan');
  signal.throwIfAborted();
  const before=summary(baseline);
  const current={...pick(profile.engine),...pick(profile.models[id])};
  const allowed=tunableKeys({model,qwen4,tag,scan}).filter(k=>!locked.includes(k));
  const context={model,engine:tag,adapterCount:profile.adapters?.filter(a=>a.base===profile.models[id]?.alias).length||0,
    sharedSettings:'Adapters share base GPU, vision, context and concurrency. Only tune the base. Preserve vision. Avoid kv-disk with concurrency above one.',
    architecture:baseline.model,gpus:hardware.gpus,config:current,
    runningContext:live?.contextLength,kv:live?.kv||baseline.kv?.supported,defaultKv:baseline.kv?.default,
    defaultSpec:baseline.spec,plan:before,contextLimits:baseline.memory?.largest_context,
    availableCommit:baseline.windows && baseline.windows.CommitLimit-baseline.windows.CommittedBytes,
    parameters:Object.fromEntries(allowed.map(k=>[k,fields[k].range]))};
  const system='You are a Basalt tuning assistant. Only output a single JSON object {"reason":"简短中文说明收益、依据和风险","changes":{"max-context":16384}}. '+
    'Use only keys in parameters. Propose minimal actual changes for the requested goal. No commands or file paths. '+
    'terse is a boolean for concise Qwen4 replies, only change it if requested. Use integer tokens (1K=1024). Use only listed kv formats. Respect GPU plan limits. max-running is 1..64. kv-pool is true, "full" or a token count. Do not assume speed improvements are measured. Hardware and config data: '+JSON.stringify(context);
  const session={id:randomUUID(),turns:previous?[{prompt:previous.goal,output:JSON.stringify(previous.answer)}]:[]};
  let result;
  for(let attempt=0;attempt<2;attempt++) {
    signal.throwIfAborted();
    notify(attempt?'正在修正模型返回的格式或参数':'正在使用当前模型生成方案');
    const reply=await runHarness({...runtime,apiHeaders:{...runtime.apiHeaders,'x-session-id':session.id}},
      {prompt:goal,filePaths:[]},harnessSettings({permission:'chat',compress:false}),session,{
        system,signal,emit:()=>{},notify:()=>{},stream:(rt,input,sig,emit)=>stream(rt,{...input,
          prepared:{...input.prepared,response_format:{type:'json_object'},max_tokens:2048}},sig,emit)
      });
    try {
      result=proposal(reply.output,profile,id,scan,allowed);
      break;
    } catch(error) {
      if (attempt) throw new Error('无法生成方案 · '+error.message);
      session.turns.push({prompt:goal,output:reply.output.slice(0,500)+'\nValidation failed: '+error.message});
    }
  }
  signal.throwIfAborted();
  notify('正在运行 Basalt 配置检查');
  const check=await inspect(result.next,'check');
  signal.throwIfAborted();
  const errors=(check.errors||[]).map(e=>e.message||JSON.stringify(e));
  if (!check.ok && !errors.length) errors.push('配置检查未通过。');
  notify('正在验证新方案的显存需求');
  const after=summary(await inspect(result.next,'plan'));
  signal.throwIfAborted();
  const skipped=result.changes.filter(c=>after.skipped.includes(c.key));
  if (skipped.length) errors.push('显存规划未覆盖 '+skipped.map(c=>c.key).join(', '));
  if (!['fits','ram'].includes(after.verdict)) errors.push(after.why || '显存规划未通过。');
  return {...result,check:check.ok===true,before,after,errors,valid:check.ok===true&&!errors.length};
}
module.exports={tunableKeys,signature,generate,restore,proposal,summary,keys};
