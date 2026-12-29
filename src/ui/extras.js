function extraPanel(title){
  const dialog=el('dialog','extras'),body=el('div'),status=el('p','feedback');
  function act(label,fn,kind='secondary'){
    const b=button(label,kind);
    b.onclick=async()=>{
      b.disabled=true;
      status.textContent='';
      try{await fn();}catch(e){status.textContent=cleanError(e);}
      finally{b.disabled=false;}
    };
    return b;
  }
  function line(...nodes){const box=el('div','actions');box.append(...nodes);return box;}
  dialog.append(line(el('h2','',title),act('关闭',()=>dialog.close(),'ghost')),body,status);
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
  return {body,dialog,act,line,status};
}

function openAdapters(saved,library,commit){
  const next=structuredClone(saved),p=next.profile;
  const ids=[next.selectedModel,...p.extraModels].filter(Boolean);
  const {body,dialog,act,line,status}=extraPanel('适配器管理');
  dialog.classList.add('adapter-editor');
  const rows=p.adapters??=[];
  const base=el('select'),alias=el('input'),params=el('textarea'),parts=el('section'),list=el('section');
  let editing=-1,files=[];
  alias.placeholder='适配器模型别名';
  for(const id of ids){
    const model=library.find(m=>m.id===id);
    const name=p.models[id]?.alias||'base-'+id.slice(0,8);
    base.add(new Option(name+' · '+model?.name,id));
  }
  function field(value,hint,write){
    const f=el('input'); f.placeholder=f.title=hint; f.value=value??'';
    f.oninput=()=>write(f.value.trim());return f;
  }
  function labeled(title,control){
    const label=el('label','adapter-field');
    label.append(el('span','',title),control);
    return label;
  }
  function draw(){
    parts.replaceChildren();
    for(const id of ids){
      const block=p.models[id];
      if(!block?.adapter)continue;
      parts.append(line(el('small','','基础模型直接挂载 · '+(block.alias||id)+' · '+JSON.stringify(block.adapter)),
        act('移除挂载',()=>{delete block.adapter;draw();},'ghost')));
    }
    files.forEach((item,i)=>{
      const mode=el('select');
      for(const [v,label] of [['','LoRA / 自动'],['add','向量 · add'],['project','向量 · project']]) mode.add(new Option(label,v));
      mode.value=item.mode||'';mode.onchange=()=>mode.value?item.mode=mode.value:delete item.mode;
      const decode=el('input');decode.type='checkbox';decode.checked=!!item['decode-only'];
      decode.onchange=()=>decode.checked?item['decode-only']=true:delete item['decode-only'];
      const check=el('label','decode-only');check.append(decode,'仅解码');
      const controls=line(
        labeled('权重',field(item.scale,'默认 1',v=>v?item.scale=Number(v):delete item.scale)),
        labeled('生效层范围',field(item.layers?.join('-'),'全部层，如 1-20',v=>v?item.layers=v.split('-').map(Number):delete item.layers)),
        labeled('应用模式',mode),check,act('移除',()=>{files.splice(i,1);draw();},'ghost'));
      controls.classList.add('adapter-controls');
      parts.append(labeled('适配器文件 '+(i+1),field(item.file,'文件路径',v=>item.file=v)),controls);
    });
    list.replaceChildren(el('strong','','已配置 · '+rows.length));
    rows.forEach((r,i)=>list.append(line(el('span','',r.base+' → '+r.alias+' · '+r.adapter.length+' 项'),
      act('编辑',()=>{
        editing=i;const {alias:name,base:b,adapter,...rest}=r;
        alias.value=name;base.value=ids.find(id=>p.models[id]?.alias===b)||'';
        params.value=JSON.stringify(rest,null,2);files=structuredClone(adapter);draw();
      }),act('删除',()=>{rows.splice(i,1);reset();},'ghost'))));
  }
  function reset(){editing=-1;files=[];params.value='{}';alias.value='';draw();}
  function append(info){
    if(!info)return;
    files.push({file:info.file});draw();
    status.textContent=info.base?'PEFT 训练底模 · '+info.base+'，请核对选择':'请自行核对 GGUF 类型与底模兼容性';
  }
  const results=el('section'),query=el('input');query.placeholder='搜索 PEFT 或输入作者/仓库（含 GGUF）';
  const search=act('搜索 Hugging Face',async()=>{
    results.replaceChildren();
    const hits=await api['adapter:search'](query.value);
    if(!hits.length) results.textContent='没有找到仓库';
    for(const hit of hits) results.append(act(hit.id,async()=>{
      const entries=await api['adapter:files'](hit.id);
      results.replaceChildren(el('strong','',hit.id+' · '+entries.length+' 个候选文件'));
      for(const f of entries)results.append(act('下载并添加 '+f.name+' · '+bytes(f.size),async()=>{
        status.textContent='正在下载 '+f.name;
        append(await api['adapter:download'](f.id));
      }));
    }));
  });
  const migrate=act('预览旧控制向量',()=>{
    const cfg={...p.engine,...p.models[base.value]};
    if(cfg['cvec-dir'] && cfg['cvec-dir']!=='per-layer')throw Error('single:L 无法等价迁移，请手动选择文件');
    const inputs=[];
    if(cfg['control-vector']) inputs.push({file:cfg['control-vector']});
    for(const s of String(cfg['control-vector-scaled']||'').split(',').filter(Boolean)){
      const i=s.lastIndexOf(':');inputs.push({file:s.slice(0,i),scale:Number(s.slice(i+1))});
    }
    if(!inputs.length)throw Error('当前底模没有旧控制向量');
    for(const a of inputs){
      a.mode=cfg['cvec-mode']||'add';
      if(cfg['control-vector-layer-range'])a.layers=String(cfg['control-vector-layer-range']).split(/[,\s]+/).map(Number);
    }
    if(confirm('追加到当前编辑区？旧设置保留供旧版使用。\n'+JSON.stringify(inputs,null,2))){files.push(...inputs);draw();}
  });
  const save=act('加入列表',()=>{
    if(!base.value||!alias.value.trim()||!files.length)throw Error('请选底模、填写别名并添加文件');
    const block=p.models[base.value]??={};
    block.alias ||= 'base-'+base.value.slice(0,8);
    const overrides=JSON.parse(params.value||'{}');
    if(!overrides||typeof overrides!=='object'||Array.isArray(overrides))throw Error('请填写 JSON 对象');
    rows[editing<0?rows.length:editing]={...overrides,base:block.alias,alias:alias.value.trim(),adapter:files};
    reset();
  });
  body.append(el('small','','共享基础模型的显存、视觉和上下文。无别名时将写入所示 base- 别名。仅挂载可信文件。'),
    list,line(labeled('基础模型',base),labeled('适配器别名（API 模型名）',alias)),line(act('选择文件',async()=>append(await api['adapter:pick'](false))),
      act('PEFT 文件夹',async()=>append(await api['adapter:pick'](true))),migrate),
    line(labeled('Hugging Face 搜索词或仓库名',query),search),results,parts,
    labeled('采样与思考参数（可选 JSON）',params),
    el('small','','默认继承全局。例如 {"temperature":0.3,"reasoning-effort":"high"}'),
    line(save,act('清空编辑区',reset,'ghost')),line(act('保存列表和当前启动配置',async()=>{
      if(files.length||alias.value)throw Error('请先加入列表或清空编辑区');
      await commit(next);dialog.close();
    },'primary')));
  reset();
}

document.getElementById('bench-open').onclick=()=>{
  const {body,act,line,status,dialog}=extraPanel('性能测试 · 最近 100 次');
  const names={short:'短文本',long:'长提示词',multi:'多轮对话',parallel:'双请求并发',switch:'会话切换',vision:'视觉'};
  const kind=el('select'),history=el('section');
  for(const [id,label] of Object.entries(names))kind.add(new Option(label,id));
  const fmt=v=>Number.isFinite(v)?v.toFixed(1):'—';
  const pct=v=>Number.isFinite(v)?fmt(v*100)+'%':'—';
  async function refresh(){
    const records=await api['benchmark:history']();
    history.replaceChildren();
    for(const row of records.filter(r=>r.kind===kind.value)){
      const title=el('strong','',row.alias+' · '+row.tag+' · 配置 '+row.config);
      const table=el('table');
      for(const cols of [['TPS','TTFT ms','预填充 TPS','耗时 ms','生成量','草稿接受','缓存复用'],
        ...row.rows.map(r=>[fmt(r.tps),fmt(r.ttft),fmt(r.prefill),fmt(r.ms),r.tokens??'—',pct(r.acceptance),pct(r.reuse)])]){
        const tr=el('tr');tr.append(...cols.map(v=>el('td','',v)));table.append(tr);
      }
      history.append(title,el('small','',new Date(row.date).toLocaleString()+' · 总耗时 '+fmt(row.elapsed)+' ms · 显存 '+(row.vram?bytes(row.vram):'—')+' · 系统内存 '+bytes(row.ram)),table);
    }
    if(!history.childElementCount)history.textContent='该场景还没有测试记录';
  }
  let running=false;
  const run=act('开始测试',async()=>{
    running=kind.disabled=true;status.textContent='测试中…';
    try{await api['benchmark:run'](kind.value);await refresh();status.textContent='';}
    finally{running=kind.disabled=false;}
  },'primary');
  dialog.addEventListener('close',()=>{if(running)void api['benchmark:cancel']();});
  body.append(line(kind,run,act('取消测试',()=>api['benchmark:cancel'](),'ghost')),
    el('small','','当前服务 · 每次请求最多生成 256 Token。每行对应一次请求。整机资源在开始、结束及每 5 秒采样，取最高值。未上报的指标显示 —。'),history);
  kind.onchange=()=>refresh().catch(e=>status.textContent=cleanError(e));
  kind.onchange();
};
