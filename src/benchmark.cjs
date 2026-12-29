const {randomUUID}=require('node:crypto');
const os=require('node:os');
const engine=require('./engine.cjs');
const {buildTestBody}=require('./test-request.cjs');
const ratio=(n,d)=>Number.isFinite(n)&&d>0?n/d:null;
function measurements(r){
  const t=r.timings||{};
  const cached=r.mergedResponse?.usage?.prompt_tokens_details?.cached_tokens??t.cache_n;
  return {tps:r.rate,ttft:r.ttft,ms:r.duration,tokens:r.completionTokens,
    prefill:t.prompt_per_second??ratio(t.prompt_n*1000,t.prompt_ms),
    acceptance:ratio(t.draft_n_accepted,t.draft_n),reuse:ratio(cached,r.promptTokens)};
}
async function run(rt,kind,image,signal){
  if(!['short','long','multi','parallel','switch','vision'].includes(kind))throw Error('未知测试');
  let vram=0,ram=0;
  const sample=async()=>{
    ram=Math.max(ram,os.totalmem()-os.freemem());
    const value=await engine.readServiceMetrics(rt).catch(()=>null);
    vram=Math.max(vram,value?.vram?.used||0);
  };
  const id=randomUUID();
  const prompt='Write a detailed guide to merge sort with examples in Python.';
  async function send(session,text,history=[]){
    const req={...rt,apiHeaders:{...rt.apiHeaders,'x-session-id':id+session}};
    const prepared=await buildTestBody(req,{prompt:text,history,filePaths:image?[image]:[],prepare:true},signal);
    return engine.streamTest(req,{prepared:{...prepared,max_tokens:256,temperature:0}},signal,()=>{});
  }
  await sample();
  const timer=setInterval(()=>void sample(),5000);
  try{
    const started=performance.now();
    const results=[];
    if(kind==='parallel') results.push(...await Promise.all([send('A',prompt),send('B','Compare heap sort. '+prompt)]));
    else {
      const first=await send('A',kind==='vision'?'Describe this image in detail.':kind==='long'?'0123456789 abc def ghi. '.repeat(640)+prompt:prompt);
      results.push(first);
      if(kind==='switch') results.push(await send('B','Explain binary search in detail.'));
      if(['switch','multi'].includes(kind))results.push(await send('A','What is its complexity?',[
        {role:'user',content:prompt},{role:'assistant',content:first.output}]));
    }
    const elapsed=performance.now()-started;
    await sample();
    return {date:Date.now(),tag:rt.tag,alias:rt.alias,config:rt.fingerprint,kind,elapsed,vram:vram||null,ram,
      rows:results.map(measurements)};
  }finally{clearInterval(timer);}
}
module.exports={run,measurements};
