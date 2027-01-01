// Optional integration check. Pass the extracted Basalt engine root.
const fs=require('node:fs/promises');
const path=require('node:path');
const {spawn,execFile}=require('node:child_process');
const {once}=require('node:events');
const net=require('node:net');
const engine=require('../src/engine.cjs');
const tools=require('../src/engine-tools.cjs');
const monitor=require('../src/monitor.cjs');
const bench=require('../src/benchmark.cjs');
async function main(){
  if(!process.argv[2])throw Error('Pass engine root');
  const root=path.resolve(process.argv[2]),exe=await engine.executableIn(root);
  const python=path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
  await fs.access(python);
  const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'basalt-isolated-'));
  const server=net.createServer();
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;
  await new Promise(done=>server.close(done));
  const url='http://127.0.0.1:'+port;
  const controller=new AbortController();
  const env={...process.env,CUDA_VISIBLE_DEVICES:'-1',NVIDIA_VISIBLE_DEVICES:'none',PYTHONDONTWRITEBYTECODE:'1',HOME:dir,USERPROFILE:dir,XDG_CACHE_HOME:dir,LOCALAPPDATA:dir,APPDATA:dir,UV_OFFLINE:'1'};
  const child=spawn(exe,['serve','--mock-engine','--python',python,'--host','127.0.0.1','--port',String(port)],{env,cwd:dir,windowsHide:true});
  let log='';
  for(const stream of [child.stdout,child.stderr])stream.on('data',s=>log=(log+s).slice(-1200));
  const done=once(child,'close');
  try{
    const rt={url,controller,modern:true,tag:'mock',maxPayloadMiB:16};
    const signal=AbortSignal.timeout(30000);
    let models;
    while(!models?.length){
      if(signal.aborted||child.exitCode!==null)throw Error('Mock failed '+log);
      await new Promise(r=>setTimeout(r,300));
      models=await engine.modelList(rt,signal).catch(()=>[]);
    }
    rt.alias=models[0].id;
    console.log(url,rt.alias);
    const stats=monitor.create();
    rt.instance='test';
    const sample=()=>tools.prometheus(rt,text=>{stats.record(rt,text);console.log('metrics',Object.keys(monitor.parse(text).models),text.split('\n').filter(s=>s.startsWith('basalt_generation_tokens_total')).slice(0,2));});
    await bench.run(rt,{kind:'short',output:8},null,signal);
    await sample();
    for(const kind of ['short','multi','parallel','switch']){
      const result=await bench.run(rt,{kind,repeat:1,warm:0,parallel:2,output:24},null,signal);
      console.log(kind,result.rows.length,result.rows[0].tokens);
    }
    await sample();
    console.log('usage',stats.read().usage);
    if(stats.read().usage[0]?.output!==192)throw Error('Unexpected token count');
    const slots=await fetch(url+'/slots',{signal}).then(r=>r.json());
    console.log('slot',monitor.slot((slots.slots||slots)[0]||{},0));
    if(process.argv[3]){
      const result={items:[]};
      await require('../src/parameter-discovery.cjs').compareSchema(result,root,{root:path.resolve(process.argv[3]),tag:'previous'});
      console.log('schema diff',result.comparison?.delta.length);
    }
  }finally{
    controller.abort();
    if(child.exitCode===null&&child.pid){
      if(process.platform==='win32')await new Promise(resolve=>execFile('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true},resolve));
      else child.kill();
    }
    await done;
    await fs.rm(dir,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
