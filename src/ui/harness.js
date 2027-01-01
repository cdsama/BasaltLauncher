function createHarnessEditor({ api, el, active, onDelete, onSession, onError, onToolApproval, onCopy, onRegenerate }) {
  const get = suffix => document.getElementById('test-' + suffix);
  let snapshot;
  const timeline = createTimeline(api, el, () => snapshot?.current);
  let editing = false;
  let running = false;
  let approval;
  let textReady = false;
  let effortAvailable = false;
  let messageTarget;
  let pendingDeletion;
  let defaults = {};
  const drafts = new Map();
  const prompt = document.getElementById('test-form').elements.prompt;
  const thread = get('thread');
  const sessions = get('session');
  const permissionChoices = [...get('permission-menu').querySelectorAll('[data-permission]')];
  const toolOptions = [...document.querySelectorAll('[data-tool-option]')];
  const menus = [get('attachment-menu'), get('tools-menu'), get('permission-menu'), get('effort-menu'), get('terse-menu')];
  const history = get('history-turns');
  const live = get('live');
  const messageMenu = get('message-menu');
  const eraseDialog = get('delete-dialog');
  const approvalButtons = ['tool-allow', 'tool-add', 'tool-deny'].map(get);

  function updateControls() {
    const enabled = !running && !editing && Boolean(snapshot?.current);
    const workspace = Boolean(snapshot?.current?.workspace);
    const options = { ...defaults, ...snapshot?.current?.options };
    const selected = permissionChoices.find(item => item.dataset.permission === options.permission) || permissionChoices[1];
    const mode = selected.dataset.permission;
    const allows = key => mode !== 'chat' && (mode !== 'read' || key === 'files') && (workspace || key === 'web');
    for (const control of toolOptions) {
      const key = control.dataset.toolOption;
      control.checked = Boolean(options[key]);
      control.disabled = !enabled || !allows(key);
    }
    if (get('permission-label').dataset.mode !== mode) {
      get('permission-label').dataset.mode = mode;
      get('permission-label').textContent = { chat: '仅聊天', ask: '先询问', read: '只读', auto: '自动' }[mode];
      get('permission-icon').className = selected.querySelector('i').className;
    }
    for (const choice of permissionChoices) choice.setAttribute('aria-pressed', String(choice === selected));
    get('tools-workspace').hidden = workspace || mode === 'chat';
    get('tool-count').textContent = toolOptions.filter(input => input.checked && allows(input.dataset.toolOption)).length;
    for (const menu of menus) {
      const usable = (enabled || (running && !editing && menu.id === 'test-attachment-menu')) && (menu.id !== 'test-tools-menu' || mode !== 'chat') && (menu.id !== 'test-effort-menu' || effortAvailable);
      menu.firstElementChild.setAttribute('aria-disabled', String(!usable));
      if (!usable) menu.open = false;
    }
  }

  function lock(value) {
    running = value;
    for (const key of ['workspace', 'workspace-clear', 'skill', 'skill-clear']) {
      get(key).disabled = running || editing || !snapshot?.current;
    }
    get('new-session').disabled = editing || !!approval;
    for (const button of sessions.querySelectorAll('[data-session]')) button.disabled = editing || !!approval;
    for (const button of document.querySelectorAll('#test-session [data-delete-session], #test-history-turns [data-message-menu]')) button.disabled = running || editing;
    if ((running || editing) && messageMenu.matches(':popover-open')) messageMenu.hidePopover();
    updateControls();
  }

  function saveOption(key, value) {
    const current = snapshot?.current;
    if (!current || running || editing) return;
    current.options ??= {};
    const previous = current.options[key];
    current.options[key] = value;
    updateControls();
    void api['test:session']('option', { id: current.id, key, value }).catch(error => {
      if (current.options[key] === value) {
        if (previous === undefined) delete current.options[key];
        else current.options[key] = previous;
        updateControls();
      }
      onError(error);
    });
  }

  function nearEnd() {
    return thread.scrollHeight - thread.scrollTop - thread.clientHeight < 65;
  }

  function scrollToEnd() {
    thread.scrollTop = thread.scrollHeight;
  }

  function appendTrace(tool, container = get('tool-trace')) {
    const follow = container === get('tool-trace') && nearEnd();
    const details = el('details', 'harness-tool');
    const summary = el('summary', '', [tool.name, tool.value].filter(Boolean).join(' · '));
    summary.setAttribute('data-no-translate', '');
    details.append(summary);
    const label = { auto: '自动放行', confirmed: '手动确认', denied: '已拒绝' }[tool.permission];
    if (label) {
      const decision = el('p', 'harness-tool-decision');
      decision.append(el('strong', tool.permission === 'auto' ? 'allowed' : '', label));
      if (tool.reason) decision.append(el('span', '', tool.reason));
      details.append(decision);
    }
    let data;
    if (['web_search', 'web_fetch', 'list_files', 'run_command'].includes(tool.name)) {
      try { data = JSON.parse(tool.output); } catch { /* Plain tool error. */ }
    }
    function link(result) {
      try {
        const url = new URL(result.url);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
        const anchor = el('a', '', result.title || url.hostname);
        anchor.setAttribute('data-no-translate', '');
        anchor.href = url.href;
        anchor.title = url.href;
        anchor.addEventListener('click', event => {
          event.preventDefault();
          void api['docs:open-link'](url.href).catch(onError);
        });
        return anchor;
      } catch { return null; }
    }
    if (Array.isArray(data?.entries) && Number.isSafeInteger(data.offset) && Number.isSafeInteger(data.total)) {
      const status = el('p', 'harness-directory-count');
      const first = data.entries.length ? data.offset + 1 : 0;
      const end = data.entries.length ? data.offset + data.entries.length : 0;
      status.append(el('span', '', '显示条目'), el('strong', '', `${first}–${end} / ${data.total}`));
      if (Number.isSafeInteger(data.next_offset)) {
        status.append(el('span', '', '下一页起点'), el('code', '', String(data.next_offset)));
      }
      details.append(status);
      if (data.entries.length) details.append(el('pre', 'harness-directory-output', data.entries.join('\n')));
    } else if (Array.isArray(data?.results) && data.results.length) {
      if (data.provider) details.append(el('small', '', data.provider));
      const list = el('ol', 'harness-source-list');
      for (const result of data.results) {
        const anchor = link(result);
        if (!anchor) continue;
        const row = el('li');
        row.append(anchor);
        if (result.snippet) {
          const snippet = el('p', '', result.snippet);
          snippet.setAttribute('data-no-translate', '');
          row.append(snippet);
        }
        list.append(row);
      }
      details.append(list);
    } else if (data?.url && typeof data.text === 'string') {
      const anchor = link(data);
      if (anchor) details.append(anchor);
      details.append(el('pre', '', data.text));
    } else details.append(el('pre', '', tool.output));
    container.append(details);
    if (follow) scrollToEnd();
  }

  function messageActions(turn, role) {
    const button = el('button', 'icon-button harness-message-trigger');
    button.type = 'button';
    button.dataset.messageMenu = role;
    button.setAttribute('aria-label', '消息操作');
    button.title = '消息操作';
    button.setAttribute('aria-controls', messageMenu.id);
    button.setAttribute('aria-expanded', 'false');
    button.append(el('i', 'ph ph-dots-three'));
    button.addEventListener('click', () => openMessageMenu(button, turn, role));
    return button;
  }

  let visible = 30;
  function replyMetrics(turn) {
    const metrics = el('dl', 'harness-metrics harness-reply-metrics');
    const seconds = ms => Number.isFinite(ms) ? (ms / 1000).toFixed(2) + ' s' : '—';
    const rows = [
      ['生成速度', Number.isFinite(turn.rate) ? turn.rate.toFixed(1) + ' tok/s' : '—'],
      ...(turn.readRate>0 ? [['预填充',turn.readRate.toFixed(1)+' tok/s'],['读取耗时',seconds(turn.readMs)]]:[]),
      ...(Number.isFinite(turn.cacheTokens)?[['缓存命中',turn.cacheTokens.toLocaleString()+' tokens']]:[]),
      ...(turn.finish==='length'?[['结束原因','达到长度限制']]:[]),
      ['TTFT', seconds(turn.ttft)],
      ['思考耗时', seconds(turn.thinkingDuration)],
      ['总耗时', seconds(turn.duration)],
      ['生成 Token', turn.completionTokens?.toLocaleString() ?? '—']
    ];
    for (const [label, value] of rows) {
      const item = el('div');
      item.append(el('dt', '', label), el('dd', '', value));
      metrics.append(item);
    }
    return metrics;
  }

  function renderHistory(turns, regenerating) {
    thread.append(live);
    const start = Math.max(0, turns.length - visible);
    const rows = turns.slice(start).map(turn => {
      const row = el('article', 'harness-turn');
      row.dataset.turn = turn.id;
      if (!turn.userDeleted) {
        const user = el('div', 'harness-message harness-user');
        const heading = el('div', 'harness-answer-heading');
        heading.append(el('small', '', '你'), messageActions(turn, 'user'));
        user.append(heading, markdown(turn.prompt));
        if (turn.files?.length) {
          const files = el('small', 'harness-message-files', turn.files.join(' · '));
          files.setAttribute('data-no-translate', '');
          user.append(files);
        }
        row.append(user);
      }
      if (!turn.assistantDeleted && turn.id !== regenerating) {
        const reply = el('div', 'harness-message harness-answer');
        const heading = el('div', 'harness-answer-heading');
        heading.append(el('small', '', '模型回复'), messageActions(turn, 'assistant'));
        reply.append(heading);
        for (const tool of turn.trace ?? []) appendTrace(tool, reply);
        if (turn.reasoning) {
          const details = el('details', 'harness-tool');
          details.append(el('summary', '', '推理过程'), markdown(turn.reasoning));
          reply.append(details);
        }
        if (turn.output) reply.append(markdown(turn.output));
        reply.append(replyMetrics(turn));
        row.append(reply);
      }
      return row;
    });
    history.replaceChildren(...rows);
    if (start) {
      const more = el('button', 'button ghost', '加载更早的消息');
      more.type = 'button';
      more.onclick = () => {
        const height = thread.scrollHeight;
        const top = thread.scrollTop;
        visible += 30;
        renderHistory(turns, regenerating);
        thread.scrollTop = top + thread.scrollHeight - height;
      };
      history.prepend(more);
    }
    if (regenerating) rows.find(row => row.dataset.turn === regenerating)?.after(live);
  }

  function markdown(text) {
    const element = el('div', 'doc-markdown harness-markdown');
    renderHarnessMarkdown(element, text);
    return element;
  }

  const systemDrafts=new Map();
  get('search-text').onclick=()=>{
    const {body,dialog}=extraPanel('查找当前会话');
    const field=el('input'),results=el('div','work-stack');
    field.type='search';field.placeholder='搜索用户消息和模型回答';
    const current=snapshot.current;
    field.oninput=()=>{
      const q=field.value.trim().toLowerCase();results.replaceChildren();
      if(!q)return;
      const matches=[];
      for(const [index,turn] of current.turns.entries()){
        for(const [name,value] of [['用户',!turn.userDeleted&&turn.prompt],['助手',!turn.assistantDeleted&&turn.output]]){
          if(!value)continue;
          const pos=value.toLowerCase().indexOf(q);
          if(pos>=0)matches.push({index,turn,name,value,pos});
        }
      }
      results.append(el('small','',matches.length+' 条匹配消息'));
      let offset=0;
      const more=el('button','button ghost','继续显示');
      more.onclick=()=>{
        more.remove();
        for(const {index,turn,name,value,pos} of matches.slice(offset,offset+30)){
          const hit=el('button','button ghost message-hit','第 '+(index+1)+' 轮 · '+name+' · '+value.slice(Math.max(pos-30,0),pos+80));
          hit.onclick=()=>{
            dialog.close();
            if(snapshot.current.id!==current.id)return;
            const count=snapshot.current.turns.length-index;
            if(count>visible&&!active()){
              visible=count;renderHistory(snapshot.current.turns);
            }
            const row=[...history.children].find(n=>n.dataset.turn===turn.id);
            if(!row)return onError('请在生成完成后定位较早的消息');
            const target=row.querySelector(name==='用户'?'.harness-user':'.harness-answer')||row;
            target.scrollIntoView({block:'center'});target.classList.add('message-match');
            setTimeout(()=>target.classList.remove('message-match'),2500);
          };
          results.append(hit);
        }
        offset+=30;
        if(offset<matches.length)results.append(more);
      };
      more.onclick();
    };
    body.append(field,results);field.focus();
  };
  function render(next, revealTurn) {
    const follow = nearEnd();
    const changed = snapshot?.current?.id !== next.current?.id;
    if (changed && snapshot?.current) drafts.set(snapshot.current.id, prompt.value);
    snapshot = next;
    timeline.sync(changed, active());
    const current = next.current;
    if(changed)get('system').value=systemDrafts.get(current.id)||'';
    get('system').oninput=()=>systemDrafts.set(current.id,get('system').value);
    get('export').onclick=()=>{
      const md=current.turns.flatMap(t=>[!t.userDeleted&&'## 用户\n\n'+t.prompt,!t.assistantDeleted&&t.output&&'## 助手\n\n'+t.output]).filter(Boolean).join('\n\n');
      const link=el('a');link.href=URL.createObjectURL(new Blob([md],{type:'text/markdown'}));link.download='conversation.md';link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),2000);
    };
    get('find').oninput=()=>{for(const row of sessions.children)row.hidden=!row.textContent.toLowerCase().includes(get('find').value.trim().toLowerCase());};
    if (changed) prompt.value = drafts.get(current.id) || '';
    const keepFocus = sessions.contains(document.activeElement);
    sessions.replaceChildren(...next.sessions.map(item => {
      const row = el('div', 'harness-session-row');
      const button = el('button', 'button ghost');
      button.type = 'button';
      button.dataset.session = item.id;
      if (item.id === current.id) button.setAttribute('aria-current', 'true');
      const icon = el('i', item.branch ? 'ph ph-git-branch' : 'ph ph-chat-circle');
      icon.setAttribute('aria-hidden', 'true');
      const name = el('span', '', item.title || (item.branch ? '分支会话' : '新会话'));
      if (item.title) { name.setAttribute('data-no-translate', ''); button.title = item.title; }
      button.append(icon, name);
      const remove = el('button', 'icon-button harness-session-delete');
      remove.type = 'button';
      remove.dataset.deleteSession = item.id;
      remove.setAttribute('aria-label', '删除会话');
      remove.title = '删除会话';
      remove.append(el('i', 'ph ph-trash'));
      row.append(button, remove);
      return row;
    }));
    if (keepFocus) sessions.querySelector('[aria-current]')?.focus({ preventScroll: true });
    for (const key of ['workspace', 'skill']) {
      get(key + '-path').textContent = current[key] || '';
      get(key + '-path').title = current[key] || '';
      get(key + '-path').hidden = !current[key];
      get(key + '-clear').hidden = !current[key];
    }
    if (changed) visible = 30;
    get('find').oninput();
    renderHistory(current.turns);
    get('empty').hidden = Boolean(current.turns.length);
    live.hidden = true;
    onSession(current.turns.findLast(turn => !turn.assistantDeleted), changed, current.preferredModel);
    lock(running);
    if (revealTurn) [...history.children].find(row => row.dataset.turn === revealTurn)?.scrollIntoView({ block: 'nearest', container: 'nearest' });
    else if (changed || follow) scrollToEnd();
  }

  async function update(action, value) {
    if (editing || (running && !['select','new'].includes(action))) return;
    editing = true;
    lock(running);
    try {
      render(await api['test:session'](action, value));
      if (action === 'delete') { drafts.delete(value); onDelete(value); }
    }
    catch (error) { onError(error); }
    finally {
      editing = false;
      lock(running);
      if (approval && active() && active() !== snapshot.current.id && action !== 'select') void update('select', active());
      if (action === 'select' || action === 'delete') sessions.querySelector('[aria-current]')?.focus({ preventScroll: true });
      if (action === 'new' || action === 'branch-message') prompt.focus({ preventScroll: true });
    }
  }

  function openMessageMenu(anchor, turn, role) {
    if (running || editing) return;
    if (messageMenu.matches(':popover-open')) {
      const same = messageTarget?.anchor === anchor;
      messageMenu.hidePopover();
      if (same) return;
    }
    const text = role === 'user' ? [turn.prompt, ...(turn.files || [])].filter(Boolean).join('\n') : turn.output || turn.reasoning;
    messageTarget = { anchor, text, request: { session: snapshot.current.id, turn: turn.id, role } };
    messageMenu.querySelector('[data-message-action=regenerate]').disabled = !textReady || Boolean(turn.userDeleted);
    messageMenu.querySelector('[data-message-action=copy]').disabled = !text;
    const bounds = anchor.getBoundingClientRect();
    messageMenu.showPopover();
    anchor.setAttribute('aria-expanded', 'true');
    messageMenu.style.left = Math.max(8, Math.min(bounds.left, innerWidth - messageMenu.offsetWidth - 8)) + 'px';
    messageMenu.style.top = (bounds.bottom + messageMenu.offsetHeight + 12 < innerHeight
      ? bounds.bottom + 4 : Math.max(8, bounds.top - messageMenu.offsetHeight - 4)) + 'px';
    messageMenu.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }

  function confirmDeletion(action, value) {
    if (running || editing) return;
    pendingDeletion = { action, value };
    get('delete-title').textContent = action === 'delete' ? '删除会话' : '删除消息';
    get('delete-description').textContent = action === 'delete' ? '此会话和其中的消息将从本机删除。' : '这条消息将从当前会话删除。';
    eraseDialog.returnValue = '';
    eraseDialog.showModal();
  }

  messageMenu.addEventListener('beforetoggle', event => {
    if (event.newState === 'closed') messageTarget?.anchor.setAttribute('aria-expanded', 'false');
  });
  messageMenu.addEventListener('click', event => {
    const action = event.target.closest('[data-message-action]')?.dataset.messageAction;
    if (!action || !messageTarget || running || editing) return;
    const { request, text, anchor } = messageTarget;
    messageMenu.hidePopover();
    anchor.focus({ preventScroll: true });
    if (action === 'copy') onCopy(text);
    else if (action === 'regenerate') onRegenerate(request);
    else if (action === 'delete-message') confirmDeletion(action, request);
    else void update(action, request);
  });
  thread.addEventListener('scroll', () => {
    if (messageMenu.matches(':popover-open')) messageMenu.hidePopover();
  });
  thread.addEventListener('click', event => {
    const anchor = event.target.closest('.harness-markdown a[href]');
    if (!anchor) return;
    event.preventDefault();
    const url = harnessWebLink(anchor.getAttribute('href'));
    if (url) void api['docs:open-link'](url).catch(onError);
  });
  eraseDialog.addEventListener('close', () => {
    const removal = pendingDeletion;
    pendingDeletion = null;
    if (eraseDialog.returnValue === 'delete' && removal) void update(removal.action, removal.value);
  });

  function showApproval(request) {
    if (request) timeline.close();
    approval = request;
    lock(running);
    if (request && active() && active() !== snapshot.current.id) void update('select', active());
    get('approval').hidden = !request;
    get('tool-request').textContent = request ? request.name + ' · ' + request.value : '';
    get('tool-reason').textContent = request?.reason || '';
    get('tool-reason').hidden = !request?.reason;
    get('tool-allowlist-key').textContent = request?.allowlistKey || '';
    get('tool-allowlist-entry').hidden = !request?.allowlistKey;
    get('tool-add').hidden = !request?.allowlistKey;
    get('tool-preview').textContent = request?.preview || '';
    get('tool-preview').hidden = !request?.preview;
    for (const button of approvalButtons) button.disabled = !request;
    if (request) {
      live.scrollIntoView({ block: 'nearest', container: 'nearest' });
      onToolApproval();
    }
  }
  function answerApproval(approved, addToAllowlist = false) {
    if (!approval) return;
    const { id } = approval;
    for (const button of approvalButtons) button.disabled = true;
    void api['test:approval']({ id, approved, addToAllowlist }).catch(error => {
      if (approval?.id === id) for (const button of approvalButtons) button.disabled = false;
      onError(error);
    });
  }

  sessions.addEventListener('click', event => {
    const deletion = event.target.closest('[data-delete-session]')?.dataset.deleteSession;
    if (deletion) { confirmDeletion('delete', deletion); return; }
    const id = event.target.closest('[data-session]')?.dataset.session;
    if (id && id !== snapshot?.current?.id) void update('select', id);
  });
  get('new-session').addEventListener('click', () => void update('new'));
  for (const control of toolOptions) control.addEventListener('change', () => saveOption(control.dataset.toolOption, control.checked));
  for (const choice of permissionChoices) choice.addEventListener('click', () => {
    saveOption('permission', choice.dataset.permission);
    const menu = get('permission-menu');
    menu.open = false;
    menu.firstElementChild.focus();
  });
  get('terse-choices').onclick=event=>{
    const selected=event.target.closest('[data-terse]');
    if(!selected)return;
    get('terse').value=selected.dataset.terse;
    get('terse-label').textContent=selected.textContent;
    for(const btn of get('terse-choices').children)btn.setAttribute('aria-pressed',String(btn===selected));
    get('terse-menu').open=false;
    get('terse-menu').firstElementChild.focus();
  };
  for (const menu of menus) {
    menu.firstElementChild.addEventListener('click', event => {
      if (menu.firstElementChild.getAttribute('aria-disabled') === 'true') event.preventDefault();
      else for (const other of menus) if (other !== menu) other.open = false;
    });
    menu.addEventListener('keydown', event => {
      if (event.key === 'Escape' && menu.open) {
        menu.open = false;
        menu.firstElementChild.focus();
      } else if (menu.open && menu.id === 'test-permission-menu' && /^[1-4]$/.test(event.key) && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        permissionChoices[Number(event.key) - 1].click();
      }
    });
    menu.addEventListener('toggle', () => {
      if (!menu.open) return;
      const popup = menu.lastElementChild;
      popup.style.marginLeft = '';
      const overflow = popup.getBoundingClientRect().right - window.innerWidth + 8;
      if (overflow > 0) popup.style.marginLeft = -overflow + 'px';
    });
  }
  document.addEventListener('pointerdown', event => {
    for (const menu of menus) if (menu.open && !menu.contains(event.target)) menu.open = false;
  });
  window.addEventListener('resize', () => { for (const menu of menus) menu.open = false; });
  for (const key of ['workspace', 'skill']) {
    get(key).addEventListener('click', () => void update(key));
    get(key + '-clear').addEventListener('click', () => void update(key, 'clear'));
  }
  get('tool-allow').addEventListener('click', () => answerApproval(true));
  get('tool-add').addEventListener('click', () => answerApproval(true, true));
  get('tool-deny').addEventListener('click', () => answerApproval(false));
  api['on:test-approval'](showApproval);
  api['on:test-tool'](tool => { timeline.tool(tool); appendTrace(tool); });
  lock(false);
  return {
    current: () => snapshot?.current?.id,
    setDefaults(settings, ready, effortReady) {
      defaults = settings;
      textReady = ready;
      effortAvailable = effortReady;
    },
    begin(regenerating, input, files) {
      const original = regenerating && snapshot.current.turns.find(turn => turn.id === regenerating);
      timeline.begin(input.model, original ? original.prompt : input.prompt, original ? original.files : files);
      renderHistory(snapshot.current.turns, regenerating);
      get('empty').hidden = true;
      get('live-user').hidden = Boolean(regenerating);
      live.hidden = false;
    },
    restore(message) { timeline.fail(message); render(snapshot); },
    resetDrafts() { drafts.clear(); prompt.value = ''; },
    scrollToLive() {
      live.scrollIntoView({ block: 'nearest', container: 'nearest' });
    },
    render, lock, appendTrace, nearEnd, scrollToEnd,
    init: () => api['test:sessions']().then(render).catch(onError)
  };
}
