const {resolve}=require('node:path');
const legacy=['control-vector','control-vector-scaled','control-vector-layer-range','cvec-mode','cvec-dir'];
const overrides=new Set('alias base adapter temperature top-p top-k min-p repetition-penalty penalty-last-n presence-penalty frequency-penalty seed reasoning-effort reasoning-budget-tokens reasoning-wrap-up thinking-loop-tokens thinking-max-codeblocks answer-room fit-max-tokens'.split(' '));
function normalize(rows,dir){
  if(!Array.isArray(rows)) throw Error('适配器列表无效');
  const names=new Set();
  return rows.map(row=>{
    if(!row || !['alias','base'].every(key=>typeof row[key]==='string' && row[key].trim()) ||
      names.has(row.alias) || row.alias===row.base) throw Error('适配器需要唯一别名和基础模型别名');
    names.add(row.alias);
    for(const key of Object.keys(row)) if(!overrides.has(key)) throw Error('适配器不支持参数 '+key);
    const inputs=[row.adapter].flat();
    if(!inputs.length) throw Error('请选择适配器');
    const adapter=inputs.map(item=>{
      const a=typeof item==='string'?{file:item}:{...item};
      if(typeof a.file!=='string'||!a.file.trim()||Object.keys(a).some(k=>!['file','mode','layers','scale','decode-only'].includes(k))||
        ('scale' in a && (!Number.isFinite(a.scale)||!a.scale))||
        ('mode' in a && !['add','project'].includes(a.mode))||
        ('decode-only' in a && typeof a['decode-only']!=='boolean')||
        ('layers' in a && (!Array.isArray(a.layers)||a.layers.length!==2||!a.layers.every(Number.isSafeInteger)||a.layers[0]<0||a.layers[1]<a.layers[0])))
        throw Error('请检查适配器文件、非零权重、层范围和模式');
      if(dir) a.file=resolve(dir,a.file);
      return a;
    });
    return {...row,adapter};
  });
}
function warnings(settings,modern){
  const {profile,models}=settings;
  const blocks=[profile.engine,...Object.values(profile.models)];
  const keys=modern?legacy:['terse','late-edit-checkpoint','log-colors'];
  const skipped=keys.filter(k=>[profile.server,...blocks].some(b=>Object.hasOwn(b,k)));
  if(!modern&&(profile.adapters?.length||blocks.some(b=>b.adapter))) skipped.push('适配器');
  if(!modern&&blocks.some(b=>['auto','host'].includes(b['kv-resident']))) skipped.push('kv-resident');
  const notes=skipped.length?['保留但启动时跳过 '+skipped.join(', ')]:[];
  if(modern&&models.some(m=>[settings.selectedModel,...profile.extraModels].includes(m.id)&&/qwen3[._-]?6[-_.]?35b/i.test(m.path)))
    notes.push('官方发行包已移除 Qwen3.6-35B-A3B，请先更换模型。');
  return notes;
}
function displayName(name){
  return name?.replace(/^[a-f0-9]{24}-(?=.+\.basalt$)/i,'');
}

async function adapterKind(item){
  if(item.mode || item['decode-only'])return '控制向量';
  if(!/\.gguf$/i.test(item.file))return 'LoRA';
  try{
    const handle=await require('node:fs/promises').open(item.file,'r');
    try{
      const data=Buffer.alloc(65536);
      await handle.read(data,0,data.length,0);
      const pos=data.indexOf('adapter.type');
      if(pos>=0 && pos+24<data.length && data.readUInt32LE(pos+12)===8){
        const length=Number(data.readBigUInt64LE(pos+16));
        const type=data.toString('utf8',pos+24,pos+24+Math.min(length,64));
        if(type==='lora') return 'LoRA';
        if(type==='controlvector') return '控制向量';
      }
      if(data.includes('controlvector'))return '控制向量';
    }finally{await handle.close();}
  }catch{ /* The engine reports unreadable adapters during startup. */ }
  return '适配器';
}
async function bindings(entries){
  return Promise.all(entries.filter(e=>e.adapter).map(async entry=>{
    const items=[entry.adapter].flat().map(a=>typeof a==='string'?{file:a}:a);
    const kinds=new Set(await Promise.all(items.map(adapterKind)));
    return {alias:entry.alias,base:entry.base||displayName(require('node:path').basename(entry.model)),kind:[...kinds].join(' + '),count:items.length};
  }));
}
module.exports={normalize,legacy,warnings,displayName,bindings};
