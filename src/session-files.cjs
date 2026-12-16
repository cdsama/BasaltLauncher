const { readFile, mkdir, readdir, unlink, stat } = require('node:fs/promises');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');

const valid = /^(session|trace)-[0-9a-f-]{36}\.json$/;
function sessionFiles(legacy, write) {
  const root = legacy + '.d';
  const index = join(root, 'index.json');
  const read = async path => JSON.parse(await readFile(path, 'utf8'));
  const asset = name => {
    if (!valid.test(name)) throw new Error('无效的会话文件名');
    return join(root, name);
  };
  let entries = [];
  let prefs = { record: true, reasoning: true, days: 0 };
  const refs = list => new Set(list.flatMap(e => [e.file, ...e.traces]));
  const put = async (kind, data) => {
    const name = kind + '-' + randomUUID() + '.json';
    await write(asset(name), JSON.stringify(data));
    return name;
  };
  const hydrate = async item => item.turns ? item : read(asset(item.file));
  const timeline = async turn => turn.traceFile ? read(asset(turn.traceFile)) : turn.timeline;
  async function save(next, previous, options = prefs) {
    const rows = [];
    const byId = new Map(entries.map(row => [row.id, row]));
    const unchanged = new Set(previous);
    for (let i = 0; i < next.sessions.length; i++) {
      let s = next.sessions[i];
      let row = byId.get(s.id);
      if (!row || !unchanged.has(s)) {
        s = await hydrate(s);
        const turns = [];
        for (const turn of s.turns) {
          if (!turn.timeline) { turns.push(turn); continue; }
          const { timeline, ...rest } = turn;
          turns.push({ savedAt: timeline.find(event => event.time)?.time || Date.now(), ...rest, traceFile: await put('trace', timeline) });
        }
        s = { ...s, turns };
        const { id, title, branch } = s;
        row = { id, title, branch, file: await put('session', s), traces: turns.map(t => t.traceFile).filter(Boolean) };
      }
      rows.push(row);
      next.sessions[i] = s.id === next.current ? await hydrate(s) : row;
    }
    // Publish the new index last. Branches may share immutable trace files.
    await write(index, JSON.stringify({ sessions: rows, current: next.current, prefs: options }));
    const keep = refs(rows);
    const obsolete = [...refs(entries)].filter(name => !keep.has(name));
    entries = rows;
    prefs = options;
    for (const name of obsolete) await unlink(asset(name)).catch(() => {});
  }
  async function load() {
    await mkdir(root, { recursive: true });
    let data;
    try { data = await read(index); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      try { return { legacy: await read(legacy) }; }
      catch (err) { if (err.code !== 'ENOENT') throw err; return { legacy: { sessions: [] } }; }
    }
    entries = data.sessions;
    prefs = { ...prefs, ...data.prefs };
    const sessions = [...entries];
    const i = sessions.findIndex(s => s.id === data.current);
    if (i < 0) throw new Error('会话索引缺少当前会话');
    sessions[i] = await hydrate(sessions[i]);
    const keep = refs(entries);
    for (const name of await readdir(root)) {
      if (valid.test(name) && !keep.has(name)) await unlink(asset(name)).catch(() => {});
    }
    return { sessions, current: data.current };
  }
  async function info() {
    let bytes = 0, traces = 0;
    const names = [...refs(entries)];
    for (let i = 0; i < names.length; i += 32) {
      await Promise.all(names.slice(i, i + 32).map(async name => {
        const size = (await stat(asset(name))).size;
        bytes += size;
        if (name.startsWith('trace-')) traces += size;
      }));
    }
    const backup = await stat(legacy).catch(() => null);
    return { bytes, traces, count: entries.length, prefs, backup: backup?.size || 0 };
  }
  return { save, load, hydrate, timeline, info, preferences: () => prefs, removeBackup: () => unlink(legacy) };
}
module.exports = { sessionFiles };
