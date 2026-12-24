const { readFile } = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

// Basalt accepts // outside JSON strings, including comments following a value.
function parse(text) {
  const comments = [];
  const json = text.replace(/^\uFEFF/,'').replace(/"(?:\\.|[^"\\])*"|\/\/[^\r\n]*/g, token=>{
    if (token[0]==='"') return token;
    comments.push(token);
    return '';
  });
  return {config:JSON.parse(json),comments};
}
function differences(before,after,path='') {
  if (isDeepStrictEqual(before,after)) return [];
  if (before && after && typeof before==='object' && typeof after==='object') {
    return [...new Set([...Object.keys(before),...Object.keys(after)])].flatMap(k=>
      differences(Object.hasOwn(before,k)?before[k]:undefined,Object.hasOwn(after,k)?after[k]:undefined,path?path+'.'+k:k));
  }
  const show = v => v===undefined?'未设置':/key|password|token|secret|auth/i.test(path)?'••••':JSON.stringify(v).slice(0,150);
  return [path+'   '+show(before)+' → '+show(after)];
}
const digest = text=>createHash('sha256').update(text).digest('hex');
const read = path=>readFile(path,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
function configSync(file,write) {
  const marker = file+'.launcher';
  async function check() {
    const [text,baseline] = await Promise.all([read(file),read(marker)]);
    if (text===null || baseline===null || text===baseline) return null;
    let changes;
    try {changes=differences(parse(baseline).config,parse(text).config);}
    catch {changes=['文件不是有效的 Basalt JSON 配置，请修正后重新检查。'];}
    return {changes:changes.length?changes:['仅注释或格式有变化'],revision:digest(text)};
  }
  async function accept(revision,apply) {
    const text=await read(file);
    if (text===null || digest(text)!==revision) throw new Error('文件已再次修改，请重新查看差异。');
    await write(file+'.'+Date.now()+'.bak',text);
    if (apply) await apply(parse(text).config);
    await write(marker,text);
  }
  async function generate(config,preserve=true) {
    if (await check()) throw new Error('检测到外部修改，已暂停启动。请在启动配置中处理文件差异。');
    const original = await read(file);
    let text = JSON.stringify(config,null,2);
    if (original && preserve) {
      try {
        const prior = parse(original);
        if (isDeepStrictEqual(prior.config,config)) text=original;
        else if (prior.comments.length) text=prior.comments.join('\n')+'\n'+text;
      } catch { /* The acknowledged original is backed up below. */ }
    }
    if (original!==text) {
      if (original && await read(marker)===null) await write(file+'.before-sync.bak',original);
      if (await read(file)!==original) throw new Error('配置在启动前发生变化，请重新检查。');
      await write(file,text);
    }
    await write(marker,text);
  }
  return {check,accept,generate};
}
module.exports = {configSync,parse,differences};
