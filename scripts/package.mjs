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
const notes = format.validateNotes(JSON.parse(await readFile(join(project, 'release-notes.json'), 'utf8')), pkg.version);
const checksums = JSON.parse(await readFile(join(project, 'node_modules', 'electron', 'checksums.json'), 'utf8'));
const appFiles = /^\/(?:src(?:\/|$)|node_modules(?:\/|$)|package\.json$|release-notes\.json$|LICENSE$|THIRD_PARTY_NOTICES\.md$)/;
const unusedIcons = /^\/node_modules\/@phosphor-icons\/web\/src\/(?!regular(?:\/|$))/;
await mkdir(out, { recursive: true });
const windows = process.platform === 'win32';
const work = windows ? await mkdtemp(join(out, '.basalt-package-')) : out;

try {
  const [app] = await packager({
    dir: project, name: 'BasaltDesktop', out: work, asar: true, overwrite: !windows,
    electronVersion: pkg.devDependencies.electron,
    download: { cacheRoot: join(project, '.electron-cache'), checksums },
    ignore: path => path !== '' && path !== '/' && (!appFiles.test(path) || unusedIcons.test(path)),
    afterPrune: [async ({ buildPath }) => {
      // Existing installations verify this package name when accepting an update.
      const metadataPath = join(buildPath, 'package.json');
      const metadata = JSON.parse(await readFile(metadataPath, 'utf8'));
      await writeFile(metadataPath, JSON.stringify({ ...metadata, name: format.product }, null, 2) + '\n');
    }]
  });
  if (windows) {
    const system = process.env.SystemRoot || 'C:\\Windows';
    const compiler = join(system, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe');
    try { await access(compiler); } catch { throw new Error('打包 Windows 更新组件需要 .NET Framework 4.x 的 csc.exe。'); }
    await promisify(execFile)(compiler, ['/nologo', '/target:winexe', '/optimize+', '/platform:anycpu',
      '/out:' + join(app, format.updateHost), join(project, 'scripts', 'UpdateHost.cs')], { windowsHide: true });
    const manifest = {
      format: 1, product: format.product, platform: 'win32', arch: process.arch, ...notes,
      files: await format.packedFiles(app)
    };
    format.validateManifest(manifest, 'win32', process.arch);
    await writeFile(join(app, format.releaseManifest), JSON.stringify(manifest, null, 2), { flag: 'wx' });
    const name = 'BasaltDesktop-' + pkg.version + '-windows-' + process.arch + '.zip';
    const tar = join(system, 'System32', 'tar.exe');
    const archive = join(work, name);
    await promisify(execFile)(tar, ['-a', '-cf', archive, '-C', work, basename(app)], { windowsHide: true });
    await rename(archive, join(out, name));
    console.log(join(out, name));
  } else console.log(app);
} finally {
  if (windows) await rm(work, { recursive: true, force: true });
}
