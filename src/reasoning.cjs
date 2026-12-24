const labels = {
  none: 'None', on: 'On', minimal: 'Minimal', low: 'Low', medium: 'Medium',
  high: 'High', xhigh: 'XHigh', max: 'Max', custom: 'Custom (1–100)'
};
const standard = ['none', 'low', 'medium', 'high', 'max'];

// Basalt's v0.7.0 model guides document the accepted request values and their aliases.
const families = [
  [/qwen4(?:35ba3b|exp|encoder)/, 'Qwen4-35B-A3B', standard,
    'Medium 与 High 等效。', { none: 'Off', max: 'Max (XHigh)' }],
  [/qwen38(?:flashnext|fn)/, 'Qwen3.8-Flash-Next', standard, 'High 与 Max 等效。'],
  [/qwen3827b/, 'Qwen3.8-27B', standard, 'High 与 Max 等效。'],
  [/qwen3635ba3b/, 'Qwen3.6-35B-A3B', standard, 'High 与 Max 等效。'],
  [/deepseekv?41flash/, 'DeepSeek-V4.1-Flash', [...standard, 'custom'],
    'Low = 50，Medium 和 High = 75，Max = 100。'],
  [/hy4flash/, 'Hy4-flash', standard, 'Low、Medium 和 High 等效。'],
  [/inkling2mini/, 'Inkling 2 Mini', ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'custom'],
    'XHigh 与 Max 等效。None 仍可能产生少量思考。'],
  [/ernie55flash/, 'ERNIE-5.5-Flash', standard, 'High 与 Max 等效。'],
  [/gemma4(?:basalt|26b|31b|12b)|^gemma4$/, 'Gemma 4', ['none', 'on'], '',
    { none: 'Off' }]
];

function capabilities(values, { family = '', note = '', overrides = {} } = {}) {
  return {
    family,
    levels: values.map(value => ({ value, label: overrides[value] || labels[value] })),
    note
  };
}

function documentedReasoning(...identifiers) {
  for (const identifier of identifiers) {
    if (typeof identifier !== 'string') continue;
    const normalized = identifier.toLowerCase().replace(/[^a-z0-9]/g, '');
    const match = families.find(([pattern]) => pattern.test(normalized));
    if (match) {
      const [, family, values, note, overrides] = match;
      return capabilities(values, { family, note, overrides });
    }
  }
  return null;
}

function effortFields(effort, custom, profile) {
  if (!effort) return {};
  if (!profile?.levels.some(level => level.value === effort)) {
    throw new Error('当前模型未确认支持此思考强度。');
  }
  if (effort === 'custom') {
    const number = Number(custom);
    if (!Number.isInteger(number) || number < 1 || number > 100) throw new Error('Custom effort 必须是 1 到 100 的整数。');
    return { reasoning_effort: number };
  }
  return effort === 'on' ? { enable_thinking: true } : { reasoning_effort: effort };
}

async function inspectReasoning(runtime, model, request = fetch) {
  const signal = AbortSignal.any([runtime.controller.signal, AbortSignal.timeout(6000)]);
  const props = await request(runtime.url + '/props?model=' + encodeURIComponent(runtime.alias), {
    headers: runtime.apiHeaders, signal, redirect: 'error'
  }).then(response => response.ok ? response.json() : null).catch(() => null);
  const qwenEncoder = typeof props?.chat_template === 'string' && props.chat_template.startsWith('qwen4 encoder');
  const known = documentedReasoning(qwenEncoder ? 'qwen4 encoder' : null, model.name, model.source);
  if (known) return known;

  const message = { model: runtime.alias, messages: [{ role: 'user', content: 'Hello' }] };
  async function render(fields) {
    try {
      const response = await request(runtime.url + '/apply-template', {
        method: 'POST', headers: { ...runtime.apiHeaders, 'Content-Type': 'application/json' }, redirect: 'error', signal,
        body: JSON.stringify({ ...message, ...fields })
      });
      const rendered = response.ok ? await response.json() : null;
      return typeof rendered?.prompt === 'string' && rendered.prompt ? rendered.prompt : null;
    } catch { return null; }
  }

  const baseline = await render({});
  if (!baseline) return capabilities([]);
  const candidates = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'on'];
  const results = await Promise.all(candidates.map(value => render(
    value === 'on' ? { enable_thinking: true } : { reasoning_effort: value }
  )));
  // Unknown templates may ignore a value. Only advertise modes that demonstrably change the render.
  const seen = new Set([baseline]);
  const verified = candidates.filter((_, index) => {
    const prompt = results[index];
    if (!prompt || seen.has(prompt)) return false;
    seen.add(prompt);
    return true;
  });
  return capabilities(verified);
}

function reportedReasoning(info,family) {
  if (!Array.isArray(info?.supported_efforts)) return null;
  const values = [...new Set(info.supported_efforts.filter(v=>typeof v==='string' && /^[a-z][a-z0-9_-]{0,31}$/.test(v)))];
  const levels = values.map(value=>({value,label:labels[value] || value}));
  return {family,levels,reported:true,defaultLabel:levels.find(l=>l.value===info.default_effort)?.label || ''};
}

module.exports = { reportedReasoning, documentedReasoning, effortFields, inspectReasoning };
