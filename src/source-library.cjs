const { join, basename, dirname } = require('node:path');
const { readdir, stat, readFile, link, unlink } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { recipes, fields, checkpoints } = require('./recipes.cjs');
const conversion = require('./conversion.cjs');
const packs = require('./model-parts.cjs');
const { modern } = require('./engine-tools.cjs');
function limit(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error('分片大小应为正整数 GB。');
  return String(value);
}
const engine = require('./engine.cjs');

async function localSource(file) {
  const dir = dirname(file);
  const entry = basename(file);
  const gguf = /\.gguf$/i.test(entry);
  if (!gguf && !['config.json','params.json','tekken.json'].includes(entry) && !/\.safetensors$/i.test(entry)) throw new Error('请选择主 GGUF 文件或 checkpoint 的 config.json。');
  const names = (await readdir(dir, { withFileTypes: true })).filter(f => f.isFile()).map(f => f.name);
  const split = /^(.*)-\d{5}-of-(\d{5})\.gguf$/i.exec(entry);
  let selected;
  let repo = 'local/model';
  if (gguf) {
    if (/^(mmproj|dspark)/i.test(entry)) throw new Error('请选择主模型，不要选择投影或草稿文件。');
    selected = split ? names.filter(n => n.startsWith(split[1] + '-') && /^-\d{5}-of-\d{5}\.gguf$/i.test(n.slice(split[1].length))
      && n.endsWith('-of-' + split[2] + '.gguf')).sort() : [entry];
    if (split && (selected.length !== +split[2] || !selected.every((n,i) => n === split[1] + '-' +
      String(i+1).padStart(5,'0') + '-of-' + split[2] + '.gguf'))) throw new Error('GGUF 分片不完整，请先补齐全部分片。');
    for (const type of ['mmproj','dspark']) {
      const candidates = names.filter(n => n.toLowerCase().startsWith(type) && /\.gguf$/i.test(n));
      if (candidates.length === 1) selected.push(candidates[0]);
    }
  } else {
    const config = names.includes('config.json') ? JSON.parse(await readFile(join(dir,'config.json'),'utf8')) : {};
    const type = config.model_type || config.text_config?.model_type;
    const identified = [...checkpoints.keys()].find(repo=>repo.split('/')[1]===basename(dir).toLowerCase());
    if (names.includes('tekken.json') && names.includes('params.json')) repo='mistralai/NemoChonk-Nano-95B-A7B-Preview';
    else if (type==='muse_glimmer') repo='meta-models/Muse-Glimmer-1.5-30B'+(config.quantization_config || /NVFP4/i.test(dir)?'-NVFP4':'');
    else if (identified) repo = identified;
    else if (/^qwen4/.test(type)) repo = 'Qwen/Qwen4-35B-A3B';
    else if (type === 'qwen3_5' && /27b/i.test(dir)) repo = 'nvidia/Qwen3.8-27B-NVFP4';
    else if (type === 'gemma4_unified') repo = 'google/gemma-4-12B-it';
    else if (type === 'gemma4') repo = config.text_config?.num_experts || /26b/i.test(dir) ?
      'google/gemma-4-26b-a4b-it' : 'google/gemma-4-31B-it';
    if (type === 'ernie5_5_moe') repo = 'baidu/ERNIE-5.5-Flash-Preview';
    if (/inkling/i.test(type)) repo = 'thinkingmachines/Inkling-2-Mini';
    if (type === 'qwen3_5_moe' && /qwen3\.6-35b-a3b/i.test(dir)) repo = 'Qwen/Qwen3.6-35B-A3B';
    selected = names.filter(n => conversion.safeInput(n) && !/\.gguf$/i.test(n));
  }
  if (!gguf) {
    const tensors = await readdir(join(dir,'tensors'),{withFileTypes:true}).catch(err => {
      if (err.code==='ENOENT') return [];
      throw err;
    });
    selected.push(...tensors.filter(f=>f.isFile() && /^[\w.-]+\.safetensors$/i.test(f.name)).map(f=>'tensors/'+f.name));
  }
  const inputs = await Promise.all(selected.map(async path => ({ repo, path, size: (await stat(join(dir,path))).size })));
  const [match] = conversion.plans(inputs);
  return { dir, local: true, ...match, inputs, path: gguf ? (split?.[1] || entry.slice(0,-5)) : basename(dir),
    format: match?.format || (gguf ? 'GGUF' : 'Checkpoint'), size: inputs.reduce((n,f) => n+f.size,0) };
}

function library({ dialog, shell, window, settings, save, publish, engineRoot, transfers, storeModel, log, downloadModel, startTransfer, request }) {
  const active = new Set();
  let status = '';
  const report = text => { status = text; publish(); };
  const sources = () => settings().sources;
  const script = () => {
    const { activeTag } = settings();
    const bundled = activeTag && join(engineRoot(activeTag), 'tools', 'convert', 'convert.py');
    return bundled && require('node:fs').existsSync(bundled) ? bundled : '';
  };
  const cache = require('./converter-cache.cjs');
  let job;
  async function downloadTool() {
    const tag = settings().activeTag;
    if (!tag) throw new Error('请先启用引擎。');
    if (active.size) throw new Error('请等待当前转换任务完成。');
    const controller = new AbortController();
    active.add(tag);
    report('正在校验转换脚本…');
    job = {controller, promise: cache.ensureConverter(engineRoot(tag),tag,request,controller.signal,report)};
    try { await job.promise; }
    finally { job = null; active.delete(tag); report(''); }
  }
  async function inspectTool() {
    const tag = settings().activeTag;
    if (!tag) return ['未启用引擎','amber'];
    const path = script();
    const folder = engineRoot(tag);
    const managed = await engine.isFile(join(folder,cache.manifest));
    if (path && !managed) {
      const root = dirname(dirname(dirname(path)));
      const essentials = ['tools/model_file.py','tools/gguf_reader.py','tools/convert/arch/__init__.py','tools/convert/model_sections.py'];
      for (const rel of essentials) if (!await engine.isFile(join(root,rel))) return ['缺少依赖','red',rel];
      return ['引擎脚本可用','green'];
    }
    if (await cache.validCache(folder,tag)) return ['已下载 · 校验通过','green'];
    if (path || managed) return ['文件损坏或不完整','red'];
    return ['未下载','amber'];
  }
  async function shutdown() {
    job?.controller.abort();
    await job?.promise;
  }
  async function additionalInputs(source, choices = {}) {
    const recipe = recipes[source.doc];
    const result = {};
    for (const key of [...recipe.needs,...recipe.optional]) {
      const auto = ['mmproj','dspark'].includes(key) && source.inputs.some(f=>basename(f.path).toLowerCase().startsWith(key));
      const required = recipe.needs.includes(key);
      if (!required && choices[key] === 'skip') { result[key] = null; continue; }
      const directory = key==='dspark' && choices[key]==='directory';
      if (!directory && choices[key] !== 'pick') {
        if (source.attachments?.[key] && await stat(source.attachments[key]).catch(()=>null)) {
          result[key] = source.attachments[key];
          continue;
        }
        if (auto || !required) continue;
      }
      const [label,ext] = directory ? ['DSpark 权重目录',null] : fields[key];
      const selection = await dialog.showOpenDialog(window(), {
        title: source.path + ' · 选择' + label + ' (--' + key + ')',
        properties: [ext ? 'openFile' : 'openDirectory'],
        ...(ext ? { filters: [{name:label,extensions:[ext]}] } : {})
      });
      if (selection.canceled) throw new Error('已取消选择，原模型已保留。');
      result[key] = selection.filePaths[0];
    }
    return result;
  }

  async function convert(id, source, signal, progress) {
    const { activeTag, modelDir, pythonPath } = settings();
    if (!activeTag) throw new Error('请先选择 Basalt 引擎。');
    const root = engineRoot(activeTag);
    let tool = script();
    if (active.size) throw new Error('请等待当前转换完成后再转换。');
    active.add(activeTag);
    const output = join(modelDir, id + '-' + source.path.replace(/[<>:"/\\|?*]/g,'_').slice(-110) + '.basalt');
    if (!require('./recipes.cjs').supported(source.doc,activeTag) || (modern(activeTag) ? source.doc==='deepseek-nv' : source.doc==='deepseek-native' || source.doc==='deepseek41' && source.path.includes('1214'))) {
      active.delete(activeTag);
      throw new Error('转换方案与当前引擎版本不兼容。');
    }
    const temp = output + '.' + randomUUID() + '.basalt';
    try {
      progress('converting', source.size, source.size);
      await require('node:fs/promises').mkdir(modelDir, { recursive: true });
      await packs.space(modelDir,source.size);
      for (const f of source.inputs) {
        const input = f.absolute || join(source.dir, conversion.inputName(f.path));
        if ((await stat(input)).size !== f.size) throw new Error('文件已改变，请重新导入：' + input);
      }
      if (await engine.isFile(output)) throw new Error('输出文件已存在，请导入已有模型或先移走：' + output);
      if (!source.attachments) {
        source.attachments = await additionalInputs(source);
        await save();
      }
      const argv = conversion.args(source,source.dir,temp);
      if (modern(activeTag)) argv.push('--max-part-gb',limit(source.maxPartGb ?? 480));
      signal.throwIfAborted();
      if (!tool || (tool === join(root,'tools','convert','convert.py') && await engine.isFile(join(root,cache.manifest)))) {
        try {
          tool = await cache.ensureConverter(root,activeTag,request,signal,report);
        } catch (err) {
          throw new Error('自动获取转换工具失败，请重试或按手动下载清单补齐引擎目录中的文件。' + err.message);
        }
      }
      report('正在准备 Python 环境…');
      await engine.preparePython(root, pythonPath, signal, log);
      report('正在转换 ' + source.path);
      const python = join(root,'.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
      const cwd = basename(dirname(tool)) === 'convert' ? dirname(dirname(dirname(tool))) : dirname(tool);
      await engine.run(python, ['-X', 'utf8', '-u', tool, ...argv],
        { cwd, signal, log, env: await engine.engineEnvironment(), capture: 4096 });
      signal.throwIfAborted();
      const first = await engine.isFile(temp) ? temp : temp.slice(0,-7)+'-01.basalt';
      await conversion.validatePack(first);
      const pack = await packs.inspect(first);
      const files = pack.parts.length ? pack.parts : [first];
      const created = [];
      try {
        for (const [i,file] of files.entries()) {
          const dest = files.length===1 ? output : packs.partName(output.slice(0,-7)+'-01.basalt',i+1);
          await link(file,dest);
          created.push(dest);
        }
      } catch (err) {
        await Promise.allSettled(created.map(file=>unlink(file)));
        throw err;
      }
      await Promise.allSettled(files.map(file=>unlink(file)));
      await storeModel({ id: 'converted-' + id, name: source.path + '.basalt', ...await packs.inspect(created[0]),
        source: '转换自 ' + (source.local ? '本地文件' : source.repo), managed: true, missing: false });
    } finally {
      active.delete(activeTag);
      report('');
      await unlink(temp).catch(() => {});
      // Only clean parts under the unique per-conversion temporary stem.
      const prefix = basename(temp).slice(0,-7);
      const entries = await readdir(modelDir).catch(()=>[]);
      await Promise.allSettled(entries.filter(name=>name.startsWith(prefix) &&
        /^-\d{2}\.basalt$/.test(name.slice(prefix.length))).map(name=>unlink(join(modelDir,name))));
    }
  }
  async function discard(id) {
    const source = sources()[id];
    if (!source || transfers.get(id)?.controller) return;
    const { response } = await dialog.showMessageBox(window(), { type:'warning', buttons:['取消', source.local ? '移除记录' : '移到回收站'],
      cancelId:0, defaultId:0, message: '移除原模型 ' + source.path + '？',
      detail: source.local ? '本地原文件和转换结果均会保留。' : '原文件目录将移到回收站，转换结果保留。\n' + source.dir });
    if (!response || transfers.get(id)?.controller || source !== sources()[id]) return;
    if (!source.local && await stat(source.dir).catch(err => { if (err.code !== 'ENOENT') throw err; }) && basename(source.dir) === id + '-source') {
      const allowed = new Set(source.inputs.map(f => conversion.inputName(f.path)));
      const entries = await readdir(source.dir, { withFileTypes:true });
      for (const f of entries) {
        if (f.isFile() && allowed.has(f.name)) continue;
        if (f.isDirectory() && f.name==='tensors') {
          const files = await readdir(join(source.dir,'tensors'),{withFileTypes:true});
          if (files.every(t=>t.isFile() && allowed.has('tensors/'+t.name))) continue;
        }
        throw new Error('目录含其他文件，请先手动整理。');
      }
      await shell.trashItem(source.dir);
    }
    delete sources()[id];
    transfers.delete(id);
    await save();
    publish();
  }
  async function add() {
    const result = await dialog.showOpenDialog(window(), { title:'选择主 GGUF（任一分片）、Safetensors、params.json 或 config.json',
      properties:['openFile'], filters:[{name:'GGUF / Safetensors / config.json',extensions:['gguf','json','safetensors']}] });
    if (result.canceled) return;
    const source = await localSource(result.filePaths[0]);
    const id = Object.keys(sources()).find(key => sources()[key].local && sources()[key].dir === source.dir &&
      sources()[key].path === source.path) || randomUUID();
    if (transfers.get(id)?.controller) throw new Error('正在转换。');
    sources()[id] = source;
    await save();
    publish();
  }
  async function start(id, doc, extra) {
    const source = sources()[id];
    if (!source || transfers.get(id)?.controller) return;
    if (!settings().activeTag) throw new Error('请先启用引擎。');
    const recipe = Object.hasOwn(recipes,doc) && recipes[doc];
    if (!recipe || (recipe.kind === 'gguf') !== source.format.startsWith('GGUF'))
      throw new Error('请先选择匹配的转换条件。');
    if (!require('./recipes.cjs').supported(doc,settings().activeTag)) throw new Error('请升级引擎后再使用该转换方案。');
    if (doc==='mistral5' && !['params.json','tekken.json'].every(name=>source.inputs.some(f=>f.path===name))) throw new Error('缺少 params.json 或 tekken.json。');
    if (doc!=='mistral5' && recipe.kind !== 'gguf' && !source.inputs.some(f => f.path === 'config.json')) throw new Error('缺少 checkpoint 的 config.json。');
    if (recipe.kind !== 'gguf' && !source.inputs.some(f => /\.(safetensors|exl3)$/i.test(f.path))) throw new Error('缺少权重文件。');
    const attachments = await additionalInputs({...source,doc,attachments:doc===source.doc?source.attachments:null},extra);
    if (source !== sources()[id] || transfers.get(id)?.controller) return;
    Object.assign(source,{doc,attachments,ngramFromBase:recipe.kind==='exl3' && require('./engine-tools.cjs').features(settings().activeTag)['0.11.0'] ? extra?.ngramFromBase===true : undefined,maxPartGb:extra?.maxPartGb ?? 480});
    await save();
    if (!source.local) return downloadModel(id,true);
    return startTransfer({id, label:source.path, kind:'local', asset:{size:source.size}, destination:source.dir,
      action: (signal, progress) => convert(id, source, signal,progress) });
  }
  async function resplit(model,gb) {
    if (job || active.size) throw new Error('请等待当前转换结束。');
    const controller = new AbortController();
    job = {controller,promise:runResplit(model,gb,controller.signal)};
    try { return await job.promise; }
    finally { job = null; }
  }
  async function runResplit(model,gb,signal) {
    const {activeTag,modelDir,pythonPath} = settings();
    if (!modern(activeTag) || active.size) throw new Error('请启用 0.8.0+ 引擎并等待当前转换结束。');
    const size = limit(gb);
    const root = engineRoot(activeTag);
    const id = 'resplit-'+randomUUID();
    const target = join(modelDir,id);
    active.add(activeTag);
    try {
      report('正在准备分片工具…');
      await require('node:fs/promises').mkdir(target,{recursive:true});
      await packs.space(target,(await packs.inspect(model.path)).size);
      const tool = join(root,'tools','resplit.py');
      if (!await engine.isFile(tool)) await cache.ensureConverter(root,activeTag,request,signal,report);
      if (!await engine.isFile(tool)) throw new Error('引擎目录缺少 tools/resplit.py');
      await engine.preparePython(root,pythonPath,signal,log);
      report('正在重新分片 '+model.name);
      const python = join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
      await engine.run(python,['-X','utf8',tool,model.path,'--out',target,'--max-part-gb',size],
        {cwd:root,signal,log,env:await engine.engineEnvironment()});
      const first = (await readdir(target)).sort().find(n=>n.endsWith('.basalt'));
      if (!first) throw new Error('未找到输出模型。');
      await conversion.validatePack(join(target,first));
      await storeModel({id,name:first,...await packs.inspect(join(target,first)),source:'重新分片 · '+model.name,managed:true,missing:false});
    } finally { active.delete(activeTag); report(''); }
  }
  return { resplit, active, script, inspectTool, downloadTool, shutdown, manualFiles: () => cache.manualFiles(engineRoot(settings().activeTag),settings().activeTag,request), status: () => status, convert, add, discard, start };
}
module.exports = { localSource, library };
