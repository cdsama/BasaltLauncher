// Run with Electron. All file operations use a new temporary launcher directory.
const {app,dialog}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {releaseAssetLocation}=require('../src/catalog.cjs');
const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'launcher-cancel-'));
process.env.BASALT_LAUNCHER_DATA=root;
app.disableHardwareAcceleration();
const downloads=path.join(root,'downloads');
fs.mkdirSync(downloads);
fs.writeFileSync(path.join(root,'launcher.json'),JSON.stringify({autoCheck:false,autoStartService:false,modelDir:root}));
const tasks=['v0.12.0','v0.11.0','v0.10.0'].map((tag,i)=>{
  const asset={...releaseAssetLocation(tag),size:100,sha256:'a'.repeat(64)};
  const file=path.join(downloads,asset.name);
  fs.writeFileSync(file+'.part','partial');
  return {id:'release:'+tag,tag,kind:'release',phase:i===2?'error':'paused',asset,destination:file};
});
const record=path.join(root,'transfers.json');
fs.writeFileSync(record,JSON.stringify(tasks));
fs.writeFileSync(tasks[1].destination,'complete');
let answer=0;
dialog.showMessageBox=async(_win,opts)=>{assert.equal(opts.defaultId,0);return {response:answer};};
require('../src/engine.cjs').executableIn=async()=>null;
require('../src/engine-tools.cjs').signedAsset=async()=>tasks[0].asset;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
require('../src/download.cjs').download=async(_request,_asset,file,{signal,progress})=>{
  progress('downloading',7,100);
  signal.throwIfAborted();
  await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
  await delay(60);
  fs.appendFileSync(file+'.part','flush');
  signal.throwIfAborted();
};
const timer=setTimeout(()=>app.exit(2),20000);
app.once('browser-window-created',(_,win)=>{
  win.show=()=>{};
  const wc=win.webContents;
  wc.setBackgroundThrottling(false);
  wc.once('did-finish-load',async()=>{
    const js=code=>wc.executeJavaScript(code);
    const call=(name,...args)=>js('window.desktop['+JSON.stringify(name)+'](...'+JSON.stringify(args)+')');
    const phase=async task=>(await call('snapshot')).transfers.find(t=>t.id===task.id)?.phase;
    const wait=async(task,expected)=>{
      for(let i=0;i<50;i++){if(await phase(task)===expected)return;await delay(30);}
      throw Error('Unexpected state '+await phase(task));
    };
    try{
      await delay(750);
      const [active,paused,failed]=tasks;
      assert.equal(await phase(paused),'paused');
      await call('transfer:cancel-release',paused.id);
      assert.equal(await phase(paused),'paused');
      assert.ok(fs.existsSync(paused.destination+'.part'));
      answer=1;
      await call('release:install',active.tag);
      await wait(active,'downloading');
      await js("navigate('releases');true");
      await js("document.querySelector('#release-list [data-cmd=\"transfer:cancel-release\"][data-value=\"release:v0.12.0\"]').click();true");
      await wait(active,undefined);
      assert.ok(!fs.existsSync(active.destination+'.part'));
      await js("navigate('transfers');true");
      await js("document.querySelector('#transfer-list [data-cmd=\"transfer:cancel-release\"][data-value=\"release:v0.11.0\"]').click();true");
      await wait(paused,undefined);
      assert.ok(!fs.existsSync(paused.destination+'.part'));
      assert.equal(fs.readFileSync(paused.destination,'utf8'),'complete');
      assert.ok(fs.existsSync(failed.destination+'.part'));
      await call('transfer:cancel-release',failed.id);
      assert.ok(!fs.existsSync(failed.destination+'.part'));
      assert.deepEqual(JSON.parse(fs.readFileSync(record)),[]);
      console.log('PASS: dismissed prompt, active, paused, failed, isolated cleanup and persisted queue');
      clearTimeout(timer);
      app.exit(0);
    }catch(error){console.error(error);app.exit(1);}
  });
});
require('../src/main.cjs');
