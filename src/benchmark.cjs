const {randomUUID,createHash}=require('node:crypto');
const os=require('node:os');
const engine=require('./engine.cjs');
const {buildTestBody}=require('./test-request.cjs');
const ratio=(n,d)=>Number.isFinite(n)&&d>0?n/d:null;
function measurements(r){
  const t=r.timings||{};
  const cached=r.mergedResponse?.usage?.prompt_tokens_details?.cached_tokens??t.cache_n;
  return {tps:r.rate,ttft:r.ttft,ms:r.duration,tokens:r.completionTokens,input:r.promptTokens,
    prefill:t.prompt_per_second??ratio(t.prompt_n*1000,t.prompt_ms),
    acceptance:ratio(t.draft_n_accepted,t.draft_n),reuse:ratio(cached,r.promptTokens)};
}
function stats(values){
  const a=values.filter(Number.isFinite).sort((a,b)=>a-b),n=a.length;
  if(!n)return {};
  return {mean:a.reduce((x,y)=>x+y,0)/n,median:(a[Math.floor(n/2)]+a[Math.floor((n-1)/2)])/2,
    p95:a[Math.ceil(n*.95)-1],min:a[0],max:a[n-1]};
}
const prompts={code:'Write a detailed guide to merge sort with examples in Python.',zh:'请详细介绍中国古代的天文观测方法和主要成就。',en:'Describe the water cycle in detail.',math:'Prove the sum of the first n squares by induction.'};
function integer(x,min,max){
  const n=Number(x);
  if(!Number.isSafeInteger(n)||n<min||n>max)throw Error('请输入 '+min+'–'+max+' 的整数');
  return n;
}
function options(raw){
  const o=typeof raw==='string'?{kind:raw}:raw;
  if(!['short','long','multi','parallel','switch','vision'].includes(o.kind))throw Error('未知测试');
  const prompt=String(o.prompt||'').trim();
  if(prompt.length>16000)throw Error('提示词过长');
  return {kind:o.kind,topic:Object.hasOwn(prompts,o.topic)?o.topic:'code',prompt,
    length:integer(o.length??(o.kind==='long'?8192:0),0,1048576),output:integer(o.output??256,1,8192),
    parallel:o.kind==='parallel'?integer(o.parallel??2,2,16):1,
    repeat:integer(o.repeat??1,1,10),warm:integer(o.warm??0,0,5),cache:o.cache==='fresh'?'fresh':'reuse',
    effort:String(o.effort||''),terse:['on','off'].includes(o.terse)?o.terse:'',
    seed:o.seed==null||o.seed===''?null:integer(o.seed,0,2147483647)};
}
function grid(spec,slots,prefill,reserve){
  function list(value,min,max){
    const values=String(value).split(/[,， ]+/).filter(Boolean);
    if(!values.length)throw Error('请填写候选参数');
    return [...new Set(values.map(x=>integer(x,min,max)))];
  }
  let variants=[{}];
  for(const [key,value,min,max] of [['spec',spec,0,64],['max-running',slots,1,64],['prefill',prefill,1,1048576],['vram-reserve-mib',reserve,0,65536]]){
    if(!String(value??'').trim())continue;
    const choices=list(value,min,max);
    if(variants.length*choices.length>24)throw Error('一次最多测试 24 组');
    variants=variants.flatMap(row=>choices.map(n=>({...row,[key]:n})));
  }
  if(!Object.keys(variants[0]).length)throw Error('至少填写一项候选参数');
  return variants;
}
async function run(rt,raw,image,signal,notify=()=>{}){
  const o=options(raw),{kind}=o;
  let vram=0,ram=0,reading=false;
  const sample=async()=>{
    if(reading)return;
    reading=true;
    ram=Math.max(ram,os.totalmem()-os.freemem());
    const value=await engine.readServiceMetrics(rt).catch(()=>null);
    vram=Math.max(vram,value?.vram?.used||0);
    reading=false;
  };
  const id=randomUUID();
  const prompt=o.prompt||(kind==='vision'?'Describe this image in detail.':prompts[o.topic]);
  const pad='0123456789 abc def ghi. '.repeat(Math.ceil(o.length/8));
  let round;
  const rows=[],rates=[],times=[];
  async function send(session,text,history=[]){
    const prefix=o.cache==='fresh'?id+'-'+round+' ':'';
    const req={...rt,apiHeaders:{...rt.apiHeaders,'x-session-id':id+session+(o.cache==='fresh'?round:'')}};
    const prepared=await buildTestBody(req,{prompt:history.length?text:prefix+pad+text,history,filePaths:image?[image]:[],prepare:true,
      effort:o.effort,terse:rt.qwen4?o.terse:''},signal);
    const result=await engine.streamTest(req,{prepared:{...prepared,max_tokens:o.output,temperature:0,...(o.seed==null?{}:{seed:o.seed})}},signal,()=>{});
    if(!result.output?.trim()&&!result.reasoning?.trim())throw Error('模型未生成有效输出');
    return result;
  }
  await sample();
  const timer=setInterval(()=>void sample(),1000);
  try{
    for(round=-o.warm;round<o.repeat;round++){
      signal.throwIfAborted();
      notify(round<0?'预热 '+(round+o.warm+1)+' / '+o.warm:'测试 '+(round+1)+' / '+o.repeat);
      const started=performance.now();
      const results=[];
      if(kind==='parallel') results.push(...await Promise.all(Array.from({length:o.parallel},(_,i)=>send('P'+i,i+' '+prompt))));
      else {
        const first=await send('A',prompt);
        results.push(first);
        if(kind==='switch') results.push(await send('B','Explain binary search in detail.'));
        if(['switch','multi'].includes(kind))results.push(await send('A','Please summarize your answer.',[
          {role:'user',content:(o.cache==='fresh'?id+'-'+round+' ':'')+pad+prompt},{role:'assistant',content:first.output}]));
      }
      const ms=performance.now()-started;
      if(round>=0){
        times.push(ms);
        if(results.every(r=>Number.isFinite(r.completionTokens)))rates.push(results.reduce((n,r)=>n+r.completionTokens,0)*1000/ms);
        rows.push(...results.map(r=>({...measurements(r),round:round+1})));
      }
    }
    await sample();
    const {prompt:custom,...setup}=o;
    setup.promptId=createHash('sha256').update(prompt).digest('hex').slice(0,12);
    return {id,date:Date.now(),tag:rt.tag,alias:rt.alias,config:rt.fingerprint,kind,elapsed:times.reduce((a,b)=>a+b,0),
      vram:vram||null,ram,rows,setup,params:rt.params,throughput:stats(rates),stats:Object.fromEntries(
        ['tps','ttft','ms','prefill','reuse','acceptance'].map(k=>[k,stats(rows.map(r=>r[k]))]))};
  }finally{clearInterval(timer);}
}
module.exports={run,measurements,stats,options,grid};
