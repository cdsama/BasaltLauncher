function createWorkbench(){
  const form=$('lab-form'),f=form.elements;
  const stamp=date=>new Date(date).toLocaleString();
  const fmt=n=>Number.isFinite(n)?n.toFixed(1):'—';
  const pct=n=>Number.isFinite(n)?fmt(n*100)+'%':'—';
  const report=e=>toast(cleanError(e),true);
  const act=(name,fn)=>{
    const b=button(name,'secondary');
    b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){report(e);}finally{b.disabled=false;}};
    return b;
  };
  function table(head,rows){
    const wrap=el('div','work-scroll'),t=el('table');
    for(const [i,cols] of [head,...rows].entries()){
      const tr=el('tr');
      for(const val of cols){
        const td=el(i?'td':'th');
        td.append(val instanceof Node?val:String(val??'—'));tr.append(td);
      }
      t.append(tr);
    }
    wrap.append(t);return wrap;
  }
  function exporter(name,data){
    const csv=name.endsWith('.csv');
    const text=csv?'\ufeff'+data.map(row=>row.map(v=>{
      let s=String(v??'');if(/^[=+@\-\t\r]/.test(s))s="'"+s;
      return '"'+s.replaceAll('"','""')+'"';
    }).join(',')).join('\r\n'):JSON.stringify(data,null,2);
    const link=el('a');link.download=name;
    link.href=URL.createObjectURL(new Blob([text],{type:csv?'text/csv':'application/json'}));
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);
  }
  let records=[],rank,loaded=false,last='',running=false;
  function detail(row){
    const {body,dialog}=extraPanel('性能测试结果 · '+row.alias);
    body.classList.add('bench-result');
    const summary=el('div','bench-summary'),actions=el('div','actions');
    for(const [name,value] of [['生成 TPS · 中位数',fmt(row.stats?.tps?.median??row.rows[0]?.tps)],['首字 ms · 中位数',fmt(row.stats?.ttft?.median??row.rows[0]?.ttft)],['总吞吐 TPS',fmt(row.throughput?.median)],['显存峰值',bytes(row.vram)]]){
      const card=el('div');card.append(el('small','',name),el('strong','',value));summary.append(card);
    }
    body.append(summary);
    if(row.setup)actions.append(act('复用测试设置',()=>{
      if(running)throw Error('请等待本轮测试结束');
      for(const [key,val] of Object.entries(row.setup)){
        const field=f.namedItem(key);
        if(!field)continue;
        field.value=val??'';
        if(field.selectedIndex===-1)field.selectedIndex=0;
      }
      f.parallel.disabled=f.kind.value!=='parallel';
      if(f.parallel.disabled)f.parallel.value=2;
      f.prompt.value='';
      dialog.close();form.scrollIntoView({block:'start'});
      toast('已载入测试参数。自定义提示词和图片需重新提供。');
    }));
    const names={tps:'生成 TPS',ttft:'首字 ms',ms:'耗时 ms',prefill:'预填充 TPS',reuse:'复用率',acceptance:'接受率'};
    if(row.stats)body.append(table(['指标','平均','中位数','P95','最小','最大'],Object.entries(row.stats).map(([key,s])=>[names[key]||key,...['mean','median','p95','min','max'].map(k=>['reuse','acceptance'].includes(key)?pct(s[k]):fmt(s[k]))])));
    const config=el('details');
    config.append(el('summary','','测试设置与启动参数'),el('pre','work-json',JSON.stringify({测试:row.setup,参数:row.params},null,2)));
    body.append(table(['轮次','输入','输出','TPS','首字 ms','预填充 TPS','耗时 ms','接受率','复用率'],row.rows.map(r=>[r.round,r.input,r.tokens,fmt(r.tps),fmt(r.ttft),fmt(r.prefill),fmt(r.ms),pct(r.acceptance),pct(r.reuse)])),
      config,actions);
    if(row.snapshot)actions.append(act('另存为启动方案',()=>savePreset(row.snapshot)),act('载入启动配置',()=>usePreset(row.snapshot,dialog)));
  }
  function compare(){
    const selected=[...$('lab-history').querySelectorAll('input:checked')].map(c=>records[c.value]);
    const box=$('lab-diff');box.replaceChildren();
    if(selected.length!==2)return;
    const [a,b]=selected;
    if(a.alias!==b.alias||JSON.stringify(a.setup)!==JSON.stringify(b.setup))box.append(el('p','','模型或测试条件不同，请谨慎比较。'));
    const diff=[];
    for(const k of ['tps','ttft','prefill','ms','throughput']){
      const read=r=>k==='throughput'?r.throughput?.median:r.stats?.[k]?.median;
      const x=read(a),y=read(b);
      diff.push([k,fmt(x),fmt(y),x&&Number.isFinite(y)?pct((y-x)/x):'—']);
    }
    for(const k of new Set([...Object.keys(a.params||{}),...Object.keys(b.params||{})])){
      const x=JSON.stringify(a.params?.[k]),y=JSON.stringify(b.params?.[k]);
      if(x!==y)diff.push([k,x,y,'']);
    }
    box.append(table(['指标 / 参数',stamp(a.date),stamp(b.date),'变化'],diff));
  }
  function history(){
    $('lab-history').replaceChildren(records.length?table(['对比','时间','模型 / 引擎','场景','TPS 中位数','TTFT ms','总吞吐 TPS','显存','详情',''],records.map((r,i)=>{
      const c=el('input');c.type='checkbox';c.value=i;
      c.onchange=()=>{if($('lab-history').querySelectorAll('input:checked').length>2)c.checked=false;compare();};
      return [c,stamp(r.date),r.alias+' · '+r.tag,[...f.kind.options].find(o=>o.value===r.kind)?.text||r.kind,fmt(r.stats?.tps?.median??r.rows[0]?.tps),fmt(r.stats?.ttft?.median??r.rows[0]?.ttft),fmt(r.throughput?.median),r.vram?bytes(r.vram):'—',act('查看',()=>detail(r)),act('删除',async()=>{
        if(confirm('删除这条测试记录？')){await api['benchmark:delete'](r.id||r.date);await refresh();}
      })];
    })):el('p','','还没有测试记录。'));compare();
  }
  function ranking(box=$('grid-results')){
    const k=$('grid-sort').value,m=['ttft','vram'].includes(k)?1:-1;
    const rows=[...(rank?.results||[])].sort((a,b)=>!Number.isFinite(a[k])?1:!Number.isFinite(b[k])?-1:m*(a[k]-b[k]));
    box.replaceChildren();
    if(rows.length)box.append(el('p','','按'+$('grid-sort').selectedOptions[0].text+'排序'),table(['spec','槽数','prefill','预留 MiB','TPS','吞吐 TPS','首字 ms','显存','结果'],rows.map(r=>{
      const rec=r.id&&records.find(v=>v.id===r.id);
      return [r.spec??'继承',r['max-running']??'继承',r.prefill??'继承',r['vram-reserve-mib']??'继承',fmt(r.tps),fmt(r.throughput),fmt(r.ttft),r.vram?bytes(r.vram):'—',r.error||(rec?act('查看方案',()=>detail(rec)):'记录已移除')];
    })));
  }
  async function refresh(){
    [records,rank]=await Promise.all([api['benchmark:history'](),api['benchmark:rank']()]);
    history();ranking();
  }
  function update(state){
    const s=state.service;
    $('lab-model').textContent=(s.testAlias||'准备中')+' · '+s.tag;
    $('lab-style').hidden=!s.qwen4;
    const levels=s.reasoning?.levels||[];
    const key=JSON.stringify(levels);
    if(last!==key){
      last=key;f.effort.replaceChildren(new Option('Default',''),...levels.filter(l=>l.value!=='custom').map(l=>new Option(l.label,l.value)));
    }
    if(!loaded){loaded=true;refresh().catch(report);}
  }
  api['on:lab-step'](s=>$('lab-status').textContent=s);
  async function start(auto,resume=false){
    if(running||!form.reportValidity())return;
    const options={...readForm(form),terse:state.service.qwen4?f.terse.value:'',spec:$('grid-spec').value,slots:$('grid-slots').value,prefill:$('grid-prefill').value,reserve:$('grid-reserve').value,resume};
    if(auto&&profileEditor.changed())return toast('请先保存或放弃启动配置草稿',true);
    running=true;
    for(const id of ['lab-run','grid-run','grid-resume'])$(id).disabled=true;
    $('lab-stop').disabled=false;
    $('lab-status').textContent='准备中…';
    let result;
    try{
      result=await api[auto?'benchmark:auto':'benchmark:run'](options);
      $('lab-status').textContent=result?'':'已取消';
    }catch(e){$('lab-status').textContent=cleanError(e);}
    finally{
      running=false;
      for(const id of ['lab-run','grid-run','grid-resume'])$(id).disabled=false;
      $('lab-stop').disabled=true;await refresh().catch(report);
      if(result){
        if(auto){
          rank=result;
          const {body}=extraPanel('自动调优结果');
          ranking(body);
        }else detail(result);
      }
    }
  }
  form.onsubmit=e=>{e.preventDefault();void start(false);};
  f.kind.onchange=()=>{f.parallel.disabled=f.kind.value!=='parallel';form.querySelector('[name=length]').value=f.kind.value==='long'?8192:0;};
  $('lab-stop').onclick=()=>api['benchmark:cancel']();
  $('grid-run').onclick=()=>start(true);
  $('grid-resume').onclick=()=>start(true,true);
  $('grid-sort').onchange=()=>ranking();
  $('lab-export').onclick=()=>exporter('benchmarks.json',records.map(({snapshot,...r})=>r));
  $('lab-csv').onclick=()=>exporter('benchmarks.csv',[['时间','模型','引擎','场景','TPS','TTFT ms','吞吐 TPS'],...records.map(r=>[stamp(r.date),r.alias,r.tag,r.kind,r.stats?.tps?.median,r.stats?.ttft?.median,r.throughput?.median])]);
  $('bench-open').onclick=()=>navigate('lab');

  let lastMonitor=0,busy=false;
  function chart(label,points,show=fmt){
    const block=el('div','panel inset work-chart');
    const values=points.filter(Number.isFinite);
    block.append(el('small','',label),el('strong','',show(points.at(-1))));
    const canvas=el('canvas');canvas.width=540;canvas.height=110;
    block.append(canvas);
    const ctx=canvas.getContext('2d');
    const scale=100/Math.max(0.01,...values);
    ctx.strokeStyle='#90ecc5';ctx.lineWidth=3;ctx.beginPath();
    let connected=false;
    points.forEach((n,i)=>{
      if(!Number.isFinite(n)){connected=false;return;}
      ctx[connected?'lineTo':'moveTo'](i*538/Math.max(1,points.length-1),106-n*scale);
      connected=true;
    });
    ctx.stroke();
    block.append(el('small','',values.length?'峰值 '+show(Math.max(...values)):'等待引擎上报'));
    return block;
  }
  async function monitor(force=false){
    if(busy||(!force&&Date.now()-lastMonitor<4500))return;
    busy=true;lastMonitor=Date.now();
    try{
      const {points,usage,slots,jobs}=await api['monitor:read'](Number($('monitor-window').value));
      $('monitor-job-panel').hidden=!jobs.length;
      $('monitor-jobs').replaceChildren(jobs.length?table(['请求','操作'],jobs.map(job=>[job.label,act('停止请求',async()=>{
        await api['monitor:abort'](job.id);void monitor(true);
      })])):'');
      const end=points.at(-1);
      const cards=$('monitor-cards');
      cards.replaceChildren(chart('输出吞吐 · Token/s',points.map(p=>p.tps)),chart('输入吞吐 · Token/s',points.map(p=>p.prefill)),
        chart('首卡显存',points.map(p=>p.vram),n=>n?bytes(n):'—'),chart('系统内存',points.map(p=>p.ram),n=>n?bytes(n):'—'));
      for(const gpu of Object.keys(end?.cards||{})){
        for(const [k,title,format] of [['gpu_utilization_ratio','占用',pct],['gpu_temperature_celsius','温度 °C',fmt],['gpu_power_watts','功耗 W',fmt]]){
          if(end.cards[gpu][k]!=null)cards.append(chart('GPU '+gpu+' · '+title,points.map(p=>p.cards[gpu]?.[k]),format));
        }
      }
      const box=$('monitor-slots');
      const models=Object.entries(end?.models||{});
      box.replaceChildren(models.length?table(['模型','运行中','排队','槽位','KV 使用 / 容量','会话锁页'],models.map(([model,m])=>[model,m.requests_running,m.requests_waiting,m.request_slots,
        (m.kv_cache_used_tokens??'—')+' / '+(m.kv_cache_capacity_tokens??'—'),m.conversation_cache_locked_bytes!=null?bytes(m.conversation_cache_locked_bytes):'—'])):el('p','','等待引擎指标或当前版本不支持'));
      if(slots.length)box.append(table(['槽位','模型','状态','上下文','生成 Token','TPS','首字 ms','提示处理 ms'],slots.map(s=>[s.slot,s.model,s.busy==null?s.state:s.busy?'运行中':'空闲',(s.context??'—')+' / '+(s.limit??'—'),s.tokens,fmt(s.tps),fmt(s.ttft),fmt(s.ms)])));
      const cutoff=new Date();cutoff.setDate(cutoff.getDate()-Number($('usage-days').value)+1);
      const day=new Date(+cutoff-cutoff.getTimezoneOffset()*60000).toISOString().slice(0,10);
      const head=['日期','模型','版本','请求','输入','生成','复用','草稿接受','平均首字 ms'];
      const rows=usage.filter(r=>r.date>=day).map(r=>[r.date,r.alias,r.tag,r.requests,r.input,r.output,r.cached,pct(r.accepted/r.draft),fmt(r.ttftMs/r.count)]);
      $('usage-table').replaceChildren(rows.length?table(head,rows):el('p','','尚无推理记录'),el('small','','按采样间隔的计数差统计，仅包含启动器运行期间观测到的增量。'));
      $('usage-export').onclick=()=>exporter('usage.csv',[head,...rows]);
    }catch(e){report(e);}finally{busy=false;}
  }
  for(const id of ['monitor-window','usage-days'])$(id).onchange=()=>monitor(true);
  setInterval(()=>{if(view==='monitor')void monitor();},5000);

  function usePreset(item,dialog){
    const ids=[item.selectedModel,...item.profile.extraModels].filter(Boolean);
    if(ids.some(id=>!state.settings.models.some(m=>m.id===id&&!m.missing)))throw Error('方案中有模型缺失，请先恢复模型文件');
    if(item.tag!==state.settings.activeTag&&!confirm('方案来自 '+item.tag+'，请在当前版本重新检查参数。继续载入？'))return;
    navigate('profile');
    if(profileEditor.loadDraft(item)){
      (dialog||document.querySelector('dialog.extras[open]'))?.close();
      toast('已载入编辑区，检查后可保存或重启');
    }
  }
  async function savePreset(value){
    const {body,dialog,line,act}=extraPanel('启动方案');
    const name=el('input');name.placeholder='输入方案名称或新名称';name.maxLength=80;
    const list=el('div','work-stack');
    async function renderList(){
      const rows=await api['profiles:manage']('list');
      list.replaceChildren(...rows.map(item=>line(el('strong','',item.name),
        el('small','',item.tag+' · '+(state.settings.models.find(m=>m.id===item.selectedModel)?.name||'未找到模型')),
        act('载入',()=>usePreset(item,dialog)),act('重命名',()=>change('rename',item.name,name.value)),
        act('删除',()=>confirm('删除方案 '+item.name+'？')&&change('delete',item.name)))));
    }
    async function change(op,key,data){await api['profiles:manage'](op,key,data);name.value='';await renderList();}
    body.append(line(name,act(value?'保存此测试配置':'保存当前草稿',()=>change('save',name.value,value||profileEditor.getDraft()))),
      el('small','','载入只修改编辑区，保留当前引擎版本。重命名时请先在上方填写新名称。'),list);
    await renderList();
  }
  $('profile-presets').onclick=()=>savePreset().catch(report);
  async function versionDiff(tag){
    const {body,status}=extraPanel('版本兼容性报告');
    try{
      const result=await api['release:diff'](tag);
      const fmtValue=v=>typeof v==='string'?v:JSON.stringify(v);
      body.append(el('h3','',result.from+' → '+result.tag),el('p','','按两个版本的配置文档与已保存参数比较，包含未启用模型的覆盖项。'));
      for(const text of result.warnings)body.append(el('p','error',text));
      const list=el('div'),only=el('input');only.type='checkbox';
      const label=el('label');label.append(only,' 仅显示已设置参数');
      if(!result.rows)return body.append(el('p','','该版本缺少配置 Schema，无法完整比较。'));
      body.append(label,list);
      only.onchange=()=>{
        const rows=result.rows.filter(r=>!only.checked||r.used).sort((a,b)=>Number(b.used)-Number(a.used));
        list.replaceChildren(rows.length?table(['参数','变化','当前版本','目标版本','已设置'],rows.map(r=>[r.key,r.kind,fmtValue(r.before),fmtValue(r.after),r.used?'是':'—'])):el('p','','未发现匹配的差异'));
      };
      only.onchange();
    }catch(e){status.textContent=cleanError(e);}
  }
  let storeStamp;
  function storeAdapters(){
    const stamp=JSON.stringify([state.settings.activeTag,state.settings.modelDir,state.settings.profile,state.transfers.filter(t=>t.kind==='adapter').map(t=>[t.id,t.phase])]);
    if(stamp===storeStamp)return;
    storeStamp=stamp;
    const {body,line,act,status}=extraPanel('适配器库',$('adapter-store'));
    const list=el('div','work-stack');
    async function draw(){
      const p=state.settings.profile;
      const local=await api['adapter:manage']('list'),downloads=await api['adapter:local']();
      const rows=[...local,...downloads.filter(d=>!local.some(v=>v.file===d.file))];
      list.replaceChildren();
      for(const item of rows){
        const links=[];
        for(const r of p.adapters||[])if(r.adapter.some(a=>a.file===item.file))links.push(r.base+' → '+r.alias);
        for(const [id,m] of Object.entries(p.models))if(m.adapter?.some(a=>a.file===item.file))links.push(m.alias||state.settings.models.find(v=>v.id===id)?.name||id);
        const tools=line(act('复制路径',()=>api['clipboard:write'](item.file)));
        if(!item.missing&&state.settings.features['0.12.0'])tools.append(act('配置挂载',()=>{
          profileEditor.adapters(item);
        }));
        if(local.includes(item))tools.append(act('移除登记',async()=>{await api['adapter:manage']('remove',item.file);await draw();}));
        list.append(el('strong','',(item.missing?'文件不可用':bytes(item.size))+' · '+(item.base||'请核对训练底模')),
          el('code','work-json',item.file),el('small','',links.length?'已保存配置 · '+links.join('，'):'当前方案未挂载'),tools);
      }
      if(!rows.length)list.append(el('p','','暂无适配器。可登记本地文件或从适配器管理中下载。'));
    }
    body.append(line(...[['file','登记文件'],['folder','登记 PEFT 目录']].map(([op,title])=>act(title,async()=>{await api['adapter:manage'](op);await draw();}))),
      el('small','','自动列出已下载文件。移除登记保留磁盘文件和已保存的挂载关系。'),list);
    draw().catch(e=>status.textContent=cleanError(e));
  };
  async function modelInfo(m,info){
    const {body}=extraPanel(m.name);
    const p=state.settings.profile;
    body.append(table(['项目','详情'],[['文件',m.path||m.file],['大小',bytes(m.size)],['格式版本',m.version],
      ['来源',m.repo||m.source?.repo],['引擎文档匹配（按名称）',info?.name],['支持输入',info?.input?.join(' / ')],
      ['上下文上限',info?.maxContext],['推荐 KV',info?.recommend?.kv?.join(' / ')],['当前别名',p.models[m.id]?.alias]]),
      el('pre','work-json',JSON.stringify({分片:m.parts,模型覆盖参数:p.models[m.id]||{}},null,2)));
    if(!m.missing)try{
      const data=await api['model:details'](m.id);
      body.append(el('h3','','模型文件检查'),el('small','','检查文件头、声明大小及分片关系，未对权重做完整哈希校验。'),
        table(['文件','大小'],data.parts.map(v=>[v.file,bytes(v.size)])));
      if(data.sections.length){
        const filter=el('input'),list=el('div');filter.placeholder='筛选文件段 · 共 '+data.sections.length+' 项';
        filter.oninput=()=>list.replaceChildren(table(['文件段','偏移','大小'],data.sections.filter(v=>v.name.toLowerCase().includes(filter.value.toLowerCase())).map(v=>[v.name,v.offset,bytes(v.size)])));
        body.append(filter,list);filter.oninput();
      }
    }catch(e){body.append(el('p','error',cleanError(e)));}
  }
  $('network-check').onclick=async e=>{
    const b=e.currentTarget,r=$('network-results');b.disabled=true;r.textContent='检测中…';
    try{r.replaceChildren(table(['站点','代理','HTTP / 错误','耗时 ms'],await api['network:check']()));}
    catch(err){r.textContent=cleanError(err);}finally{b.disabled=false;}
  };
  $('connect-help').onclick=async()=>{
    const {body,act}=extraPanel('连接与诊断'),s=state.service;
    const error=s.detail||s.error||'';
    body.append(el('p','',error||s.phase),el('p','','可在日志中查看引擎启动详情。'));
    const findings=await api['service:diagnosis']().catch(()=>[]);
    if(findings.length){
      body.append(el('h3','','近期日志中的可能原因'));
      for(const r of findings)body.append(el('strong','',r.title),el('p','',r.tip));
    }
    if(!s.url||!s.active)return;
    const base=s.url.replace(/\/$/,'').replace(/\/v1$/,'')+'/v1';
    const sample='from openai import OpenAI\nimport os\nclient = OpenAI(base_url='+JSON.stringify(base)+', api_key=os.getenv("BASALT_API_KEY", "local"))\nprint(client.chat.completions.create(model='+JSON.stringify(s.testAlias||'model')+', messages=[{"role":"user","content":"Hello"}]))';
    const payload=JSON.stringify({model:s.testAlias||'model',messages:[{role:'user',content:'Hello'}]});
    const js='import OpenAI from "openai";\nconst client=new OpenAI({baseURL:'+JSON.stringify(base)+',apiKey:process.env.BASALT_API_KEY||"local"});\nconsole.log(await client.chat.completions.create('+payload+'));';
    const ps='$body = @\'\n'+payload+'\n\'@\nInvoke-RestMethod -Uri \''+(base+'/chat/completions').replaceAll("'","''")+'\' -Method Post -ContentType "application/json" -Headers @{Authorization="Bearer $env:BASALT_API_KEY"} -Body ([Text.Encoding]::UTF8.GetBytes($body))';
    const quote=value=>"'"+value.replaceAll("'","'\\''")+"'";
    const curl='curl '+quote(base+'/chat/completions')+' -H "Authorization: Bearer ${BASALT_API_KEY:-local}" -H "Content-Type: application/json" -d '+quote(payload);
    for(const [key,val] of [['OpenAI Base URL',base],['模型',s.testAlias],['Python · 已启用密钥时设置 BASALT_API_KEY',sample],['Node.js · openai',js],['PowerShell',ps],['cURL · Bash',curl]]){
      if(val)body.append(el('strong','',key),el('pre','work-json',val),act('复制',()=>api['clipboard:write'](val)));
    }
  };
  return {update,monitor,modelInfo,versionDiff,storeAdapters};
}
