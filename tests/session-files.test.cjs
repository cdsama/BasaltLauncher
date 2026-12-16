const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, writeFile, rm, readdir } = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { sessionStore } = require('../src/harness.cjs');

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'basalt-sessions-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = join(root, 'test-sessions.json');
  const turns = Array.from({ length: 101 }, (_, i) => ({ id: String(i), prompt: 'message ' + i, output: 'answer' }));
  turns[0].timeline = [{ type: 'request', time: 123456, addedMessages: [{ role: 'user', content: 'old' }] }];
  turns[0].filePaths = ['hidden'];
  turns[0].trace = [{ name: 'list_files', output: 'old output' }];
  const legacy = JSON.stringify({ sessions: [{ id: 'a', turns, workspace: 'work', skill: 'skill', options: { permission: 'read' } },
    { id: 'b', turns: [{ prompt: 'hello' }] }], current: 'a' });
  await writeFile(file, legacy);
  const open = async (writer = writeFile) => {
    const store = sessionStore(file, writer);
    await store.load();
    return store;
  };
  return { file, open, legacy, turns };
}

test('migration preserves old data, history beyond 80 turns, lazy traces and unrelated session files', async t => {
  const { file, open, legacy, turns } = await fixture(t);
  const store = await open();
  assert.equal(await readFile(file, 'utf8'), legacy);
  assert.equal(store.snapshot().current.turns.length, 101);
  assert.equal(store.snapshot().current.turns[0].timeline, undefined);
  assert.equal(store.snapshot().current.turns[0].filePaths, undefined);
  assert.deepEqual(await store.timeline('a', '0'), turns[0].timeline);
  const before = await readdir(file + '.d');
  const a = store.selected();
  await store.update('new');
  const active = store.selected().id;
  await store.replace({ ...a, turns: [...a.turns, { id: '101', output: 'background' }] });
  assert.equal(store.selected().id, active);
  const reopened = await open();
  await reopened.update('select', 'a');
  assert.equal(reopened.selected().turns.length, 102);
  assert.equal(reopened.selected().turns[0].filePaths[0], 'hidden');
  assert.equal(reopened.selected().options.permission, 'read');
  assert.deepEqual(await reopened.timeline('a', '0'), turns[0].timeline);
  await reopened.update('select', 'b');
  assert.ok(reopened.selected().turns[0].id);
  const after = await readdir(file + '.d');
  assert.equal(before.filter(name => !after.includes(name)).length, 1);
});

test('clearing a branch keeps shared traces until the last reference is removed', async t => {
  const { open, turns } = await fixture(t);
  const store = await open();
  await store.update('branch-message', { session: 'a', turn: '0', role: 'assistant' });
  await store.manage('current-traces');
  assert.equal(store.selected().turns[0].output, 'answer');
  assert.equal(store.selected().turns[0].trace, undefined);
  await store.update('select', 'a');
  assert.deepEqual(await store.timeline('a', '0'), turns[0].timeline);
  await store.manage('preferences', { record: true, reasoning: false, days: 7 });
  const reopened = await open();
  assert.equal((await reopened.info()).traces, 0);
  assert.equal(reopened.selected().turns[0].prompt, 'message 0');
  await reopened.manage('clear');
  assert.equal(reopened.snapshot().sessions.length, 1);
  assert.ok((await reopened.info()).backup);
  await reopened.manage('backup');
  assert.equal((await reopened.info()).backup, 0);
});

test('failed index write leaves previous generation usable', async t => {
  const { open } = await fixture(t);
  await open();
  const broken = await open(async (file, data) => {
    if (file.endsWith('index.json')) throw new Error('disk full');
    await writeFile(file, data);
  });
  await assert.rejects(broken.update('new'), /disk full/);
  assert.equal((await open()).selected().id, 'a');
});

test('privacy preferences apply to new turns including merged reasoning fields', async t => {
  const { open } = await fixture(t);
  const store = await open();
  const turn = { id: 't', output: 'answer', reasoning: 'private', trace: [{ output: 'result' }],
    timeline: [{ type: 'response', reasoning: 'private', response: { choices: [{ delta: { reasoning_content: 'private' } }] } }] };
  await store.manage('preferences', { record: true, reasoning: false, days: 0 });
  await store.replace({ ...store.selected(), turns: [turn] });
  assert.doesNotMatch(JSON.stringify(await store.timeline('a', 't')), /private/);
  await store.manage('preferences', { record: false, reasoning: false, days: 0 });
  await store.replace({ ...store.selected(), turns: [turn] });
  assert.deepEqual(Object.keys(store.selected().turns[0]).sort(), ['id','output','savedAt']);
});

test('bounded context and summarization leave all stored messages intact', async () => {
  const { runHarness, harnessSettings } = require('../src/harness.cjs');
  const turns = Array.from({ length: 200 }, (_, i) => ({ prompt: 'question ' + i, output: 'answer '.repeat(15) }));
  const session = { turns, summarized: 0 };
  const requests = [];
  await runHarness({ alias: 'demo', contextSize: 2048 }, { prompt: 'next', filePaths: [] },
    harnessSettings({ permission: 'chat', compress: true }), session, {
      signal: new AbortController().signal,
      stream: async (_, input) => {
        requests.push(input.prepared.messages);
        return { output: 'summary' };
      }
    });
  assert.equal(requests.length, 2);
  assert.match(requests[1][0].content, /summary/);
  assert.equal(requests[1].at(-1).content, 'next');
  assert.equal(session.turns.length, 200);
  assert.equal(session.turns[0].prompt, 'question 0');
});
