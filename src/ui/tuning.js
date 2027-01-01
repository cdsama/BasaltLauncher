function createTuningEditor({api,el,pill,toast,cleanError,profileEditor}) {
  const get=id=>document.getElementById('tune-'+id);
  const target=get('model'),goal=get('goal'),review=get('review'),status=get('status');
  const undoButtons=[get('undo'),document.getElementById('profile-tune-undo')];
  let state,stamp,proposal,busy=false,run=0;
  const show=(message,error=false)=>{
    status.classList.toggle('error',error);
    status.textContent=message;
  };
  const labels={
    'max-context':'上下文长度',kv:'KV 缓存精度',spec:'投机解码窗口','max-running':'最大并发请求数',
    'kv-pool':'共享 KV 池','kv-resident':'常驻 KV 容量',prefill:'预填充块大小','vram-reserve-mib':'显存预留 MiB',
    'ple-io':'PLE 权重读取','conversation-cache-mib':'会话缓存 MiB','conversation-cache-slots':'会话缓存槽位',
    'conversation-cache-prefault-mib':'会话缓存预加载 MiB','checkpoint-pool-mib':'检查点池 MiB',terse:'简洁模式'
  };
  const locks=new Map();
  function renderLocks(){
    const id=target.value,p=state.settings.profile,local=p.models[id]||{};
    if(!locks.has(id))locks.set(id,new Set(['max-context','kv']));
    const selected=locks.get(id),keys=state.tuneKeys?.[id]||[];
    const box=get('options');
    box.replaceChildren(...Object.keys(labels).filter(key=>keys.includes(key)).map(key=>{
      const label=el('label'),check=el('input'),name=el('span');
      check.type='checkbox';check.value=key;check.checked=selected.has(key);
      check.onchange=()=>{
        if(check.checked)selected.add(key);else selected.delete(key);
        reset(false);
      };
      name.append(el('strong','',labels[key]),el('code','',key));
      const v=local[key]??p.engine[key];
      const source=local[key]!=null?'模型':'全局';
      label.append(check,name,el('small','',v==null?'引擎默认':source+' · '+String(v)));
      return label;
    }));
    if(!keys.length)box.append(el('small','',id?'暂无可调参数':'请先选择目标模型'));
  }
  function refresh() {
    const s=state.service;
    const options=[...get('options').querySelectorAll('input')];
    const count=options.filter(input=>input.checked).length;
    for(const input of options)input.disabled=!!busy;
    get('count').textContent='已锁定 '+count+' / '+options.length;
    get('selected').textContent=options.filter(input=>input.checked).map(input=>input.value).join(' · ')||'未锁定可调参数';
    target.disabled=!!busy;
    goal.disabled=!!busy;
    for(const preset of get('presets').children) preset.disabled=!!busy;
    get('cancel').hidden=busy!=='generate';
    get('reset').hidden=!proposal;
    get('reset').disabled=!!busy;
    const label=proposal?'继续优化':'生成并验证';
    if (get('generate-label').dataset.label!==label) {
      get('generate-label').dataset.label=label;
      get('generate-label').textContent=label;
    }
    get('generate').disabled=!!busy || count===options.length || s.phase!=='running' || !s.modern || !target.value || !goal.value.trim() || s.restarting;
    get('apply').hidden=!proposal;
    get('apply').disabled=!!busy || !proposal?.valid || s.restarting || s.phase!=='running';
    const undo=state.settings.tuningUndo;
    for(const btn of undoButtons) {
      btn.hidden=!undo || undo.tag!==state.settings.activeTag;
      btn.disabled=!!busy || s.restarting;
      btn.title=undo?undo.model+' · '+new Date(undo.time).toLocaleString():'';
    }
  }
  function reset(clear) {
    proposal=null;
    if(clear) goal.value='';
    get('badge').replaceChildren();
    review.replaceChildren(el('p','','选择优化目标，或用自己的话描述需求。这里将展示参数差异、配置检查和显存规划结果。'));
    show('');
    refresh();
  }
  function table(rows) {
    const result=el('table');
    for(const [i,values] of [['项目','当前','方案'],...rows].entries()){
      const row=el('tr');
      for(const value of values) row.append(el(i?'td':'th','',String(value??'—')));
      result.append(row);
    }
    review.append(result);
  }
  function render(p) {
    const size=n=>Number.isFinite(n)?(n/1073741824).toFixed(2)+' GiB':'—';
    const verdict=m=>({fits:'显存可容纳',ram:'需要系统内存',no:'无法启动'})[m.verdict] || '未确认';
    const {before,after}=p;
    get('badge').replaceChildren(pill(p.valid?'验证通过':'需要调整',p.valid?'green':'amber'));
    review.replaceChildren(el('h3','',p.model),el('p','',p.reason));
    table(p.changes.map(c=>[c.key,(c.old??'默认')+' · '+c.source,c.value]));
    review.append(el('h3','',p.check?'配置检查通过':'配置检查失败'));
    const rows=[['显存规划',verdict(before),verdict(after)],['上下文',before.context,after.context],['KV',before.kv,after.kv]];
    for(const id of new Set([...before.cards,...after.cards].map(c=>c.device))){
      rows.push(['GPU '+id,size(before.cards.find(c=>c.device===id)?.used),size(after.cards.find(c=>c.device===id)?.used)]);
    }
    rows.push(['主机内存',size(before.host),size(after.host)]);
    table(rows);
    if(after.why) review.append(el('p','',after.why));
    if(after.skipped.length) review.append(el('p','','未参与规划的参数 · '+after.skipped.join(', ')));
    for(const error of p.errors) review.append(el('p','error',error));
    review.append(el('p','tune-foot','按当前可用资源估算，未扣除运行中的模型占用。实际速度需重启后测试。可以继续输入要求调整方案。'));
  }
  function update(next) {
    state=next;
    const {settings,service,hardware}=state;
    const ids=service.modelIds || [];
    const key=JSON.stringify([settings.activeTag,settings.profile,settings.selectedModel,service.instance,service.testAlias,ids,state.tuneKeys]);
    if(stamp!==key) {
      stamp=key;
      const options=settings.models.filter(m=>ids.includes(m.id));
      target.replaceChildren(...options.map(m=>new Option(m.name,m.id)));
      const active=options.find(m=>settings.profile.models[m.id]?.alias===service.testAlias || m.name===service.testAlias);
      if(active) target.value=active.id;
      else if(options.length>1) {
        target.prepend(new Option('请选择要调参的模型',''));
        target.value='';
      }
      renderLocks();
      reset(false);
    }
    get('engine').textContent=[settings.activeTag,service.testAlias && '推理模型 · '+service.testAlias].filter(Boolean).join('   /   ');
    get('hardware').textContent=hardware.gpus.map((gpu,i)=>'GPU '+i+' · '+gpu.name+' · '+(gpu.memory/1024).toFixed(1)+' GiB').join('\n') || '显存信息将由引擎规划工具读取';
    if(service.phase==='loading' && !busy) show('正在加载模型，完成后可以生成方案。');
    else if(!busy && status.textContent==='正在加载模型，完成后可以生成方案。') show('');
    if(service.reachable && !service.modern) show('需要 Basalt 0.8.0 或更高版本进行规划验证。',true);
    refresh();
  }
  api['on:tuning-step'](message=>{if(busy==='generate') show(message+'…');});
  target.onchange=()=>{renderLocks();reset(false);};
  goal.oninput=refresh;
  get('reset').onclick=()=>reset(true);
  get('presets').onclick=e=>{
    if(e.target.dataset.goal){goal.value=e.target.dataset.goal;goal.focus();refresh();}
  };
  get('cancel').onclick=async()=>{run++;await api['tuning:cancel']();show('已取消，未修改配置。');};
  get('generate').onclick=async()=>{
    if(profileEditor.changed()) return show('请先保存或放弃启动配置中的草稿。',true);
    const sequence=++run;
    const requested=stamp;
    const follow=!!proposal;
    reset(false);
    busy='generate'; refresh();show('正在准备调参…');
    try {
      const value=await api['tuning:generate']({goal:goal.value,id:target.value,follow,locked:[...document.querySelectorAll('#tune-locks input:checked')].map(e=>e.value)});
      if(sequence!==run || requested!==stamp) return;
      proposal=value;
      render(value);
      show(value.valid?'方案尚未应用。请核对参数差异。':'验证未通过，请调整目标后重新生成。',!value.valid);
    } catch(error) { if(sequence===run) show(cleanError(error),true); }
    finally {busy=false;refresh();}
  };
  async function commit(undo) {
    if (profileEditor.changed()) return toast('请先保存或放弃启动配置中的草稿。',true);
    busy='apply';refresh();
    try {
      if(await api[undo?'tuning:rollback':'tuning:apply'](undo?state.settings.tuningUndo.token:proposal.token)){
        reset(true);
        toast(undo?'已恢复上次调参前的设置，正在重启。':'已应用配置，正在重启。');
      }
    } catch(error) {toast(cleanError(error),true);}
    finally {busy=false;refresh();}
  }
  get('apply').onclick=()=>commit(false);
  for(const btn of undoButtons) btn.onclick=()=>commit(true);
  return {update};
}
