const test = require('node:test');
const assert = require('node:assert/strict');
const {join} = require('node:path');
const fs = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {configSync,parse} = require('../src/config-sync.cjs');
const {reportedReasoning} = require('../src/reasoning.cjs');
const {adapt,origin} = require('../src/engine-tools.cjs');
const {blankProfile,normalizeProfile} = require('../src/launch-profile.cjs');
const {streamTest} = require('../src/engine.cjs');
const {args,plans} = require('../src/conversion.cjs');
const {supported} = require('../src/recipes.cjs');

async function temp(t) {
  const dir = await fs.mkdtemp(join(tmpdir(),'basalt-launcher-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  return dir;
}

test('console revisions prevent overwrite and preserve comments, URLs and unknown settings',async t=>{
  const file=join(await temp(t),'config.json');
  const sync=configSync(file,fs.writeFile);
  const cfg={version:2,models:[],engine:{'max-context':8192}};
  await sync.generate(cfg);
  assert.equal(await sync.check(),null);
  const changed='// hello\n{"version":2,"models":[],"engine":{"max-context":16384,"future":"https://localhost"}}';
  await fs.writeFile(file,changed);
  const check=await sync.check();
  assert.ok(check.changes[0].includes('8192 → 16384'));
  await assert.rejects(sync.generate(cfg),/外部修改/);
  await fs.writeFile(file,changed+'\n');
  await assert.rejects(sync.accept(check.revision),/再次修改/);
  let imported;
  await sync.accept((await sync.check()).revision,config=>{imported=config;});
  imported.engine['max-context']=32768;
  await sync.generate(imported);
  const result=parse(await fs.readFile(file,'utf8'));
  assert.deepEqual(result.comments,['// hello']);
  assert.equal(result.config.engine.future,'https://localhost');
  assert.equal(await sync.check(),null);
  await fs.writeFile(file,'broken');
  await assert.rejects(sync.accept((await sync.check()).revision,()=>{}));
  await sync.accept((await sync.check()).revision);
  await sync.generate(cfg);
  assert.deepEqual(parse(await fs.readFile(file,'utf8')).config,cfg);
});

test('0.11 version gates, cache dependencies and GPU reservations',()=>{
  const profile=blankProfile();
  profile.engine={'peer-reserve-mib':'600, 800'};
  assert.deepEqual(normalizeProfile(profile,[]).engine['peer-reserve-mib'],[600,800]);
  profile.engine['peer-reserve-mib']='600,';
  assert.throws(()=>normalizeProfile(profile,[]));
  const config={server:{'pool-spread':true},engine:{'kv-disk':'dir'},models:[{model:'pack'}]};
  assert.throws(()=>adapt(config,'v0.11.0'),/int8/);
  assert.deepEqual(adapt(structuredClone(config),'v0.8.0').engine,{});
  Object.assign(config.engine,{kv:'int8','kv-resident':20480,'max-running':1});
  assert.equal(adapt(config,'v0.11.0').engine['kv-disk'],'dir');
  config.engine['gpu-mode']='tensor';
  assert.throws(()=>adapt(config,'v0.11.0'),/tensor/);
  config.engine.gpu='0,1';
  assert.doesNotThrow(()=>adapt(config,'v0.11.0'));
  assert.equal(origin({url:'api',webUrl:'web'},'/api/config/check'),'web');
});

test('model API tiers take precedence including explicit lack of levels',()=>{
  assert.equal(reportedReasoning(null,'old'),null);
  assert.deepEqual(reportedReasoning({supported_efforts:[]},'empty').levels,[]);
  const r=reportedReasoning({supported_efforts:['xhigh','medium','low','none'],default_effort:'xhigh'},'Qwen');
  assert.equal(r.defaultLabel,'XHigh');
  assert.deepEqual(r.levels.map(l=>l.value),['xhigh','medium','low','none']);
});

test('stream timings survive a final usage-only frame, length-truncated calls are blocked',async t=>{
  const frames=[{choices:[{delta:{tool_calls:[{index:0,id:'a',function:{name:'write_file',arguments:'{}'}}]},finish_reason:'length'}],
    timings:{read_ms:150,read_per_second:100,cache_n:10}},{choices:[],usage:{completion_tokens:3}}];
  t.mock.method(global,'fetch',async()=>new Response(frames.map(f=>'data: '+JSON.stringify(f)).join('\n')));
  const out=await streamTest({alias:'test'},{prompt:'test',filePaths:[]},new AbortController().signal,()=>{});
  assert.equal(out.timings.read_ms,150);
  assert.equal(out.mergedResponse.timings.cache_n,10);
  assert.match(out.toolCalls[0].problem,/长度限制/);
});

test('schema comparison detects existing type changes and filters diagnostics',async t=>{
  const dir=await temp(t);
  for(const version of ['old','new']){
    const folder=join(dir,version,'docs','configuration');
    await fs.mkdir(folder,{recursive:true});
    const properties={sample:{type:version==='old'?'number':'string'},'diag-gpu-check':{type:'boolean'}};
    if(version==='new') properties.future={enum:['a','b']};
    await fs.writeFile(join(folder,'basalt_config.schema.json'),JSON.stringify({$defs:{engineFlags:{properties}}}));
  }
  const scan={items:[]};
  await require('../src/parameter-discovery.cjs').compareSchema(scan,join(dir,'new'),{root:join(dir,'old'),tag:'old'});
  assert.ok(scan.comparison.delta.some(d=>d.key==='sample' && d.kind==='类型'));
  assert.deepEqual(scan.items.find(i=>i.key==='future').options,['a','b']);
  assert.ok(!scan.items.some(i=>i.key==='diag-gpu-check'));
});

test('Mistral consolidated input, Muse companion directories and EXL3 switch',()=>{
  const files=['params.json','tekken.json','consolidated-00.safetensors'].map(path=>({path,size:3,repo:'mistralai/NemoChonk-Nano-95B-A7B-Preview'}));
  assert.equal(plans(files)[0].doc,'mistral5');
  assert.equal(plans(files.slice(1)).length,0);
  assert.equal(supported('muse','v0.9.0'),false);
  assert.equal(supported('muse-mx','v0.11.0'),true);
  const muse=args({doc:'muse-mx',inputs:[],attachments:{'vision-from':'tower',drafter:'assistant'}},'dir','out');
  assert.ok(muse.includes('--vision-from') && muse.includes('--drafter'));
  const exl={doc:'qwen4-exl3',ngramFromBase:false,inputs:[],attachments:{'sections-from':'base'}};
  assert.ok(!args(exl,'dir','out').includes('--ngram-from-base'));
});
