const test=require('node:test');
const assert=require('node:assert/strict');
const launch=require('../src/launch-profile.cjs');
const {adapt}=require('../src/engine-tools.cjs');
const {normalize}=require('../src/adapters.cjs');
const {measurements}=require('../src/benchmark.cjs');
const {buildTestBody}=require('../src/test-request.cjs');
const {ggufType,supported}=require('../src/recipes.cjs');
const a={alias:'coder',base:'qwen4',adapter:'a.gguf'};
test('v12 preserves adapter composition and isolates versions',()=>{
  const p=launch.normalizeProfile({models:{q:{alias:'qwen4',terse:true}},server:{'log-colors':'auto'},engine:{'control-vector':'v.gguf'},adapters:[a]},['q']);
  const config=()=>launch.compileConfig(p,[{id:'q',path:'q.basalt',qwen4:true}]);
  const old=adapt(config(),'v0.11.0'),next=adapt(config(),'v0.12.0');
  assert.equal(old.models.length,1);assert.equal(old.models[0].terse,undefined);
  assert.equal(old.engine['control-vector'],'v.gguf');
  assert.equal(next.engine['control-vector'],undefined);
  assert.equal(next.models[0].terse,true);assert.equal(next.models[1].adapter[0].file,'a.gguf');
  assert.throws(()=>adapt({...config(),models:[a]},'v0.12.0'));
});
test('host KV is not forwarded to older engines',()=>{
  for(const value of ['host','auto']){
    const p=launch.normalizeProfile({engine:{'kv-resident':value}},[]);
    assert.equal(adapt(launch.compileConfig(p,[]),'v0.11.0').engine['kv-resident'],undefined);
    assert.equal(adapt(launch.compileConfig(p,[]),'v0.12.0').engine['kv-resident'],value);
  }
});
test('terse only reaches the Qwen4 base even with misleading aliases',()=>{
  const p=launch.normalizeProfile({engine:{terse:true},models:{a:{alias:'plain'},b:{alias:'qwen4',terse:true}}},['a','b']);
  const c=launch.compileConfig(p,[{id:'a',path:'plain.basalt',qwen4:true},{id:'b',path:'qwen4.basalt',qwen4:false}]);
  assert.equal(c.engine.terse,undefined);
  assert.equal(c.models[0].terse,true);
  assert.equal(c.models[1].terse,undefined);
  assert.equal(adapt(c,'v0.11.0').models[0].terse,undefined);
});
test('GPU plan maps server vision modes to standalone flags',()=>{
  const {visionFlag}=require('../src/engine-tools.cjs');
  assert.deepEqual(['dynamic','cpu','0',0,'off',false].map(visionFlag),['--vision','--vision-external','--vision-external','--vision-external',null,null]);
});
test('display names hide download IDs without changing filenames or API aliases',async()=>{
  const {displayName,bindings}=require('../src/adapters.cjs');
  const name='96fc4b96745fdaf93d791060-Qwen4.basalt';
  assert.equal(displayName(name),'Qwen4.basalt');
  assert.equal(displayName('test-Qwen4.basalt'),'test-Qwen4.basalt');
  const rows=await bindings([{alias:'base',model:name},{base:'base',alias:'custom',adapter:'adapter_model.safetensors'},
    {base:'base',alias:'vec',adapter:[{file:'direction.gguf',mode:'add'}]}]);
  assert.deepEqual(rows.map(x=>[x.alias,x.base,x.kind]),[['custom','base','LoRA'],['vec','base','控制向量']]);
});
test('adapter validation',()=>{
  const [row]=normalize([{...a,'repetition-penalty':1.1,'penalty-last-n':64}]);
  assert.equal(row['penalty-last-n'],64);
  assert.throws(()=>normalize([{...a,'repeat-penalty':1.1}]));
  for(const rows of [[a,a],[{...a,gpu:1}],[{...a,adapter:{file:'x',scale:0}}],[{...a,adapter:{file:'x',layers:[4,1]}}]])
    assert.throws(()=>normalize(rows));
});
test('terse obeys per request overrides',async()=>{
  for(const terse of ['','on','off']){
    const result=await buildTestBody({alias:'coder'},{filePaths:[],prepare:true,prompt:'ok',terse});
    assert.equal(result.chat_template_kwargs?.terse,terse?terse==='on':undefined);
  }
});
test('hy41 conversion version gate',()=>{
  assert.equal(ggufType('Hy4.1-flash-BF16'),'hy41');
  assert.ok(supported('hy41','v0.12.0')&&!supported('hy41','v0.11.0'));
});
test('Hy4.1 passes a name for generic GGUF inputs and the requested vision mode',()=>{
  for(const doc of ['hy41','hy41-text','hy41-nv']){
    const args=require('../src/conversion.cjs').args({doc,inputs:[{path:'generic.gguf'}],attachments:{'hf-dir':'hf',mmproj:'mmproj.gguf'}},'in','out');
    assert.match(args[args.indexOf('--name')+1],/^Hy4\.1-flash/);
    assert.equal(args.includes('--nvfp4'),doc==='hy41-nv');
    assert.equal(args.includes('--mmproj'),doc!=='hy41-text');
    assert.equal(args.includes('--no-vision'),doc==='hy41-text');
  }
});
test('benchmark missing measurements are not zeros',()=>{
  assert.equal(measurements({}).acceptance,null);
  assert.equal(measurements({timings:{draft_n_accepted:4,draft_n:8}}).acceptance,0.5);
});
