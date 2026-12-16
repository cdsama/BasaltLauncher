const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {join} = require('node:path');
const tools = require('../src/engine-tools.cjs');
const packs = require('../src/model-parts.cjs');
const engine = require('../src/engine.cjs');
const {fromOpenApi} = require('../src/service-api.cjs');
const {plans,args} = require('../src/conversion.cjs');

async function folder(t) {
  const dir = await fs.mkdtemp(join(require('node:os').tmpdir(),'launcher-test-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  return dir;
}

test('official 0.8.0 signed manifest rejects tampering and tag changes', async () => {
  const data = await fs.readFile(join(__dirname,'fixtures/080.json'));
  const sig = await fs.readFile(join(__dirname,'fixtures/080.sig'),'utf8');
  const asset = tools.verifyManifest(data,sig,'v0.8.0');
  assert.match(asset.sha256,/^[a-f0-9]{64}$/);
  assert.throws(()=>tools.verifyManifest(data,sig,'v0.8.1'));
  data[4] ^= 1;
  assert.throws(()=>tools.verifyManifest(data,sig,'v0.8.0'));
});

test('runtime detection keeps requirements.txt fallback and requires both uv files',async t=>{
  const root = await folder(t);
  await fs.mkdir(join(root,'bin'));
  const exe = join(root,'bin',process.platform==='win32'?'basalt.exe':'basalt');
  await fs.writeFile(exe,'');
  await fs.writeFile(join(root,'uv.lock'),'');
  assert.equal(await engine.executableIn(root),null);
  await fs.writeFile(join(root,'requirements.txt'),'');
  assert.equal(await engine.executableIn(root),exe);
  assert.equal(await engine.usesUv(root),false);
  await fs.writeFile(join(root,'pyproject.toml'),'');
  assert.equal(await engine.usesUv(root),true);
});

test('split ports and legacy settings',()=>{
  const runtime={url:'api',webUrl:'web'};
  assert.equal(tools.origin(runtime,'/v1/status'),'api');
  assert.equal(tools.origin(runtime,'/v1/cache/clear'),'web');
  assert.equal(tools.origin({url:'api'},'/status'),'api');
  const config = {server:{'web-port':8888},engine:{'kv-pool':'32k'},models:[]};
  assert.equal(tools.adapt(config,'v0.8.0').server['web-port'],8888);
  assert.throws(()=>tools.adapt(structuredClone(config),'v0.7.3'));
  config.engine['kv-pool']=false;
  assert.throws(()=>tools.adapt(config,'v0.8.0'));
  assert.deepEqual(tools.adapt(config,'v0.7.3').server,{});
  const routes=fromOpenApi({openapi:'3.1.0',paths:{'/new':{post:{summary:'New'}},'//other':{get:{}}}}).flatMap(g=>g.endpoints);
  assert.ok(routes.some(r=>r.id==='POST /new' && r.changesState));
  assert.ok(!routes.some(r=>r.path==='//other'));
});

test('V3 import via second part, reject missing or mixed packs',async t=>{
  const dir=await folder(t);
  const a=join(dir,'model-01.basalt'), b=packs.partName(a,2);
  const h=Buffer.alloc(65536);
  h.write('BASALTMF');
  h.writeUInt32LE(3,8);
  h.writeBigUInt64LE(65536n,16);
  h[25]=1;
  h.writeBigUInt64LE(65536n,64);
  h[32]=h[72]=21;
  await fs.writeFile(a,h);
  await assert.rejects(packs.inspect(a));
  h[24]=1;
  await fs.writeFile(b,h);
  assert.deepEqual(await packs.inspect(b),{path:a,parts:[a,b],version:3,size:131072});
  h[32]++;
  await fs.writeFile(b,h);
  await assert.rejects(packs.inspect(a));
});

test('1214 native conversion retains input shards and GGUF accepts a DSpark folder',()=>{
  const repo='deepseek-ai/DeepSeek-V4.1-Flash-1214';
  const inputs=['config.json','tokenizer.json','tokenizer_config.json','model.safetensors.index.json','chat_template.jinja','model.safetensors'].map(path=>({path,size:1,repo}));
  const [plan]=plans(inputs);
  assert.equal(plan.doc,'deepseek-native');
  assert.ok(!args(plan,'dir','out').includes('--stream-shards'));
  const [gguf]=plans([{path:'DeepSeek-V4.1-Flash-1214-UD-IQ1_M.gguf',size:1,repo:'unsloth/DeepSeek-V4.1-Flash-1214-GGUF'}]);
  assert.equal(gguf.doc,'deepseek41');
  assert.ok(args({...gguf,attachments:{dspark:'weights'}},'dir','out').includes('weights'));
});

test('rate limited GitHub list: preview cards cannot hide the next stable release',async()=>{
  const listing = ['v0.8.0-test.vmm3','v0.8.0-test.vmm2','v0.8.0-test.vmm1','v0.8.0','v0.7.3']
    .map(tag=>'<span>'+(tag.includes('test')?'Pre-release':'Latest')+'</span><div src="/releases/expanded_assets/'+tag+'">').join('');
  const request=async url=>{
    if(url.includes('api.github.com')) return new Response('',{status:403});
    if(url.endsWith('/releases')) return new Response(listing);
    if(url.endsWith('/release.json')) return new Response(await fs.readFile(join(__dirname,'fixtures/080.json')));
    if(url.endsWith('/release.json.minisig')) return new Response(await fs.readFile(join(__dirname,'fixtures/080.sig')));
    throw new Error('timeout');
  };
  const releases=await require('../src/catalog.cjs').getReleases(request);
  assert.deepEqual(releases.map(r=>r.tag),['v0.8.0']);
  assert.match(releases[0].sha256,/^[a-f0-9]{64}$/);
});
