const assert = require('node:assert/strict');
const { test } = require('node:test');
const { checkLauncherRelease } = require('../src/launcher-releases.cjs');

const repository = 'https://github.com/example-org/BasaltLauncher';
const tag = 'v0.1.25';
const asset = 'BasaltLauncher-0.1.25-windows-x64.zip';
const releasePage = repository + '/releases/latest';
const assetPath = '/example-org/BasaltLauncher/releases/download/' + tag + '/' + asset;
const digest = 'b'.repeat(64);

function limitedApi(html) {
  return async url => {
    if (url.startsWith('https://api.github.com/')) return new Response(null, { status: 403 });
    if (url === releasePage) return new Response(html);
    if (url === repository + '/releases/expanded_assets/' + tag) {
      return new Response('<li><a href="' + assetPath + '">ZIP</a><span>sha256:' + digest + '</span></li>');
    }
    assert.fail('Unexpected request ' + url);
  };
}

test('reads the release asset marker when a redirected response has no URL or canonical link', async () => {
  const html = '<include-fragment loading="lazy" src="/example-org/BasaltLauncher/releases/expanded_assets/' + tag + '"></include-fragment>';
  const result = await checkLauncherRelease(limitedApi(html), repository, '0.1.24', 'x64');
  assert.equal(result.status, 'available');
  assert.equal(result.version, '0.1.25');
  assert.equal(result.asset.url, 'https://github.com' + assetPath);
  assert.equal(result.asset.sha256, digest);
  assert.equal((await checkLauncherRelease(limitedApi(html), repository, '0.1.26', 'x64')).status, 'current');
});

test('rejects an asset marker that points to another repository or host', async () => {
  const html = '<include-fragment src="https://elsewhere.example/example-org/BasaltLauncher/releases/expanded_assets/v0.1.25"></include-fragment>' +
    '<include-fragment src="/other-org/BasaltLauncher/releases/expanded_assets/v0.1.25"></include-fragment>';
  await assert.rejects(checkLauncherRelease(limitedApi(html), repository, '0.1.24', 'x64'), /版本标签/);
});
