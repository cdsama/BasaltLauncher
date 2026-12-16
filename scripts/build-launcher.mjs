import { packager } from '@electron/packager';
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import format from '../src/update-format.cjs';

const project = fileURLToPath(new URL('..', import.meta.url));
const { values } = parseArgs({ options: { out: { type: 'string', default: 'dist' } } });
const out = resolve(project, values.out);
const pkg = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'));
const metadata = JSON.parse(await readFile(join(project, 'release-notes.json'), 'utf8'));
const changelog = await readFile(join(project, 'CHANGELOG.md'), 'utf8');
const changes = changelog.split(/^## /m).slice(1).reverse().flatMap(section => {
  const [heading, ...lines] = section.split(/\r?\n/);
  const version = /^(\d+\.\d+\.\d+)\b/.exec(heading)?.[1];
  if (!version || !format.newerVersion(version, metadata.sinceVersion) || format.newerVersion(version, pkg.version)) return [];
  return lines.filter(line => line.startsWith('- ')).map(line => line.slice(2).trim().replaceAll('`', ''));
});
const notes = format.validateNotes({ ...metadata, changes }, pkg.version);
const checksums = JSON.parse(await readFile(join(project, 'node_modules', 'electron', 'checksums.json'), 'utf8'));
const appFiles = /^\/(?:src(?:\/|$)|node_modules(?:\/|$)|package\.json$|release-notes\.json$|LICENSE$|THIRD_PARTY_NOTICES\.md$)/;
const unusedIcons = /^\/node_modules\/@phosphor-icons\/web\/src\/(?!regular(?:\/|$))/;
await mkdir(out, { recursive: true });
const windows = process.platform === 'win32';
const work = windows ? await mkdtemp(join(out, '.basalt-launcher-build-')) : out;

try {
  const [app] = await packager({
    dir: project, name: format.appName, out: work, asar: true, overwrite: !windows,
    ...(windows ? { icon: join(project, 'src', 'ui', 'assets', 'basalt-launcher.ico') } : {}),
    electronVersion: pkg.devDependencies.electron,
    download: { cacheRoot: join(project, '.electron-cache'), checksums },
    ignore: path => path !== '' && path !== '/' && (!appFiles.test(path) || unusedIcons.test(path)),
    afterCopy: [({ buildPath }) => writeFile(join(buildPath, 'release-notes.json'), JSON.stringify(notes, null, 2) + '\n')]
  });
  if (windows) {
    // Test the crypto backend and dependencies inside the packaged Electron runtime.
    const runtime = join(app, format.appName + '.exe');
    const probe = await promisify(execFile)(runtime, [join(project,'tests','electron-signature.cjs'), join(app,'resources','app.asar')], {
      windowsHide:true, timeout:20000, env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}
    });
    if (!probe.stdout.includes('signature OK')) throw new Error('Electron 发行签名验证未完成。');
    console.log(probe.stdout.trim());
    const system = process.env.SystemRoot || 'C:\\Windows';
    const compiler = join(system, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe');
    try { await access(compiler); } catch { throw new Error('打包 Windows 更新组件需要 .NET Framework 4.x 的 csc.exe。'); }
    await promisify(execFile)(compiler, ['/nologo', '/target:winexe', '/optimize+', '/platform:anycpu',
      '/win32icon:' + join(project, 'src', 'ui', 'assets', 'basalt-launcher.ico'),
      '/out:' + join(app, format.updateHost), join(project, 'scripts', 'LauncherUpdateHost.cs')], { windowsHide: true });
    const manifest = {
      format: 1, product: format.product, platform: 'win32', arch: process.arch, ...notes,
      files: await format.packedFiles(app)
    };
    format.validateManifest(manifest, 'win32', process.arch);
    await writeFile(join(app, format.releaseManifest), JSON.stringify(manifest, null, 2), { flag: 'wx' });
    const name = format.appName + '-' + pkg.version + '-windows-' + process.arch + '.zip';
    const tar = join(system, 'System32', 'tar.exe');
    const archive = join(work, name);
    await promisify(execFile)(tar, ['-a', '-cf', archive, '-C', work, basename(app)], { windowsHide: true });
    await rename(archive, join(out, name));
    await writeFile(join(out, name + '.sha256'), await format.hashFile(join(out, name)) + '  ' + name + '\n');
    console.log(join(out, name));
  } else console.log(app);
} finally {
  if (windows) await rm(work, { recursive: true, force: true });
}
