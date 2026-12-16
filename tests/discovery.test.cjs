const test = require('node:test');
const assert = require('node:assert/strict');
const { discover,newKeys } = require('../src/parameter-discovery.cjs');
const launch = require('../src/launch-profile.cjs');
const {fields}=require('../src/profile-options.cjs');

const docs = new Map([['docs/configuration/index.md',[
  '| Setting | Where | Type, values | Default | What it does |',
  '| --- | --- | --- | --- | --- |',
  '| ' + '\x60new-depth\x60' + ' | entry | integer | 42 | Depth of a sample |',
  '| ' + '\x60new-server\x60' + ' | server | switch | off | Enable it |'
].join('\n')]]);
const scan = discover({
  flags:'--help\n--list-flags\n--new-depth\n--new-filter\n--diag-check\n--future\n--kv\n--gpu-plan',
  help:'  --new-filter slow|fast  select a mode (default fast)\n  --new-depth N  process\n               more',
  serve:'  --new-server  turn on\n  --new-mode {200,503}  pick\n  --kv-pool, --no-kv-pool  switch'
},docs);
test('discovery combines documentation and command output without adding known or one-shot flags',()=>{
  assert.deepEqual(scan.items.map(f=>f.key),['future','new-depth','new-filter','new-mode','new-server']);
  const item=k=>scan.items.find(f=>f.key===k);
  assert.equal(item('new-depth').scope,'entry');
  assert.equal(item('new-depth').defaultValue,'42');
  assert.equal(item('new-server').scope,'server');
  assert.equal(item('new-mode').unresolved,true);
  assert.deepEqual(item('new-filter').options,['slow','fast']);
  assert.equal(item('future').uncertain,true);
  assert.equal(scan.missing.length,0);
});
test('dynamic values survive save, model overrides, downgrade and reselection',()=>{
  const profile = launch.blankProfile();
  profile.engine={'new-depth':'8','new-filter':'slow',future:true};
  profile.models.a={'new-depth':'20'};
  profile.server={'new-server':false,'new-mode':'503'};
  const p=launch.normalizeProfile(profile,['a'],scan);
  const models=[{id:'a',path:'a.basalt'}];
  const result=launch.compileConfig(p,models,scan);
  assert.equal(result.models[0]['new-depth'],20);
  assert.equal(result.engine['new-depth'],8);
  assert.equal(result.server['new-mode'],'503');
  assert.equal(result.server['new-server'],false);
  const old=discover({flags:'--kv',help:'  --kv N  test',serve:'  --port PORT  port'});
  const saved=launch.normalizeProfile(p,['a'],old);
  assert.deepEqual(launch.compileConfig(saved,models,old).engine,{});
  assert.deepEqual(launch.compileConfig(saved,models,scan),result);
  assert.throws(()=>launch.normalizeProfile({...p,engine:{'new-filter':'bad'}},['a'],scan));
  assert.throws(()=>launch.normalizeProfile({...p,server:{'new-depth':1}},['a'],scan));
});
test('versioned built-ins use the release scopes and validate values',()=>{
  assert.ok(['web-host','web-port','kv-pool','max-queue','queue-timeout','max-loaded-models','dmtp-weights'].every(key=>fields[key]));
  assert.ok([...newKeys].every(key=>fields[key]));
  const p=launch.blankProfile();
  p.server={'health-loading':'503','thinking-temperature':'0.5'};
  p.engine={'script-filter':'auto','conversation-cache-eviction':'value',drafter:'dmtp'};
  p.models.a={'vision-exe':'vision.exe','media-cache':true,'thinking-max-codeblocks':'5'};
  const result=launch.normalizeProfile(p,['a']);
  assert.equal(result.models.a['thinking-max-codeblocks'],5);
  assert.equal(result.server['thinking-temperature'],0.5);
  assert.throws(()=>launch.normalizeProfile({...p,server:{'health-loading':'404'}},['a']));
  assert.throws(()=>launch.normalizeProfile({...p,server:{'thinking-temperature':-1}},['a']));
});
test('preview builds the actual serve arguments and quotes paths without exposing the key',()=>{
  const args=launch.serveArgs({pythonPath:'app dir/python',resetTotals:true,key:'secret'},'run.json','key file');
  assert.deepEqual(args,['serve','--config','run.json','--python','app dir/python','--totals-reset','--api-key-file','key file']);
  const cmd=launch.commandLine("engine's dir/basalt.exe",args,true);
  assert.ok(cmd.startsWith("& 'engine''s dir/basalt.exe' serve"));
  assert.ok(!cmd.includes('secret'));
  assert.deepEqual(launch.serveArgs({},'run.json'),['serve','--config','run.json']);
});
test('missing commands still allow documentation-based discovery',()=>{
  const fallback=discover({},docs);
  assert.equal(fallback.missing.length,3);
  assert.equal(fallback.items.length,2);
  assert.deepEqual(fallback.unavailable,[]);
});
