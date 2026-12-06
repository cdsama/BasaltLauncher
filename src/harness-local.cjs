const { createHash, randomUUID } = require('node:crypto');
const { lstat, mkdir, open, readdir, realpath, rename, rmdir, stat, link, unlink } = require('node:fs/promises');
const { basename, dirname, extname, isAbsolute, join, relative } = require('node:path');

const textTypes = new Set('.txt .md .markdown .json .jsonl .yml .yaml .csv .tsv .toml .ini .xml .html .htm .css .js .cjs .mjs .ts .tsx .jsx .py .rs .go .java .c .cpp .h .cs .sql .log .sh .ps1 .bat .vue .svelte .svg'.split(' '));
const namedText = new Set(['README', 'LICENSE', 'Dockerfile', 'Makefile']);
const privateName = name => /^\.|(?:^|[._-])(?:env|secret|secrets|credentials?|token|passwords?|private[_-]?key)(?:[._-]|$)/i.test(name);
const ignoredDirs = new Set(['node_modules', 'vendor', 'dist', 'build', '__pycache__']);
const editableLimit = 256 * 1024;

function pathParts(value = '.') {
  if (typeof value !== 'string' || !value.trim() || value.length > 450 || isAbsolute(value) || /[:\x00-\x1f<>"|?*]/.test(value)) {
    throw new Error('请输入工作区内的相对路径。');
  }
  const paths = value.split(/[\\/]/).filter(part => part && part !== '.');
  if (paths.some(part => privateName(part) || /[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part))) {
    throw new Error('路径包含隐藏、保留或敏感名称。');
  }
  return paths;
}

async function fileInfo(path) {
  const info = await lstat(path).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (info?.isSymbolicLink()) throw new Error('工作区工具不能跟随符号链接。');
  return info;
}

async function workspacePath(workspace, path = '.', missing) {
  if (!workspace) throw new Error('请先选择测试工作区。');
  const root = await realpath(workspace);
  const parts = pathParts(path);
  const name = parts.join('/') || '.';
  let target = root;
  let info = await stat(root);
  for (const [index, part] of parts.entries()) {
    if (!info?.isDirectory() && missing === 'any') return { root, target: join(root, ...parts), info: null, name };
    if (!info?.isDirectory()) throw new Error('上一级目录不存在。');
    target = join(target, part);
    info = await fileInfo(target);
    if (!info && missing === 'any') return { root, target: join(root, ...parts), info: null, name };
    if (!info && !(missing === 'last' && index === parts.length - 1)) throw new Error('文件或目录不存在 · ' + path);
  }
  return { root, target, info, name };
}

function isText(path) {
  return textTypes.has(extname(path).toLowerCase()) || namedText.has(basename(path));
}

async function readText(path, limit, requireWhole = false) {
  const file = await open(path, 'r');
  try {
    const info = await file.stat();
    if (!info.isFile()) throw new Error('请选择普通文本文件。');
    if (requireWhole && info.size > limit) throw new Error('文件超过文本编辑大小限制。');
    const { buffer, bytesRead } = await file.read({ buffer: Buffer.alloc(Math.min(limit, info.size)), position: 0 });
    const bytes = buffer.subarray(0, bytesRead);
    if (bytes.includes(0)) throw new Error('工具仅支持 UTF-8 文本文件。');
    const text = requireWhole ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) : bytes.toString('utf8');
    return { text, truncated: info.size > bytesRead, info };
  } finally { await file.close(); }
}

async function readExcerpt(path, limit) {
  const { text, truncated } = await readText(path, limit);
  return text + (truncated ? '\n[Excerpt truncated]' : '');
}

const directoryPageSize = 500;

async function list(workspace, { path, offset = 0, limit = directoryPageSize } = {}, outputLimit = Infinity) {
  const { target, info, name } = await workspacePath(workspace, path);
  if (!info.isDirectory()) throw new Error('路径不是文件夹。');
  const entries = (await readdir(target, { withFileTypes: true })).filter(entry => !privateName(entry.name) && !entry.isSymbolicLink())
    .sort((a, b) => {
      const folderOrder = Number(b.isDirectory()) - Number(a.isDirectory());
      return folderOrder || a.name.localeCompare(b.name) || (a.name < b.name ? -1 : a.name === b.name ? 0 : 1);
    });
  const total = entries.length;
  const start = Math.min(offset, total);
  const page = { directory: name, offset: start, total, next_offset: null, entries: [] };
  // Budget for the JSON envelope and cursor before adding complete names.
  const cursorReserve = Math.max(0, String(total).length - 'null'.length);
  let remaining = outputLimit - JSON.stringify(page).length - cursorReserve;
  for (const entry of entries.slice(start, start + limit)) {
    const label = entry.name + (entry.isDirectory() ? '/' : '');
    const cost = JSON.stringify(label).length + Number(page.entries.length > 0);
    if (cost > remaining) break;
    page.entries.push(label);
    remaining -= cost;
  }
  const end = start + page.entries.length;
  if (end < total) {
    if (end === start) throw new Error('当前工具输出预算不足以返回一个完整文件名。');
    page.next_offset = end;
  }
  return page;
}

async function readRange(workspace, { path, start_line = 1, max_lines = 100 }) {
  const { target } = await workspacePath(workspace, path);
  if (!isText(target)) throw new Error('请选择支持的文本文件类型。');
  const { text, truncated } = await readText(target, editableLimit);
  const lines = text.split(/\r?\n/);
  const rows = lines.slice(start_line - 1, start_line + max_lines - 1);
  return { path, start_line, text: rows.join('\n').slice(0, 7500), truncated: truncated || start_line + rows.length <= lines.length || rows.join('\n').length > 7500 };
}

async function createDirectory(workspace, path, signal) {
  const parts = pathParts(path);
  const { root } = await workspacePath(workspace);
  const created = [];
  let directory = root;
  try {
    for (const part of parts) {
      signal.throwIfAborted();
      directory = join(directory, part);
      const info = await fileInfo(directory);
      if (info?.isDirectory()) continue;
      if (info) throw new Error('同名文件已经存在。');
      await mkdir(directory);
      created.push(directory);
    }
  } catch (error) {
    for (const item of created.reverse()) await rmdir(item).catch(() => {});
    throw error;
  }
  return { directory: parts.join('/') || '.', created: created.map(item => relative(root, item)) };
}

async function stageText(target, text, mode, signal, commit) {
  const staging = join(dirname(target), '.basalt-edit-' + randomUUID());
  const file = await open(staging, 'wx', mode);
  try {
    try { await file.writeFile(text, { encoding: 'utf8', signal }); }
    finally { await file.close(); }
    signal.throwIfAborted();
    await commit(staging);
  } finally { await unlink(staging).catch(() => {}); }
}

async function writeText(workspace, { path, content }, signal) {
  const { target, info, name } = await workspacePath(workspace, path, 'last');
  if (!isText(target)) throw new Error('请选择支持的文本文件扩展名。');
  if (info) throw new Error('目标已存在。请使用 edit_file 修改，或另选文件名。');
  await stageText(target, content, 0o666, signal, staging => link(staging, target));
  return { path: name, bytes: Buffer.byteLength(content), operation: 'created' };
}

async function editText(workspace, { path, old_text, new_text }, signal) {
  const { target, name } = await workspacePath(workspace, path);
  if (!isText(target)) throw new Error('请选择支持的文本文件类型。');
  const { text, info } = await readText(target, editableLimit, true);
  const index = text.indexOf(old_text);
  if (index < 0) throw new Error('没有找到要修改的原文。请重新读取文件。');
  if (text.indexOf(old_text, index + old_text.length) >= 0) throw new Error('原文出现多次，请加入相邻内容以唯一定位。');
  const next = text.slice(0, index) + new_text + text.slice(index + old_text.length);
  if (Buffer.byteLength(next) > editableLimit) throw new Error('修改后的文件超过文本编辑大小限制。');
  await stageText(target, next, info.mode & 0o777, signal, async staging => {
    const latest = await fileInfo(target);
    if (!latest || latest.ino !== info.ino || latest.dev !== info.dev || latest.size !== info.size || latest.mtimeMs !== info.mtimeMs) {
      throw new Error('文件在修改期间已变化，请重新读取后再试。');
    }
    await rename(staging, target);
  });
  return { path: name, bytes: Buffer.byteLength(next), operation: 'edited' };
}

async function renameFiles(workspace, entries, signal) {
  const seenFrom = new Set();
  const seenTo = new Set();
  const pairs = [];
  for (const entry of entries) {
    const from = await workspacePath(workspace, entry.from);
    const to = await workspacePath(workspace, entry.to, 'last');
    const sourceKey = process.platform === 'win32' ? from.name.toLowerCase() : from.name;
    const targetKey = process.platform === 'win32' ? to.name.toLowerCase() : to.name;
    if (!from.info.isFile() || to.info || seenFrom.has(sourceKey) || seenTo.has(targetKey)) {
      throw new Error('批量重命名需要普通文件、互不重复的路径及尚不存在的目标 · ' + entry.from + ' → ' + entry.to);
    }
    seenFrom.add(sourceKey);
    seenTo.add(targetKey);
    pairs.push({ from: from.target, to: to.target });
  }
  const linked = [];
  const moved = [];
  try {
    for (const pair of pairs) {
      signal.throwIfAborted();
      await link(pair.from, pair.to);
      linked.push(pair);
    }
    for (const pair of linked) {
      await unlink(pair.from);
      moved.push(pair);
    }
  } catch (error) {
    const retained = new Set();
    for (const pair of moved) {
      try { await link(pair.to, pair.from); } catch { retained.add(pair.to); }
    }
    for (const pair of linked) if (!retained.has(pair.to)) await unlink(pair.to).catch(() => {});
    if (retained.size) throw new Error('重命名中断，以下目标文件保留了数据：' + [...retained].map(item => basename(item)).join('、'));
    throw error;
  }
  return { renamed: entries };
}

async function searchText(workspace, path, query, signal) {
  const { root, target, info } = await workspacePath(workspace, path);
  const found = [];
  let checked = 0;
  let visited = 0;
  const needle = query.toLowerCase();
  const pending = [{ path: target, info }];
  while (pending.length && visited++ < 500 && found.length < 20) {
    signal.throwIfAborted();
    const entry = pending.pop();
    if (entry.info.isDirectory()) {
      const children = await readdir(entry.path, { withFileTypes: true });
      pending.push(...children.filter(child => !privateName(child.name) && !ignoredDirs.has(child.name) && !child.isSymbolicLink())
        .slice(0, 300).reverse().map(child => ({ path: join(entry.path, child.name), info: child })));
    } else if (entry.info.isFile() && isText(entry.path)) {
      const { text } = await readText(entry.path, 65536).catch(() => ({ text: '' }));
      checked++;
      const lines = text.split(/\r?\n/);
      for (const [index, line] of lines.entries()) {
        if (line.toLowerCase().includes(needle)) found.push({ path: relative(root, entry.path), line: index + 1, text: line.slice(0, 180) });
        if (found.length >= 20) break;
      }
    }
  }
  return { checked, matches: found, truncated: Boolean(pending.length || found.length >= 20) };
}

async function fileDetails(workspace, path) {
  const { info, name } = await workspacePath(workspace, path, 'any');
  if (!info) return { path: name, exists: false };
  const type = info.isFile() ? 'file' : info.isDirectory() ? 'directory' : 'other';
  return { path: name, exists: true, type, modified: info.mtime.toISOString(), ...(type === 'file' ? {
    bytes: info.size, kibibytes: Number((info.size / 1024).toFixed(3)), mebibytes: Number((info.size / 1024 ** 2).toFixed(3))
  } : {}) };
}

const gitCommands = {
  git_version: ['--version'], git_workspace: ['rev-parse', '--is-inside-work-tree'],
  git_branch: ['branch', '--show-current'], git_recent: ['log', '-n', '8', '--format=%h %cs %s', '--no-show-signature'],
  git_tracked: ['ls-files', '--cached'], git_staged: ['diff', '--cached', '--name-status', '--no-ext-diff', '--no-textconv']
};
const commandNames = ['pwd', 'list_directory', 'file_info', 'count_lines', 'sha256', 'search_text', ...Object.keys(gitCommands)];

async function gitCommand(command, directory, signal, run) {
  const locations = process.platform === 'win32'
    ? [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).map(dir => join(dir, 'Git', 'cmd', 'git.exe'))
    : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
  for (const executable of locations) {
    if (!(await stat(executable).catch(() => null))?.isFile()) continue;
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(SystemRoot|WinDir|Path|HOME|USERPROFILE|TMP|TEMP)$/i.test(key)));
    Object.assign(env, { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' });
    return (await run(executable, ['--no-pager', '-c', 'core.fsmonitor=false', ...gitCommands[command]], { cwd: directory, signal, env, timeout: 8000, capture: 4200 })).trim();
  }
  throw new Error('找不到系统安装的 Git。');
}

async function runCommand(workspace, { command, path = '.', query, offset, limit }, signal, run, outputLimit) {
  if (!commandNames.includes(command)) throw new Error('请选择支持的预设命令。');
  if (command === 'list_directory') return list(workspace, { path, offset, limit }, outputLimit);
  if (command === 'file_info') return fileDetails(workspace, path);
  if (command === 'search_text') {
    if (!query?.trim()) throw new Error('请输入要查找的文字。');
    return searchText(workspace, path, query, signal);
  }
  const { root, target, info, name } = await workspacePath(workspace, path);
  if (command === 'pwd') return { workspace: root, directory: name };
  if (command === 'count_lines') {
    if (!isText(target)) throw new Error('请选择支持的文本文件。');
    const { text } = await readText(target, editableLimit, true);
    return { path: name, lines: text ? text.replace(/\r?\n$/, '').split(/\r?\n/).length : 0 };
  }
  if (command === 'sha256') {
    if (!info.isFile() || info.size > 32 * 1024 * 1024) throw new Error('SHA-256 仅支持 32 MiB 以内的文件。');
    const file = await open(target, 'r');
    try {
      const hash = createHash('sha256');
      let bytes = 0;
      for await (const chunk of file.createReadStream({ autoClose: false, signal })) {
        bytes += chunk.length;
        if (bytes > 32 * 1024 * 1024) throw new Error('文件超过 SHA-256 大小限制。');
        hash.update(chunk);
      }
      return { path: name, sha256: hash.digest('hex') };
    } finally { await file.close(); }
  }
  return gitCommand(command, info.isDirectory() ? target : dirname(target), signal, run);
}

module.exports = { commandNames, directoryPageSize, readExcerpt, readRange, list, fileDetails, searchText, createDirectory, writeText, editText, renameFiles, runCommand };
