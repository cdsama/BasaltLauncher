function createTuningEditor({api,el,pill,toast,cleanError,profileEditor}) {
  const get=id=>document.getElementById('tune-'+id);
  const target=get('model'),goal=get('goal'),review=get('review'),status=get('status');
  const undoButtons=[get('undo'),document.getElementById('profile-tune-undo')];
  let state,stamp,proposal,busy=false,run=0;
  const show=(message,error=false)=>{
    status.classList.toggle('error',error);
    status.textContent=message;
  };
  function refresh() {
    const s=state.service;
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
    get('generate').disabled=!!busy || s.phase!=='running' || !s.modern || !target.value || !goal.value.trim() || s.restarting;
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
    const key=JSON.stringify([settings.activeTag,settings.profile,settings.selectedModel,service.instance,service.testAlias,ids]);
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
  target.onchange=()=>reset(false);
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
      const value=await api['tuning:generate']({goal:goal.value,id:target.value,follow});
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
