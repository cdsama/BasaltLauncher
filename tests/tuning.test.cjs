const test=require('node:test');
const assert=require('node:assert/strict');
const {generate,proposal,restore,keys}=require('../src/tuning.cjs');
const base={schema:2,engine:{'max-context':8192,kv:'fp16'},server:{port:8080},cli:{python:'private/path'},models:{a:{kv:'int8'},b:{spec:4}},extraModels:['b']};
const change=(changes,id='a')=>proposal(JSON.stringify({changes}),base,id,null,keys);

test('per-model override and rollback preserve inheritance and unrelated settings',()=>{
  const {next,changes}=change({'max-context':'16384',kv:'fp16'});
  assert.equal(next.models.a['max-context'],16384);
  assert.equal(base.models.a['max-context'],undefined);
  assert.equal(next.engine['max-context'],8192);
  assert.deepEqual(changes.map(c=>c.source),['全局','模型']);
  next.server.port=5000;
  const undo={id:'a',changes,hadBlock:true};
  assert.deepEqual(restore(next,undo),{...base,server:{port:5000}});
  next.models.a.kv='nvfp4';
  assert.throws(()=>restore(next,undo),/修改/);
});

test('AI output cannot change paths, keys, scripts, model bindings or invalid values',()=>{
  for(const patch of [{port:80},{'api-key':'x'},{'vision-exe':'x'},{model:'other'},{'kv-disk':'dir'},{'max-context':-1},
    {spec:200},{kv:'???'},{'max-running':{}},{'max-running':0},{'max-context':8192}])
    assert.throws(()=>change(patch));
});

function testRun(options={}) {
  const actions=[];
  const signal=new AbortController().signal;
  const run=generate({runtime:{alias:'local'},profile:base,id:'a',model:'Local',tag:'v0.11.0',
    hardware:{gpus:[{name:'device'}]},goal:'more context',signal,notify:()=>{},
    inspect:async (profile,action)=>{
      actions.push(action);
      if(action==='check') return {ok:options.ok!==false};
      return {memory:{verdict:options.verdict||'fits',context:profile.models.a['max-context']||8192},skipped:options.skipped||[]};
    },
    stream:async (_,input)=>{
      assert.equal(input.tools,undefined);
      const data=JSON.stringify(input.prepared.messages);
      assert.match(data,/device/);
      assert.doesNotMatch(data,/private\/path/);
      return {output:JSON.stringify({changes:{'max-context':16384},reason:'demo'}),duration:20,toolCalls:[]};
    }});
  return {run,actions};
}
test('Harness runs without tools and verifies both proposed config and GPU plan',async()=>{
  const {actions,run}=testRun();
  const result=await run;
  assert.equal(result.valid,true);
  assert.equal(result.before.context,8192);
  assert.equal(result.after.context,16384);
  assert.deepEqual(actions,['plan','check','plan']);
});
test('invalid checks, insufficient VRAM or missing plan parameters disable application',async()=>{
  for(const o of [{ok:false},{verdict:'no'},{skipped:['max-context']}]) assert.equal((await testRun(o).run).valid,false);
});
