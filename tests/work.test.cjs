const test=require('node:test');
const assert=require('node:assert/strict');
const bench=require('../src/benchmark.cjs');
test('engine notes link to the exact upstream release without relying on the API body',()=>{
  const {releasePageUrl}=require('../src/catalog.cjs');
  const root='https://github.com/jesdga95/basalt/releases';
  assert.equal(releasePageUrl(),root);
  for(const tag of ['v0.12.0','0.12.0'])assert.equal(releasePageUrl(tag),root+'/tag/v0.12.0');
  for(const tag of ['','latest','../tags','https://example.com','v1.2.3?x=1'])assert.throws(()=>releasePageUrl(tag));
});
test('tuning lock list follows model, engine version and detected unavailable flags',()=>{
  const {tunableKeys}=require('../src/tuning.cjs');
  const model='Qwen4-35B-A3B';
  const keys=tunableKeys({model,tag:'v0.12.0',scan:{unavailable:['spec']}});
  assert.ok(keys.includes('terse')&&keys.includes('max-context')&&keys.includes('kv'));
  assert.ok(!keys.includes('spec')&&!keys.includes('vision'));
  assert.ok(!tunableKeys({model,tag:'v0.11.0'}).includes('terse'));
  assert.ok(!tunableKeys({model:'Other',tag:'v0.12.0'}).includes('terse'));
});
const monitor=require('../src/monitor.cjs');
const engine=require('../src/engine.cjs');
const fs=require('node:fs/promises');
const path=require('node:path');
test('grid deduplication, bounds and median',()=>{
  assert.deepEqual(bench.grid('8,8，16','1'),[{spec:8,'max-running':1},{spec:16,'max-running':1}]);
  assert.throws(()=>bench.grid('0 1 2 3 4','1 2 3 4 5'));
  assert.throws(()=>bench.options({kind:'parallel',parallel:17}));
  assert.equal(bench.stats([null,10,14,20,6]).median,12);
  assert.equal(bench.measurements({}).acceptance,null);
});
test('parallel benchmark excludes warmup, preserves seed and omits custom text',async t=>{
  let calls=0;
  t.mock.method(engine,'readServiceMetrics',async()=>({vram:{used:123}}));
  t.mock.method(engine,'streamTest',async(rt,{prepared})=>{
    assert.equal(prepared.seed,0);
    calls++;
    return {output:'ok',completionTokens:12,promptTokens:13,rate:calls,ttft:20,duration:200};
  });
  const ctrl=new AbortController();
  const result=await bench.run({alias:'demo',maxPayloadMiB:8},{kind:'parallel',warm:1,repeat:2,parallel:3,prompt:'secret prompt',seed:0},null,ctrl.signal);
  assert.equal(calls,9);
  assert.equal(result.stats.tps.min,4);
  assert.equal(result.rows.length,6);
  assert.equal(result.vram,123);
  assert.ok(!JSON.stringify(result).includes('secret prompt'));
  ctrl.abort();
  await assert.rejects(bench.run({alias:'demo'},'short',null,ctrl.signal),{name:'AbortError'});
  assert.equal(calls,9);
});
test('metrics count only within one service instance and never retain raw labels',()=>{
  const m=monitor.create(),start=Date.now();
  function tick(instance,n,i){
    m.record({instance,tag:'v0.12.0'},'basalt_generation_tokens_total{model_name="A",other="secret"} '+n+'\nbasalt_gpu_utilization_ratio{gpu="0"} 0.7',null,start+i*5000);
  }
  tick(1,300,0);tick(1,310,1);tick(2,500,2);tick(2,1,3);tick(2,6,4);
  const {usage,points}=m.read();
  assert.equal(usage.reduce((n,r)=>n+r.output,0),15);
  assert.equal(points[1].tps,2);
  assert.equal(points[2].tps,undefined);
  assert.equal(points[4].cards['0'].gpu_utilization_ratio,0.7);
  assert.ok(!JSON.stringify(m.read()).includes('secret'));
});
test('adapter task restores trusted asset path and paused progress',async t=>{
  const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'basalt-queue-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file=require('../src/catalog.cjs').modelAssetLocation('abc/demo','a'.repeat(40),'demo.gguf',true);
  const id=require('node:crypto').createHash('sha256').update(file.url).digest('hex');
  const record={id,kind:'adapter',bytes:1,asset:{files:[{...file,url:'https://invalid.example',size:10}]}};
  const p=path.join(dir,'tasks.json');
  await fs.writeFile(p,JSON.stringify([record,{...record,id:'../bad'}]));
  const {entries}=await require('../src/transfer-state.cjs').loadTransfers(p,{modelDir:dir});
  assert.equal(entries.length,1);
  assert.equal(entries[0].asset.files[0].url,file.url);
  assert.equal(entries[0].phase,'paused');
  assert.equal(entries[0].bytes,1);
});

test('grid allows locked fields, all four dimensions and at most 24 trials',()=>{
  assert.deepEqual(bench.grid('','','4096','0'),[{prefill:4096,'vram-reserve-mib':0}]);
  assert.equal(bench.grid('4,8','1,2','4096,8192','0,512,1024').length,24);
  assert.throws(()=>bench.grid('4,8','1,2','4096,8192','0,512,1024,2048'));
  assert.throws(()=>bench.grid('','','',''));
  assert.throws(()=>bench.grid('8','1','0','100'));
});
test('v0.12 slot displays generated tokens separately from capacity and omits request text',()=>{
  const row=monitor.slot({id:3,is_processing:true,n_ctx:32768,ctx_used:70,generated:8,ttft_s:0.25,prompt:'private'},0);
  assert.equal(row.slot,3);assert.equal(row.tokens,8);assert.equal(row.limit,32768);
  assert.equal(row.context,70);assert.equal(row.busy,true);assert.equal(row.ttft,250);
  assert.equal(row.prompt,undefined);
  assert.equal(monitor.slot({busy:false},0).busy,false);
  assert.equal(monitor.slot({},1).busy,null);
});
test('diagnosis returns hints without leaking logs or keys',()=>{
  const {diagnose}=require('../src/diagnosis.cjs');
  const hints=diagnose('broadcast_streams','out of memory token=private\nEADDRINUSE');
  assert.equal(hints.length,3);
  assert.ok(!JSON.stringify(hints).includes('private'));
  assert.deepEqual(diagnose('',''),[]);
});
test('model details read only declared section table and reject impossible counts',async t=>{
  const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'basalt-header-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const p=path.join(dir,'sample.basalt'),h=Buffer.alloc(65540);
  h.write('BASALTMF');h.writeUInt32LE(3,8);h.writeUInt32LE(1,12);h.writeBigUInt64LE(65540n,16);
  h.write('weights',64);h.writeBigUInt64LE(65536n,128);h.writeBigUInt64LE(4n,136);
  await fs.writeFile(p,h);
  const {details}=require('../src/model-parts.cjs');
  assert.deepEqual((await details(p)).sections,[{name:'weights',offset:65536,size:4}]);
  h.writeUInt32LE(512,12);await fs.writeFile(p,h);
  await assert.rejects(details(p),/段表/);
});
