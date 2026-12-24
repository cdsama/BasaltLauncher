const test = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { mkdir, mkdtemp, writeFile, rm, readFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { plans, args, validatePack } = require('../src/conversion.cjs');
const { localSource, library } = require('../src/source-library.cjs');
const { getModelFiles } = require('../src/catalog.cjs');
const { loadTransfers, modelKey } = require('../src/transfer-state.cjs');
const engine = require('../src/engine.cjs');
const stem = 'DeepSeek-V4.1-Flash-1017-UD-IQ1_M';
const parts = [1,2].map(n => stem + '-0000' + n + '-of-00002.gguf');
const files = paths => paths.map(path => ({path,size:4,repo:'unsloth/DeepSeek-V4.1-Flash-1017-GGUF'}));
async function temp(t) {
  const dir = await mkdtemp(join(tmpdir(),'basalt-conversion-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  return dir;
}
test('HF keeps direct packs, groups shards, restores pinned conversion downloads',async t => {
  const dir = await temp(t);
  const entries = files([...parts,'mmproj-BF16.gguf','DSpark.gguf','other.gguf','direct.basalt']).map(f => ({...f,type:'file'}));
  const [direct,plan] = await getModelFiles(async url => Response.json(url.includes('/tree/') ? entries : {sha:'a'.repeat(40)}),entries[0].repo);
  assert.equal(direct.path,'direct.basalt');
  assert.equal(plan.size,16);
  assert.deepEqual(args(plan,dir,'out'),['--gguf',join(dir,parts[0]),'--mmproj',join(dir,'mmproj-BF16.gguf'),'--dspark',join(dir,'DSpark.gguf'),'--out','out']);
  const id = modelKey(plan);
  const record = { id,kind:'conversion',asset:plan,destination:join(dir,id+'-source') };
  const path = join(dir,'record.json');
  await writeFile(path,JSON.stringify([record]));
  const {entries: restored} = await loadTransfers(path,{models:[]});
  assert.deepEqual(restored[0].asset,plan);
  assert.equal(restored[0].phase,'paused');
});
test('reject partial shards and unknown models, select documented checkpoints',()=>{
  assert.deepEqual(plans(files([parts[0],'unknown.gguf'])),[]);
  const checkpoint = files(['model.safetensors','tokenizer.json','config.json']).map(f=>({...f,repo:'Qwen/Qwen3.6-35B-A3B'}));
  assert.deepEqual(args(plans(checkpoint)[0],'input','output'),['--checkpoint','input','--out','output']);
  assert.equal(plans(files(['GLM-5.3-Flash-UD-IQ1_S.gguf']))[0].doc,'glm-5-3-flash');
});
test('local import from second shard requires complete set',async t=>{
  const dir = await temp(t);
  const file = join(dir,parts[1]);
  await writeFile(file,'gguf');
  await assert.rejects(localSource(file),/分片/);
  await writeFile(join(dir,parts[0]),'gguf');
  assert.equal((await localSource(file)).doc,'deepseek41');
  await assert.rejects(validatePack(file),/Basalt/);
});
test('manual mapping runs isolated argument list, registers output and keeps local originals',async t=>{
  const dir = await temp(t);
  const file = join(dir,'unknown name.gguf');
  await writeFile(file,'GGUF');
  const source = await localSource(file);
  assert.equal(source.doc,undefined);
  const state = { sources:{x:source},activeTag:'v0.7.3',modelDir:dir };
  await mkdir(join(dir,'tools','convert'),{recursive:true});
  await writeFile(join(dir,'tools','convert','convert.py'),'');
  t.mock.method(engine,'preparePython',async()=>{});
  t.mock.method(engine,'engineEnvironment',async()=>({}));
  t.mock.method(engine,'run',async (_,argv)=>{
    assert.equal(argv[argv.indexOf('--gguf')+1],file);
    const header = Buffer.alloc(65537);
    header.write('BASALTMF');
    header.writeUInt32LE(2,8);
    await writeFile(argv.at(-1),header);
  });
  let model;
  const api = library({settings:()=>state, window:()=>null,dialog:{showMessageBox:async()=>({response:1})},
    save:async()=>{},publish:()=>{},engineRoot:()=>dir,transfers:new Map(),storeModel:m=>{model=m;},
    startTransfer:({action})=>action(new AbortController().signal,()=>{})});
  await api.start('x','glm-5-3-flash','none');
  await api.discard('x');
  assert.equal(state.sources.x,undefined);
  assert.equal(await readFile(file,'utf8'),'GGUF');
  await validatePack(model.path);
});

test('every registered model has a matching conversion plan and required companion flags',()=>{
  const {recipes,fields,checkpoints}=require('../src/recipes.cjs');
  for (const [repo,doc] of checkpoints) {
    const sample=files(['params.json','tekken.json','consolidated-00.safetensors','config.json','tokenizer.json','model.safetensors','mtp.safetensors',
      'hf_quant_config.json','chat_template.jinja','generation_config.json','tokenizer_config.json','model.safetensors.index.json']).map(f=>({...f,repo}));
    assert.equal(plans(sample)[0]?.doc,doc,repo);
  }
  for (const doc of ['qwen38-fn','deepseek41','qwen38-27b','qwen4','qwen36-35b-a3b','hy4-q4',
    'inkling2','ernie55','gemma4-12B','gemma4-26B-A4B','gemma4-31B','glm-5-3-flash']) assert.ok(recipes[doc]);
  for (const [doc,recipe] of Object.entries(recipes)) {
    const plan={doc,inputs:files(['example.gguf'])};
    if(recipe.needs.length) assert.throws(()=>args(plan,'dir','out'),/需要提供/);
    plan.attachments=Object.fromEntries(recipe.needs.map(key=>[key,'companion']));
    const argv=args(plan,'dir','out');
    assert.equal(argv[0],'--'+recipe.kind);
    for (const key of [...recipe.needs,...recipe.optional]) assert.ok(fields[key]);
    for (const key of recipe.needs) assert.ok(argv.includes('--'+key));
  }
  const [fn]=plans(files(['Qwen3.8-Flash-Next-UD-Q4_K_XL.gguf','mmproj-BF16.gguf']));
  assert.ok(args(fn,'dir','out').includes('--mmproj'));
  const fp4=files(['tensors/layer0.safetensors','config.json']).map(f=>({...f,repo:'nvidia/Qwen3.8-Flash-Next-FP4-Local'}));
  assert.equal(plans(fp4)[0].doc,'qwen38-fn');
});

test('version cache excludes non-converter sources and tests, works offline and repairs corruption', async t=>{
  const { ensureConverter }=require('../src/converter-cache.cjs');
  const { createHash }=require('node:crypto');
  const dir=await temp(t);
  const signal=new AbortController().signal;
  const hash=createHash('sha1').update('blob 2\0ok').digest('hex');
  const paths=['tools/convert/convert.py','tools/convert/arch/__init__.py','tools/gguf_reader.py',
    'tools/convert/qwen-community-license-1.0.txt','tools/convert/test_convert.py','src/engine.cpp','tools/convert/../../bad.py'];
  let fetched=0;
  const request=async url=>{
    if(url.includes('/git/trees/')) return Response.json({tree:paths.map(path=>({type:'blob',path,sha:hash}))});
    fetched++;
    return new Response('ok');
  };
  const tool=await ensureConverter(dir,'v0.7.3',request,signal);
  assert.equal(tool,join(dir,'tools','convert','convert.py'));
  assert.equal(fetched,4);
  assert.equal(await ensureConverter(dir,'v0.7.3',()=>assert.fail('offline'),signal),tool);
  await writeFile(tool,'bad');
  await ensureConverter(dir,'v0.7.3',request,signal);
  assert.equal(await readFile(tool,'utf8'),'ok');
  await assert.rejects(ensureConverter(dir,'../oops',request,signal));
});

test('manual converter list works offline and matches the downloader filter',async t=>{
  const { manualFiles,allowed }=require('../src/converter-cache.cjs');
  const paths=await manualFiles(await temp(t),'v0.7.3',()=>assert.fail('offline'));
  assert.equal(paths[0],'tools/convert/convert.py');
  assert.ok(paths.includes('tools/convert/qwen-community-license-1.0.txt'));
  assert.ok(paths.every(allowed));
  assert.equal(new Set(paths).size,41);
});
