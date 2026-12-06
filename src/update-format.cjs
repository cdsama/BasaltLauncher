const { createHash } = require('node:crypto');
const { createReadStream, promises } = process.versions.electron ? require('original-fs') : require('node:fs');
const { lstat, readdir, stat } = promises;
const { join } = require('node:path');

const product = 'basalt-launcher';
const appName = 'BasaltLauncher';
const releaseManifest = 'basalt-launcher-release.json';
const executable = appName + '.exe';
const packedApp = 'resources/app.asar';
const updateHost = 'resources/BasaltLauncherUpdateHost.exe';
const maxPayload = 1536 * 1024 * 1024;
const maxEntries = 4096;

function releaseVersion(value) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})$/.test(value)) {
    throw new Error('版本号须使用主版本.次版本.修订号格式。');
  }
  return value.split('.').map(Number);
}

function newerVersion(candidate, current) {
  const older = releaseVersion(current);
  const newer = releaseVersion(candidate);
  for (const [index, part] of newer.entries()) if (part !== older[index]) return part > older[index];
  return false;
}

function validateNotes(notes, version) {
  releaseVersion(version);
  if (notes?.version !== version || typeof notes.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(notes.date) ||
      !Array.isArray(notes.changes) || notes.changes.length < 1 || notes.changes.length > 100 ||
      notes.changes.some(line => typeof line !== 'string' || !line.trim() || line.length > 2000)) {
    throw new Error('缺少与此版本对应的有效更新日志。');
  }
  return { date: notes.date, version, changes: notes.changes };
}

function packagePath(value) {
  if (typeof value !== 'string' || value.length > 220 || !value.split('/').every(part =>
    /^[a-z\d._-]+$/i.test(part) && !part.endsWith('.') && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part))) {
    throw new Error('更新包包含无效文件路径。');
  }
  return value;
}

function validateManifest(value, platform, arch) {
  if (value?.format !== 1 || value.product !== product) throw new Error('这不是 Basalt Launcher 更新包。');
  if (value.platform !== platform || value.arch !== arch) throw new Error('更新包与当前系统或架构不匹配。');
  const notes = validateNotes(value, value.version);
  if (!Array.isArray(value.files) || !value.files.length || value.files.length > maxEntries) {
    throw new Error('更新包缺少有效的文件清单。');
  }
  const found = new Set();
  let total = 0;
  const files = value.files.map(item => {
    const path = packagePath(item?.path);
    const key = path.toLowerCase();
    if (![executable, packedApp, updateHost, 'LICENSE', 'LICENSES.chromium.html', 'version', 'notification_helper.exe'].includes(path) &&
        !/^[a-z\d_-]+\.(?:dll|pak|bin|dat)$/i.test(path) && !/^locales\/[a-z\d_-]+\.pak$/i.test(path) &&
        path !== 'vk_swiftshader_icd.json' && !path.startsWith('resources/app.asar.unpacked/')) {
      throw new Error('发布清单包含启动器目录之外的文件。');
    }
    const { size, sha256 } = item;
    if (key === releaseManifest || found.has(key) || !Number.isSafeInteger(size) || size < 0 ||
        typeof sha256 !== 'string' || !/^[a-f\d]{64}$/.test(sha256) || (total += size) > maxPayload) {
      throw new Error('更新包的文件清单无效。');
    }
    found.add(key);
    return { path, size, sha256 };
  });
  if (![executable, packedApp, updateHost].every(path => files.some(file => file.path === path && file.size > 0))) {
    throw new Error('更新包缺少启动器、应用文件或更新组件。');
  }
  return { ...notes, files };
}

async function hashFile(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function packedFiles(root, subdir = '') {
  const entries = await readdir(join(root, subdir), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = packagePath(subdir ? subdir + '/' + entry.name : entry.name);
    const source = join(root, path);
    if (entry.isDirectory()) files.push(...await packedFiles(root, path));
    else if (entry.isFile()) files.push({ path, size: (await stat(source)).size, sha256: await hashFile(source) });
    else throw new Error('发行包只允许普通文件和目录。');
  }
  return files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
}

async function verifyFile(path, file) {
  const info = await lstat(path);
  if (!info.isFile() || info.size !== file.size || await hashFile(path) !== file.sha256) {
    throw new Error('文件完整性校验失败：' + file.path);
  }
}

module.exports = {
  product, appName, releaseManifest, executable, packedApp, updateHost, maxPayload, maxEntries,
  newerVersion, validateNotes, packagePath, validateManifest, hashFile, packedFiles, verifyFile
};
