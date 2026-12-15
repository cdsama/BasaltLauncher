const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../src/engine.cjs');
const {buildTestBody} = require('../src/test-request.cjs');

function runtime() {
  return {url:'http://127.0.0.1:8080',controller:new AbortController(),configuredAlias:'main',
    apiHeaders:{'x-api-key':'test'}};
}

test('monitor prefers the loaded alias over the first configured model',async t=>{
  const current=runtime();
  t.mock.method(global,'fetch',async(url,options)=>{
    assert.equal(options.headers['x-api-key'],'test');
    if(url.endsWith('/models')) return Response.json({data:[
      {id:'main',status:'unloaded'},{id:'extra',status:{value:'loaded'},context_length:32768}
    ]});
    return Response.json({loaded:true,model:'extra'});
  });
  let patch;
  await engine.watchEngine(current,value=>{patch=value;current.controller.abort();});
  assert.equal(patch.loadedModel,'extra');
  assert.equal(patch.testAlias,'extra');
  assert.equal(patch.availableModels[1].contextLength,32768);
  assert.equal(current.alias,'extra');
});

test('switch uses authenticated load and sends chat to the selected alias',async t=>{
  const current=runtime();
  const calls=[];
  t.mock.method(global,'fetch',async(url,options)=>{
    calls.push(new URL(url).pathname);
    assert.equal(options.headers['x-api-key'],'test');
    if(options.method==='POST'){
      assert.deepEqual(JSON.parse(options.body),{model:'extra'});
      return Response.json({status:'loaded'});
    }
    return Response.json({models:[{id:'main',status:'unloaded'},{id:'extra',status:'loaded'}]});
  });
  const rows=await engine.loadModel(current,'extra');
  assert.deepEqual(calls,['/models/load','/models']);
  current.alias=engine.selectModel(rows,{},current).model.id;
  const payload=await buildTestBody(current,{prompt:'hello',filePaths:[],effort:''},current.controller.signal);
  assert.equal(JSON.parse(payload).model,'extra');
});

test('load errors propagate without silently routing to the failed model',async t=>{
  const current=runtime();
  current.alias='main';
  t.mock.method(global,'fetch',async()=>Response.json({error:{message:'not enough memory'}},{status:503}));
  await assert.rejects(engine.loadModel(current,'extra'),/not enough memory/);
  assert.equal(current.alias,'main');
});
