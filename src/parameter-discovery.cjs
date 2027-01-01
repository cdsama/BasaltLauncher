const { fields } = require('./profile-options.cjs');
const { join } = require('node:path');
const { stat, readFile } = require('node:fs/promises');
const { createHash } = require('node:crypto');
const engine = require('./engine.cjs');

const keyPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const skip = new Set(('adapter base diag-tensor-link help version list-flags serve pack gpu-plan plan-reclaim-mib tokens tokens-file max-new greedy stop-eos eos-ids '+
  'gpu-only-full gpu-stages graph-only stats stage-timing no-capture no-pool image image-at image-pad-id prefill-until '+
  'spec-corrupt spec-oracle vision-external constructor prototype').split(' '));
const newKeys = new Set(('dmtp-weights web-host web-port max-loaded-models max-queue queue-timeout health-loading thinking-temperature thinking-max-codeblocks media-cache vision-exe script-filter '+
  'conversation-cache-prefault-mib conversation-cache-eviction conversation-cache-disk-min-tokens conversation-cache-disk-queue-mib').split(' '));

function parseHelp(text) {
  const result = new Map();
  let last;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:-\w,\s*)?--([a-z][\w-]*)(?=[\s,=]|$)(.*)$/.exec(line);
    if (m) {
      const parts = m[2].replace(/^=/,' ').split(/\s{2,}|\t/);
      last = { usage:parts.shift().trim(), detail:parts.join(' ').trim() };
      result.set(m[1],last);
    } else if (last && /^\s+\S/.test(line)) last.detail += ' '+line.trim();
    else last = null;
  }
  return result;
}

function tableRows(pages) {
  const rows = new Map();
  for (const [file,text] of pages) {
    if (!/^docs\/configuration\/.*\.md$/i.test(file)) continue;
    let settings = false;
    for (const line of text.split(/\r?\n/)) {
      if (/^\s*\|\s*Setting\s*\|\s*Where\s*\|/i.test(line)) { settings = true; continue; }
      if (!/^\s*\|/.test(line)) settings = false;
      if (!settings) continue;
      const [,names,where,range,def,...rest] = line.split(/(?<!\\)\|/).map(s=>s.trim());
      const scope = /^(server|engine|entry|model entry)\b/i.exec(where || '')?.[1]?.toLowerCase();
      if (!scope || !range) continue;
      for (const [,key] of names.matchAll(/\x60(?:--)?([a-z][a-z0-9-]+)\x60/g)) {
        rows.set(key,{file,scope:scope==='model entry'?'model':scope,range,def,detail:rest.join(' ').trim()});
      }
    }
  }
  return rows;
}

function discover({flags='',help='',serve=''}, pages = new Map()) {
  const listed = new Set([...flags.matchAll(/(?:^|\s)--([a-z][a-z0-9-]*)(?=\s|$)/g)].map(m=>m[1]));
  const cli = parseHelp(help);
  const server = parseHelp(serve);
  const rows = tableRows(pages);
  const keys = new Set([...listed,...cli.keys(),...server.keys(),...rows.keys()]);
  const items = [];
  const ignored = [];
  const unavailable = [];
  for (const key of newKeys) {
    if (fields[key].scope==='engine' ? listed.size && !listed.has(key) : server.size && !server.has(key)) unavailable.push(key);
  }
  for (const key of [...keys].sort()) {
    if (!keyPattern.test(key) || key.length>100 || Object.hasOwn(fields,key) ||
        (key.startsWith('no-') && (keys.has(key.slice(3)) || Object.hasOwn(fields,key.slice(3))))) continue;
    const doc = rows.get(key);
    const knownEngine = listed.has(key);
    const srv = server.has(key);
    if (skip.has(key) || (!doc && !srv && (/^(diag-|dump-)/.test(key) || (listed.size && !knownEngine)))) {
      ignored.push(key);
      continue;
    }
    const h = server.get(key) || cli.get(key);
    const usage = h?.usage || '';
    const detail = doc?.detail || h?.detail || '';
    const scope = doc?.scope || (knownEngine && !srv ? 'engine' : 'entry');
    const unresolved = !doc && (srv || !knownEngine);
    const range = doc?.range || usage;
    let options = /^\{([^{}]+)\}$/.exec(usage)?.[1].split(',');
    if (!options && /^[\w.-]+(?:\|[\w.-]+)+$/.test(usage)) options = usage.split('|');
    if (!options && doc && /^\x60[^\x60]+\x60(?:(?:,\s*| or )\x60[^\x60]+\x60)+$/.test(range)) {
      options = [...range.matchAll(/\x60([^\x60]+)\x60/g)].map(m=>m[1]);
    }
    const type = options ? 'choice' : /^(switch|boolean|bool)$/i.test(range) ||
      (h && !usage && h.detail && !range) || keys.has('no-'+key) ? 'flag'
      : /^(integer|int|N|INT|MiB|tokens|cells)$/.test(range) ? 'integer'
      : /^(number|float|FLOAT|F)$/.test(range) ? 'number' : 'text';
    const def = doc?.def || /\bdefault(?:s to|:)?\s+([-\w.]+)/i.exec(detail)?.[1];
    const sources = [doc && '配置文档',srv && 'serve --help',knownEngine && '--list-flags',cli.has(key) && '--help'].filter(Boolean);
    items.push({key,scope,unresolved,type,options,discovered:true,source:sources.join(' · '),
      where:unresolved ? ['待确认'] : [scope], defaultValue:def?.replaceAll('\x60','') || '未说明',
      range:range || (type==='flag'?'On / Off':'未说明'),description:detail || '引擎仅列出了参数名，请确认用途、取值和适用范围后再设置。',
      path:doc?.file, uncertain:!doc || !h && !range});
  }
  const missing = [!listed.size && '--list-flags',!cli.size && '--help',!server.size && 'serve --help'].filter(Boolean);
  return {items,unavailable,ignored,missing,engineCount:listed.size,serverCount:server.size};
}

async function scan(root,tag,pages,dir,write,force=false) {
  const binary = await engine.executableIn(root);
  if (!binary) return discover({},pages);
  const stamps = await Promise.all([binary,join(root,'serve','config.py'),join(root,'.venv','.basalt-desktop-ready')]
    .map(path=>stat(path).then(s=>[s.size,s.mtimeMs],()=>null)));
  const signature = createHash('sha256').update(JSON.stringify([root,stamps])).digest('hex');
  const path = join(dir,'parameter-help-'+tag+'.json');
  if (!force) {
    const stored = await readFile(path,'utf8').then(JSON.parse).catch(()=>null);
    if (stored?.signature===signature && stored.raw) return discover(stored.raw,pages);
  }
  const env = await engine.engineEnvironment();
  const errors = [];
  const run = args => engine.run(binary,args,{cwd:root,env,timeout:12000,capture:512000,includeStderr:true})
    .catch(error=>{ errors.push(args.join(' ')+' · '+error.message.slice(-240)); return ''; });
  const [flags,help,serve] = await Promise.all([run(['--list-flags']),run(['--help']),run(['serve','--help'])]);
  const raw = {flags,help,serve};
  const result = discover(raw,pages);
  if (!result.missing.length) await write(path,JSON.stringify({signature,raw})).catch(()=>{});
  return {...result,errors};
}

async function metadata(root) {
  const dir = join(root,'docs','configuration');
  const [schema, doc] = await Promise.all(['basalt_config.schema.json','index.md'].map(file=>readFile(join(dir,file),'utf8').catch(()=>'')));
  if (!schema) return null;
  const spec = JSON.parse(schema);
  const rows = tableRows(new Map([['docs/configuration/index.md',doc]]));
  const result = {};
  for (const [scope,section] of Object.entries({server:spec.properties?.server,entry:spec.$defs?.modelSettings,engine:spec.$defs?.engineFlags})) {
    for (const [key,rule] of Object.entries(section?.properties || {})) {
      if (!keyPattern.test(key) || key==='api-key' || key==='model') continue;
      const row = rows.get(key);
      result[key] = {scope,type:rule.type || rule.anyOf,options:rule.enum,range:row?.range,defaultValue:row?.def,description:rule.description};
    }
  }
  return result;
}
async function compareSchema(scan, root, previous) {
  const current = await metadata(root);
  if (!current) return;
  const old = previous && await metadata(previous.root);
  if (old) {
    const delta = [];
    for (const key of new Set([...Object.keys(current),...Object.keys(old)])) {
      if (!old[key] || !current[key]) delta.push({key,kind:old[key]?'已移除':'新增',before:old[key]?.range||old[key]?.type,after:current[key]?.range||current[key]?.type});
      else for (const [field,kind] of Object.entries({scope:'范围',type:'类型',options:'选项',range:'可选值',defaultValue:'默认值'})) {
        if (JSON.stringify(old[key][field])!==JSON.stringify(current[key][field]))
          delta.push({key,kind,before:old[key][field],after:current[key][field]});
      }
    }
    scan.comparison = {tag:previous.tag,delta};
  }
  for (const [key,rule] of Object.entries(current)) {
    if (Object.hasOwn(fields,key) || skip.has(key) || /^(diag-|dump-)/.test(key)) continue;
    let item = scan.items.find(i=>i.key===key);
    if (!item) { item={key,discovered:true,type:'text'};scan.items.push(item); }
    Object.assign(item,{scope:rule.scope,where:[rule.scope],unresolved:false,source:'Schema',
      description:rule.description || item.description || key,defaultValue:rule.defaultValue || item.defaultValue || '未说明',
      range:rule.range || rule.options?.join(' / ') || item.range || '未说明'});
    if (rule.options?.every(v=>typeof v==='string')) Object.assign(item,{type:'choice',options:rule.options});
    else if (rule.type==='boolean') item.type='flag';
  }
}
module.exports = { compareSchema, discover,scan,parseHelp,newKeys };
