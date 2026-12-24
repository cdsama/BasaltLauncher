const { basename, join } = require('node:path');
const { open } = require('node:fs/promises');

const { checkpoints, recipes, ggufType } = require('./recipes.cjs');

function safeInput(path) {
  return typeof path === 'string' && path.split('/').every(part =>
    /^[\w.-]+$/.test(part) && !part.endsWith('.') && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))
    && /\.(gguf|safetensors|json|jinja|model|txt|exl3|md)$/i.test(path);
}

function inputName(path) {
  return /^tensors\/[\w.-]+\.safetensors$/i.test(path) ? path : basename(path);
}

function complete(files) {
  const groups = new Map();
  for (const { path } of files) {
    const split = /^(.*)-(\d+)-of-(\d+)(\.\w+)$/.exec(path);
    if (!split) continue;
    const [, prefix, n, total, ext] = split;
    if (+n < 1 || +n > +total || n.length !== total.length) return false;
    const key = prefix + total + ext;
    groups.set(key, (groups.get(key) || 0) + 1);
    if (groups.get(key) > +total) return false;
  }
  return files.every(({ path }) => {
    const m = /^(.*)-\d+-of-(\d+)(\.\w+)$/.exec(path);
    return !m || groups.get(m[1] + m[2] + m[3]) === +m[2];
  });
}

function plans(files) {
  const result = [];
  const repo = files[0]?.repo || '';
  function add(doc, name, inputs, format) {
    if (!inputs.length || !complete(inputs) || inputs.some(f => !safeInput(f.path) || !Number.isSafeInteger(f.size) || f.size <= 0)) return;
    if (new Set(inputs.map(f => inputName(f.path).toLowerCase())).size !== inputs.length) return;
    result.push({ repo, revision: inputs[0].revision, path: name, inputs, doc, format,
      size: inputs.reduce((sum, f) => sum + f.size, 0) });
  }
  const checkpoint = checkpoints.get(repo.toLowerCase());
  if (checkpoint) {
    const inputs = files.filter(f => safeInput(f.path) && ((!f.path.includes('/') && !/\.(gguf|md)$/i.test(f.path)) ||
      f.path === 'README.md' || /^tensors\/[\w.-]+\.safetensors$/i.test(f.path)));
    const has = pattern => inputs.some(f => pattern.test(f.path));
    if (checkpoint==='mistral5') {
      const source = inputs.filter(f=>/^(?:params\.json|tekken\.json|consolidated-[\w.-]+\.safetensors)$/.test(f.path));
      if (source.length>=3 && has(/^params\.json$/) && has(/^tekken\.json$/) && has(/^consolidated-.*\.safetensors$/))
        add(checkpoint,repo.split('/')[1],source,recipes[checkpoint].label);
      return result;
    }
    if (recipes[checkpoint].kind === 'exl3') {
      if (has(/\.(safetensors|exl3)$/i) && has(/^config\.json$/)) add(checkpoint,repo.split('/')[1],inputs,recipes[checkpoint].label);
      return result;
    }
    if (has(/^config\.json$/) && (has(/^(tokenizer\.json|tiktoken\.model)$/) || recipes[checkpoint].needs.includes('sections-from')) && has(/\.safetensors$/)
      && (checkpoint !== 'inkling2' || (has(/^mtp\.safetensors$/) && has(/^hf_quant_config\.json$/) && has(/chat_template/)))
      && (checkpoint !== 'deepseek-native' || ['tokenizer.json','tokenizer_config.json','model.safetensors.index.json','chat_template.jinja'].every(name=>inputs.some(f=>f.path===name)))
      && (checkpoint !== 'ernie55' || has(/^generation_config\.json$/)))
      add(checkpoint, repo.split('/')[1], inputs, recipes[checkpoint].label);
    return result;
  }
  const groups = new Map();
  for (const file of files) {
    if (!/\.gguf$/i.test(file.path)) continue;
    const key = file.path.replace(/(?:-\d{5}-of-\d{5})?\.gguf$/i, '');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(file);
  }
  for (const [key, group] of groups) {
    const name = basename(key);
    const doc = ggufType(name);
    if (!doc) continue;
    const accepts = [...recipes[doc].needs,...recipes[doc].optional];
    const inputs = [...group].sort((a,b) => a.path.localeCompare(b.path));
    if (inputs.length > 1 && inputs.some(f => !/-\d{5}-of-\d{5}\.gguf$/i.test(f.path))) continue;
    if (accepts.includes('mmproj')) {
      const extras = files.filter(f => /^(mmproj|dspark)[\w.-]*\.gguf$/i.test(basename(f.path))
        && (!f.path.includes('/') || f.path.startsWith(key.slice(0, -name.length))));
      for (const type of ['mmproj', 'dspark']) {
        if (!accepts.includes(type)) continue;
        const choice = extras.filter(f => basename(f.path).toLowerCase().startsWith(type))
          .sort((a,b) => Number(/bf16/i.test(b.path)) - Number(/bf16/i.test(a.path)))[0];
        if (choice) inputs.push(choice);
      }
    }
    add(doc, name, inputs, accepts.includes('mmproj') && !inputs.some(f=>/^mmproj/i.test(basename(f.path))) ?
      (recipes[doc].needs.includes('mmproj') ? 'GGUF · 需另选 mmproj' : 'GGUF · 仅文本') : 'GGUF');
  }
  return result;
}

function args(plan, dir, output) {
  const path = file => file.absolute || join(dir, basename(file.path));
  const recipe = recipes[plan.doc];
  if (!recipe) throw new Error('请选择转换方案。');
  const argv = ['--'+recipe.kind, recipe.kind === 'gguf' ? path(plan.inputs[0]) : dir, ...recipe.flags];
  if (recipe.kind==='exl3' && plan.ngramFromBase!=null) {
    const index = argv.indexOf('--ngram-from-base');
    if (!plan.ngramFromBase && index>=0) argv.splice(index,1);
    if (plan.ngramFromBase && index<0) argv.push('--ngram-from-base');
  }
  for (const key of [...recipe.needs,...recipe.optional]) {
    let value = plan.attachments?.[key];
    if (value === undefined && ['dspark','mmproj'].includes(key)) {
      const file = plan.inputs.find(f => basename(f.path).toLowerCase().startsWith(key) && /\.gguf$/i.test(f.path));
      if (file) value = path(file);
    }
    if (value) argv.push('--'+key,value);
    else if (recipe.needs.includes(key)) throw new Error('需要提供 --'+key);
  }
  return [...argv, '--out', output];
}

async function validatePack(path) {
  const file = await open(path, 'r');
  try {
    const header = Buffer.alloc(16);
    await file.read(header);
    if (header.toString('ascii', 0, 8) !== 'BASALTMF' || ![2,3].includes(header.readUInt32LE(8)) ||
        (await file.stat()).size <= 65536) throw new Error('输出不是有效的 Basalt v2/v3 模型。');
  } finally { await file.close(); }
}

module.exports = { inputName, plans, args, safeInput, validatePack };
