function createApiEditor({ api, el, button, pill, copy, cleanError }) {
  const byId = id => document.getElementById(id);
  const catalog = byId('api-catalog');
  const search = byId('api-search');
  const categories = byId('api-categories');
  const cards = new Map();
  let available = false;
  let sections = [];
  let category = '';

  function formatted(source) {
    if (typeof source === 'string') return source;
    return JSON.stringify(source, null, 2);
  }

  function jsonField(label, value, rows) {
    const field = el('label', 'api-field', label);
    const input = el('textarea');
    input.value = formatted(value);
    input.rows = rows;
    input.spellcheck = false;
    field.append(input);
    return { field, input };
  }

  function parameterTable(title, parameters) {
    const list = el('dl', 'api-parameters');
    for (const [name, type, description] of parameters) {
      const item = el('div');
      const term = el('dt');
      term.append(el('code', '', name));
      item.append(term, el('dd', '', type + ' · ' + description));
      list.append(item);
    }
    const section = el('section');
    section.append(el('h3', '', title), list);
    return section;
  }

  function responseStatus(card, result) {
    const code = 'HTTP ' + result.status + (result.statusText ? ' ' + result.statusText : '');
    card.status.textContent = code + ' · ' + result.duration + ' ms' + (result.truncated ? ' · 已截断' : '');
    card.status.classList.toggle('error', result.status >= 400 || result.status === 0);
    card.headers.textContent = formatted(result.headers);
    card.headerDetails.hidden = !Object.keys(result.headers).length;
  }

  function enable(card) {
    card.run.disabled = !available || card.running || (card.body && !card.body.valid());
    card.reset.disabled = card.running;
    card.cancel.hidden = !card.running;
    card.copy.disabled = !card.output.textContent;
  }

  function build(endpoint) {
    const card = cards.get(endpoint.id);
    if (card.run) return;
    const controls = el('div', 'api-details');
    const request = el('div', 'api-request');
    const pathParams = {};
    for (const [name, value] of Object.entries(endpoint.pathParams || {})) {
      const label = el('label', '', '路径参数 ' + name);
      const input = el('input');
      input.value = value;
      input.spellcheck = false;
      pathParams[name] = input;
      label.append(input);
      request.append(label);
    }
    if (endpoint.query?.length) request.append(parameterTable('查询参数', endpoint.query));
    const body = endpoint.body ? createApiBodyEditor({ endpoint, el, button, jsonField,
      onChange: () => { if (card.output) enable(card); } }) : null;
    card.body = body;
    const query = jsonField('查询参数 · JSON', {}, 2);
    const headers = jsonField('请求头 · JSON', endpoint.headers || {}, 3);
    if (body) request.append(body.field);
    if (endpoint.query?.length) request.append(query.field);
    const advanced = el('details', 'api-advanced');
    advanced.append(el('summary', '', '请求头' + (endpoint.query?.length ? '' : '和查询参数')));
    if (!endpoint.query?.length) advanced.append(query.field);
    advanced.append(headers.field);
    advanced.open = Boolean(endpoint.headers);
    request.append(advanced);
    if (endpoint.continuous) request.append(el('p', '', '最多预览 30 秒，可随时停止。'));
    const actions = el('div', 'actions');
    card.run = button('发送请求', 'primary', 'play');
    card.reset = button('恢复默认值', 'secondary', 'arrow-counter-clockwise');
    card.cancel = button('停止请求', 'secondary', 'stop');
    actions.append(card.run, card.reset, card.cancel);
    request.append(actions);
    const result = el('div', 'api-result');
    const example = el('details', 'api-response-example');
    example.open = true;
    example.append(el('summary', '', '返回值参考'), el('pre', '', formatted(endpoint.example)));
    const resultHeader = el('div', 'api-result-header');
    card.status = el('strong', '', '等待请求');
    card.status.setAttribute('role', 'status');
    card.copy = button('复制结果', 'ghost', 'copy');
    resultHeader.append(card.status, card.copy);
    card.output = el('pre', 'api-output');
    card.output.tabIndex = 0;
    card.output.setAttribute('aria-label', '响应正文');
    card.headerDetails = el('details', 'api-response-headers');
    card.headerDetails.hidden = true;
    card.headers = el('pre');
    card.headerDetails.append(el('summary', '', '响应头'), card.headers);
    if (endpoint.schema) {
      const schema = el('details','api-response-example');
      schema.append(el('summary','','OpenAPI Schema'),el('pre','',formatted(endpoint.schema)));
      result.append(schema);
    }
    const reasoning=el('details','api-response-example');
    reasoning.hidden=true;
    result.append(example, resultHeader,reasoning,card.output,card.headerDetails);
    controls.append(request, result);
    card.box.append(controls);
    card.copy.addEventListener('click', () => void copy(card.output.textContent));
    card.cancel.addEventListener('click', () => void api['api:cancel'](endpoint.id));
    card.reset.addEventListener('click', () => {
      for (const [key, input] of Object.entries(pathParams)) input.value = endpoint.pathParams[key];
      query.input.value = formatted({});
      headers.input.value = formatted(endpoint.headers || {});
      body?.reset();
    });
    card.run.addEventListener('click', async () => {
      reasoning.hidden=true;
      if ((endpoint.changesState || ['/api/totals-reset', '/api/monitor/clear'].includes(endpoint.path)) &&
          !window.confirm('执行「' + endpoint.title + '」？')) return;
      card.running = true;
      card.status.classList.remove('error');
      card.status.textContent = '正在请求…';
      card.output.textContent = '';
      card.headerDetails.hidden = true;
      enable(card);
      try {
        const response = await api['api:request'](endpoint.id, {
          pathParams: Object.fromEntries(Object.entries(pathParams).map(([key, input]) => [key, input.value])),
          query: query.input.value, headers: headers.input.value, body: body?.input.value
        });
        if (response.cancelled || response.timedOut) {
          const note = response.cancelled ? '请求已停止' : endpoint.continuous ? '流预览已结束' : '请求超时';
          card.status.textContent = card.status.textContent.startsWith('HTTP ') ? card.status.textContent + ' · ' + note : note;
        } else {
          responseStatus(card, response);
          if (endpoint.path==='/v1/responses') {
            const parts=[];
            if (response.streaming) {
              for (const line of card.output.textContent.split(/\r?\n/)) {
                if (!line.startsWith('data:')) continue;
                try {
                  const event=JSON.parse(line.slice(5));
                  if (/^response\.reasoning_(summary_)?text\.delta$/.test(event.type)) parts.push(event.delta);
                } catch { /* keep incomplete frames in the raw response */ }
              }
            } else {
              try {
                for (const item of JSON.parse(response.text).output || []) if (item.type==='reasoning')
                  for (const entry of [...(item.summary || []),...(item.content || [])]) if (entry.text) parts.push(entry.text);
              } catch { /* raw response below */ }
            }
            if (parts.length) {
              reasoning.replaceChildren(el('summary','','思考内容 / 摘要'),el('pre','',parts.join('')));
              reasoning.hidden=false;
            }
          }
          if (!response.streaming && response.text) {
            const contentType = response.headers['content-type'] || '';
            try { card.output.textContent = contentType.includes('json') ? formatted(JSON.parse(response.text)) : response.text; }
            catch { card.output.textContent = response.text; }
          }
        }
      } catch (error) {
        card.status.textContent = cleanError(error);
        card.status.classList.add('error');
      } finally {
        card.running = false;
        enable(card);
      }
    });
    enable(card);
  }

  function mount(endpoint, group) {
    const box = el('details', 'api-endpoint panel');
    box.dataset.apiRoute = endpoint.id;
    const summary = el('summary', 'api-endpoint-heading');
    summary.append(pill(endpoint.method, endpoint.method === 'GET' ? 'green' : endpoint.method === 'POST' ? 'amber' : ''),
      el('code', '', endpoint.path), el('span', '', endpoint.title));
    if (endpoint.changesState) summary.append(pill('更改服务状态'));
    box.append(summary);
    cards.set(endpoint.id, { box, match: (group + ' ' + endpoint.id + ' ' + endpoint.title).toLowerCase() });
    box.addEventListener('toggle', () => { if (box.open) build(endpoint); });
    return box;
  }

  function filter(selectMatch = false) {
    const query = search.value.trim().toLowerCase();
    for (const group of sections) {
      const { endpoints, count } = group;
      group.matches = 0;
      for (const { id } of endpoints) {
        const { box, match } = cards.get(id);
        box.hidden = !match.includes(query);
        if (!box.hidden) group.matches++;
      }
      count.textContent = group.matches;
    }
    if (query && selectMatch && !sections.find(group => group.title === category)?.matches) {
      category = sections.find(group => group.matches)?.title ?? category;
    }
    for (const { title, section, select } of sections) {
      const active = title === category;
      section.hidden = !active;
      select.classList.toggle('active', active);
      if (active) select.setAttribute('aria-current', 'page');
      else select.removeAttribute('aria-current');
    }
    byId('api-empty').hidden = Boolean(sections.find(group => group.title === category)?.matches);
  }

  search.addEventListener('input', () => filter(true));
  api['on:api-event'](({ id, info, chunk }) => {
    const card = cards.get(id);
    if (!card?.running) return;
    if (info) responseStatus(card, info);
    if (chunk) {
      const output = card.output;
      const follow = output.scrollHeight - output.scrollTop - output.clientHeight < 30;
      if (output.lastChild) output.lastChild.appendData(chunk);
      else output.textContent = chunk;
      if (follow) output.scrollTop = output.scrollHeight;
      enable(card);
    }
  });
  let generation;
  function reload(key) {
    generation = key;
    void api['api:catalog']().then(groups => {
    if (generation !== key) return;
    cards.clear();
    categories.replaceChildren();
    byId('api-origin').textContent = groups.some(g=>g.endpoints.some(e=>e.schema)) ? 'OpenAPI 3.1 + 内置接口' : '内置接口';
    sections = groups.map(({ title, endpoints }) => {
      const select = button(title, 'ghost');
      select.dataset.apiCategory = title;
      const count = el('small', 'api-category-count');
      select.append(count);
      select.addEventListener('click', () => {
        category = title;
        filter();
        byId('main').scrollTop = 0;
      });
      categories.append(select);
      const section = el('section', 'api-group');
      section.append(el('h2', '', title), ...endpoints.map(endpoint => mount(endpoint, title)));
      return { title, section, endpoints, select, count };
    });
    catalog.replaceChildren(...sections.map(({ section }) => section));
    category = sections[0]?.title ?? '';
    filter();
  }).catch(error => { catalog.replaceChildren(el('p', 'panel inset error', cleanError(error))); });

  }
  for (const button of document.querySelectorAll('[data-api-doc]')) button.onclick = () => api['api:docs'](button.dataset.apiDoc);
  return {
    update(service, ready) {
      if (ready && generation !== (service.instance || service.url)) reload(service.instance || service.url);
      byId('api-doc-buttons').hidden = !service.modern;
      available = ready;
      byId('api-target').textContent = ready ? service.url + ' · ' + service.tag
        : '可浏览接口。启动 Basalt 后即可发送请求。';
      for (const card of cards.values()) if (card.run) enable(card);
    }
  };
}
