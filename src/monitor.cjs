const os=require('node:os');
const keys=new Set(('requests_running requests_waiting requests_finished_total request_slots prompt_tokens_total generation_tokens_total prefix_cache_hit_tokens_total draft_tokens_total draft_tokens_accepted_total time_to_first_token_seconds_sum time_to_first_token_seconds_count kv_cache_used_tokens kv_cache_capacity_tokens conversation_cache_locked_bytes gpu_utilization_ratio gpu_temperature_celsius gpu_power_watts gpu_memory_used_bytes gpu_memory_total_bytes').split(' '));
function parse(text){
  const models={},cards={};
  for(const line of text.split('\n')){
    const m=line.match(/^basalt_(\w+)(?:\{(.*)\})?\s+([\d.eE+-]+)\s*$/);
    if(!m||!keys.has(m[1])||!Number.isFinite(+m[3]))continue;
    const [,key,labels='',value]=m;
    const gpu=key.startsWith('gpu_');
    const id=labels.match(gpu?/(?:gpu|device|gpu_id|index)="([^"]+)"/:/model_name="([^"]+)"/)?.[1]|| (gpu?labels:'服务');
    const map=gpu?cards:models;
    if(Object.hasOwn(Object.prototype,id))continue;
    const row=map[id]??={};
    row[key]=gpu?+value:(row[key]||0)+Number(value);
  }
  return {models,cards};
}
function day(date){return new Date(date-new Date(date).getTimezoneOffset()*60000).toISOString().slice(0,10);}
function create(usage=[]){
  const points=[];
  let previous;
  function record(current,text,vram,now=Date.now()){
    const {models,cards}=parse(text);
    const point={time:now,ram:os.totalmem()-os.freemem(),vram:vram?.used,cards,models};
    const seconds=previous?.instance===current.instance?(now-previous.time)/1000:0;
    let changed=false;
    if(seconds>0)for(const [name,item] of Object.entries(models)){
      const old=previous.models[name];if(!old)continue;
      const diff=k=>Number.isFinite(item[k]-old[k])?Math.max(0,item[k]-old[k]):null;
      const delta={requests:diff('requests_finished_total'),input:diff('prompt_tokens_total'),output:diff('generation_tokens_total'),
        cached:diff('prefix_cache_hit_tokens_total'),draft:diff('draft_tokens_total'),accepted:diff('draft_tokens_accepted_total'),
        ttftMs:diff('time_to_first_token_seconds_sum')==null?null:1000*diff('time_to_first_token_seconds_sum'),count:diff('time_to_first_token_seconds_count')};
      for(const [k,key] of [['output','tps'],['input','prefill']])if(delta[k]!=null)point[key]=(point[key]||0)+delta[k]/seconds;
      if(!Object.values(delta).some(v=>v>0))continue;
      const date=day(now);
      let row=usage.find(r=>r.date===date&&r.alias===name&&r.tag===current.tag);
      if(!row){row={date,alias:name,tag:current.tag};usage.unshift(row);}
      for(const [k,v] of Object.entries(delta))if(v!=null)row[k]=(row[k]||0)+v;
      changed=true;
    }
    usage=usage.filter(r=>r.date>=day(now-30*86400000));
    previous={instance:current.instance,time:now,models};
    points.push(point);if(points.length>720)points.shift();
    return changed;
  }
  return {record,read:()=>({points,usage})};
}
function slot(s,i){
  const busy=s.is_processing??s.busy;
  return {slot:s.id??i,busy:busy==null?null:Boolean(busy),model:s.model||null,state:s.state,ms:s.prompt_ms,tokens:s.generated??s.tokens,context:s.ctx_used,limit:s.n_ctx,tps:s.tok_s,ttft:Number.isFinite(s.ttft_s)?s.ttft_s*1000:null};
}
module.exports={create,parse,day,slot};
