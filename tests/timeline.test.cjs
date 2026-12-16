const test = require('node:test');
const assert = require('node:assert/strict');
const { runHarness, harnessSettings, sessionStore } = require('../src/harness.cjs');

test('timeline follows model and tool order including messages and reasoning but excluding headers', async () => {
  const events = [];
  const session = { workspace: __dirname, turns: [{ prompt: 'old prompt', output: 'old reply' }], summarized: 0 };
  const result = await runHarness({ alias: 'demo', apiHeaders: { Authorization: 'secret' } },
    { prompt: 'list', filePaths: [] }, harnessSettings({ permission: 'read' }), session, {
      signal: new AbortController().signal, notify() {}, record: event => events.push(event),
      stream: async (_, input) => input.continuation.length ? { output: 'done', reasoning: 'final thought', completionTokens: 3, duration: 130, ttft: 30, rate: 20, thinkingDuration: 12 } : {
        output: 'listing', reasoning: 'tool thought', completionTokens: 5, duration: 110, ttft: 10, rate: 40, thinkingDuration: 20, toolCalls: [{ id: 'call1', function: { name: 'list_files', arguments: '{"path":"."}' } }]
      }
    });
  assert.equal(result.rate, 30);
  assert.equal(result.completionTokens, 8);
  assert.equal(result.thinkingDuration, 32);
  assert.deepEqual(result.timeline, events);
  assert.deepEqual(events.map(e => e.type), ['request', 'response', 'tool', 'request', 'response']);
  assert.equal(events[1].calls[0].arguments, '{"path":"."}');
  assert.equal(events[1].calls[0].id, events[2].id);
  assert.match(result.trace[events[2].index].output, /timeline.test.cjs/);
  assert.equal(events[3].messages, events[0].messages + 2);
  assert.equal(events[4].final, true);
  assert.deepEqual(events[0].addedMessages.slice(-3).map(m => m.content), ['old prompt', 'old reply', 'list']);
  assert.ok(events[0].schemas.some(tool => tool.function.name === 'list_files' && tool.function.parameters));
  assert.equal(events[1].reasoning, 'tool thought');
  assert.equal(events[1].output, 'listing');
  assert.equal(events[3].addedMessages[0].tool_calls[0].id, 'call1');
  assert.equal(events[3].addedMessages[1].content, result.trace[0].output);
  assert.equal(events[4].reasoning, 'final thought');
  assert.equal(events[4].output, 'done');
  assert.doesNotMatch(JSON.stringify(events), /secret/);
});

test('deleting an earlier message removes its copies from subsequent request snapshots', async t => {
  const { mkdtemp, writeFile, rm } = require('node:fs/promises');
  const path = require('node:path');
  const dir = await mkdtemp(path.join(require('node:os').tmpdir(), 'basalt-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = sessionStore(path.join(dir, 'legacy.json'), writeFile);
  await store.load();
  const session = store.selected();
  await store.replace({ ...session, turns: [
    { id: 'old', prompt: 'removed message', output: 'reply' },
    { id: 'new', prompt: 'next', timeline: [
      { type: 'compress', payload: { messages: ['removed message'] } },
      { type: 'request', addedMessages: [{ role: 'user', content: 'removed message' }, { role: 'user', content: 'next' }] },
      { type: 'response', reasoning: 'thought' }
    ] }
  ] });
  const result = await store.update('delete-message', { session: session.id, turn: 'old', role: 'user' });
  assert.doesNotMatch(JSON.stringify(result), /removed message/);
  const events = await store.timeline(session.id, 'new');
  assert.doesNotMatch(JSON.stringify(events), /removed message/);
  assert.equal(events[1].historyRemoved, true);
  assert.equal(events[1].addedMessages[0].content, 'next');
  assert.equal(events[2].reasoning, 'thought');
});

test('response trace merges tool arguments while preserving null content and original reasoning field', async t => {
  const { streamTest } = require('../src/engine.cjs');
  const frames = [
    { choices: [{ index: 0, delta: { role: 'assistant', content: null, reasoning_content: 'checking',
      tool_calls: [{ index: 0, id: 'call1', type: 'function', function: { name: 'list_files', arguments: '{"path":' } }] } }] },
    { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '"."}' } }] }, finish_reason: 'tool_calls' }] },
    { choices: [], usage: { completion_tokens: 12 } }
  ];
  t.mock.method(global, 'fetch', async () => new Response(frames.map(frame => 'data: ' + JSON.stringify(frame)).join('\n') + '\ndata: [DONE]\n'));
  const result = await streamTest({ alias: 'test' }, { prompt: 'list', filePaths: [] }, new AbortController().signal, () => {});
  const choice = result.mergedResponse.choices[0];
  assert.equal(choice.finish_reason, 'tool_calls');
  assert.equal(choice.delta.content, null);
  assert.equal(choice.delta.reasoning_content, 'checking');
  assert.equal(choice.delta.tool_calls[0].function.arguments, '{"path":"."}');
  assert.equal(result.mergedResponse.usage.completion_tokens, 12);
});
