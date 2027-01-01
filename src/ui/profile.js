function createProfileEditor({ api, el, button, pill, toast, cleanError, findDocumentation }) {
  const byId = id => document.getElementById(id);
  const navigation = byId('profile-navigation');
  const content = byId('profile-content');
  const search = byId('profile-search');
  const filter = byId('profile-filter');
  const scope = byId('profile-scope');
  const save = byId('profile-save');
  const revert = byId('profile-revert');
  const restart = byId('profile-restart');
  const overridableScopes = new Set(['entry', 'engine']);
  let groups = [];
  let builtIn = [];
  const destinations = new Map();
  const scanButton = byId('profile-scan');
  const preview = byId('profile-preview');
  function mergeCatalog() {
    const scan = snapshot?.launchConfig.discovery;
    const extra = [...(scan?.items || [])];
    if (scan && !scan.missing.length) {
      for (const key of draft?.profile.discovered || []) {
        if (!builtIn.some(g=>g[3].some(f=>f.key===key)) && !extra.some(f=>f.key===key)) extra.push({key,discovered:true,unresolved:true,scope:'entry',
          type:'text',where:['不兼容'],description:'当前引擎不再列出此参数，保留设置但启动时跳过。',range:'未说明',defaultValue:'未说明'});
      }
    }
    const modern = snapshot?.settings.engineModern;
    const modernOnly = new Set(['web-host','web-port','max-loaded-models','max-queue','queue-timeout','dmtp-weights']);
    const features = snapshot?.settings.features || {};
    const unavailable = new Set(Object.entries(snapshot?.settings.since || {}).flatMap(([v,keys])=>features[v]?[]:keys));
    if(features['0.12.0']) for(const k of ['control-vector','control-vector-scaled','control-vector-layer-range','cvec-mode','cvec-dir']) unavailable.add(k);
    if (snapshot?.hardware.platform.startsWith('win')) unavailable.add('listen-fd');
    const saved = key => [draft?.profile.server,draft?.profile.engine,...Object.values(draft?.profile.models || {})].some(b=>b?.[key]!=null);
    const visible = field => saved(field.key) || (!unavailable.has(field.key) &&
      (modern || !snapshot?.settings.activeTag || !modernOnly.has(field.key)));
    groups = builtIn.map(([id, title, kind, fields]) => [id, title, kind, fields.filter(visible).map(field => {
      if (unavailable.has(field.key)) return {...field,where:['不兼容']};
      if(features['0.12.0'] && field.key==='kv-resident')return {...field,type:'text',options:['0','host','auto'],range:'0 / 正整数 / host / auto',description:'Qwen4、Flash-Next 和 Qwen3.8-27B 使用数字。Mistral 5 Nano 与 Muse Glimmer 1.5 支持 host（锁页内存），仅 Muse 支持 auto（按余量分配）。'};
      if (features['0.9.0'] && field.key==='peer-reserve-mib') return {...field,type:'text',range:'非负整数，或每张副卡一个值，如 600,800',description:'按 gpu 顺序为每张副卡预留显存（MiB）。单值应用到所有副卡。'};
      if (features['0.9.0'] && field.key==='draft-vocab') return {...field,description:'Inkling 2 Mini 和 Qwen4 草稿词表路径。none 使用完整词表。'};
      if (features['0.9.0'] && field.key==='drafter') return {...field,defaultValue:'有匹配权重的单卡或 peer 优先 dmtp，否则 dflash2',description:'Qwen4 支持混合草稿、块草稿或 MTP。层切分默认 DFlash 2，可选 mtp。'};
      if (features['0.11.0']) {
        const overrides = {
          'gpu-mode':{description:'peer 共享专家，split 按层切分，pool 分配请求。tensor 仅支持双卡 Qwen4-35B-A3B 和 Mistral 5 Nano。'},
          'prompt-cache-every':{defaultValue:'0（关闭）',description:'Qwen4-exp 长提示词以该 Token 间隔设置检查点，可能改变舍入结果。'},
          'max-running':{defaultValue:'1'},
          'ram-reserve-mib':{description:'从物理内存预留系统空间。Windows 分开检查可用 RAM 和提交额度，容器内预留最多 2 GiB。'},
          spec:{defaultValue:'Mistral 5 Nano 4，Muse 配 DFlash 2 为 16，DeepSeek / Hy4 默认后缀草稿 8，Inkling 16',range:'非负整数，Qwen4 单卡单槽支持 32；按模型和草稿器确定'}
        };
        if (overrides[field.key]) return {...field,...overrides[field.key]};
      }
      if (modern && field.key === 'kv-pool') return { ...field, type:'text', options:['true','full','32k','1M'], defaultValue:'true',
        range:'true / full / N / Nk / NM',description:'true 动态分配，full 为每个槽保留全部上下文，也可指定池的最低 Token 容量。' };
      if (modern && field.key === 'kv') return { ...field, options:field.options.filter(x=>x!=='q4_0'),
        range:field.range.replace('q4_0 / ',''), description:field.description.replace('q4_0、','') };
      return field;
    })]);
    if (extra.length) groups.push(['discovered','新发现参数','engine',extra]);
    navigationStamp = null;
    if (active === 'discovered' && !extra.length) active = selectedPage = 'binding';
    const summary = byId('profile-scan-summary');
    summary.textContent = !scan ? '启用引擎后自动发现新参数。' :
      [snapshot.settings.activeTag, '引擎标志 ' + scan.engineCount, '服务选项 ' + scan.serverCount,
       '新发现参数 ' + scan.items.length, scan.ignored.length + ' 个诊断、内部或独立命令选项未加入配置',
       scan.missing.length ? '扫描不完整：' + scan.missing.join('、') : ''].filter(Boolean).join(' · ');
    const diff = byId('profile-diff');
    diff.hidden = !scan?.comparison;
    if (scan?.comparison) diff.textContent = '对比 '+scan.comparison.tag+' · '+scan.comparison.delta.length+' 项变化';
    summary.title = [...(scan?.errors || []), ...(scan?.ignored || [])].join('\n');
  }
  let active = 'binding';
  let snapshot;
  let draft;
  let baseline;
  let lastView;
  let busy = false;
  let selectedWhere = null;
  let selectedPage = 'binding';
  let navigationStamp;
  const categoryState = new Map([['service', true]]);
  const sections = [
    ['service', '服务', ['binding', 'access', 'service', 'logging', 'diagnostics', 'mock']],
    ['model', '模型', ['sampling', 'samplers', 'vision', 'vectors']],
    ['performance', '性能', ['gpu', 'context', 'memory', 'prompt', 'drafting', 'slots']]
  ];

  function clone(value) {
    return structuredClone(value);
  }

  function savedState() {
    const { selectedModel, profile } = snapshot.settings;
    return { selectedModel, profile };
  }

  function changed() {
    return draft && JSON.stringify(draft) !== baseline;
  }

  function updateButtons() {
    const dirty = changed();
    const warnings=[],p=draft?.profile,box=byId('profile-validation');
    if(p){
      const s=p.server;
      if(s['web-host']&&!s['web-port'])warnings.push('web-host 需要指定 web-port');
      if(s['web-port']&&Number(s['web-port'])===Number(s.port??8080))warnings.push('网页端口和服务端口重复');
      if(p.cli['api-key-file']&&snapshot.launchConfig.hasApiKey)warnings.push('api-key 和 api-key-file 互斥');
      if([s.host,s['web-host']].some(h=>h&&!/^(localhost|127(?:\.\d+){3}|::1)$/i.test(h))&&!p.cli['api-key-file']&&!snapshot.launchConfig.hasApiKey)warnings.push('对外监听需要访问密钥');
      if(s['model-cache-mib']>0&&!p.extraModels.length)warnings.push('模型缓存需要多个模型');
      const aliases=[draft.selectedModel,...p.extraModels].map(id=>p.models[id]?.alias);
      for(const item of p.adapters||[])if(!aliases.includes(item.base))warnings.push('适配器 '+item.alias+' 缺少基础模型 '+item.base);
    }
    for(const id of [draft?.selectedModel,...(p?.extraModels||[])].filter(Boolean)){
      const m={...p.server,...p.engine,...p.models[id]},model=snapshot.settings.models.find(v=>v.id===id);
      if(!model||model.missing)warnings.push('缺少模型 '+(model?.name||id));
      const hint=text=>warnings.push((model?.name||id)+' · '+text);
      if(m['kv-disk']){
        if(m.kv&&m.kv!=='int8')hint('kv-disk 需要 INT8 KV');
        if(Number(m['kv-resident'])<20480)hint('kv-disk 需要 kv-resident ≥ 20480');
      }
      if(m['kv-pool']===false&&Number(m['max-running'])<2)hint('关闭 kv-pool 需要至少 2 个并发槽');
      if(m.drafter==='dflash2'&&m['gpu-mode']==='split')hint('层切分不支持 dflash2');
      if(m.drafter==='dmtp'&&!m['dmtp-weights'])hint('请核对 dmtp 草稿权重');
      if(m['kv-disk']&&Number(m['max-running'])>1)warnings.push((model?.name||id)+' · kv-disk 与多并发可能冲突，请执行配置检查');
    }
    const names=[...(p?.adapters||[]),...[draft?.selectedModel,...(p?.extraModels||[])].map(id=>p?.models[id])].map(v=>v?.alias).filter(Boolean);
    if(new Set(names).size!==names.length)warnings.push('模型或适配器别名重复');
    box.hidden=!warnings.length;box.textContent=warnings.join(' · ');
    const locked = busy || snapshot?.service.restarting;
    byId('profile-dirty').hidden = !dirty;
    save.disabled = !dirty || locked;
    scanButton.disabled = preview.disabled = locked || !snapshot?.settings.activeTag;
    revert.disabled = !dirty || locked;
    restart.disabled = locked || !snapshot?.settings.activeTag || snapshot.service.phase === 'stopping';
    restart.lastElementChild.textContent = snapshot?.service.restarting ? '正在重启…' : '重启服务';
    for (const btn of document.querySelectorAll('[data-inspect]')) {
      btn.hidden = !snapshot?.settings.engineModern;
      btn.disabled = locked;
    }
    content.inert = Boolean(locked);
  }

  function resetDraft() {
    const saved = savedState();
    draft = clone(saved);
    baseline = JSON.stringify(saved);
  }

  function option(label, value) {
    const element = el('option', '', label);
    element.value = value;
    return element;
  }

  function fillScope() {
    const selected = scope.value;
    scope.replaceChildren(option('全局', ''),
      ...snapshot.settings.models.map(model => option('模型 · ' + model.name, model.id)));
    scope.value = snapshot.settings.models.some(model => model.id === selected) ? selected : '';
  }

  function update(state) {
    if (snapshot?.settings.activeTag !== state.settings.activeTag) destinations.clear();
    snapshot = state;
    byId('profile-adapters').hidden=!state.settings.features?.['0.12.0'];
    byId('external-config').hidden = !state.launchConfig.configChange;
    updateButtons();
    const stamp = JSON.stringify([savedState(), state.settings.models, state.settings.activeTag, state.launchConfig]);
    if (stamp === lastView) return;
    lastView = stamp;
    if (!draft || !changed()) resetDraft();
    mergeCatalog();
    fillScope();
    renderWhere();
    render();
  }

  function whereFor(field) {
    return snapshot?.launchConfig.documentation?.where?.[field.key] || field.where;
  }

  function updateWhereButtons() {
    for (const tag of byId('profile-where-tags').children) {
      tag.setAttribute('aria-pressed', String(!selectedWhere || selectedWhere.has(tag.dataset.where)));
    }
  }

  function renderWhere() {
    const order = ['engine', 'server', 'entry', 'model entry', 'command line', 'basalt', 'basalt-bench', 'basalt-probe'];
    const tags = [...new Set(groups.flatMap(group => group[3].flatMap(whereFor)))].sort((a, b) =>
      (order.indexOf(a) < 0 ? order.length : order.indexOf(a)) - (order.indexOf(b) < 0 ? order.length : order.indexOf(b)));
    const holder = byId('profile-where-tags');
    holder.replaceChildren(...tags.map(tag => {
      const toggle = button(tag, 'ghost');
      toggle.dataset.where = tag;
      toggle.addEventListener('click', () => {
        selectedWhere ??= new Set(tags);
        if (selectedWhere.has(tag)) selectedWhere.delete(tag);
        else selectedWhere.add(tag);
        updateWhereButtons();
        refreshFilters();
      });
      return toggle;
    }));
    updateWhereButtons();
  }

  function hasValue(value) {
    return Array.isArray(value) ? value.length > 0 : value != null && String(value).trim() !== '';
  }

  function visibleInScope(field) {
    if(field.key==='terse'){
      if(!snapshot?.settings.features?.['0.12.0'])return false;
      const model=snapshot.settings.models.find(m=>m.id===scope.value);
      if(!model)return draft.profile.engine.terse!=null;
      if(!(model.qwen4??/qwen4/i.test(model.name)))return false;
    }
    if (scope.value) return field.type !== 'model' && (field.scope === 'model' || overridableScopes.has(field.scope));
    return field.type === 'model' || field.scope !== 'model';
  }

  function valueLabel(value) {
    if (Array.isArray(value)) return value.join('、');
    if (typeof value === 'boolean') return value ? 'On' : 'Off';
    return String(value);
  }

  function currentValue(field) {
    const { key } = field;
    let value;
    let inherited = false;
    if (field.type === 'model') {
      value = snapshot.settings.models.find(model => model.id === draft.selectedModel)?.name;
    } else if (field.type === 'secret') {
      value = snapshot.launchConfig.apiKeyReadError ? '读取失败' : snapshot.launchConfig.hasApiKey ? '已加密保存' : undefined;
    } else {
      value = blockFor(field, false)?.[key];
      if (!hasValue(value) && scope.value && overridableScopes.has(field.scope)) {
        value = draft.profile.engine[key];
        inherited = hasValue(value);
      }
    }
    return { value, inherited };
  }

  function otherOverrides(field) {
    if (field.type === 'model' || (field.scope !== 'model' && !overridableScopes.has(field.scope))) return [];
    return snapshot.settings.models.flatMap(model => {
      const value = draft.profile.models[model.id]?.[field.key];
      return model.id !== scope.value && hasValue(value) ? [{ model, value }] : [];
    });
  }

  function configured(field) {
    return hasValue(currentValue(field).value) || otherOverrides(field).length > 0 ||
      (field.type === 'model' && draft.profile.extraModels.length > 0);
  }

  function setCurrent(field, target) {
    const { defaultValue } = field;
    const { value, inherited } = currentValue(field);
    const present = hasValue(value);
    target.classList.toggle('is-set', present);
    target.closest('.profile-parameter').classList.toggle('is-set', configured(field));
    if (present) {
      const label = el('span', 'profile-value', valueLabel(value));
      const source = el('small', 'profile-value-source');
      if (inherited) source.textContent = '继承全局';
      else if (scope.value) {
        const model = snapshot.settings.models.find(item => item.id === scope.value);
        const name = el('span', '', model.name);
        name.setAttribute('data-no-translate', '');
        source.append('模型', ' · ', name);
      } else if (field.type === 'model') source.textContent = '启动主模型';
      else if (field.type === 'secret') source.textContent = '系统凭据存储';
      else if (field.scope === 'server' || (field.unresolved && blockFor(field,false) === draft.profile.server)) source.textContent = '公共服务设置';
      else if (field.scope === 'cli') source.textContent = '公共启动选项';
      else source.textContent = '全局';
      target.replaceChildren(label, source);
    } else {
      if (field.type === 'config') target.textContent = '默认 · ' + snapshot.launchConfig.file;
      else target.textContent = defaultValue === '无' || field.type === 'model' ? '未设置' : '默认 · ' + defaultValue;
    }
  }

  function blockFor(field, create = true) {
    const profile = draft.profile;
    const id = scope.value;
    if (id && (field.scope === 'model' || overridableScopes.has(field.scope))) {
      if (create) profile.models[id] ??= {};
      return profile.models[id];
    }
    if (field.scope === 'model') return undefined;
    if (field.unresolved) {
      const target = destinations.get(field.key) || ['server','engine'].find(s=>Object.hasOwn(profile[s],field.key));
      return target ? profile[target] : undefined;
    }
    return profile[field.scope === 'entry' ? 'engine' : field.scope];
  }

  function appendDetails(row, field) {
    const details = el('dl', 'profile-detail');
    const current = el('dd', 'profile-current');
    for (const [label, value] of [
      ['当前值', current], ['默认值', el('dd', '', field.defaultValue)], ['可选值或范围', el('dd', '', field.range)]
    ]) {
      const cell = el('div');
      cell.append(el('dt', '', label), value);
      details.append(cell);
    }
    row.append(details);
    setCurrent(field, current);
    return current;
  }

  function board(id, width) {
    const select = el('select');
    select.id = id;
    if (width) select.classList.add(width);
    return select;
  }

  function mainModelControls(field, group) {
    const select = board('profile-primary-model');
    select.setAttribute('aria-label', field.key);
    select.append(option('未设置', ''), ...snapshot.settings.models.map(model =>
      option(model.name + (model.missing ? '（文件丢失）' : ''), model.id)));
    select.value = draft.selectedModel;
    select.addEventListener('change', () => chooseModel(select.value));
    const clear = button('清除', 'ghost');
    clear.disabled = !draft.selectedModel;
    clear.setAttribute('aria-label', '清除 model');
    clear.addEventListener('click', () => chooseModel(''));
    group.append(select, clear);
  }

  function chooseModel(id) {
    draft.selectedModel = id;
    draft.profile.extraModels = draft.profile.extraModels.filter(model => model !== id);
    updateButtons();
    render();
    byId('profile-primary-model')?.focus();
  }

  function extraModels() {
    const models = snapshot.settings.models.filter(model => model.id !== draft.selectedModel);
    if (!models.length) return null;
    const box = el('details', 'profile-extra');
    const included = draft.profile.extraModels;
    box.open = included.length > 0;
    box.append(el('summary', '', '附加模型（多模型路由）'));
    for (const model of models) {
      const label = el('label', 'profile-checkbox');
      const input = el('input');
      input.type = 'checkbox';
      input.checked = included.includes(model.id);
      input.addEventListener('change', () => {
        draft.profile.extraModels = input.checked ? [...draft.profile.extraModels, model.id]
          : draft.profile.extraModels.filter(id => id !== model.id);
        updateButtons();
        updateMarks();
        box.closest('.profile-parameter').classList.toggle('is-set', Boolean(draft.selectedModel) || draft.profile.extraModels.length > 0);
        if (filter.checked && !draft.selectedModel && !draft.profile.extraModels.length) renderContent();
      });
      label.append(input, el('span', '', model.name + (model.missing ? '（文件丢失）' : '')));
      box.append(label);
    }
    return box;
  }

  async function saveKey(value, controls) {
    for (const element of controls) element.disabled = true;
    try {
      await api['profile:api-key'](value);
      toast(value ? '访问密钥已加密保存' : '已清除访问密钥');
    } catch (error) { toast(cleanError(error), true); }
    finally {
      if (controls[0].isConnected) renderContent();
    }
  }

  function secretControls(group) {
    const input = el('input');
    input.type = 'password';
    input.autocomplete = 'new-password';
    input.placeholder = '输入新的访问密钥';
    input.setAttribute('aria-label', 'api-key');
    const apply = button('保存密钥', 'secondary');
    const clear = button('清除', 'ghost');
    clear.disabled = !snapshot.launchConfig.hasApiKey && !snapshot.launchConfig.apiKeyReadError;
    apply.addEventListener('click', () => {
      const value = input.value.trim();
      if (value) void saveKey(value, [input, apply, clear]);
      else input.focus();
    });
    clear.setAttribute('aria-label', '清除 api-key');
    clear.addEventListener('click', () => void saveKey('', [input, apply, clear]));
    group.append(input, apply, clear);
  }

  function controlFor(field, value) {
    const select = field.type === 'flag' || (field.type === 'choice' && !field.prefix);
    let control;
    if (select) {
      control = board('config-' + field.key);
      control.append(option('使用默认 / 全局', ''));
      if (field.type === 'flag') control.append(option('On', 'true'), option('Off', 'false'));
      else control.append(...field.options.map(item => option(item, item)));
      if (value != null && ![...control.options].some(item => item.value === String(value))) {
        control.append(option(String(value), String(value)));
      }
      control.value = value == null ? '' : String(value);
    } else if (field.type === 'list') {
      control = el('textarea');
      control.rows = 2;
      control.placeholder = '每行一项，留空使用默认';
      control.value = Array.isArray(value) ? value.join('\n') : value ?? '';
    } else {
      control = el('input');
      control.type = 'text';
      if (['number', 'integer'].includes(field.type)) control.inputMode = field.type === 'number' ? 'decimal' : 'numeric';
      control.placeholder = field.options?.join(' / ') || '留空使用默认';
      control.value = value ?? '';
    }
    control.setAttribute('aria-label', field.key);
    control.dataset.parameter = field.key;
    return control;
  }

  function autocomplete(input, field) {
    const wrapper = el('div', 'profile-completion');
    const list = el('div', 'profile-suggestions');
    list.id = 'suggestions-' + field.key;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', field.key + ' 候选值');
    input.autocomplete = 'off';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', list.id);
    wrapper.append(input, list);
    let matches = [];
    let selected = -1;

    function select(index) {
      selected = index;
      [...list.children].forEach((choice, position) => choice.setAttribute('aria-selected', position === index));
      if (index >= 0) input.setAttribute('aria-activedescendant', list.children[index].id);
      else input.removeAttribute('aria-activedescendant');
    }

    function close() {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      select(-1);
    }

    function apply(value) {
      input.value = field.prefix && value.startsWith(field.prefix) ? field.prefix : value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      close();
    }

    function suggest() {
      if (input.disabled) return;
      const query = input.value.trim().toLowerCase();
      matches = field.options.filter(value => value.toLowerCase().startsWith(query));
      list.replaceChildren(...matches.map((value, index) => {
        const choice = el('div', '', value);
        choice.id = list.id + '-' + index;
        choice.setAttribute('role', 'option');
        choice.addEventListener('mousedown', event => event.preventDefault());
        choice.addEventListener('click', () => apply(value));
        return choice;
      }));
      list.hidden = !matches.length;
      input.setAttribute('aria-expanded', String(!list.hidden));
      select(-1);
    }

    input.addEventListener('focus', suggest);
    input.addEventListener('input', suggest);
    input.addEventListener('blur', close);
    input.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (list.hidden) suggest();
        if (list.hidden) return;
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        select(selected < 0 ? (step === 1 ? 0 : matches.length - 1) : (selected + step + matches.length) % matches.length);
      } else if (!list.hidden && event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (!list.hidden && (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey))) {
        const value = matches[selected] ?? (input.value.trim() && matches.length === 1 ? matches[0] : '');
        if (!value) return;
        if (event.key === 'Enter') event.preventDefault();
        apply(value);
      }
    });
    close();
    return wrapper;
  }

  function standardControls(field, group, current) {
    const { key, type } = field;
    const existing = blockFor(field, false)?.[key];
    const control = controlFor(field, existing);
    const clear = button('清除', 'ghost');
    clear.setAttribute('aria-label', '清除 ' + key);
    clear.disabled = existing == null;
    const write = () => {
      const rawValue = control.value.trim();
      const block = blockFor(field, Boolean(rawValue));
      if (block) {
        if (!rawValue) delete block[key];
        else if (type === 'flag') block[key] = control.value === 'true';
        else if (type === 'list') block[key] = rawValue.split(/\r?\n/).map(item => item.trim()).filter(Boolean);
        else if (field.uncertain && type === 'number' && Number.isFinite(Number(rawValue))) block[key] = Number(rawValue);
        else block[key] = rawValue;
      }
      const pick = field.uncertain && byId('value-type-'+key);
      if (pick) pick.disabled = hasValue(block?.[key]);
      const target = field.unresolved && !scope.value && byId('target-'+key);
      if (target) target.disabled = hasValue(block?.[key]);
      clear.disabled = !hasValue(block?.[key]);
      setCurrent(field, current);
      updateButtons();
      updateMarks();
    };
    const refreshFiltered = () => {
      if (filter.checked && !configured(field)) renderContent();
    };
    control.addEventListener(control.tagName === 'SELECT' ? 'change' : 'input', write);
    control.addEventListener('blur', refreshFiltered);
    clear.addEventListener('click', () => {
      control.value = '';
      write();
      refreshFiltered();
      if (field.unresolved && control.isConnected) renderContent();
      if (control.isConnected) control.focus();
      else filter.focus({ preventScroll: true });
    });
    if (key==='gpu-mode' && snapshot.settings.features?.['0.11.0']) {
      const model=snapshot.settings.models.find(m=>m.id===(scope.value || draft.selectedModel));
      const known=snapshot.launchConfig.modelInfo?.find(m=>m.packs?.includes(model?.name));
      const tensor=[...control.options].find(o=>o.value==='tensor');
      if (tensor && (snapshot.hardware.gpus.length===1 || known && !/qwen4|mistral.?5/i.test(known.id))) {
        tensor.textContent+=' · 当前模型或硬件不支持';
        tensor.disabled=true;
      }
    }
    if (key==='kv') {
      const id=scope.value || draft.selectedModel;
      const model=snapshot.settings.models.find(m=>m.id===id);
      const alias=draft.profile.models[id]?.alias;
      const live=snapshot.service.availableModels?.find(m=>m.id===alias || m.id===model?.name ||
        snapshot.service.modelIds?.length===1 && snapshot.service.modelIds[0]===id);
      if (live?.kv?.length) {
        for (const option of control.options) if (option.value && !live.kv.includes(option.value))
          option.textContent+=' · 当前模型不支持';
        group.append(pill('模型默认 '+(live.defaultKv || '—')));
      }
    }
    if (key==='kv-disk') {
      const folder = button('选择目录','ghost');
      folder.onclick = async()=>{const dir=await api['profile:directory']();if(dir){control.value=dir;write();}};
      const apply = button('应用 INT8 单会话');
      apply.onclick=()=>{
        const block=blockFor(field,true);
        Object.assign(block,{kv:'int8','kv-resident':Math.max(Number(block['kv-resident'])||0,20480),'max-running':1});
        render();toast('已更新当前范围的三个参数，请检查后保存。');
      };
      group.append(folder,apply);
    }
    if (key==='gpu' && snapshot.hardware.gpus.length>1) {
      snapshot.hardware.gpus.forEach((gpu,i)=>{
        const pick=button('GPU '+i,'ghost');
        pick.title=gpu.name || String(gpu);
        pick.onclick=()=>{
          const ids=control.value.split(',').map(s=>s.trim()).filter(s=>/^\d+$/.test(s));
          control.value=(ids.includes(String(i))?ids.filter(id=>id!==String(i)):[...ids,String(i)]).join(',');
          write();
        };
        group.append(pick);
      });
    }
    group.append(control.tagName === 'INPUT' && field.options?.length ? autocomplete(control, field) : control, clear);
  }

  function importControls(field, group, current) {
    const importButton = button('导入 JSON', 'secondary');
    const clear = button('清除', 'ghost');
    clear.disabled = !draft.profile.cli.config;
    clear.setAttribute('aria-label', '清除 config');
    clear.addEventListener('click', () => {
      delete draft.profile.cli.config;
      clear.disabled = true;
      setCurrent(field, current);
      updateButtons();
      updateMarks();
      if (filter.checked && !configured(field)) renderContent();
    });
    importButton.addEventListener('click', async () => {
      if (changed() && !window.confirm('导入将替换当前未保存的草稿，继续导入？')) return;
      await perform(async () => {
        if (!await api['profile:import']()) return;
        await refreshDraft();
        toast('已导入 Basalt 配置');
      });
    });
    group.append(importButton, clear);
  }

  function renderRow(field) {
    const row = el('article', 'profile-parameter');
    row.dataset.key = field.key;
    const title = el('div', 'profile-parameter-heading');
    const name = el('code', '', field.key);
    title.append(name);
    title.append(...whereFor(field).map(tag => pill(tag)));
    const docs = snapshot.launchConfig.documentation;
    const matches = docs?.matches[field.key];
    const unavailable = snapshot.launchConfig.discovery?.unavailable.includes(field.key) || field.where.includes('不兼容');
    if (field.source) title.append(pill(field.source));
    if (field.uncertain) title.append(pill('请核对推断信息','amber'));
    if (unavailable) title.append(pill('当前版本未识别，启动时跳过','amber'));
    if (matches?.length) {
      name.title = '文档位置\n' + matches.join('\n');
      const link = button('查看文档', 'ghost', 'book-open');
      link.classList.add('profile-doc-link');
      link.setAttribute('aria-label', '查看 ' + field.key + ' 的文档');
      link.addEventListener('click', () => findDocumentation(field.key, matches));
      title.append(link);
    } else if (field.mainOnly) {
      const label = !snapshot.settings.activeTag ? 'main 新增'
        : docs?.status === 'available' ? '当前发行版文档未列出'
          : docs?.status === 'partial' ? '发行版文档检查不完整' : '发行版文档不可用';
      title.append(pill(label, 'amber'));
    }
    row.append(title, el('p', 'profile-description', field.description));
    const current = appendDetails(row, field);
    const overrides = otherOverrides(field);
    if (overrides.length && (!field.unresolved || blockFor(field,false) || scope.value)) {
      const links = el('div', 'profile-overrides actions');
      links.append(el('span', '', '复制其他模型的值'));
      for (const { model, value } of overrides) {
        const link = button(model.name, 'ghost');
        link.append(el('code', '', valueLabel(value)));
        link.dataset.valueModel = model.id;
        link.setAttribute('data-no-translate', '');
        link.title = Array.isArray(value) ? value.join('\n') : String(value);
        link.addEventListener('click', () => {
          blockFor(field)[field.key] = clone(value);
          const updated = renderRow(field);
          row.replaceWith(updated);
          updateButtons();
          updateMarks();
          [...updated.querySelectorAll('[data-value-model]')].find(item => item.dataset.valueModel === model.id)?.focus({ preventScroll: true });
        });
        links.append(link);
      }
      row.append(links);
    }
    if (field.unresolved && !scope.value) {
      const line = el('label','profile-target','作用域未确认，请选择写入位置');
      const target = board('target-'+field.key);
      target.append(option('请选择',''),option('server · 公共服务','server'),option('engine · 全局默认，可由模型覆盖','engine'));
      const block = blockFor(field,false);
      target.value = block === draft.profile.server ? 'server' : block ? 'engine' : '';
      target.disabled = hasValue(block?.[field.key]);
      target.onchange = () => {
        if (target.value) destinations.set(field.key,target.value);
        else destinations.delete(field.key);
        row.replaceWith(renderRow(field));
      };
      line.append(target);
      row.append(line);
      if (!block) return row;
    }
    if (field.uncertain && field.type === 'text') {
      const value = blockFor(field,false)?.[field.key];
      const line = el('label','profile-target','值类型');
      const pick = board('value-type-'+field.key);
      pick.append(option('文本','text'),option('数值','number'),option('开关','flag'),option('列表（每行一项）','list'));
      pick.value = Array.isArray(value) ? 'list' : typeof value==='boolean' ? 'flag' : typeof value==='number' ? 'number' : 'text';
      pick.disabled = hasValue(value);
      pick.title = '清除当前值后可更换类型';
      pick.onchange = () => {
        const controls = row.querySelector('.profile-control');
        controls.replaceChildren();
        standardControls({...field,type:pick.value},controls,current);
      };
      line.append(pick);
      row.append(line);
      field = {...field,type:pick.value};
    }
    const controls = el('div', 'profile-control actions');
    if (field.type === 'model') mainModelControls(field, controls);
    else if (field.type === 'secret') secretControls(controls);
    else if (field.type === 'config') importControls(field, controls, current);
    else standardControls(field, controls, current);
    row.append(controls);
    const extras = field.type === 'model' && extraModels();
    if (extras) row.append(extras);
    return row;
  }

  function advancedEditor() {
    const panel = el('div', 'inset form-panel');
    const area = el('textarea');
    area.rows = 16;
    area.spellcheck = false;
    area.setAttribute('aria-label', '启动配置 JSON');
    area.value = JSON.stringify(draft.profile, null, 2);
    const apply = button('应用到草稿', 'secondary');
    apply.addEventListener('click', () => {
      try {
        const proposed = JSON.parse(area.value);
        const isBlock = value => value && typeof value === 'object' && !Array.isArray(value);
        if (!isBlock(proposed) || ['server', 'engine', 'models', 'cli'].some(key => !isBlock(proposed[key])) ||
            !Array.isArray(proposed.extraModels) || Object.values(proposed.models).some(value => !isBlock(value))) {
          throw new Error('JSON 须包含 server、engine、models、cli 四个对象及 extraModels 数组。');
        }
        draft.profile = { schema: 2, server: proposed.server, engine: proposed.engine, models: proposed.models,
          cli: proposed.cli, extraModels: proposed.extraModels, adapters: proposed.adapters, discovered: proposed.discovered };
        updateButtons();
        updateMarks();
        toast('已应用到草稿');
      } catch (error) { toast(cleanError(error), true); }
    });
    panel.append(el('p', '', 'models 以模型库 ID 为键。API 密钥由系统凭据存储管理。'), area, apply);
    return panel;
  }

  function groupHeading(label, count) {
    const heading = el('div', 'profile-group-heading');
    heading.append(el('h2', '', label), el('small', '', count));
    return heading;
  }

  function matchesFilter(field, query) {
    return visibleInScope(field) && (!selectedWhere || whereFor(field).some(tag => selectedWhere.has(tag))) &&
      (!filter.checked || configured(field)) && (!query ||
        [field.key, field.range, field.description, field.defaultValue].join(' ').toLowerCase().includes(query));
  }

  function groupMatches(group, query) {
    return group[3].some(field => matchesFilter(field, query));
  }

  function renderContent() {
    if (!snapshot || !groups.length) return;
    const query = search.value.trim().toLowerCase();
    if (active === 'json') {
      content.replaceChildren(groupHeading('高级 JSON', ''), advancedEditor());
      return;
    }
    const page = groups.find(([key]) => key === active) || groups[0];
    const all = active === 'search' || active === 'changed';
    const matches = (all ? groups.flatMap(group => group[3]) : page[3]).filter(field => matchesFilter(field, query));
    content.replaceChildren(groupHeading(active === 'search' ? '搜索结果' : all ? '全部已修改' : page[1], matches.length + ' 项'),
      ...matches.map(renderRow));
    if (!matches.length) content.append(el('p', 'profile-no-results', '没有匹配的参数。'));
  }

  function updateMarks() {
    if (filter.checked) renderNavigation();
    const counts = new Map(groups.map(([id, , , fields]) => [id, fields.filter(field => visibleInScope(field) && configured(field)).length]));
    for (const link of navigation.querySelectorAll('[data-profile-page]')) {
      const id = link.dataset.profilePage;
      const count = id === 'changed' ? [...counts.values()].reduce((sum, value) => sum + value, 0) : counts.get(id) || 0;
      link.classList.toggle('is-set', count > 0);
      link.lastChild.textContent = count || '';
    }
    for (const category of navigation.querySelectorAll('[data-profile-category]')) {
      category.classList.toggle('is-set', Boolean(category.querySelector('button.is-set')));
    }
  }

  function renderNavigation() {
    if (!snapshot || !groups.length) return;
    const query = search.value.trim().toLowerCase();
    const scopedGroups = groups.filter(group => group[3].some(visibleInScope));
    const matching = new Set(scopedGroups.filter(group => groupMatches(group, query)).map(([id]) => id));
    const stamp = JSON.stringify([active, Boolean(scope.value), Boolean(query), filter.checked, [...matching]]);
    if (navigationStamp === stamp) return;
    navigationStamp = stamp;
    for (const category of navigation.querySelectorAll('[data-profile-category]')) categoryState.set(category.dataset.profileCategory, category.open);

    function tab(id, text) {
      const link = button(text, 'ghost');
      link.classList.toggle('active', active === id);
      if (active === id) link.setAttribute('aria-current', 'page');
      link.dataset.profilePage = id;
      link.append(el('small', 'profile-count'));
      link.addEventListener('click', () => {
        active = id;
        if (groups.some(group => group[0] === id)) selectedPage = id;
        render();
        navigation.querySelector('[aria-current]')?.focus();
      });
      return link;
    }

    function category(id, label, entries) {
      if (!entries.length) return null;
      const block = el('details', 'profile-category');
      block.dataset.profileCategory = id;
      block.open = categoryState.get(id) ?? (id !== 'unmatched' && entries.some(([key]) => key === active));
      const title = el('summary', '', label);
      const items = el('div', 'profile-category-items');
      items.append(...entries.map(([key, title]) => tab(key, title)));
      block.append(title, items);
      return block;
    }

    const menu = [];
    if (query) menu.push(tab('search', '搜索结果'));
    if (filter.checked) menu.push(tab('changed', '全部已修改'));
    const grouped = new Set(sections.flatMap(([, , keys]) => keys));
    grouped.add('discovered');
    for (const [id, title, keys] of [...sections, ['other', '其他', groups.filter(([id]) => !grouped.has(id)).map(([id]) => id)]]) {
      const block = category(id, title, groups.filter(([key]) => matching.has(key) && keys.includes(key)));
      if (block) menu.push(block);
    }
    const unmatched = category('unmatched', '未匹配分类', scopedGroups.filter(([key]) => !matching.has(key)));
    if (unmatched) menu.push(unmatched);
    if (!scope.value && !filter.checked && !query) menu.push(tab('json', '高级 JSON'));
    if (matching.has('discovered')) menu.push(tab('discovered', '新发现参数'));
    navigation.replaceChildren(...menu);
  }

  function render() {
    updateButtons();
    renderNavigation();
    updateMarks();
    renderContent();
  }

  function refreshFilters() {
    const query = search.value.trim().toLowerCase();
    if (query) active = 'search';
    else if (active === 'search') active = filter.checked ? 'changed' : selectedPage;
    const page = groups.find(([key]) => key === active);
    if (page && !groupMatches(page, query)) {
      const first = groups.find(group => groupMatches(group, query));
      if (first) active = first[0];
    }
    render();
  }

  search.addEventListener('input', refreshFilters);
  byId('profile-where-all').addEventListener('click', () => {
    selectedWhere = null;
    updateWhereButtons();
    refreshFilters();
  });
  byId('profile-where-none').addEventListener('click', () => {
    selectedWhere = new Set();
    updateWhereButtons();
    refreshFilters();
  });
  filter.addEventListener('change', () => {
    if (filter.checked) active = 'changed';
    else if (active === 'changed') active = selectedPage;
    refreshFilters();
  });
  scope.addEventListener('change', () => {
    if (scope.value && active === 'json') active = selectedPage;
    refreshFilters();
  });

  async function refreshDraft() {
    const latest = await api.snapshot();
    snapshot = latest;
    resetDraft();
    lastView = null;
    update(latest);
  }

  async function perform(operation) {
    if (busy) return;
    busy = true;
    updateButtons();
    try { await operation(); }
    catch (error) { toast(cleanError(error), true); }
    finally {
      busy = false;
      updateButtons();
    }
  }

  let mountStamp,appendAdapter;
  function adapters(item){
    const mount=byId('adapter-mount'),settings=snapshot.settings;
    const key=JSON.stringify([settings.activeTag,draft,settings.models.map(m=>[m.id,m.name])]);
    if(key!==mountStamp){
      mountStamp=key;
      appendAdapter=null;
      if(!settings.features?.['0.12.0'])mount.replaceChildren(el('p','','挂载适配器需要 Basalt 0.12.0 或更高版本。可以先在下方登记本地文件。'));
      else if(!draft.selectedModel)mount.replaceChildren(el('p','','请先在模型库选用一个基础模型。'));
      else appendAdapter=openAdapters(draft,settings.models,async next=>{
        if(key!==mountStamp)throw Error('启动配置已变化，请重新编辑');
        await api['profile:save'](next);
        await refreshDraft();
        mountStamp=null;
        adapters();
        toast('已保存启动配置，重启服务后生效');
      },mount);
    }
    if(item){
      if(!appendAdapter)throw Error('请先选用基础模型和支持适配器的引擎');
      appendAdapter(item);
    }
  }

  async function persistDraft() {
    await api['profile:save'](draft);
    await refreshDraft();
    toast('启动配置已保存');
  }

  save.addEventListener('click', () => void perform(persistDraft));
  restart.addEventListener('click', () => void perform(async () => {
    if (changed()) await persistDraft();
    await api['service:restart']();
  }));
  revert.addEventListener('click', () => {
    resetDraft();
    render();
  });

  scanButton.onclick = () => void perform(async()=>{
    const scan = await api['profile:scan']();
    update(await api.snapshot());
    toast('发现 ' + scan.items.length + ' 个未收录参数' + (scan.missing.length ? '，部分命令不可用' : ''));
  });
  const panel = byId('engine-inspect');
  const result = byId('inspect-content');
  function show(title) {
    byId('inspect-title').textContent = title;
    result.replaceChildren();
    if (!panel.open) panel.showModal();
  }
  function details(data, label = '查看 JSON') {
    const wrap = el('details');
    wrap.append(el('summary','',label),el('pre','',JSON.stringify(data,null,2)));
    return wrap;
  }
  function line(label, value, action) {
    const row = el('div','inspect-row');
    row.append(el('strong','',label),el('span','',value));
    if (action) row.append(action);
    result.append(row);
  }
  byId('external-config').onclick = () => {
    const change=snapshot.launchConfig.configChange;
    if (!change) return;
    show('引擎配置文件已更改');
    result.append(el('p','','以下是相对上次生成文件的变化。选择后会备份文件和当前已保存的启动配置。导入将替换当前草稿及对应模型设置，重启后生效。'));
    const buttons=el('div','actions');
    for (const [label,mode] of [['导入外部配置','import'],['保留启动器配置','keep'],['暂不处理','']]) {
      const btn=button(label);
      btn.onclick=()=>{
        if (!mode) return panel.close();
        if (!confirm(label+'？请确认已核对文件中的路径及服务设置。')) return;
        void perform(async()=>{
          await api['profile:external'](change.revision,mode);
          if (mode==='import') await refreshDraft();
          panel.close();
          toast('配置已备份，下一次启动生效。');
        });
      };
      buttons.append(btn);
    }
    result.append(buttons,el('pre','',change.changes.join('\n')));
  };
  byId('profile-diff').onclick = () => {
    const {tag,delta} = snapshot.launchConfig.discovery.comparison;
    show(tag+' → '+snapshot.settings.activeTag);
    const display = v => typeof v==='object'?JSON.stringify(v):v ?? '—';
    for (const d of delta) line(d.key,d.kind+('before' in d?' · '+display(d.before)+' → '+display(d.after):''));
    if (!delta.length) result.append('未发现参数差异。');
  };
  byId('profile-history').onclick = () => void perform(async () => {
    const items = await api['profile:history']('list');
    show('配置快照');
    const add = button('保存当前快照','primary');
    add.onclick = () => void perform(async () => {
      await api['profile:history']('save',draft);
      panel.close();
      toast('已保存');
    });
    result.append(add,el('p','','保留最近 30 份。恢复到编辑区后请检查并保存，密钥不包含在快照中。'));
    for (const item of items) {
      const restore = button('恢复到编辑区');
      restore.onclick = () => {
        if (changed() && !confirm('替换尚未保存的修改？')) return;
        if (item.selectedModel && !snapshot.settings.models.some(m=>m.id===item.selectedModel)) return toast('原模型不在模型库中。',true);
        draft = clone({selectedModel:item.selectedModel,profile:item.profile});
        mergeCatalog();
        fillScope();
        render();
        panel.close();
      };
      const model = snapshot.settings.models.find(m=>m.id===item.selectedModel);
      line(item.tag || '—',new Date(item.time).toLocaleString()+' · '+(model?.name || '—')+(item.automatic?' · 启动成功':''),restore);
      result.append(details(item.profile));
    }
  });
  for (const btn of document.querySelectorAll('[data-inspect]')) btn.onclick = () => {
    const action = btn.dataset.inspect;
    const model = scope.value || draft.selectedModel;
    const chosen = snapshot.settings.models.find(m=>m.id===model);
    if (action==='plan' && (!model || model!==draft.selectedModel && !draft.profile.extraModels.includes(model)))
      return toast('请在编辑范围中选择主模型或已启用的附加模型。',true);
    show(btn.textContent);
    const reclaim = el('input');
    reclaim.placeholder = '可回收显存（可选） · GPU:MiB，例如 0:2048';
    let previous;
    const run = () => void perform(async () => {
      const wait = el('p','','正在检查…');
      result.replaceChildren(wait);
      let data;
      try { data = await api['profile:inspect']({action,draft,model,reclaim:reclaim.value.trim()}); }
      catch (error) { wait.textContent = cleanError(error); return; }
      result.replaceChildren();
      if (action==='plan') {
        const again = button('重新规划');
        again.onclick = run;
        const actions = el('div','actions');
        actions.append(reclaim,again);
        result.append(actions);
        const mem = data.memory;
        const gb = bytes => Number.isFinite(bytes) ? (bytes/1073741824).toFixed(2)+' GiB' : '—';
        line(chosen?.name || data.model, [mem?.verdict,mem?.why,data.warning,data.error,data.reason,data.memory_reason].filter(Boolean).join(' · ') || '此模型暂无完整规划');
        if (data.skipped?.length) result.append(el('p','','以下参数未参与规划，结果仅供参考 · '+data.skipped.join(', ')));
        for (const card of mem?.cards || []) line('GPU '+card.device,'可用 '+gb(card.free)+' · 权重 '+gb(card.weights)+' · KV '+gb(card.kv?.bytes)+' · 预计占用 '+gb(card.used));
        if (previous && mem) {
          const total = m=>(m.cards || []).reduce((sum,c)=>sum+(c.used || 0),0);
          const delta = n=>Number.isFinite(n)?(n>0?'+':'')+(n/1073741824).toFixed(2)+' GiB':'—';
          line('对比上次规划','显存 '+delta(total(mem)-total(previous))+' · RAM '+delta(mem.host?.total-previous.host?.total));
        }
        previous=mem;
        if (mem) line('RAM','预计 '+gb(mem.host?.total)+' · 可用 '+gb(mem.host?.available)+' · 锁页 '+gb(mem.host?.pinned));
        if (data.windows) {
          const {AvailableBytes,CommitLimit,CommittedBytes}=data.windows;
          line('Windows','可用物理内存 '+gb(AvailableBytes)+' · 剩余提交额度 '+gb(CommitLimit-CommittedBytes)+' / '+gb(CommitLimit));
          if (mem?.host?.total>CommitLimit-CommittedBytes) line('内存提示','预计主机内存高于剩余提交额度，请检查系统分页文件或降低上下文和并发。');
        }
        for (const [kv,limit] of Object.entries(mem?.largest_context || {})) {
          const apply = button('应用纯显存上限');
          apply.disabled = !(limit.fits>0);
          apply.onclick = () => {
            const block = scope.value ? (draft.profile.models[model] ??= {}) : draft.profile.engine;
            block.kv = kv;
            block['max-context'] = limit.fits;
            render();
            panel.close();
            toast('已写入当前编辑范围，请检查并保存。');
          };
          line(kv,'可启动 '+limit.starts+' · 纯显存 '+limit.fits,apply);
        }
      } else {
        result.append(pill(data.ok?'检查通过':'检查未通过',data.ok?'green':'red'));
        for (const entry of data.checks || data.errors || []) line(entry.path || entry.id || '配置', [entry.status,entry.message].filter(Boolean).join(' · '));
      }
      result.append(details(data));
    });
    run();
  };
  preview.onclick = () => void perform(async()=>{
    const plan = await api['profile:preview'](draft);
    const json = JSON.stringify(plan.config,null,2);
    byId('preview-note').textContent = [
      '工作目录：' + plan.cwd,
      (changed() ? '包含尚未保存的修改。' : '') + '配置文件在启动时写入，预览不会更改磁盘文件。',
      plan.temporaryKey ? '密钥文件仅在服务运行期间生成，预览不包含密钥明文。' : '',
      plan.skipped.length ? '当前版本跳过：' + plan.skipped.join('、') : ''
    ].filter(Boolean).join('\n');
    byId('preview-platform').textContent = plan.platform==='win32' ? 'PowerShell' : 'Shell';
    byId('preview-command').textContent = plan.command;
    byId('preview-config').textContent = json;
    for (const [id,value] of [['command',plan.command],['config',json]]) {
      byId('preview-copy-'+id).onclick = async()=>{
        await api['clipboard:write'](value);
        toast('已复制');
      };
    }
    byId('launch-preview').showModal();
  });

  void api['profile:catalog']().then(result => { builtIn = result; mergeCatalog(); renderWhere(); render(); })
    .catch(error => { content.replaceChildren(el('p', 'error inset', cleanError(error))); });
  return { update, changed,adapters,getDraft:()=>clone(draft),loadDraft(item){
    if(busy||snapshot.service.restarting)return false;
    if(changed()&&!confirm('替换尚未保存的修改？'))return false;
    draft=clone({selectedModel:item.selectedModel,profile:item.profile});
    mergeCatalog();fillScope();render();return true;
  }};
}
