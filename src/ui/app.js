const $ = id => document.getElementById(id);
const api = window.desktop;
const views = {
  dashboard: '工作台', service: '服务状态', api: 'API', models: '模型库', market: 'Hugging Face', releases: '引擎版本', docs: '引擎文档',
  adapters:'适配器管理',monitor:'性能监控',lab:'性能测试',tuning:'AI 调参助手', profile: '启动配置', test: '模型测试', settings: '设置', transfers: '下载任务'
};
const phases = {
  stopped: ['服务停止', ''], preparing: ['初始化环境', 'amber'], loading: ['模型加载中', 'amber'],
  running: ['服务运行中', 'green'], stopping: ['正在停止', 'amber'], error: ['启动或运行失败', 'red']
};
const taskPhases = {
  queued: '准备下载', downloading: '下载中', verifying: '校验 SHA-256', converting: '转换中', installing: '解包安装中',
  done: '已完成', paused: '已暂停', error: '下载失败'
};
let state;
let view = 'dashboard';
let testRunning = false;
const queues = new Map();
const paused = new Set();
const attachmentDrafts = new Map();
let testQueue = [];
let selectedSession;
let activeSession;
function saveQueues() {
  void api['test:save-queues']([...queues.values()].flat()).catch(error => toast(cleanError(error), true));
}
function queueFor(id) {
  if (!queues.has(id)) queues.set(id, []);
  return queues.get(id);
}
let testStats = {};
let hasOutput = false;
let streamingOutput = '';
let streamingReasoning = '';
let streamFrame = 0;
const testAttachments = [];
const attachmentIcons = { image: 'image', video: 'video-camera', document: 'file-text' };
let market = { mode: 'idle', generation: 0 };

function el(tag, cls, value) {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  if (value != null) element.textContent = value;
  return element;
}

function icon(name) {
  const element = el('i', 'ph ph-' + name);
  element.setAttribute('aria-hidden', 'true');
  return element;
}

function button(label, kind = 'secondary', glyph) {
  const element = el('button', 'button ' + kind);
  element.type = 'button';
  if (glyph) element.append(icon(glyph));
  element.append(document.createTextNode(label));
  return element;
}

function action(label, command, value, options = {}) {
  const element = button(label, options.kind, options.icon);
  element.dataset.cmd = command;
  if (value != null) element.dataset.value = value;
  element.disabled = Boolean(options.disabled);
  return element;
}

function route(label, target, kind = 'ghost', glyph) {
  const element = button(label, kind, glyph);
  element.dataset.view = target;
  return element;
}

function setPill(element, label, color = '', dot = false) {
  element.className = ['pill', color].filter(Boolean).join(' ');
  element.replaceChildren();
  if (dot) element.append(el('span', 'dot'));
  element.append(document.createTextNode(label));
}

function pill(label, color = '') {
  const element = el('span');
  setPill(element, label, color);
  return element;
}

function row({ name, description, glyph, color, children = [], extra = '' }) {
  const element = el('div', 'list-row ' + extra);
  if (glyph) {
    const mark = el('span', 'row-icon ' + (color || ''));
    mark.append(icon(glyph));
    element.append(mark);
  }
  const text = el('div', 'row-text');
  text.append(el('strong', '', name));
  if (description) text.append(el('small', '', description));
  element.append(text, ...children);
  return element;
}

function empty(glyph, title, description, ...actions) {
  const box = el('div', 'empty');
  const mark = el('span', 'row-icon');
  mark.append(icon(glyph));
  box.append(mark, el('h2', '', title));
  if (description) box.append(el('p', '', description));
  if (actions.length) {
    const group = el('div', 'actions');
    group.append(...actions);
    box.append(group);
  }
  return box;
}

function toast(message, error = false) {
  const item = el('div', error ? 'toast error' : 'toast');
  const close = el('button', 'icon-button');
  close.setAttribute('aria-label', '关闭通知');
  close.append(icon('x'));
  close.addEventListener('click', () => item.remove());
  item.append(icon(error ? 'warning-circle' : 'check-circle'), el('span', '', message), close);
  $('toasts').append(item);
  setTimeout(() => item.remove(), error ? 6500 : 3300);
}

function bytes(value) {
  if (!value) return '—';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const index = Math.max(0, Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024))));
  return (value / 1024 ** index).toFixed(index < 2 ? 0 : 1) + ' ' + units[index];
}

function gibibytes(value) {
  return (value / 1024 ** 3).toFixed(1);
}

function speed(value) {
  if (value == null) return '—';
  return (value < 0.5 ? '0 B' : bytes(value)) + '/s';
}

function duration(ms, round = Math.floor) {
  if (ms == null) return '—';
  const seconds = round(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const pad = value => String(value).padStart(2, '0');
  const clock = pad(minutes % 60) + ':' + pad(seconds % 60);
  return minutes >= 60 ? Math.floor(minutes / 60) + ':' + clock : clock;
}

function activeTransfers() {
  return state.transfers.filter(entry => ['queued', 'downloading', 'verifying', 'installing', 'converting'].includes(entry.phase));
}

function runningService() {
  return state.service.active;
}

function selectedModel() {
  return state.settings.models.find(model => model.id === state.settings.selectedModel);
}

function populate(form, values) {
  for (const [key, value] of Object.entries(values)) {
    const field = form.elements.namedItem(key);
    if (!field) continue;
    if (field.type === 'checkbox') field.checked = Boolean(value);
    else field.value = value;
  }
}

function readForm(form) {
  return Object.fromEntries([...form.elements].filter(field => field.name).map(field =>
    [field.name, field.type === 'checkbox' ? field.checked : field.value]));
}

function servicePageAvailable() {
  const service = state?.service;
  return Boolean(service?.active && service.reachable && service.phase !== 'stopping');
}

function engineDocsAvailable() {
  return Boolean(state?.settings.activeTag && state.settings.installed.includes(state.settings.activeTag));
}

let lastServiceBounds = 'null';
function syncServiceBounds() {
  let bounds = null;
  if (view === 'service' && servicePageAvailable() && !$('launcher-update-dialog').open) {
    const { x, y, width, height } = $('service-surface').getBoundingClientRect();
    if (width && height) bounds = { x, y, width, height };
  }
  const key = JSON.stringify(bounds);
  if (key === lastServiceBounds) return;
  lastServiceBounds = key;
  void invoke('service:page-bounds', bounds);
}

function navigate(next) {
  if (next === 'settings') void refreshStorage();
  if (!Object.hasOwn(views, next) || (['service','tuning','api'].includes(next) && !servicePageAvailable())
      || (next === 'docs' && !engineDocsAvailable())) return;
  view = next;
  if (next === 'models') toolKey = '';
  for (const key of Object.keys(views)) $('view-' + key).hidden = key !== view;
  for (const element of document.querySelectorAll('#nav [data-view], #downloads-shortcut')) {
    const active = element.dataset.view === view;
    element.classList.toggle('active', active);
    if (active) element.setAttribute('aria-current', 'page');
    else element.removeAttribute('aria-current');
  }
  $('crumb').textContent = views[view];
  $('main').scrollTop = 0;
  if (view === 'market' && market.mode === 'idle') void searchMarket('');
  renderView();
  syncServiceBounds();
}

function renderGlobal() {
  const [name, color] = phases[state.service.phase];
  setPill($('top-status'), name, color, true);
  $('nav-count').textContent = state.settings.models.length + Object.keys(state.settings.sources).length;
  $('app-version').textContent = 'v' + state.version;
  const serviceReady = servicePageAvailable();
  $('service-nav').hidden = !serviceReady;
  $('tuning-nav').hidden = !serviceReady;
  $('lab-nav').hidden=!serviceReady&&!state.service.restarting;
  $('monitor-nav').hidden=!serviceReady;
  if(!serviceReady && (view==='monitor'||(view==='lab'&&!state.service.restarting)))navigate('dashboard');
  tuningEditor?.update(state);
  $('api-nav').hidden = !serviceReady;
  $('docs-nav').hidden = !engineDocsAvailable();
  if (!serviceReady && ['service','tuning','api'].includes(view)) navigate('dashboard');
  if ($('docs-nav').hidden && view === 'docs') navigate('releases');
  $('nav-update').hidden = !state.newer;
  const amount = activeTransfers().length;
  $('transfer-count').hidden = !amount;
  $('transfer-count').textContent = amount;
  const { source, error } = state.token;
  $('token-button-label').textContent = source === 'saved' ? '令牌已保存' : source === 'environment' ? '令牌来自环境变量' : '访问令牌';
  $('token-status').classList.toggle('error', Boolean(error));
  $('token-status').textContent = error || (source === 'saved' ? '已使用本机保存的令牌。'
    : source === 'environment' ? '当前使用 HF_TOKEN 环境变量。' : '尚未设置令牌。');
  $('clear-token').hidden = source !== 'saved' && !error;
}

let checklistKey;
async function modelControl(path, model) {
  if (testRunning) return toast('请先等待当前测试完成。');
  const clear = path === '/v1/cache/clear';
  if (!confirm(clear ? '清理所有已加载模型的 RAM 和磁盘会话缓存？启动器的聊天记录不受影响。' : path+' · '+model+' ?')) return;
  try {
    const result = await api['api:request']('POST '+path,{body:JSON.stringify(model?{model}:{}),headers:'{}',query:'{}'});
    if (result.status>=400) throw new Error(result.text);
    toast(result.text?.slice(0,500) || '操作完成');
  } catch(error) {toast(cleanError(error),true);}
}
$('clear-engine-cache').onclick = () => modelControl('/v1/cache/clear');
function renderModelsPanel(service) {
  const panel = $('running-models');
  panel.hidden = !service.modern || !service.reachable;
  if (panel.hidden) return;
  const p = service.prom || {};
  const avg = p.request_queue_time_seconds_count ? (1000*p.request_queue_time_seconds_sum/p.request_queue_time_seconds_count).toFixed(1)+' ms' : '—';
  const cache = [
    ['conversation_cache_locked_bytes','锁页内存',bytes],
    ['conversation_cache_lock_skipped_bytes_total','累计跳过锁页',bytes],
    ['conversation_parking_decisions_total','转存决策',String]
  ].filter(([key])=>Number.isFinite(p[key])).map(([key,label,format])=>label+' '+format(p[key]));
  $('engine-metrics').textContent = [
    ...cache,
    'API '+service.url, 'Web '+service.webUrl,
    'KV '+(p.kv_cache_used_tokens??'—')+' / '+(p.kv_cache_capacity_tokens??'—'),
    '请求槽 '+(p.requests_running??'—')+' / '+(p.request_slots??'—'),
    '等待 '+(service.queue?.waiting??'—'), '平均排队 '+avg,'KV 拒绝 '+(p.kv_refused_total??'—')
  ].join(' · ');
  const stamp = JSON.stringify(service.availableModels);
  if (panel.dataset.stamp===stamp) return;
  panel.dataset.stamp=stamp;
  $('running-list').replaceChildren(...(service.availableModels || []).map(m=>{
    const actions = [];
    const loaded = m.status==='loaded';
    for(const [label,path] of (loaded ? [[m.asleep?'唤醒':'休眠',m.asleep?'/wake':'/sleep'],['卸载','/v1/unload']] : [['加载','/v1/load']])) {
      const btn = button(label);
      btn.disabled = ['loading','starting'].includes(m.status);
      btn.onclick=()=>modelControl(path,m.id);
      actions.push(btn);
    }
    const binding=m.adapter;
    const status={loaded:'已加载',unloaded:'未加载',loading:'加载中',failed:'加载失败',starting:'准备中'}[m.status]||m.status;
    const item=row({name:m.id,description:[binding && '基础模型 '+binding.base,m.asleep?'休眠':status,m.kv?.length && 'KV '+m.kv.join(' / '),m.inputs?.join(' / '),m.gpus?.length?'GPU '+m.gpus.join(', '):''].filter(Boolean).join(' · '),glyph:binding?'stack':'cpu',children:actions});
    if(binding){
      const title=item.querySelector('.row-text strong');
      title.classList.add('adapter-title');
      title.append(pill(binding.kind+(binding.count>1?' × '+binding.count:''),'green'));
    }
    return item;
  }));
}
function renderDashboard() {
  const { service, settings, latest, hardware } = state;
  renderModelsPanel(service);
  const model = selectedModel();
  const [name, color] = phases[service.phase];
  const gpu = hardware.gpus[0];
  setPill($('hero-status'), name, color, true);
  $('hero-port').lastElementChild.textContent = service.url.replace(/^http:\/\//, '') ||
    (settings.profile.server.host || '127.0.0.1') + ':' + (settings.profile.server.port ?? 8080);
  let description = model ? '已选模型 · ' + model.name : '安装 Basalt 引擎并添加模型，即可在本机启动。';
  if (service.phase === 'running') {
    const activeModel = settings.models.find(item => item.id === service.modelId);
    description = activeModel ? '运行模型 · ' + activeModel.name : service.modelName || '本地 API 已就绪。';
  }
  if (service.detail) description = service.detail;
  else if (service.phase === 'preparing') description = '正在检查并准备服务运行环境。';
  else if (service.phase === 'loading') description = Number.isFinite(service.load) ? '模型加载进度 · ' + Math.round(service.load) + '%' : '正在等待模型加载。';
  const diagnose=$('diagnose-start');
  const conflict=state.launchConfig.configChange;
  diagnose.hidden=!conflict && service.phase!=='error';
  const plan=/memory|commit|cuda|vram|内存|显存/i.test(service.detail);
  const missing=/模型文件|分片/.test(service.detail);
  diagnose.textContent=conflict?'查看外部配置修改':missing?'检查模型文件':plan?'打开显存规划':'检查启动配置';
  diagnose.onclick=()=>{
    navigate(!conflict && missing?'models':'profile');
    if (conflict) $('external-config').click();
    else if (!missing && settings.engineModern) document.querySelector(plan?'[data-inspect="plan"]':'[data-inspect="check"]').click();
  };
  $('hero-description').textContent = description;
  const primary = $('hero-action');
  const restart = $('hero-restart');
  const secondary = $('hero-secondary');
  $('hero-service').hidden = !runningService();
  $('hero-service').disabled = !servicePageAvailable();
  restart.hidden = !runningService() && !service.restarting;
  restart.disabled = service.restarting || service.phase === 'stopping';
  restart.lastChild.textContent = service.restarting ? ' 正在重启…' : ' 重启服务';
  delete primary.dataset.cmd;
  delete primary.dataset.view;
  delete secondary.dataset.cmd;
  delete secondary.dataset.view;
  if (runningService()) {
    primary.dataset.cmd = 'service:stop';
    primary.replaceChildren(icon('stop'), document.createTextNode('停止服务'));
    primary.disabled = restart.disabled;
    secondary.dataset.view = 'test';
    secondary.replaceChildren(icon('flask'), document.createTextNode('模型测试'));
  } else {
    if (!settings.activeTag) {
      primary.dataset.view = 'releases';
      primary.replaceChildren(icon('download-simple'), document.createTextNode('安装引擎'));
    } else if ((!model || model.missing) && !settings.profile.server['mock-engine']) {
      primary.dataset.view = 'models';
      primary.replaceChildren(icon('cube'), document.createTextNode('选择模型'));
    } else {
      primary.dataset.cmd = 'service:start';
      primary.replaceChildren(icon('play'), document.createTextNode('一键启动'));
    }
    primary.disabled = service.restarting;
    secondary.dataset.view = settings.activeTag ? 'profile' : 'models';
    secondary.replaceChildren(icon(settings.activeTag ? 'sliders-horizontal' : 'cube'), document.createTextNode(settings.activeTag ? '编辑参数' : '模型库'));
  }
  $('dash-engine').textContent = settings.activeTag || '未安装';
  $('dash-release').textContent = latest ? '最新版本 ' + latest.tag : 'GitHub Releases';
  $('dash-models').textContent = settings.models.length + ' 个';
  $('dash-selected').textContent = model?.name || '尚未选择模型';
  const vram = service.vram;
  const hasVram = service.active && service.reachable && ['loading', 'running'].includes(service.phase) && Boolean(vram);
  const gpuName = hasVram && vram.name || gpu?.name || '';
  const totalVram = hasVram ? vram.total : gpu?.memory * 1024 ** 2;
  const capability = gpu && gpuName === gpu.name && gpu.capability ? 'CUDA CC ' + gpu.capability : '';
  $('dash-gpu').textContent = gpuName.replace(/^(NVIDIA )/, '').replace(/ Workstation Edition$/, '') || (hardware.python === null ? '正在检测' : '未检测到');
  $('dash-gpu').title = gpuName;
  $('dash-vram').textContent = [totalVram > 0 ? gibibytes(totalVram) + ' GiB VRAM' : '', capability].filter(Boolean).join(' · ') || 'NVIDIA GPU';
  $('dash-vram-usage').hidden = !hasVram;
  if (hasVram) {
    const percent = Math.min(100, 100 * vram.used / vram.total);
    $('dash-vram-meter').value = percent;
    $('dash-vram-values').textContent = `${gibibytes(vram.used)} / ${gibibytes(vram.total)} GiB · ${percent.toFixed(1)}%`;
  }
  const key = JSON.stringify([settings.activeTag, model?.name, model?.missing, hardware.python]);
  if (key === checklistKey) return;
  checklistKey = key;
  $('checklist').replaceChildren(
    row({ name: 'Basalt 引擎', description: settings.activeTag || '安装当前平台的发行包', glyph: settings.activeTag ? 'check-circle' : 'package', color: settings.activeTag ? 'green' : '', children: [route(settings.activeTag ? '管理' : '安装', 'releases')] }),
    row({ name: '本地模型', description: model?.missing ? '选中的模型文件已丢失' : model?.name || '导入已有模型或从 Hugging Face 下载', glyph: model && !model.missing ? 'check-circle' : 'cube', color: model && !model.missing ? 'green' : '', children: [route('管理', 'models')] }),
    row({ name: 'Python 环境', description: hardware.python === null ? '正在检测系统 Python' : hardware.python ? '已找到 Python 3.12+' : '首次启动需要 Python 3.12+', glyph: hardware.python ? 'check-circle' : 'terminal-window', color: hardware.python ? 'green' : hardware.python === false ? 'amber' : '', children: [route('设置', 'settings')] })
  );
}

function sourceDialog(id) {
  const source = state.settings.sources[id];
  const type = $('source-type');
  const gguf = source.format.startsWith('GGUF');
  const { recipes,fields } = state.conversionOptions;
  const choices = Object.entries(recipes).filter(([key,r]) => key !== (state.settings.engineModern?'deepseek-nv':'deepseek-native') && (r.kind === 'gguf') === gguf).map(([key,r])=>[key,r.label]);
  type.replaceChildren(new Option('未识别，请确认模型符合以下条件', ''), ...choices.map(([key,name]) => new Option(name,key)));
  type.value = source.doc || '';
  $('source-name').textContent = source.path + ' · ' + bytes(source.size);
  $('source-files').textContent = source.inputs.map(f => f.absolute || f.path).join('\n');
  const extra = $('source-extra');
  const selected = () => Object.fromEntries([...extra.querySelectorAll('select')].map(s=>[s.name,s.value]));
  type.onchange = () => {
    const recipe = recipes[type.value];
    extra.replaceChildren();
    $('source-go').disabled = !recipe;
    $('source-args').textContent = '';
    if (!recipe) return;
    const preview = () => {
      const flags = [...recipe.flags];
      const ngram=extra.querySelector('[data-ngram]');
      if (ngram) {
        const idx=flags.indexOf('--ngram-from-base');
        if (idx>=0) flags.splice(idx,1);
        if (ngram.checked) flags.push('--ngram-from-base');
      }
      if (state.settings.engineModern) flags.push('--max-part-gb',extra.querySelector('input[type=number]').value);
      for (const [key,value] of Object.entries(selected())) if (value !== 'skip') flags.push('--'+key);
      $('source-args').textContent = ['--'+recipe.kind,gguf?source.inputs[0].path:source.dir,...flags,'--out',source.path+'.basalt'].join(' ');
    };
    for (const key of [...recipe.needs,...recipe.optional]) {
      const required = recipe.needs.includes(key);
      const automatic = (type.value===source.doc && source.attachments?.[key]) ||
        (['mmproj','dspark'].includes(key) && source.inputs.find(f=>f.path.split('/').at(-1).toLowerCase().startsWith(key))?.path);
      const label = el('label','',fields[key][0]+(required?' · 必填':' · 可选'));
      const select = el('select');
      select.name = key;
      if (automatic) select.add(new Option(automatic,'auto'));
      if (!required) select.add(new Option('不添加','skip'));
      select.add(new Option('开始转换时选择…','pick'));
      if (key==='dspark' && state.settings.engineModern) select.add(new Option('选择官方 DSpark 权重目录','directory'));
      select.onchange = preview;
      label.append(select);
      extra.append(label);
    }
    if (state.settings.engineModern) {
      const label = el('label','','每片大小上限（GB）');
      const input = el('input');
      input.type='number';
      input.min='1';
      input.required=true;
      input.value=String(source.maxPartGb || 480);
      input.oninput=preview;
      label.append(input);
      extra.append(label);
    }
    if (recipe.kind==='exl3' && state.settings.features?.['0.11.0']) {
      const label=el('label','','使用基础包的 n-gram 表（默认使用 Checkpoint）');
      const input=el('input');
      input.type='checkbox';
      input.dataset.ngram='1';
      input.checked=source.ngramFromBase===true;
      input.onchange=preview;
      label.prepend(input);
      extra.append(label);
    }
    preview();
  };
  type.onchange();
  $('source-go').onclick = () => {
    const input = extra.querySelector('input');
    if (input && !input.reportValidity()) return;
    $('source-dialog').close();
    void invoke('model:convert', id, type.value, {...selected(),maxPartGb:input?.valueAsNumber,ngramFromBase:extra.querySelector('[data-ngram]')?.checked});
  };
  $('source-dialog').showModal();
}

let toolKey = '';
function renderTool() {
  const tag = state.settings.activeTag;
  const busy = state.converterStatus;
  $('converter-download').disabled = !tag || Boolean(busy);
  $('converter-files').disabled = !tag;
  const key = JSON.stringify([tag,busy,state.converter]);
  if (key === toolKey) return;
  toolKey = key;
  const badge = $('converter-badge');
  const info = $('converter-status');
  info.textContent = busy || (tag ? tag + ' · ' + (state.converter || '首次转换时自动下载当前引擎版本的官方转换工具。') : '请先启用引擎。');
  badge.replaceChildren(pill(busy ? '处理中' : '正在检查…'));
  if (busy) return;
  api['model:converter-status']().then(([label,color,detail])=>{
    if (key !== toolKey) return;
    badge.replaceChildren(pill(label,color));
    if (detail) info.textContent += ' · ' + detail;
  }).catch(error=>{ if (key === toolKey) info.textContent = cleanError(error); });
}

$('converter-download').onclick = async () => {
  $('converter-download').disabled = true;
  try {
    await api['model:converter-download']();
    toast('转换脚本已下载并校验。');
  } catch (error) { toast(cleanError(error),true); }
  finally { toolKey = ''; renderTool(); }
};

$('converter-guide').onclick = () => {
  const {recipes,fields} = state.conversionOptions;
  const groups = new Map();
  for (const [id,recipe] of Object.entries(recipes)) {
    const [model,format] = recipe.label.split(' · ');
    if (!groups.has(model)) groups.set(model,[]);
    groups.get(model).push({...recipe,id,format});
  }
  const select = $('guide-model');
  const list = $('guide-list');
  const names = [...groups.keys()].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
  select.replaceChildren(new Option('全部模型（' + names.length + '）',''), ...names.map(name=>new Option(name,name)));
  const description = (key,id) => {
    if (key==='drafter' && id.startsWith('muse')) return 'Muse Glimmer NVFP4 Assistant 目录';
    if (key === 'drafter') return id.startsWith('gemma4') ? '对应的 Assistant 目录' :
      id === 'qwen38-27b' ? 'DFlash2 或 UBTree 目录' : 'DFlash2 目录';
    if (key === 'dspark' && state.settings.engineModern) return 'DSpark GGUF 或官方目录（配置、分词器、权重索引及含 mtp.* 的分片）';
    if (key === 'mmproj') return 'mmproj 视觉投影文件（.gguf）';
    const [label,ext] = fields[key];
    return label + (ext ? '（.' + ext + '）' : '');
  };
  select.onchange = () => {
    list.replaceChildren();
    for (const name of select.value ? [select.value] : names) {
      const section = el('section');
      section.append(el('h3','',name));
      for (const {id,format,kind,needs,optional} of groups.get(name)) {
        const block = el('div','guide-recipe');
        const inputs = kind === 'gguf' ? ['主模型 .gguf（含全部分片）'] :
          ['config.json', '全部 .safetensors 权重及配套索引'];
        if (kind === 'checkpoint' && !needs.includes('sections-from')) inputs.push('分词器文件');
        if (id.startsWith('inkling') && kind === 'checkpoint') inputs.push('mtp.safetensors','hf_quant_config.json','聊天模板');
        if (id==='mistral5') inputs.splice(0,inputs.length,'params.json','tekken.json','全部 consolidated-*.safetensors');
        if (id==='deepseek-native') inputs.push('tokenizer_config.json','model.safetensors.index.json','chat_template.jinja');
        if (id==='ernie55') inputs.push('generation_config.json');
        if (id==='qwen38-fn') inputs.push('FP4-Local 需保留 tensors/ 子目录');
        block.append(pill(kind==='gguf'?'GGUF':kind==='exl3'?'EXL3':'Safetensors'), el('strong','',format));
        const addLine = (title,items) => {
          const line = el('p');
          line.append(el('b','',title),el('span','',items.join('、')));
          block.append(line);
        };
        addLine('必需', [...inputs,...needs.map(key=>description(key,id))]);
        if (optional.length) addLine('可选',optional.map(key=>description(key,id)));
        section.append(block);
      }
      list.append(section);
    }
    list.scrollTop = 0;
  };
  select.onchange();
  $('guide-dialog').showModal();
};

$('converter-files').onclick = async () => {
  const tag = state.settings.activeTag;
  const home = 'https://github.com/jesdga95/basalt/tree/' + tag + '/tools/convert';
  const list = $('converter-list');
  const copy = $('converter-copy');
  $('converter-home').textContent = home;
  $('converter-home').onclick = () => invoke('docs:open-link',home);
  $('converter-count').textContent = tag + ' · 正在读取清单…';
  list.replaceChildren();
  copy.disabled = true;
  $('converter-dialog').showModal();
  try {
    const paths = await api['model:converter-files']();
    if ($('converter-home').textContent !== home) return;
    $('converter-count').textContent = tag + ' · ' + paths.length + ' 个文件';
    const urls = paths.map(path=>'https://raw.githubusercontent.com/jesdga95/basalt/'+tag+'/'+path);
    copy.disabled = false;
    copy.onclick = async () => { await invoke('clipboard:write',urls.join('\n')); toast('已复制全部下载地址'); };
    paths.forEach((path,i)=>{
      const open = button(path,'ghost','arrow-square-out');
      open.title = urls[i];
      open.onclick = () => invoke('docs:open-link',urls[i]);
      const one = button('复制','ghost','copy');
      one.onclick = async () => { await invoke('clipboard:write',urls[i]); toast('已复制下载地址'); };
      const line = el('div','actions');
      line.append(open,one);
      list.append(line);
    });
  } catch (error) { $('converter-count').textContent = cleanError(error); }
};

function renderModels() {
  renderTool();
  $('source-library').replaceChildren(...Object.entries(state.settings.sources).map(([id, source]) => {
    const done = state.settings.models.some(m => m.id === 'converted-' + id && !m.missing);
    const task = state.transfers.find(t => t.id === id);
    const busy = task && !['done','paused','error'].includes(task.phase);
    const entry = row({ name: source.path, glyph: 'files',
      description: [source.format, bytes(source.size), source.inputs.length + ' 个文件', source.dir, task?.error].filter(Boolean).join(' · '),
      children: [pill(done ? '已转换 · 原模型' : busy ? taskPhases[task.phase] : '未转换', done ? 'green' : 'amber'),
        ...(!done ? [action('转换', 'ui:convert',id,{disabled:busy})] : []),
        action(source.local ? '移除记录' : '删除原模型','model:discard',id,{kind:'ghost',disabled:busy})] });
    return entry;
  }));
  const { models, selectedModel: selected } = state.settings;
  const box = $('model-library');
  if (!models.length && Object.keys(state.settings.sources).length) return box.replaceChildren();
  if (!models.length) {
    box.replaceChildren(empty('cube', '模型库为空', '导入已有的 .basalt 文件，或从 Hugging Face 下载模型。',
      action('导入本地模型', 'model:import', null, { icon: 'plus' }), route('浏览 Hugging Face', 'market', 'primary', 'compass')));
    return;
  }
  box.replaceChildren(...models.map(model => {
    const children = [];
    const norm=s=>String(s || '').toLowerCase().replace(/[^a-z0-9]/g,'');
    const info=state.launchConfig.modelInfo?.find(m=>m.packs?.includes(model.name) || (m.id && norm(model.name).includes(norm(m.id))));
    if (info) {
      const tag=pill(info.name);
      tag.title='引擎文档 · '+[info.input?.join(' / '),info.maxContext && '上下文 '+info.maxContext,info.maxGpus && '最多 '+info.maxGpus+' 卡',info.recommend?.kv && '建议 KV '+info.recommend.kv.join(' / ')].filter(Boolean).join(' · ');
      children.push(tag);
    }
    const details=button('详情','ghost');
    details.onclick=()=>workbench.modelInfo(model,info);
    children.push(details);
    if (model.missing) children.push(pill('文件丢失', 'amber'));
    if (!model.missing && model.id === selected) children.push(pill('已选用', 'green'));
    if (!model.missing && model.id !== selected) children.push(action('选用', 'model:select', model.id));
    if (state.settings.engineModern && !model.missing && !model.partError) {
      const split = button('拆分 / 合并','ghost');
      split.onclick = () => {
        const dialog = $('resplit-dialog');
        $('resplit-name').textContent = model.name+' · '+bytes(model.size);
        $('resplit-limit').value = '480';
        dialog.returnValue = '';
        dialog.onclose = () => {
          if (dialog.returnValue==='ok') void invoke('model:resplit',model.id,$('resplit-limit').valueAsNumber);
        };
        dialog.showModal();
      };
      children.push(split);
    }
    if (!model.missing) children.push(action('定位', 'model:folder', model.id, { kind: 'ghost', icon: 'folder-open' }));
    children.push(action('移除', 'model:remove', model.id, {
      kind: 'ghost', disabled: runningService() && state.service.modelIds?.includes(model.id)
    }));
    const entry = row({
      name: model.name, description: [model.source || '本地文件', model.version && 'V'+model.version,model.parts?.length>1 && model.parts.length+' 个分片',model.partError,bytes(model.size), model.path].filter(Boolean).join(' · '),
      glyph: 'cube', children
    });
    entry.querySelector('small').title = model.path;
    return entry;
  }));
}

function engineCancelButtons(task) {
  if (task?.kind !== 'release' || task.cancelling || ['done','installing'].includes(task.phase)) return [];
  return [action('取消下载','transfer:cancel-release',task.id,{kind:'ghost',icon:'x'})];
}

function taskButton(entry, command, id) {
  if (entry?.cancelling) return action('正在取消下载','transfer:cancel-release',entry.id,{disabled:true});
  if (entry?.phase === 'paused' || entry?.phase === 'error') {
    return action(entry.phase === 'paused' ? '继续下载' : '重试', command, id, { kind: 'primary', icon: 'download-simple' });
  }
  if (entry && entry.phase !== 'done') return action('暂停', 'transfer:pause', entry.id, { kind: 'ghost', disabled: entry.phase === 'installing' });
  return null;
}

function transferAmount(entry) {
  const amount = entry.bytes ? bytes(entry.bytes) : '0 B';
  if (!entry.total) return entry.bytes ? amount : '';
  return amount + ' / ' + bytes(entry.total) + ' · ' + (Math.min(1, entry.bytes / entry.total) * 100).toFixed(1) + '%';
}

function transferProgress(entry) {
  const progress = el('progress');
  progress.setAttribute('aria-label', entry.label + ' 下载进度');
  if (entry.total) {
    progress.max = entry.total;
    progress.value = entry.bytes;
  }
  return progress;
}

function showEngineProgress(box, task) {
  box.hidden = !task || task.phase === 'done';
  if (box.hidden) return;
  const header = el('div','release-download-heading');
  header.append(pill(taskPhases[task.phase], task.phase === 'error' ? 'red' : ''), el('span','',transferAmount(task)));
  box.replaceChildren(header, transferProgress(task));
  if (task.phase === 'downloading' || task.metrics?.elapsedMs > 0) box.append(transferMetrics(task));
  if (task.error) box.append(el('p','error',task.error));
}

function renderReleases() {
  const { releases, latest, newer, updateStatus, settings, hardware } = state;
  const summary = el('div', 'release-summary');
  const text = el('div');
  text.append(el('h2', '', settings.activeTag ? '当前引擎 ' + settings.activeTag : '尚未安装 Basalt 引擎'));
  const sub = updateStatus.error || (updateStatus.checking ? '正在从 GitHub 获取发行版本…'
    : latest ? '最新发行 ' + latest.tag + ' · ' + hardware.platform
      : '检查更新后可安装当前平台的发行包。');
  text.append(el('p', updateStatus.error ? 'error' : '', sub));
  summary.append(text);
  if (settings.activeTag) summary.append(action('打开当前引擎目录','release:current-folder',null,{icon:'folder-open'}));
  if (latest) summary.append(pill(newer ? settings.activeTag ? '有可用更新' : '可安装' : '已是最新', 'green'));
  $('release-summary').replaceChildren(summary);
  $('check-button').disabled = updateStatus.checking;
  const tasks = new Map(state.transfers.filter(t => t.kind === 'release' && t.tag && t.phase !== 'done').map(t => [t.tag,t]));
  const all = [...releases];
  for (const tag of new Set([...settings.installed, ...tasks.keys()])) {
    if (!all.some(item => item.tag === tag)) all.push({ tag, name: tasks.get(tag)?.label });
  }
  const list = $('release-list');
  if (!all.length) {
    list.replaceChildren(empty('package', updateStatus.checking ? '正在查询发行版本' : '暂无发行版本', updateStatus.error || '通过 GitHub Releases 获取当前平台的发行包。'));
    return;
  }
  const entries = [];
  const existing = new Map([...list.children].map(node => [node.dataset.tag, node]));
  for (const item of all) {
    const current = item.tag === settings.activeTag;
    const installed = settings.installed.includes(item.tag);
    const task = tasks.get(item.tag);
    const signature = JSON.stringify([item, current, installed, settings.activeTag, settings.engineRoots[item.tag],
      state.service.active, state.service.tag, state.service.restarting, state.service.phase, state.removingEngines,
      item === latest, newer, task?.phase, task?.cancelling, settings.locale]);
    const prior = existing.get(item.tag);
    if (prior?.renderKey === signature) {
      showEngineProgress(prior.lastElementChild, task);
      entries.push(prior);
      continue;
    }
    const controls = [action('发行说明', 'release:page', item.tag, { kind:'ghost', icon:'arrow-square-out' })];
    if (current) controls.push(pill('当前版本', 'green'));
    else if (installed) {
      if(state.settings.activeTag){
        const diff=button('兼容性报告','ghost');
        diff.onclick=()=>workbench.versionDiff(item.tag);
        controls.push(diff);
      }
      const removing = state.removingEngines.includes(item.tag);
      const inUse = state.service.active && state.service.tag === item.tag;
      controls.push(action(state.service.active ? '切换并重启' : '启用', 'release:activate', item.tag, { disabled: state.service.restarting || state.service.phase === 'stopping' || removing }),
        action(removing ? '正在移除…' : '移除', 'release:remove', item.tag, {
          icon: 'trash', kind: 'ghost', disabled: state.service.restarting || removing || inUse || (task && !['done', 'error', 'paused'].includes(task.phase))
        }));
    }
    else controls.push(taskButton(task, 'release:install', item.tag) ||
      action(newer && item === latest && settings.activeTag ? '安装更新' : '安装', 'release:install', item.tag, {
        icon: 'download-simple', kind: item === latest ? 'primary' : 'secondary', disabled: !item.sha256
      }));
    controls.push(...engineCancelButtons(task));
    const meta = [settings.engineRoots[item.tag], item.name, item.size ? bytes(item.size) : item.sizeLabel, item.published ? new Date(item.published).toLocaleDateString('zh-CN') : null].filter(Boolean).join(' · ');
    const entry = el('div', 'release-entry');
    entry.append(row({ name: item.tag, description: meta, glyph: 'package', children: controls }));
    entry.dataset.tag = item.tag;
    entry.renderKey = signature;
    const progress = el('div', 'release-download');
    showEngineProgress(progress, task);
    entry.append(progress);
    entries.push(entry);
  }
  if (list.children.length !== entries.length || entries.some((entry,i) => list.children[i] !== entry)) {
    list.replaceChildren(...entries);
  }
}

function renderMarket() {
  const box = $('market-results');
  if (market.mode === 'loading') {
    box.replaceChildren(empty('arrows-clockwise', '正在读取 Hugging Face', market.repo || '正在查找模型仓库…'));
    return;
  }
  if (market.mode === 'error') {
    box.replaceChildren(empty('warning-circle', '无法读取 Hugging Face', market.error,
      ...(market.repo ? [action('返回搜索', 'ui:market-back')] : [])));
    return;
  }
  if (market.mode === 'files') {
    const heading = el('div', 'list-header');
    heading.append(el('h2', '', market.repo), action('返回搜索', 'ui:market-back', null, { icon: 'arrow-left' }));
    const entries = market.items.map(file => {
      const task = state.transfers.find(entry => entry.id === file.id);
      const installed = state.settings.models.some(model => model.id === (file.files ? 'converted-' + file.id : file.id) && !model.missing);
      if (file.files) {
        const ready = state.settings.sources[file.id];
        const control = installed ? pill('已加入模型库','green') : ready ? route('查看原模型','models') :
          taskButton(task,'market:download',file.id) || action('下载并转换','ui:download-convert',file.id,{kind:'primary'});
        const entry = row({ name:file.path, glyph:'files', children:[...(!installed && !ready && (!task || task.phase === 'done') ? [action('仅下载','market:source-only',file.id,{kind:'ghost'})] : []),control],
          description:[file.format,bytes(file.size),...state.conversionOptions.recipes[file.doc].needs.filter(k=>!file.files.some(path=>path.split('/').at(-1).toLowerCase().startsWith(k))).map(k=>'另需'+state.conversionOptions.fields[k][0]),task?.error || (!state.converter ? '首次转换自动获取官方脚本' : '')].filter(Boolean).join(' · ') });
        const details = el('details');
        details.append(el('summary','',file.files.length + ' 个输入文件'),el('pre','',file.files.join('\n')));
        entry.querySelector('.row-text').append(details);
        return entry;
      }
      const control = installed ? pill('已加入模型库', 'green') : taskButton(task, 'market:download', file.id) ||
        action('下载', 'market:download', file.id, { icon: 'download-simple' });
      return row({
        name: file.path, description: [file.parts && file.parts+' 个分片',bytes(file.size), file.sha256 ? 'SHA-256 可校验' : '', task?.error || ''].filter(Boolean).join(' · '),
        glyph: 'file-zip', children: [control]
      });
    });
    box.replaceChildren(heading, ...(entries.length ? entries : [empty('file-magnifying-glass', '没有可直接使用或自动转换的模型', '请检查基础模型、权重格式及分片是否完整，也可以在模型库手动导入原模型。')]));
    return;
  }
  const items = market.items ?? [];
  box.replaceChildren(...(items.length ? items.map(model => row({
    name: model.id, description: [model.downloads != null ? Number(model.downloads).toLocaleString() + ' 次下载' : '', model.gated ? '需要授权' : ''].filter(Boolean).join(' · '),
    glyph: 'cube', children: [
      action('用浏览器打开', 'docs:open-link', 'https://huggingface.co/' + model.id, { kind: 'ghost', icon: 'arrow-square-out' }),
      action('查看文件', 'ui:market-files', model.id, { icon: 'caret-right' })
    ]
  })) : [empty('magnifying-glass', '没有找到仓库', '试试其他模型名称，或输入完整的作者/仓库名。')]));
}

async function searchMarket(term) {
  const generation = ++market.generation;
  market = { generation, mode: 'loading', term };
  renderView();
  try {
    const items = await api['market:search'](term);
    if (generation === market.generation) Object.assign(market, { mode: 'results', items });
  } catch (error) {
    if (generation === market.generation) Object.assign(market, { mode: 'error', error: cleanError(error) });
  }
  if (generation === market.generation) renderView();
}

async function showMarketFiles(repo) {
  const generation = ++market.generation;
  market = { generation, term: market.term, mode: 'loading', repo };
  renderView();
  try {
    const items = await api['market:files'](repo);
    if (generation === market.generation) Object.assign(market, { mode: 'files', items });
  } catch (error) {
    if (generation === market.generation) Object.assign(market, { mode: 'error', error: cleanError(error) });
  }
  if (generation === market.generation) renderView();
}

function transferMetrics(entry) {
  const { elapsedMs, averageSpeed, currentSpeed, remainingMs } = entry.metrics;
  const downloading = entry.phase === 'downloading';
  const metrics = el('dl', 'transfer-metrics');
  const fields = [
    ...(downloading ? [['当前速度', speed(currentSpeed), '最近约 4 秒的下载速度']] : []),
    ['已用时间', duration(elapsedMs), '累计传输时间，暂停、校验和安装期间不计时'],
    ...(downloading ? [['预计剩余', duration(remainingMs, Math.ceil), '按当前下载速度估算']] : []),
    ['平均速度', speed(averageSpeed), '按任务实际下载字节和累计传输时间计算']
  ];
  for (const [label, value, description] of fields) {
    const field = el('div');
    field.title = description;
    field.append(el('dt', '', label), el('dd', '', value));
    metrics.append(field);
  }
  return metrics;
}

function renderTransfers() {
  $('transfer-error').textContent = state.transferError;
  $('transfer-error').hidden = !state.transferError;
  const entries = [...state.transfers].reverse();
  $('transfer-list').replaceChildren(...(entries.length ? entries.map(entry => {
    const needsSource = entry.needsSource && entry.phase !== 'done';
    const retry = entry.kind === 'local' && ['error','paused'].includes(entry.phase) ? route('重新配置','models') : needsSource ? route('查找模型', 'market', 'secondary', 'magnifying-glass')
      : taskButton(entry, entry.kind === 'release' ? 'release:install' : entry.kind==='adapter'?'adapter:download':'market:download', entry.tag || entry.id);
    const label = taskPhases[entry.phase];
    const details = entry.error || transferAmount(entry);
    const element = row({
      name: entry.label,
      description: [details, needsSource ? '在原仓库里选择同一文件即可续传旧版留下的下载分片。' : ''].filter(Boolean).join(' · '),
      glyph: entry.kind === 'release' ? 'package' : 'cube',
      children: [pill(label, entry.phase === 'done' ? 'green' : entry.phase === 'error' ? 'red' : ''), ...(retry ? [retry] : []), ...engineCancelButtons(entry)],
      extra: 'transfer-row'
    });
    const text = element.querySelector('.row-text');
    if (entry.phase !== 'done') text.append(transferProgress(entry));
    if (entry.phase === 'downloading' || entry.metrics.elapsedMs > 0) text.append(transferMetrics(entry));
    return element;
  }) : [empty('download-simple', '没有下载任务', '引擎和模型的下载进度会显示在这里。')]));
}

function renderSettings() {
  const { hardware, settings } = state;
  const rows = hardware.gpus.map(gpu => row({
    name: gpu.name, description: 'CUDA 计算能力 ' + gpu.capability + ' · 驱动 ' + gpu.driver + ' · ' + bytes(gpu.memory * 1024 ** 2), glyph: 'graphics-card'
  }));
  if (!rows.length) rows.push(row({ name: 'NVIDIA GPU', description: '未检测到 GPU 信息。', glyph: 'graphics-card' }));
  rows.push(row({
    name: 'Python 3.12+', glyph: 'terminal-window', description: hardware.python === null ? '检测中' : hardware.python ? '已检测到' : '未检测到，可选择已安装的可执行文件。'
  }));
  $('hardware-list').replaceChildren(...rows);
  $('python-path').textContent = settings.pythonPath || '自动检测系统 Python';
  $('model-path').textContent = settings.modelDir;
}

$('test-target').onchange = async event => {
  const target = event.currentTarget;
  target.disabled = true;
  $('test-submit').disabled = true;
  try {
    const alias = target.value;
    const id = selectedSession;
    try { await api['test:select-model'](alias); }
    catch(error){
      if(!state.settings.features?.['0.12.0'] || !confirm(cleanError(error)+'\n模型切换失败。重启服务并重新加载 '+alias+'？将中断现有请求。')) throw error;
      await api['service:recover'](alias);
    }
    if (id && id===selectedSession) await api['test:session']('model',{id,alias});
    testStats = {};
  } catch (error) { toast(cleanError(error),true); }
  finally { if (view==='test') renderTest(); }
};

function renderTest() {
  const { service, settings } = state;
  const ready = service.reachable && ['running', 'loading'].includes(service.phase);
  $('test-open').disabled = !servicePageAvailable();
  $('test-submit').disabled = !ready || !harnessEditor?.current();
  const busy = testRunning || testQueue.length > 0;
  const label = $('test-send-label');
  if (label.dataset.busy !== String(busy)) {
    label.dataset.busy = String(busy);
    label.textContent = busy ? '加入队列' : '发送';
  }
  const auto = testRunning && !paused.has(selectedSession);
  $('test-pause').hidden = !auto;
  $('queue-state').textContent = testQueue.length && testQueue[0].input.model !== service.testAlias
    ? '请切换到 ' + testQueue[0].input.model : testRunning && activeSession !== selectedSession ? '其他会话正在生成' : '';
  for (const item of document.querySelectorAll('#test-session [data-session]')) {
    const id = item.dataset.session;
    item.dataset.pending = [id === activeSession ? '●' : '', queues.get(id)?.length || ''].join(' ').trim();
  }
  $('test-resume').hidden = auto || !testQueue.length;
  $('test-resume').disabled = !canSendNext();
  $('test-cancel').hidden = !testRunning || activeSession !== selectedSession;
  const choices = ready ? service.availableModels || [] : [];
  const defaultStyle=service.terseDefault?'默认（简洁）':'默认（正常）';
  const defaultOption=$('test-terse-choices').firstElementChild;
  if(defaultOption.textContent!==defaultStyle)defaultOption.textContent=defaultStyle;
  if(!$('test-terse').value && $('test-terse-label').textContent!==defaultStyle)$('test-terse-label').textContent=defaultStyle;
  $('test-terse-menu').hidden=!state.service.qwen4;
  if(!state.service.qwen4)$('test-terse-menu').open=false;
  $('test-terse').disabled=!state.service.qwen4;
  const target = $('test-target');
  const key = JSON.stringify([choices,service.switchingTo,ready]);
  if (target.dataset.list !== key) {
    target.dataset.list = key;
    const labels = {loaded:'已加载',loading:'加载中',starting:'准备中',unloaded:'未加载',failed:'不可用'};
    target.replaceChildren(...choices.map(item=>{
      const status = service.switchingTo===item.id ? '切换中' : labels[item.status];
      const option = new Option(item.id + (item.adapter?' · '+item.adapter.kind+' / '+item.adapter.base:'') + (status ? ' · '+status : ''),item.id);
      option.disabled = item.status==='failed' && !state.settings.features?.['0.12.0'];
      option.title = item.error || item.id;
      return option;
    }));
    if (!choices.length) target.add(new Option(service.active?'等待模型列表…':'服务尚未启动。',''));
  }
  target.value = ready ? service.switchingTo || service.testAlias || '' : '';
  target.title = target.selectedOptions[0]?.textContent || '';
  target.disabled = !ready || testRunning || Boolean(service.switchingTo) || choices.length<2;
  if (!target.value || service.switchingTo) $('test-submit').disabled = true;
  renderReasoning(service);
  harnessEditor?.setDefaults(settings.harness, ready, $('test-effort-choices').children.length > 1);
  harnessEditor?.lock(testRunning);
  $('test-custom-effort').querySelector('input').disabled = testRunning || $('test-custom-effort').hidden;
  renderMetrics();
}

function syncCustomEffort() {
  const field = $('test-custom-effort');
  field.hidden = $('test-effort').value !== 'custom';
  field.querySelector('input').disabled = field.hidden;
  for (const option of $('test-effort-choices').children) {
    const active = option.dataset.effort === $('test-effort').value;
    option.setAttribute('aria-pressed', String(active));
    if (active) $('test-effort-label').textContent = option.textContent;
  }
}

let reasoningKey;
function renderReasoning(service) {
  const profile = service.active && service.phase !== 'stopping' ? service.reasoning : null;
  const pending = service.active && !['stopping', 'error'].includes(service.phase) && !profile;
  const key = JSON.stringify([service.testAlias, pending, profile]);
  if (key === reasoningKey) return;
  reasoningKey = key;
  const select = $('test-effort');
  const selected = select.value;
  const levels = profile?.levels ?? [];
  $('test-effort-choices').replaceChildren(...[{ value: '', label: profile?.defaultLabel?'Default ('+profile.defaultLabel+')':'Default' }, ...levels].map(({ value, label }) => {
    const choice = button(label, 'ghost');
    choice.dataset.effort = value;
    return choice;
  }));
  select.value = levels.some(level => level.value === selected) ? selected : '';
  syncCustomEffort();

  const status = $('test-effort-status');
  if (levels.length) {
    status.textContent = (profile.family ? profile.family + ' · ' : '') + 'Supported levels: ' + levels.map(level => level.label).join(', ');
  } else {
    status.textContent = pending ? '正在确认当前模型支持的档位…'
      : profile ? '当前模型的思考档位尚未确认。使用 Default。' : '启动服务后显示当前模型支持的档位。';
  }
  $('test-effort-menu').firstElementChild.title = status.textContent;
}
$('test-effort-choices').addEventListener('click', event => {
  const choice = event.target.closest('[data-effort]');
  if (!choice || testRunning) return;
  $('test-effort').value = choice.dataset.effort;
  syncCustomEffort();
  $('test-effort-menu').open = false;
  if (choice.dataset.effort === 'custom') $('test-custom-effort').querySelector('input').focus();
  else $('test-effort-menu').firstElementChild.focus();
});

function renderTestAttachments() {
  const list = $('test-file-list');
  list.hidden = !testAttachments.length;
  list.replaceChildren(...testAttachments.map(({ file, kind }, index) => {
    const item = el('li', 'test-file');
    const name = el('span', 'test-file-name', file.name);
    name.title = file.name;
    const remove = el('button', 'icon-button');
    remove.type = 'button';
    remove.title = '移除附件';
    remove.setAttribute('aria-label', '移除 ' + file.name);
    remove.append(icon('x'));
    remove.addEventListener('click', () => {
      testAttachments.splice(index, 1);
      renderTestAttachments();
      const remaining = list.querySelectorAll('button');
      (remaining[Math.min(index, remaining.length - 1)] || $('test-attachment-menu').firstElementChild).focus();
    });
    item.append(icon(attachmentIcons[kind]), name, el('small', '', file.size ? bytes(file.size) : '0 B'), remove);
    return item;
  }));
}

for (const picker of document.querySelectorAll('[data-test-attachment]')) {
  picker.addEventListener('click', () => {
    const extensions = state?.attachmentExtensions[picker.dataset.testAttachment];
    if (!extensions) return;
    const input = $('test-files');
    input.accept = extensions.join(',');
    $('test-attachment-menu').open = false;
    input.click();
  });
}
$('test-files').addEventListener('change', event => {
  const input = event.currentTarget;
  const formats = Object.entries(state?.attachmentExtensions ?? {});
  const unsupported = [];
  for (const file of input.files) {
    const dot = file.name.lastIndexOf('.');
    const ext = dot < 0 ? '' : file.name.slice(dot).toLowerCase();
    const kind = formats.find(([, extensions]) => extensions.includes(ext))?.[0];
    if (kind) testAttachments.push({ file, kind });
    else unsupported.push(file.name);
  }
  if (unsupported.length) toast('不支持的附件格式 · ' + unsupported.join('、'), true);
  input.value = '';
  renderTestAttachments();
});

function renderView() {
  if (!state) return;
  const active = document.activeElement;
  const target = active?.dataset?.cmd;
  const value = active?.dataset?.value;
  const page = $('view-' + view);
  const renderers = { adapters:()=>{profileEditor.update(state);profileEditor.adapters();workbench.storeAdapters();},lab:()=>workbench.update(state),monitor:()=>workbench.monitor(),dashboard: renderDashboard, service: () => { $('service-address').textContent = state.service.webUrl || state.service.url; },
    api: () => apiEditor.update(state.service, servicePageAvailable()),
    docs: () => documentEditor.update(state),
    models: () => { profileEditor.update(state); renderModels(); }, market: renderMarket,
    releases: renderReleases, test: renderTest, settings: renderSettings, transfers: renderTransfers,
    profile: () => profileEditor.update(state) };
  renderers[view]?.();
  if (target && !active.isConnected) {
    const replacement = [...page.querySelectorAll('[data-cmd]')].find(element =>
      element.dataset.cmd === target && element.dataset.value === value && !element.disabled);
    replacement?.focus({ preventScroll: true });
  }
}

function renderMetrics() {
  const count = value => Number.isFinite(value) ? value.toLocaleString(document.documentElement.lang) : '—';
  const selected = state?.service.availableModels?.find(item=>item.id===state.service.testAlias);
  const contextLimit = selected?.contextLength ?? testStats.contextLimit ?? (state?.service.active ? state.service.contextLimit : null);
  const context = contextLimit ? count(testStats.promptTokens) + ' / ' + count(contextLimit) : count(testStats.promptTokens);
  const metric = el('div');
  metric.append(el('dt', '', '上下文'), el('dd', '', context));
  $('test-metrics').replaceChildren(metric);
  if (selected?.inputs?.length) {
    const support=el('div');
    support.append(el('dt','','输入'),el('dd','',selected.inputs.map(k=>({text:'文本',image:'图片',video:'视频'})[k] || k).join(' / ')));
    $('test-metrics').append(support);
  }
}

function cleanError(error) {
  return String(error?.message ?? error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
}

async function invoke(command, ...args) {
  try { return await api[command](...args); }
  catch (error) { toast(cleanError(error), true); }
}

function renderQueue(save = true) {
  if (save) saveQueues();
  $('test-queue').hidden = !testQueue.length;
  $('test-pending').replaceChildren(...testQueue.map(({input, sent}, index) => {
    const row = el('li');
    const text = [input.model, input.prompt, ...sent.map(({file}) => file.name)].filter(Boolean).join(' · ');
    const preview = el('span', '', (index + 1) + '. ' + text);
    preview.title = text;
    preview.setAttribute('data-no-translate', '');
    const remove = button('移除');
    remove.onclick = () => {
      testQueue.splice(index, 1);
      renderQueue();
      renderTest();
    };
    const up = button('↑');
    up.title = '上移';
    up.disabled = index === 0;
    up.onclick = () => {
      const [job] = testQueue.splice(index, 1);
      testQueue.splice(index - 1, 0, job);
      renderQueue();
      renderTest();
    };
    const edit = button('编辑');
    edit.onclick = () => {
      const dialog = $('queue-edit');
      const field = $('queue-text');
      const id = selectedSession;
      const wasPaused = paused.has(id) || !testRunning;
      paused.add(id);
      renderTest();
      field.value = input.prompt;
      field.required = !sent.length;
      dialog.returnValue = '';
      dialog.onclose = () => {
        if (dialog.returnValue === 'save' && (field.value.trim() || sent.length)) {
          input.prompt = field.value;
          renderQueue();
        }
        field.value = '';
        if (!wasPaused && testRunning) paused.delete(id);
        dialog.onclose = null;
        renderTest();
      };
      dialog.showModal();
    };
    row.append(preview, up, edit, remove);
    return row;
  }));
}

function canSendNext() {
  const next = testQueue[0]?.input;
  const service = state.service;
  return next && !testRunning && next.session === harnessEditor.current() &&
    next.model === service.testAlias && service.reachable && !service.switchingTo &&
    ['running', 'loading'].includes(service.phase);
}

function sendNext() {
  if (!canSendNext()) return false;
  const next = testQueue.shift();
  renderQueue();
  void sendTest($('test-form'), next);
  return true;
}

$('test-resume').onclick = () => { paused.delete(selectedSession); sendNext(); };
$('test-pause').onclick = () => { paused.add(selectedSession); renderTest(); };

function runTest(form, regenerate) {
  if ((regenerate && (testRunning || testQueue.length)) || !harnessEditor.current()) return;
  const input = regenerate || readForm(form);
  if (!regenerate && !input.prompt.trim() && !testAttachments.length) {
    toast('请填写提示词或添加附件。');
    return;
  }
  if (state.service.switchingTo || !$('test-target').value) return;
  input.model = $('test-target').value;
  input.session = harnessEditor.current();
  input.system=$('test-system').value;
  const sent = regenerate ? [] : testAttachments.splice(0);
  if (!regenerate) {
    form.elements.prompt.value = '';
    renderTestAttachments();
    form.elements.prompt.focus({ preventScroll: true });
  }
  const job = {input, sent, regenerate};
  if (testRunning || testQueue.length) {
    testQueue.push(job);
    renderQueue();
    renderTest();
    return;
  }
  return sendTest(form, job);
}

async function sendTest(form, job) {
  const {input, sent, regenerate} = job;
  activeSession = input.session;
  const ownerQueue = testQueue;
  if (!ownerQueue.length) paused.delete(activeSession);
  let completed = false;
  let failure;
  const restore = (cancelled, message) => {
    failure = message;
    harnessEditor.restore(message);
    if (regenerate) return;
    if (input.session !== harnessEditor.current()) {
      if (!cancelled) { ownerQueue.unshift(job); saveQueues(); }
      return;
    }
    const hasDraft = form.elements.prompt.value || testAttachments.length;
    if (cancelled && hasDraft) return;
    if (hasDraft || (!cancelled && testQueue.length)) {
      testQueue.unshift(job);
      renderQueue();
      return;
    }
    form.elements.prompt.value = input.prompt;
    testAttachments.push(...sent);
    renderTestAttachments();
  };
  testRunning = true;
  testStats = {};
  hasOutput = false;
  streamingOutput = '';
  streamingReasoning = '';
  harnessEditor.begin(regenerate?.turn, input, sent.map(({file}) => file.name));
  $('test-output').textContent = '';
  $('test-output').hidden = false;
  $('test-reasoning').hidden = true;
  $('test-reasoning').lastElementChild.textContent = '';
  showTestPrompt(input.prompt, sent.map(({ file }) => file.name));
  $('test-tool-trace').replaceChildren();
  $('test-context').hidden = true;
  $('test-result-status').textContent = regenerate ? '正在重新生成…' : sent.length ? '正在准备附件，等待模型响应…' : '等待模型响应…';
  $('test-result-status').classList.remove('error');
  renderTest();
  if (regenerate) harnessEditor.scrollToLive();
  else harnessEditor.scrollToEnd();
  try {
    const result = regenerate ? await api['test:regenerate'](input) : await api['test:run'](input, sent.map(({ file }) => file));
    if (result.cancelled) {
      restore(true, '请求已取消');
    } else {
      harnessEditor.render(result.session.current.id === selectedSession ? result.session : await api['test:sessions'](), regenerate?.turn);
      completed = true;
    }
  } catch (error) {
    restore(false, cleanError(error));
    if (activeSession !== selectedSession) toast(cleanError(error), true);
  } finally {
    if (!completed) paused.add(activeSession);
    activeSession = null;
    testRunning = false;
    $('test-live').hidden = true;
    cancelAnimationFrame(streamFrame);
    streamFrame = 0;
    if (paused.has(selectedSession) || !sendNext()) {
      renderTest();
      if (!completed && input.session === selectedSession) {
        $('test-result-status').textContent = failure;
        $('test-result-status').classList.toggle('error', failure !== '请求已取消');
      }
    }
  }
}

function showTestPrompt(prompt, files = []) {
  const element = $('test-latest-prompt');
  renderHarnessMarkdown(element, prompt);
  element.hidden = !prompt;
  $('test-latest-files').textContent = files.join(' · ');
  $('test-latest-files').hidden = !files.length;
}

function renderTestTurn(turn, changed, preferred) {
  testStats = turn || {};
  $('test-result-status').textContent = turn ? turn.finish === 'length' ? '已达到服务端生成上限' : '测试完成' : '等待测试';
  $('test-result-status').classList.remove('error');
  $('test-context').textContent = turn?.contextStatus || '';
  $('test-context').hidden = !turn?.contextStatus;
  if (changed) {
    if (selectedSession) attachmentDrafts.set(selectedSession, testAttachments.splice(0));
    selectedSession = harnessEditor.current();
    testAttachments.push(...(attachmentDrafts.get(selectedSession) || []));
    testQueue = queueFor(selectedSession);
    const alias = testQueue[0]?.input.model || preferred;
    if (!testRunning && alias && alias!==state?.service.testAlias &&
      state?.service.availableModels?.some(m=>m.id===alias && m.status==='loaded')) {
      void api['test:select-model'](alias).catch(error=>toast(cleanError(error),true));
    }
    renderTestAttachments();
    renderQueue(false);
  }
  if (changed && testRunning && activeSession === selectedSession) {
    $('test-result-status').textContent = '正在生成…';
    $('test-live').hidden = false;
    $('test-empty').hidden = true;
  }
  renderMetrics();
  if (state && view === 'test') renderTest();
}

document.addEventListener('click', event => {
  const clicked = event.target.closest('button');
  if (!clicked || clicked.disabled) return;
  const { view: target, cmd, value, close } = clicked.dataset;
  if (clicked.id === 'docs-nav') documentEditor.resetSearch();
  if (target) navigate(target);
  if (close) $(close).close();
  if (!cmd) return;
  if (cmd === 'ui:download-convert') {
    void (async () => {
      if (!state.settings.activeTag) return toast('请先启用引擎，或选择仅下载。', true);
      await invoke('market:download',value);
    })();
  }
  else if (cmd === 'ui:convert') sourceDialog(value);
  else if (cmd === 'ui:market-files') void showMarketFiles(value);
  else if (cmd === 'ui:market-back') void searchMarket(market.term || '');
  else void invoke(cmd, value);
});

function listenForm(id, handler) {
  $(id).addEventListener('submit', event => {
    event.preventDefault();
    void handler(event.currentTarget);
  });
}

listenForm('market-search', () => searchMarket($('market-query').value));
listenForm('test-form', runTest);
$('test-prompt').addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!$('test-submit').disabled) $('test-form').requestSubmit($('test-submit'));
});
async function refreshStorage() {
  try {
    const info = await api['test:storage']();
    const form = $('test-storage');
    form.elements.record.checked = info.prefs.record;
    form.elements.reasoning.checked = info.prefs.reasoning;
    form.elements.days.value = String(info.prefs.days);
    form.querySelector('[data-clean="backup"]').hidden = !info.backup;
    $('storage-info').textContent = info.count + ' 个会话 · 文件 ' + bytes(info.bytes) + ' · 其中轨迹 ' + bytes(info.traces) + ' · 旧版备份 ' + bytes(info.backup);
  } catch (error) { toast(cleanError(error), true); }
}
async function manageStorage(action, options) {
  try {
    const result = await api['test:manage'](action, options);
    if (!result) return;
    if (action === 'clear') {
      queues.clear();
      paused.clear();
      attachmentDrafts.clear();
      testAttachments.length = 0;
      harnessEditor.resetDrafts();
    }
    harnessEditor.render(result);
    await refreshStorage();
    toast('已保存');
  } catch (error) { toast(cleanError(error), true); }
}
listenForm('test-storage', form => {
  const { record, reasoning, days } = form.elements;
  void manageStorage('preferences', { record: record.checked, reasoning: reasoning.checked, days: Number(days.value) });
});
$('test-storage').onclick = event => {
  const action = event.target.dataset.clean;
  if (action) void manageStorage(action);
};
listenForm('settings-form', async form => {
  try {
    await api['settings:save'](readForm(form));
    toast('设置已保存');
  } catch (error) { toast(cleanError(error), true); }
});

const launcherSettingsForm = $('launcher-settings');
listenForm('launcher-settings', async form => {
  try {
    await api['settings:launcher'](readForm(form));
    populate(form, state.settings);
    toast('设置已保存');
  } catch (error) { toast(cleanError(error), true); }
});

const startupSettingsForm = $('startup-settings');
function populateStartupSettings({ settings, startup }) {
  populate(startupSettingsForm, { startAtLogin: startup.startAtLogin, autoStartService: settings.autoStartService });
  startupSettingsForm.elements.startAtLogin.disabled = !startup.supportsStartAtLogin;
  $('startup-login-hint').textContent = startup.supportsStartAtLogin
    ? '登录 Windows 时打开 Basalt Launcher。'
    : '开机自动启动仅在 Windows 便携版可用。';
}

listenForm('startup-settings', async form => {
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    await api['settings:startup'](readForm(form));
    toast('设置已保存');
  } catch (error) { toast(cleanError(error), true); }
  finally { submit.disabled = false; }
});

const harnessSettingsForm = $('harness-settings');
function populateHarnessSettings(snapshot) {
  const { harness } = snapshot.settings;
  populate(harnessSettingsForm, harness);
  const checked = new Set(harness.autoAllowlist);
  const groups = [['工具', snapshot.allowlistChoices.filter(item => !item.command)],
    ['预设子命令', snapshot.allowlistChoices.filter(item => item.command)]];
  $('harness-allowlist-items').replaceChildren(...groups.map(([name, items]) => {
    const group = el('fieldset', 'harness-allowlist-group');
    group.append(el('legend', '', name));
    for (const { key, name, command } of items) {
      const row = el('label');
      const toggle = el('input');
      toggle.type = 'checkbox';
      toggle.checked = checked.has(key);
      toggle.dataset.allowlistKey = key;
      row.append(toggle, el('code', '', command ? name + ' · ' + command : name));
      group.append(row);
    }
    return group;
  }));
}

listenForm('harness-settings', async form => {
  try {
    const autoAllowlist = [...form.querySelectorAll('[data-allowlist-key]:checked')].map(input => input.dataset.allowlistKey);
    await api['settings:harness']({ ...readForm(form), autoAllowlist });
    toast('测试设置已保存');
  } catch (error) { toast(cleanError(error), true); }
});

$('settings-locale').addEventListener('change', async event => {
  const field = event.currentTarget;
  try { await api['settings:locale'](field.value); }
  catch (error) { field.value = state.settings.locale; toast(cleanError(error), true); }
});

const proxyForm = $('proxy-form');
function syncProxyForm() {
  const custom = $('proxy-mode').value === 'custom';
  $('proxy-custom').hidden = !custom;
  proxyForm.elements.address.required = custom;
}
$('proxy-mode').addEventListener('change', syncProxyForm);
listenForm('proxy-form', async form => {
  const submit = form.querySelector('button[type=submit]');
  submit.disabled = true;
  try {
    await api['settings:proxy'](readForm(form));
    populate(form, (await api.snapshot()).settings.proxy);
    syncProxyForm();
    toast('代理设置已保存');
  } catch (error) { toast(cleanError(error), true); }
  finally { submit.disabled = false; }
});

const engineDialog = $('engine-source-dialog');
const engineForm = $('engine-source-form');
const engineMode = $('engine-source-mode');
const engineError = $('engine-source-error');
let enginePath = '';
let engineBusy = false;

function syncEngineSource() {
  const link = engineMode.value === 'link';
  $('engine-link-field').hidden = !link;
  $('engine-local-field').hidden = link;
  $('engine-sha-field').hidden = engineMode.value === 'folder';
  $('engine-root-note').hidden = engineMode.value !== 'folder';
  engineForm.elements.url.required = link;
  engineForm.elements.tag.required = !link;
  $('engine-source-path').textContent = enginePath || '尚未选择路径';
  engineError.hidden = true;
}

async function engineSourceAction(work) {
  if (engineBusy) return;
  engineBusy = true;
  engineForm.inert = true;
  engineError.hidden = true;
  try { await work(); }
  catch (error) {
    engineError.textContent = cleanError(error);
    engineError.hidden = false;
  } finally {
    engineForm.inert = false;
    engineBusy = false;
  }
}

$('engine-source-button').addEventListener('click', () => {
  engineForm.reset();
  enginePath = '';
  syncEngineSource();
  engineDialog.showModal();
});
engineMode.addEventListener('change', () => {
  enginePath = '';
  engineForm.elements.tag.value = '';
  syncEngineSource();
});
engineDialog.addEventListener('cancel', event => { if (engineBusy) event.preventDefault(); });
$('engine-source-choose').addEventListener('click', () => void engineSourceAction(async () => {
  const choice = await api['release:choose'](engineMode.value);
  if (!choice) return;
  enginePath = choice.path;
  engineForm.elements.tag.value = choice.tag;
  syncEngineSource();
}));
listenForm('engine-source-form', form => engineSourceAction(async () => {
  const { mode, url, tag, checksum } = readForm(form);
  const message = mode === 'link' ? await api['release:link'](url, checksum) :
    await api['release:import']({ mode, path: enginePath, tag: tag.trim(), checksum });
  engineDialog.close();
  toast(message);
}));
async function updateToken(value, notice) {
  const controls = [$('clear-token'), $('token-form').querySelector('button[type="submit"]')];
  for (const control of controls) control.disabled = true;
  try {
    await api['market:token'](value);
    $('token-dialog').close();
    toast(notice);
  } catch (error) {
    toast(cleanError(error), true);
  } finally {
    for (const control of controls) control.disabled = false;
  }
}
listenForm('token-form', form => {
  const token = form.elements.token.value.trim();
  if (token) return updateToken(token, '访问令牌已加密保存');
});
$('clear-token').addEventListener('click', () => void updateToken('', '已清除本机保存的访问令牌'));
$('token-button').addEventListener('click', () => $('token-dialog').showModal());
$('token-dialog').addEventListener('close', () => $('token-form').reset());
async function copy(text) {
  try {
    await api['clipboard:write'](text);
    toast('已复制到剪贴板');
  } catch (error) { toast(cleanError(error), true); }
}
$('copy-logs').addEventListener('click', () => void copy($('logs').textContent));

function drawTerrain() {
  const canvas = $('terrain');
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = window.devicePixelRatio;
  canvas.width = Math.ceil(width * dpr);
  canvas.height = Math.ceil(height * dpr);
  const context = canvas.getContext('2d');
  context.scale(dpr, dpr);
  const unit = Math.max(width / 620, .65);
  context.translate(width * .62, height * .44);
  context.scale(unit, unit);

  const haze = context.createRadialGradient(40, -12, 5, 40, -12, 260);
  haze.addColorStop(0, '#71e6b22b');
  haze.addColorStop(.55, '#406e6617');
  haze.addColorStop(1, '#26454000');
  context.fillStyle = haze;
  context.fillRect(-450, -230, 900, 460);

  for (let y = -180; y < 180; y += 15) {
    for (let x = -360; x < 300; x += 15) {
      context.fillStyle = (x + y) % 5 === 0 ? '#8eb1ab32' : '#a3cab623';
      context.fillRect(x, y, 1.2, 1.2);
    }
  }

  // Sample nested, offset contours and project them into an oblique view.
  for (let level = 0; level < 29; level++) {
    const fraction = level / 28;
    const radius = 26 + 230 * fraction;
    const z = 62 * (1 - fraction) ** 1.25 - 2;
    context.beginPath();
    for (let step = 0; step <= 260; step++) {
      const angle = step * Math.PI / 130;
      const contour = radius * (1 + .15 * Math.sin(3 * angle + .7 * fraction)
        + .12 * Math.sin(5 * angle + 1.5 * fraction) + .045 * Math.sin(11 * angle - 2 * fraction)
        + .045 * Math.cos(17 * angle + 4 * fraction));
      const x = Math.cos(angle) * contour * 1.2 - 31 * (1 - fraction);
      const y = Math.sin(angle) * contour * .36 + x * .125 - z + 7 * Math.cos(angle * 2);
      if (step === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.closePath();
    context.strokeStyle = 'rgba(118, 227, 185,' + (level % 5 === 0 ? .47 : .18 + .12 * (1 - fraction)) + ')';
    context.lineWidth = level % 5 === 0 ? 1.15 : .75;
    context.stroke();
  }
  for (const [x, y] of [[-34, -57], [185, 27], [-125, 11], [119, -39]]) {
    context.strokeStyle = '#a3f7d58d';
    context.fillStyle = '#b4fbe5';
    context.beginPath();
    context.arc(x, y, 5, 0, 2 * Math.PI);
    context.stroke();
    context.fillRect(x - 1, y - 1, 2, 2);
  }
}

new ResizeObserver(drawTerrain).observe($('terrain'));
new ResizeObserver(syncServiceBounds).observe($('service-surface'));
const documentEditor = api && createDocumentEditor({ api, el, button, cleanError });
const harnessEditor = api && createHarnessEditor({ api, el, active: () => activeSession, onDelete: id => {
    queues.delete(id);
    attachmentDrafts.delete(id);
    paused.delete(id);
    saveQueues();
  }, onSession: renderTestTurn, onError: error => toast(cleanError(error), true),
  onCopy: text => void copy(text), onRegenerate: target => void runTest($('test-form'), target),
  onToolApproval: () => { if (view !== 'test') toast('模型测试正在等待工具授权'); } });
const workbench=api && createWorkbench();
const profileEditor = api && createProfileEditor({ api, el, button, pill, toast, cleanError, findDocumentation: (key, paths) => {
  navigate('docs');
  if (view === 'docs') void documentEditor.findSetting(key, paths);
} });
const tuningEditor = api && createTuningEditor({api,el,pill,toast,cleanError,profileEditor});
const apiEditor = api && createApiEditor({ api, el, button, pill, copy, cleanError });
if (api) bindLauncherUpdate({ api, el, cleanError, syncServiceBounds });
renderMetrics();
if (api) {
  api['on:state'](snapshot => {
    if (state?.settings.locale !== snapshot.settings.locale) setInterfaceLocale(snapshot.settings.locale);
    if (JSON.stringify(state?.settings.harness) !== JSON.stringify(snapshot.settings.harness)) populateHarnessSettings(snapshot);
    if (state?.settings.closeMode !== snapshot.settings.closeMode || state?.settings.launcherRepository !== snapshot.settings.launcherRepository) {
      populate(launcherSettingsForm, snapshot.settings);
    }
    if (state?.startup.startAtLogin !== snapshot.startup.startAtLogin || state?.settings.autoStartService !== snapshot.settings.autoStartService) {
      populateStartupSettings(snapshot);
    }
    state = snapshot;
    renderGlobal();
    renderView();
  });
  api['on:log'](text => {
    const log = $('logs');
    const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 55;
    log.textContent = (log.textContent + text).slice(-90000);
    if (follow) log.scrollTop = log.scrollHeight;
  });
  api['on:log-reset'](() => { $('logs').textContent = ''; });
  api['on:service-page-status'](status => {
    const message = $('service-page-status');
    message.hidden = status === 'ready';
    message.classList.toggle('error', status === 'error');
    message.textContent = status === 'error' ? '无法加载服务状态。请点击刷新。' : '正在加载服务状态…';
  });
  api['on:test-delta'](delta => {
    if (!testRunning) return;
    streamingOutput += delta.content;
    streamingReasoning += delta.reasoning;
    if (!hasOutput) {
      hasOutput = true;
      if (selectedSession === activeSession) testStats.ttft = delta.ttft;
      if (selectedSession === activeSession) $('test-result-status').textContent = '正在生成…';
      renderMetrics();
    }
    if (!streamFrame) streamFrame = requestAnimationFrame(() => {
      streamFrame = 0;
      if (!testRunning) return;
      const follow = harnessEditor.nearEnd();
      $('test-output').hidden = !streamingOutput;
      renderHarnessMarkdown($('test-output'), streamingOutput);
      $('test-reasoning').hidden = !streamingReasoning;
      renderHarnessMarkdown($('test-reasoning').lastElementChild, streamingReasoning);
      if (follow && selectedSession === activeSession) harnessEditor.scrollToEnd();
    });
  });
  api.snapshot().then(snapshot => {
    state = snapshot;
    setInterfaceLocale(snapshot.settings.locale);
    if (snapshot.logs) $('logs').textContent = snapshot.logs;
    populate($('settings-form'), snapshot.settings);
    populate(launcherSettingsForm, snapshot.settings);
    populateStartupSettings(snapshot);
    populateHarnessSettings(snapshot);
    populate(proxyForm, snapshot.settings.proxy);
    syncProxyForm();
    renderGlobal();
    renderView();
  }).catch(error => toast(cleanError(error), true));
  void api['test:queues']().then(jobs => {
    for (const job of jobs) {
      queueFor(job.input.session).push(job);
      paused.add(job.input.session);
    }
  }).catch(error => toast(cleanError(error), true)).then(() => harnessEditor.init());
}
