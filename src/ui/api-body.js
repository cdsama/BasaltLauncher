function createApiBodyEditor({ endpoint, el, button, jsonField, onChange }) {
  const json = jsonField('请求体 · JSON', endpoint.body, 7);
  const form = el('section', 'api-body-form');
  const notice = el('p', 'error');
  notice.hidden = true;
  notice.setAttribute('role', 'alert');
  const fields = new Map();
  const errors = new Map();
  let body;
  let jsonError = '';
  const stringify = value => JSON.stringify(value, null, 2);
  const defined = (value, key) => Object.hasOwn(value, key) ? value[key] : undefined;

  function validate() {
    const message = jsonError || errors.values().next().value;
    notice.textContent = message || '';
    notice.hidden = !message;
    form.inert = Boolean(jsonError);
    json.input.setAttribute('aria-invalid', String(Boolean(jsonError)));
    onChange();
  }

  function syncFields() {
    errors.clear();
    for (const [key, control] of fields) control.write(defined(body, key));
    validate();
  }

  function fieldChange(key, read) {
    try {
      const value = read();
      if (value === undefined) delete body[key];
      else body[key] = value;
      errors.delete(key);
      json.input.value = stringify(body);
    } catch (error) {
      errors.set(key, key + ' · ' + error.message);
    }
    validate();
  }

  function pick(value) {
    const select = el('select');
    for (const [optionValue, text] of value) {
      const option = el('option', '', text);
      option.value = optionValue;
      select.append(option);
    }
    return select;
  }

  function fieldsFromDocs() {
    const items = [];
    const keys = new Set();
    for (const [names, types, description] of endpoint.parameters || []) {
      const variants = types.split(' / ');
      names.split(' / ').forEach((key, index) => {
        if (keys.has(key)) return;
        keys.add(key);
        items.push({ key, type: variants[index] || variants[0], description });
      });
    }
    for (const [key, value] of Object.entries(endpoint.body)) {
      if (keys.has(key)) continue;
      const type = Array.isArray(value) ? '数组' : value === null ? 'JSON' :
        { string: '字符串', number: '数值', boolean: '布尔', object: '对象' }[typeof value];
      items.push({ key, type, description: '' });
    }
    return items;
  }

  function structuredValue(raw, type) {
    let value;
    try { value = JSON.parse(raw); } catch { throw new Error('请填写有效的 JSON。'); }
    if (type.includes('数组') && !Array.isArray(value)) throw new Error('请填写 JSON 数组。');
    if (type.includes('对象') && (!value || typeof value !== 'object' || Array.isArray(value))) {
      throw new Error('请填写 JSON 对象。');
    }
    return value;
  }

  function valueControl(key, type) {
    const change = read => fieldChange(key, read);
    if (key==='reasoning' && endpoint.path==='/v1/responses') {
      const element=el('div');
      const mode=pick([['','summary · 未设置'],...['none','auto','concise','detailed'].map(k=>[k,'summary · '+k])]);
      const raw=el('textarea');
      raw.rows=2;
      const parse=()=>raw.value.trim()?structuredValue(raw.value,'对象'):{};
      mode.onchange=()=>change(()=>{
        const obj=parse();
        if (mode.value) obj.summary=mode.value;
        else delete obj.summary;
        raw.value=Object.keys(obj).length?stringify(obj):'';
        return raw.value?obj:undefined;
      });
      raw.oninput=()=>change(()=>{
        const obj=parse();
        mode.value=obj.summary || '';
        return raw.value.trim()?obj:undefined;
      });
      element.append(mode,raw);
      return {element,write:value=>{mode.value=value?.summary || '';raw.value=value===undefined?'':stringify(value);}};
    }
    if (type.includes('布尔')) {
      const select = pick([['', '未设置'], ['true', 'true'], ['false', 'false']]);
      select.addEventListener('change', () => change(() => select.value === '' ? undefined : select.value === 'true'));
      return { element: select, write: value => { select.value = typeof value === 'boolean' ? String(value) : ''; } };
    }

    const integer = type.includes('整数') || /^\d+[–-]\d+$/.test(type);
    const numeric = integer || type.includes('数值') || type.includes('非负数');
    const structured = /数组|对象|JSON/.test(type);
    const textOrJson = structured && type.includes('字符串或');
    const element = el(structured || ['content', 'input', 'prompt', 'instructions', 'system', 'grammar'].includes(key) ? 'textarea' : 'input');
    if (element.tagName === 'TEXTAREA') element.rows = 2;
    if (numeric) element.inputMode = type.includes('null') ? 'text' : integer ? 'numeric' : 'decimal';
    element.spellcheck = false;
    element.placeholder = type.includes('null') ? '留空则省略，也可填 null' : '未设置';
    element.addEventListener('input', () => change(() => {
      const raw = element.value.trim();
      if (!raw) return undefined;
      if (numeric) {
        if (raw === 'null' && type.includes('null')) return null;
        const number = Number(raw);
        if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) || !Number.isFinite(number) ||
            (integer && !Number.isSafeInteger(number))) throw new Error(integer ? '请填写整数。' : '请填写数值。');
        return number;
      }
      if (structured && (!textOrJson || /^[\[{]/.test(raw))) return structuredValue(raw, type);
      return element.value;
    }));
    return { element, write: value => { element.value = value === undefined ? '' : typeof value === 'string' ? value : stringify(value); } };
  }

  function messageControl() {
    const list = el('div', 'api-messages');
    let messages = [];
    const commit = () => fieldChange('messages', () => messages);

    function render() {
      const cards = messages.map((message, index) => {
        const row = el('div', 'api-message');
        const attributes = message && typeof message === 'object' && !Array.isArray(message) ? message : {};
        const roles = ['system', 'developer', 'user', 'assistant', 'tool', 'function'];
        const roleValue = String(attributes.role ?? '');
        if (roleValue && !roles.includes(roleValue)) roles.push(roleValue);
        const role = pick([['', '选择角色'], ...roles.map(value => [value, value])]);
        role.value = roleValue;
        role.setAttribute('aria-label', '消息 ' + (index + 1) + ' 角色');
        const content = el('textarea');
        content.rows = 2;
        content.spellcheck = false;
        content.setAttribute('aria-label', '消息 ' + (index + 1) + ' 内容');
        const complex = Object.hasOwn(attributes, 'content') && typeof attributes.content !== 'string';
        content.value = complex ? stringify(attributes.content) : attributes.content || '';
        const remove = button('移除', 'ghost');
        const top = el('div', 'actions');
        top.append(role, remove);
        row.append(top, content);
        const write = () => fieldChange('messages', () => {
          messages[index] = { ...attributes, role: role.value, content: complex ? structuredValue(content.value, 'JSON') : content.value };
          return messages;
        });
        role.addEventListener('change', write);
        content.addEventListener('input', write);
        remove.addEventListener('click', () => {
          if (errors.has('messages')) return;
          messages.splice(index, 1);
          render();
          commit();
        });
        return row;
      });
      const add = button('添加消息', 'secondary', 'plus');
      add.addEventListener('click', () => {
        if (errors.has('messages')) return;
        messages.push({ role: 'user', content: '' });
        render();
        commit();
        list.querySelector('.api-message:last-of-type textarea')?.focus();
      });
      list.replaceChildren(...cards, add);
    }
    return { element: list, write: value => { messages = Array.isArray(value) ? structuredClone(value) : []; render(); } };
  }

  const definitions = fieldsFromDocs();
  if (definitions.length) form.append(el('h3', '', '请求体参数'));
  const optional = el('details', 'api-optional-fields');
  optional.append(el('summary', '', '可选参数'));
  for (const { key, type, description } of definitions) {
    const control = key === 'messages' ? messageControl() : valueControl(key, type);
    const row = el(key === 'messages' ? 'div' : 'label', 'api-body-field');
    const name = el('div', 'api-field-caption');
    name.append(el('code', '', key), el('small', '', type));
    if (key !== 'messages') control.element.setAttribute('aria-label', key);
    row.append(name);
    if (description) row.append(el('small', '', description));
    row.append(control.element);
    (Object.hasOwn(endpoint.body, key) || type.includes('必填') ? form : optional).append(row);
    fields.set(key, control);
  }
  if (optional.childElementCount > 1) form.append(optional);

  json.input.addEventListener('input', () => {
    try {
      const value = json.input.value.trim() ? JSON.parse(json.input.value) : {};
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
      body = value;
      jsonError = '';
      syncFields();
    } catch {
      jsonError = '请求体须为有效的 JSON 对象。';
      validate();
    }
  });

  function reset() {
    body = structuredClone(endpoint.body);
    jsonError = '';
    json.input.value = stringify(body);
    syncFields();
  }
  reset();
  const editor = el('div', 'api-body-editor');
  if (definitions.length) editor.append(form);
  editor.append(json.field, notice);
  return { field: editor, input: json.input, reset, valid: () => !jsonError && !errors.size };
}
