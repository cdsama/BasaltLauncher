const { readFile, readdir, lstat } = require('node:fs/promises');
const { isIP } = require('node:net');
const { resolve, join } = require('node:path');
const { fields, mainOnly } = require('./profile-options.cjs');

function blankProfile() {
  return { schema: 2, server: {}, engine: {}, models: {}, cli: {}, extraModels: [] };
}

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function migrateProfile(previous, modelId) {
  if (previous?.schema === 2) return previous;
  const next = blankProfile();
  if (!previous) return next;
  const advanced = JSON.parse(previous.advanced || '{}');
  next.server = { ...record(advanced.server) };
  next.engine = { ...record(advanced.engine) };
  if (Object.hasOwn(previous, 'port')) next.server.port = Number(previous.port);
  if (Object.hasOwn(previous, 'lazy')) next.server.lazy = Boolean(previous.lazy);
  const entry = { ...record(advanced.model) };
  for (const [oldKey, key] of Object.entries({
    alias: 'alias', gpu: 'gpu', gpuMode: 'gpu-mode', context: 'max-context', kv: 'kv',
    maxRunning: 'max-running', vision: 'vision'
  })) {
    if (previous[oldKey] !== '' && previous[oldKey] != null) {
      entry[key] = ['context', 'maxRunning'].includes(oldKey) ? Number(previous[oldKey]) : previous[oldKey];
    }
  }
  if (modelId && Object.keys(entry).length) next.models[modelId] = entry;
  return next;
}

function scopes(field) {
  return field.scope === 'model' ? ['model']
    : ['entry', 'engine'].includes(field.scope) ? ['engine', 'model'] : [field.scope];
}

function normalizeHost(value) {
  const host = value.startsWith('[') && value.endsWith(']') ? value.slice(1, -1) : value;
  if (isIP(host) || /^(?!-)(?:[a-z0-9]+(?:-+[a-z0-9]+)*)(?:\.[a-z0-9]+(?:-+[a-z0-9]+)*)*\.?$/i.test(host)) return host;
  return '';
}

function normalizeValue(key, raw, option = fields[key]) {
  if (key==='kv-resident' && ['auto','host'].includes(raw)) return raw;
  if (!option) return raw;
  const fail = () => { throw new Error(key + ' 的取值无效。可用值或范围：' + option.range); };
  if (key === 'peer-reserve-mib') {
    const parts = Array.isArray(raw) ? raw : String(raw).split(',');
    if (!parts.length || !parts.every(x=>/^\d+$/.test(String(x).trim()) && Number.isSafeInteger(Number(x)))) return fail();
    return parts.length===1 && !Array.isArray(raw) ? Number(parts[0]) : parts.map(Number);
  }
  if (key === 'kv-pool') {
    const v = String(raw).trim();
    if (['on','true'].includes(v)) return true;
    if (['off','false'].includes(v)) return false;
    if (v === 'full' || /^[1-9]\d*[kKmM]$/.test(v)) return v;
    if (/^[1-9]\d*$/.test(v) && Number.isSafeInteger(+v)) return +v;
    throw new Error('kv-pool 需要 on、full 或正整数 Token 数（如 32k）。');
  }
  if (option.type === 'list') {
    if (!Array.isArray(raw) || !raw.length || raw.some(value => typeof value !== 'string' || !value.trim())) return fail();
    return raw.map(value => value.trim());
  }
  if (option.type === 'flag') {
    if (raw === true || raw === 'true') return true;
    if (raw === false || raw === 'false') return false;
    return fail();
  }
  const value = String(raw ?? '').trim();
  if (!value || /[\x00\r\n]/.test(value)) return fail();
  if (option.format === 'host') return normalizeHost(value) || fail();
  if (option.format === 'gpu') return /^(?:all|\d+(?:\s*,\s*\d+)*)$/.test(value) ? value.replace(/\s+/g, '') : fail();
  if (option.format === 'shares') {
    const shares = value.split(',').map(part => Number(part.trim()));
    return shares.every(part => Number.isFinite(part) && part > 0) ? shares.join(',') : fail();
  }
  if (option.format === 'layers') {
    const match = /^(\d+)\s+(\d+)$/.exec(value);
    return match && Number(match[1]) > 0 && Number(match[2]) >= Number(match[1]) ? match.slice(1).join(' ') : fail();
  }
  if (option.options?.includes(value)) {
    if (option.numericOptions) return Number(value);
    if (option.type === 'mixed' && (value === 'true' || value === 'false')) return value === 'true';
    return value;
  }
  if (option.type === 'choice') {
    if (option.prefix && value.startsWith(option.prefix) && /^\d+$/.test(value.slice(option.prefix.length))) return value;
    return fail();
  }
  if (['number', 'integer', 'mixed'].includes(option.type)) {
    const number = Number(value);
    if (!Number.isFinite(number) || ((option.type === 'integer' || option.whole) && !Number.isSafeInteger(number))
        || (option.min != null && (option.exclusiveMin ? number <= option.min : number < option.min))
        || (option.max != null && number > option.max)) return fail();
    return option.stringNumber ? String(number) : number;
  }
  return value;
}

function normalizeBlock(input, scope, discovered) {
  const output = {};
  for (const [key, value] of Object.entries(record(input))) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key) || key === 'api-key' || key === 'model') {
      throw new Error('此配置块不能保存 ' + key + '。');
    }
    if (value == null) continue;
    if (fields[key] && !scopes(fields[key]).includes(scope)) throw new Error(key + ' 不适用于该配置范围。');
    if (scope === 'cli' && !fields[key]) throw new Error('未识别的命令行配置项：' + key);
    const item = discovered.get(key);
    if (item && !item.unresolved && !scopes(item).includes(scope)) throw new Error(key + ' 不适用于该配置范围。');
    output[key] = item?.uncertain && item.type === 'text' ? value : normalizeValue(key,value,fields[key] || item);
  }
  return output;
}

function normalizeProfile(input, modelIds, scan) {
  const discovered = new Map(scan?.items.map(item=>[item.key,item]));
  const profile = blankProfile();
  const ids = new Set(modelIds);
  for (const scope of ['server', 'engine', 'cli']) profile[scope] = normalizeBlock(input[scope], scope, discovered);
  for (const [id, options] of Object.entries(record(input.models))) {
    if (ids.has(id)) profile.models[id] = normalizeBlock(options, 'model',discovered);
  }
  if(input.adapters?.length) profile.adapters=require("./adapters.cjs").normalize(input.adapters);
  const previous = Array.isArray(input.discovered) ? input.discovered : [];
  const keys = new Set([profile.engine,profile.server,...Object.values(profile.models)].flatMap(Object.keys));
  const tracked = [...keys].filter(k=>!fields[k] && (discovered.has(k) || previous.includes(k)));
  if (tracked.length) profile.discovered = tracked;
  if (Array.isArray(input.extraModels)) profile.extraModels = [...new Set(input.extraModels.filter(id => ids.has(id)))];
  return profile;
}

function unavailableKeys(profile, scan) {
  const keys = new Set(scan?.unavailable || []);
  if (scan && !scan.missing.length) {
    for (const key of profile.discovered || []) if (!fields[key] && !scan.items.some(f=>f.key===key)) keys.add(key);
  }
  return keys;
}

function compileConfig(profile, models, scan) {
  const unavailable = unavailableKeys(profile,scan);
  const filter = block => Object.fromEntries(Object.entries(block || {}).filter(([key])=>!unavailable.has(key)));
  const engine=filter(profile.engine);
  const globalTerse=engine.terse;
  delete engine.terse;
  return {
    version: 2,
    models: models.map(model => {
      const entry={ ...filter(profile.models[model.id]), model: resolve(model.path) };
      if(model.qwen4 ?? /qwen4/i.test(model.name || require('node:path').basename(model.path))){
        if(entry.terse==null && globalTerse!=null)entry.terse=globalTerse;
      }else delete entry.terse;
      return entry;
    }).concat(require("./adapters.cjs").normalize(profile.adapters || [])),
    engine,
    server: filter(profile.server)
  };
}

function undocumentedFields(profile, models, documentation) {
  if (documentation?.status !== 'available') return [];
  const blocks = [profile.server, profile.engine, profile.cli, ...models.map(model => record(profile.models[model.id]))];
  return [...new Set(blocks.flatMap(block => Object.keys(block)
    .filter(key => mainOnly.has(key) && !Object.hasOwn(documentation.matches, key))))];
}

const docPatterns = Object.keys(fields).map(key => {
  const flag = '(?<![\\w./-])--(?:no-)?' + key + '(?![\\w/-]|\\.[\\w])';
  const inline = '`+(?:--)?' + key + '(?=[`:=]|[ \\t]*`)';
  const property = '(?:^|[\\s{,])(?:["\']' + key + '["\']|' + key + ')[ \\t]*[:=]';
  const heading = '^\\s{0,3}#{1,6}[ \\t]+(?:--)?' + key + '(?=$|[ \\t:])';
  const cell = '^[ \\t]*\\|[ \\t]*(?:--)?' + key + '(?=[ \\t,|])';
  const patterns = [flag, inline, property, heading, cell];
  if (key.includes('-')) patterns.push('(?<![\\w./#-])' + key + '(?![\\w/-]|\\.[\\w])');
  if (key === 'resident-budget-gib') patterns.push('`resident`');
  const mention = new RegExp(patterns.join('|'), 'm');
  return [key, mention];
});

function documentedFields(markdown) {
  return docPatterns.filter(([, mention]) => mention.test(markdown)).map(([key]) => key);
}

async function readReleaseDocumentation(root) {
  const matches = {};
  const where = {};
  const pages = new Map();
  let readCount = 0;
  let docsIncomplete = false;

  async function scanFile(relative) {
    try {
      const content = await readFile(join(root, relative), 'utf8');
      pages.set(relative, content);
      if (!content.trim()) return;
      readCount++;
      if (/\.(?:md|markdown)$/i.test(relative)) {
        for (const key of documentedFields(content)) (matches[key] ??= []).push(relative);
        if (/^docs\/configuration\/index\.(?:md|markdown)$/i.test(relative)) {
          let table = false;
          for (const line of content.split(/\r?\n/)) {
            if (/^\s*\|\s*Setting\s*\|\s*Where\s*\|/i.test(line)) { table = true; continue; }
            if (!/^\s*\|/.test(line)) table = false;
            if (!table) continue;
            const [, names, column] = line.split('|');
            if (!column) continue;
            const tags = column.split(',').map(tag => tag.replace(/`|\s*\(.*\)/g, '').trim().toLowerCase()).filter(Boolean);
            for (const [, key] of names.matchAll(/`([a-z][a-z0-9-]*)`/g)) if (fields[key] && tags.length) where[key] = tags;
          }
        }
      }
    } catch { docsIncomplete = true; }
  }

  async function scanDocs(relative) {
    let children;
    try {
      if (!(await lstat(join(root, relative))).isDirectory()) {
        docsIncomplete = true;
        return;
      }
      children = await readdir(join(root, relative), { withFileTypes: true });
    } catch {
      docsIncomplete = true;
      return;
    }
    for (const child of children) {
      const path = relative + '/' + child.name;
      if (child.isDirectory()) await scanDocs(path);
      else if (child.isFile() && /\.(?:md|markdown|txt|json|ya?ml)$/i.test(child.name)) await scanFile(path);
    }
  }

  await scanDocs('docs');
  if (!readCount) docsIncomplete = true;
  const rootEntries = await readdir(root, { withFileTypes: true }).catch(() => {
    docsIncomplete = true;
    return [];
  });
  for (const entry of rootEntries) {
    if (entry.isFile() && /\.(?:md|markdown)$/i.test(entry.name)) await scanFile(entry.name);
  }
  const status = !readCount ? 'unavailable' : docsIncomplete ? 'partial' : 'available';
  return { status, matches, where, pages };
}

function listenSettings(profile) {
  const host = profile.server.host || '127.0.0.1';
  const port = profile.server.port ?? 8080;
  const loopback = /^127\.(?:\d+\.){2}\d+$/.test(host) || host === '::1' || /^localhost\.?$/i.test(host);
  const connect = host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host;
  return { host, port, loopback, url: 'http://' + (isIP(connect) === 6 ? '[' + connect + ']' : connect) + ':' + port };
}

function serveArgs(plan,configFile,liveKeyFile) {
  const args = ['serve','--config',configFile];
  if (plan.config?.server?.['mock-engine'] && !plan.config.models.length) {
    args.splice(1);
    for (const [key,value] of Object.entries(plan.config.server)) {
      if (typeof value === 'boolean') { if (value) args.push('--'+key); }
      else for (const v of [].concat(value)) args.push('--'+key,String(v));
    }
  }
  if (plan.pythonPath) args.push('--python',plan.pythonPath);
  if (plan.resetTotals) args.push('--totals-reset');
  if (plan.keyPath || plan.key) args.push('--api-key-file',plan.keyPath || liveKeyFile);
  return args;
}

function commandLine(executable,args,windows = process.platform==='win32') {
  const quote = value => "'" + String(value).replaceAll("'",windows ? "''" : "'\\''") + "'";
  return (windows ? '& ' : '') + [executable,...args].map(value=>/^[-a-zA-Z0-9_.]+$/.test(value)?value:quote(value)).join(' ');
}

module.exports = { serveArgs, commandLine, unavailableKeys, blankProfile, migrateProfile, scopes, normalizeProfile, compileConfig, undocumentedFields, readReleaseDocumentation, listenSettings };
