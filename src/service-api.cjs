const http = require('node:http');
const { Readable } = require('node:stream');

const model = ['model', '字符串 · 多模型时指定', '模型别名或文件名'];
const toolFields = ['tools / tool_choice', '数组 / 字符串或对象', '声明工具并控制模型是否调用'];
const chat = ['messages', '对象数组 · 必填', '对话角色和内容，支持多模态消息'];
const stream = ['stream', '布尔 · 可选', '启用后按 SSE 返回增量'];
const sample = [
  ['temperature / top_p / top_k / min_p', '数值 · 可选', '覆盖采样设置'],
  ['seed / stop / logit_bias', '整数 / 字符串或数组 / 对象', '随机种子、停止文本和词元偏置'],
  ['repetition_penalty / presence_penalty / frequency_penalty / penalty_last_n', '数值 · 可选', '重复和频率惩罚'],
  ['grammar / grammar_schema', '字符串 / 对象', '用 GBNF 或 JSON Schema 约束输出，需要引擎开关']
];
const thinking = ['reasoning_effort / enable_thinking / reasoning_budget_tokens', '字符串 / 布尔 / 整数', '思考档位、开关和预算，取决于模型'];
const messages = [{ role: 'user', content: '请用一句话介绍 Basalt。' }];
const prompt = '用一句话介绍 Basalt：';
const alias = '<当前模型>';
const logQuery = [['after', '非负整数', '日志游标'], ['limit', '1–500', '返回的最多日志行数']];
const loadBody = { model: alias };

function post(path, title, body, parameters, example, extra = {}) {
  return { method: 'POST', path, title, body, parameters, example, ...extra };
}
function get(path, title, example, extra = {}) {
  return { method: 'GET', path, title, example, ...extra };
}
function control(path, title, body, parameters, example, aliases) {
  return post(path, title, body, parameters, example, { changesState: true, aliases });
}

const groups = [
  ['OpenAI', [
    get('/v1/models', '列出模型', { object: 'list', data: [{ id: 'my-model', object: 'model', status: 'loaded' }] }, { aliases: ['/models'] }),
    get('/v1/models/{id}', '查询单个模型', { id: 'my-model', object: 'model', status: 'loaded' }, { pathParams: { id: alias }, aliases: ['/models/{id}'] }),
    post('/v1/chat/completions', '对话生成', { model: alias, messages, max_tokens: 256, stream: false }, [
      model, chat, stream, ['max_tokens / max_completion_tokens', '整数', '最多生成的词元数，0 或 -1 使用剩余上下文'],
      thinking, toolFields, ['response_format / logprobs / top_logprobs / return_progress', '对象 / 布尔 / 0–20 / 布尔', '结构化输出、词元概率及流式提示词进度'], ...sample
    ], { id: 'chatcmpl-…', choices: [{ message: { role: 'assistant', content: '你好' }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 2 } }),
    post('/v1/responses', 'Responses 生成', { model: alias, input: prompt, max_output_tokens: 256, stream: false }, [
      model, ['input', '字符串或数组 · 必填', '文本或输入项'], ['instructions', '字符串', '系统指令'],
      ['max_output_tokens / text / include', '整数 / 对象 / 数组', '生成上限、结构化输出及返回字段'],
      ['reasoning','对象','0.10+ 的 summary 可选 auto、concise、detailed（返回摘要通道），none 或不填则使用 reasoning_text。示例 {"summary":"auto"}'],
      stream, toolFields, ...sample
    ], { id: 'resp_…', status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '你好' }] }], usage: { input_tokens: 12, output_tokens: 2 } }),
    post('/v1/completions', '纯文本续写', { model: alias, prompt, max_tokens: 64, stream: false }, [
      model, ['prompt', '字符串或 Token ID 数组', '待续写的原始提示词'], ['max_tokens', '整数', '生成上限'],
      stream, ['echo / logprobs', '布尔 / 整数', '回显提示词和返回概率'], ...sample
    ], { id: 'cmpl-…', choices: [{ text: 'Basalt 是本地推理引擎。', finish_reason: 'stop' }], usage: { total_tokens: 20 } }),
    control('/v1/answer_now', '结束指定请求的思考阶段', { request_id: '' }, [
      ['request_id / session_id', '至少指定一个目标', '用响应的 X-Request-Id、客户端请求 ID 或会话 ID 指定正在思考的请求']
    ], { object: 'answer_now', request_id: 'chatcmpl-…', state: 'thinking' })
  ]],
  ['Anthropic', [
    post('/v1/messages', '生成消息', { model: alias, messages, max_tokens: 256, stream: false }, [
      model, chat, ['system / max_tokens / thinking', '字符串或数组 / 整数 / 对象', '系统指令、生成上限和思考设置'],
      stream, toolFields, ['stop_sequences / output_config', '数组 / 对象', '停止文本及结构化输出'], ...sample
    ], { id: 'msg_…', type: 'message', role: 'assistant', content: [{ type: 'text', text: '你好' }], stop_reason: 'end_turn', usage: { input_tokens: 12, output_tokens: 2 } },
    { aliases: ['/v1/v1/messages'], headers: { 'anthropic-version': '2023-06-01' }, query: [['beta', '布尔', '部分 Anthropic 客户端附加']] }),
    post('/v1/messages/count_tokens', '统计消息词元数', { model: alias, messages }, [model, chat,
      ['system / thinking', '字符串或数组 / 对象', '构建同样的会话提示词'], toolFields], { input_tokens: 12 },
    { aliases: ['/v1/v1/messages/count_tokens'], headers: { 'anthropic-version': '2023-06-01' } })
  ]],
  ['llama.cpp 兼容', [
    get('/props', '读取模型属性与能力', { default_generation_settings: {}, chat_template_caps: {}, basalt: { version: '0.7.0', capabilities: ['answer_now'] } }),
    post('/tokenize', '文本转词元', { model: alias, content: 'Basalt', parse_special: true }, [model,
      ['content', '字符串 · 必填', '要分词的文本'], ['parse_special', '布尔 · 默认 true', '识别特殊词元']], { tokens: [123, 456] }),
    post('/detokenize', '词元转文本', { model: alias, tokens: [123] }, [model,
      ['tokens', '非负整数数组 · 必填', '必须是当前模型词表中的 Token ID']], { content: '示例' }),
    post('/apply-template', '渲染对话模板', { model: alias, messages }, [model, chat, toolFields,
      ['chat_template_kwargs / reasoning_effort', '对象 / 字符串', '覆盖模板与思考选项']], { prompt: '渲染后的提示词' })
  ]],
  ['KoboldCpp 兼容', [
    get('/api/extra/version', '兼容版本', { result: 'KoboldCpp', version: '1.122.1-basalt-raw' }),
    ...['/api/v1/generate', '/api/extra/generate/stream'].map((path, i) => post(path, i ? '流式纯文本生成' : '纯文本生成',
      { model: alias, prompt, max_length: 64 }, [model, ['prompt', '字符串 · 必填', '原始提示词'],
        ['max_length / stop_sequence / trim_stop', '整数 / 字符串数组 / 布尔', '生成上限、停止文本及是否剔除停止文本'],
        ['rep_pen / rep_pen_range / sample_tail_free', '数值', 'KoboldCpp 兼容采样字段'], ...sample],
      i ? 'event: message\ndata: {"token":"你好"}\n\n' : { results: [{ text: '你好' }] })),
    post('/api/extra/tokencount', '统计纯文本词元数', { model: alias, prompt }, [model,
      ['prompt', '字符串 · 必填', '待统计的原始文本']], { results: [{ value: 12 }] })
  ]],
  ['状态、日志与监控', [
    get('/health', '健康检查', { status: 'ok', model: 'my-model', loaded: true, load: { percent: 100 } }, { aliases: ['/api/health'] }),
    get('/v1/status', '路由器与模型状态', { loaded: true, models: [], swap: null, startup: { state: 'ready' } }),
    get('/status', '实时请求与推理状态', { busy: false, loaded: true }),
    get('/metrics', '性能与硬件指标', { engine: {}, hardware: {}, load: null, totals: {} }, { query: [
      ['model', '字符串', '指定模型'], ['format', 'prometheus', '可用 Prometheus 文本格式，也可用 Accept 请求头选择']
    ] }),
    get('/slots', '推理槽位', [{ busy: false, started: 0, prompt_ms: 0 }]),
    get('/api/logs', '读取日志', { lines: [], last: 42 }, { query: logQuery }),
    get('/api/logs/stream', '订阅日志', 'event: logs\ndata: {"lines":[],"next":42,"instance_id":"…","reset":false}\n\n',
      { continuous: true, query: [...logQuery, ['instance', '字符串', '上次返回的 instance_id，用于检测服务重启']] }),
    get('/api/state/stream', '订阅服务状态', 'data: {"metrics":{},"slots":[]}\n\n', { continuous: true }),
    get('/api/monitor', '查询请求监控', { requests: [], in_flight: 0, capacity: 100 }, { query: [
      ['id', '字符串', '留空列出近期请求，填写后查询单个请求']
    ] })
  ]],
  ['模型与服务控制', [
    control('/v1/cache/clear', '清理所有已加载模型的引擎缓存', {}, [], { models: [] }),
    control('/v1/load', '加载指定模型', loadBody, [model], { status: 'loaded' }, ['/models/load']),
    control('/v1/unload', '卸载指定模型', loadBody, [model], { status: 'unloaded' }, ['/models/unload']),
    control('/load', '加载当前模型', {}, [], { status: 'loaded' }),
    control('/unload', '卸载当前模型', {}, [], { status: 'unloaded' }),
    control('/sleep', '暂停模型并释放显存（Linux）', {}, [], { status: 'asleep' }),
    control('/wake', '唤醒模型（Linux）', {}, [], { status: 'awake' }),
    control('/v1/vram', '调整显存预留', { reserve_mib: null }, [
      ['reserve_mib', '非负整数或 null', '以 MiB 为单位，null 恢复启动时的预留值，需要 vram-elastic']
    ], { status: 'pending' }),
    control('/v1/trace', '导出诊断记录', {}, [], { path: 'trace.json' }),
    control('/api/pricing', '修改 Token 计价', { cost_input_per_million: 0, cost_output_per_million: 0 }, [
      ['cost_input_per_million / cost_output_per_million', '非负数或 null', '每百万输入、输出 Token 的美元单价'],
      ['cost_cache_write_per_million / cost_cache_hit_per_million', '非负数或 null', '每百万新写入、复用的输入 Token 单价']
    ], { status: 'ok', changed: ['cost_input_per_million'], totals: {} }),
    control('/api/totals-reset', '重置计量统计', {}, [], { status: 'reset', previous: 'previous.json' }),
    control('/api/monitor/clear', '清空请求监控记录', {}, [], 'JSON 清空结果')
  ]],
  ['协议', [{
    method: 'OPTIONS', path: '/v1/chat/completions', title: '检查跨域预检响应', example: 'HTTP 204，无响应体',
    headers: { Origin: 'http://localhost:3000', 'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type, authorization' }
  }]]
];
const apiCatalog = groups.map(([title, endpoints]) => ({
  title, endpoints: endpoints.flatMap(({ aliases = [], ...endpoint }) => [endpoint.path, ...aliases].map(path => ({
    ...endpoint, path, id: endpoint.method + ' ' + path
  })))
}));
const routes = new Map(apiCatalog.flatMap(group => group.endpoints.map(route => [route.id, route])));

function jsonObject(value, label, limit) {
  const text = String(value ?? '').trim();
  if (Buffer.byteLength(text) > limit) throw new Error(label + '超过大小限制。');
  let parsed;
  try { parsed = text ? JSON.parse(text) : {}; }
  catch { throw new Error(label + '须为有效的 JSON 对象。'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(label + '须为 JSON 对象。');
  return parsed;
}

function apiRequest(origin, route, input, modelId, auth) {
  const path = route.path.replace(/\{(\w+)\}/g, (_token, name) => {
    const raw = String(input.pathParams?.[name] ?? '').trim();
    const value = raw === alias ? modelId : raw;
    if (!value || value === '.' || value === '..' || value.length > 1024) throw new Error('请填写有效的路径参数 ' + name + '。');
    return encodeURIComponent(value);
  });
  const url = new URL(path, origin);
  for (const [key, value] of Object.entries(jsonObject(input.query, '查询参数', 8192))) {
    const parts = Array.isArray(value) ? value : [value];
    if (parts.some(item => item != null && !['string', 'number', 'boolean'].includes(typeof item))) {
      throw new Error('查询参数值须为字符串、数值、布尔或这些类型的数组。');
    }
    for (const part of parts) if (part != null) url.searchParams.append(key, String(part));
  }
  if (route.method !== 'POST' && route.method !== 'GET' && route.method !== 'OPTIONS') throw new Error('无效的请求方法。');
  const headers = new Headers();
  headers.set('Accept', 'application/json, text/event-stream');
  for (const [key, value] of Object.entries(jsonObject(input.headers, '请求头', 8192))) {
    if (typeof value !== 'string' || /^(?:authorization|x-api-key|cookie|host|connection|transfer-encoding|content-length|proxy-.*|sec-.*)$/i.test(key)
        || (route.method !== 'OPTIONS' && key.toLowerCase() === 'origin')) {
      throw new Error('无法设置请求头 ' + key + '。服务密钥由启动器自动附带。');
    }
    headers.set(key, value);
  }
  let body;
  if (route.method === 'POST') {
    const content = jsonObject(input.body, '请求体', 8 * 1024 * 1024);
    if(!content.model && modelId && /^\/(v1\/(chat\/completions|completions|messages|responses)|tokenize|detokenize|apply-template)/.test(route.path)) content.model=modelId;
    if (content.model === alias) {
      if (modelId) content.model = modelId;
      else delete content.model;
    }
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(content);
    headers.set('Content-Length', String(Buffer.byteLength(body)));
  }
  if (route.method !== 'OPTIONS') for (const [key, value] of Object.entries(auth || {})) headers.set(key, value);
  return { url, options: { method: route.method, headers, body } };
}

function serviceHttpRequest(url, { method, headers, body, signal }) {
  return new Promise((resolve, reject) => {
    const outgoing = http.request(url, { method, headers: Object.fromEntries(headers), signal, agent: false }, incoming => {
      resolve({
        status: incoming.statusCode, statusText: incoming.statusMessage,
        headers: new Headers(incoming.headers), body: Readable.toWeb(incoming)
      });
    });
    outgoing.once('error', reject);
    outgoing.end(body);
  });
}

async function readApiResponse(request, signal, notify) {
  const start = performance.now();
  const response = await serviceHttpRequest(request.url, { ...request.options, signal });
  const info = { status: response.status, statusText: response.statusText, headers: Object.fromEntries(response.headers),
    duration: Math.round(performance.now() - start) };
  const streaming = response.headers.get('content-type')?.includes('text/event-stream');
  notify({ info, streaming });
  if (!response.body) return { ...info, text: '', streaming };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let pending = '';
  let size = 0;
  let timer;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (pending) notify({ chunk: pending });
    pending = '';
  };
  const append = value => {
    if (streaming) {
      pending += value;
      timer ??= setTimeout(flush, 80);
    } else text += value;
  };
  const limit = 2 * 1024 * 1024;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = limit - size;
      const part = value.subarray(0, remaining);
      append(decoder.decode(part, { stream: true }));
      size += part.length;
      if (value.length > remaining) {
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }
    }
  } finally {
    append(decoder.decode());
    flush();
  }
  return { ...info, duration: Math.round(performance.now() - start), text, streaming, truncated };
}

function fromOpenApi(doc) {
  if (!doc?.openapi?.startsWith('3.') || !doc.paths) throw new Error('无效 OpenAPI 文档');
  const groups = structuredClone(apiCatalog);
  const lookup = new Map(groups.flatMap(g => g.endpoints.map(e=>[e.id,e])));
  const extra = {title:'OpenAPI · 新接口',endpoints:[]};
  const resolve = schema => {
    const name = /^#\/components\/schemas\/([\w.-]+)$/.exec(schema?.$ref)?.[1];
    return name && Object.hasOwn(doc.components?.schemas || {},name) ? doc.components.schemas[name] : schema || {};
  };
  const types = { string:'字符串', number:'数值', integer:'整数', boolean:'布尔', array:'数组', object:'对象' };
  for (const [path,methods] of Object.entries(doc.paths)) {
    if (!/^\/[a-zA-Z0-9_{}.-]+(?:\/[a-zA-Z0-9_{}.-]+)*$/.test(path) || path.split('/').some(p=>p==='..'||p==='.')) continue;
    for (const method of ['GET','POST']) {
      const op = methods[method.toLowerCase()];
      if (!op) continue;
      const id = method+' '+path;
      const route = lookup.get(id) || {id,method,path,title:op.summary || path,changesState:method==='POST'};
      const schema = resolve(op.requestBody?.content?.['application/json']?.schema);
      route.schema = {request:schema,responses:op.responses};
      route.example ??= op.responses?.['200'] || {};
      if (!lookup.has(id)) extra.endpoints.push(route);
      if (method==='POST') {
        route.body ??= {};
        if (['/sleep','/wake'].includes(path)) route.body = {model:alias};
        const fields = route.parameters ||= [];
        const existing = new Set(fields.flatMap(([names])=>names.split(' / ')));
        for (const [key,field] of Object.entries(schema.properties || {})) {
          if (existing.has(key) || !/^[a-zA-Z][\w-]*$/.test(key) || ['constructor','prototype'].includes(key)) continue;
          const prop=resolve(field);
          fields.push([key,(types[prop.type]||'JSON')+(schema.required?.includes(key)?' · 必填':''),
            [prop.description,prop.enum?.join(' / '),prop.minimum!=null?'≥ '+prop.minimum:'',prop.maximum!=null?'≤ '+prop.maximum:''].filter(Boolean).join(' · ')]);
        }
      }
      for (const param of op.parameters || []) {
        if (param.in==='path' && /^\w+$/.test(param.name)) (route.pathParams ||= {})[param.name] ??= '';
        if (param.in==='query' && !route.query?.some(([key])=>key===param.name))
          (route.query ||= []).push([param.name,types[param.schema?.type] || 'JSON',param.description || '']);
      }
      if (path==='/v1/cache/clear') route.title='清理所有已加载模型的引擎缓存';
    }
  }
  if (extra.endpoints.length) groups.push(extra);
  return groups;
}

module.exports = { fromOpenApi, apiCatalog, routes, apiRequest, readApiResponse };
