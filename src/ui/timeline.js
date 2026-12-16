function createTimeline(api, el, current) {
  const dialog = document.getElementById('timeline-dialog');
  const list = document.getElementById('timeline-list');
  let live;
  let interrupted;

  function step(parent, label, meta, body, kind = '') {
    const row = el('div', 'timeline-step ' + kind);
    const head = el('div', 'timeline-head');
    head.append(el('strong', '', label));
    if (meta) {
      const note = el('small', '', meta);
      note.setAttribute('data-no-translate', '');
      head.append(note);
    }
    row.append(head);
    if (typeof body === 'function') {
      const details = el('details');
      details.append(el('summary', '', '查看请求 JSON'));
      details.ontoggle = () => {
        if (details.open && !details.querySelector('pre')) details.append(el('pre', '', body()));
      };
      row.append(details);
    } else if (body) row.append(el('pre', '', body));
    parent.append(row);
  }

  function responseDetails(group, event, output, reasoning) {
    const calls = event.calls || [];
    const hasCalls = calls.length || event.omittedCalls;
    const parts = [output && 'content', reasoning && (event.response?.choices?.[0]?.delta?.reasoning_content ? 'reasoning_content' : 'reasoning'), hasCalls && 'tool_calls'].filter(Boolean);
    const box = el('details', 'timeline-response');
    const heading = el('summary');
    heading.append(el('span', '', event.response ? '流式响应（合并分片）' : '历史响应（根据记录还原）'),
      el('small', '', ' · SSE → JSON · ' + parts.join(' + ')));
    const payload = event.response || { choices: [{ delta: {
      content: output || undefined, reasoning: reasoning || undefined,
      tool_calls: calls.length ? calls.map(call => ({ id: call.id, type: 'function',
        function: { name: call.name, arguments: call.arguments } })) : undefined
    }, finish_reason: event.finish }] };
    box.append(heading);
    box.ontoggle = () => {
      if (box.open && !box.querySelector('pre')) box.append(el('pre', '', JSON.stringify(payload, null, 2)));
    };
    if (event.omittedCalls || calls.some(call => call.truncated || call.problem)) box.append(el('small', '', '部分工具调用超限或格式异常，请查看调用记录。'));
    box.open = !output;
    group.append(box);
  }

  function argumentsText(call) {
    if (call.truncated) return call.arguments + '… [truncated]';
    try { return JSON.stringify(JSON.parse(call.arguments), null, 2); }
    catch { return call.arguments; }
  }

  function showTurn(group, turn, start = 0) {
    if (!start && !turn.userDeleted) step(group, '用户消息', turn.model, [turn.prompt, ...(turn.files || [])].filter(Boolean).join('\n'));
    function toolResult(tool, time) {
      if (!tool) return;
      const details = [time, tool.name, tool.permission].filter(Boolean).join(' · ');
      step(group, '执行结果', details, tool.output, tool.permission === 'denied' || tool.output?.startsWith('[Tool error]') ? 'failed' : 'tool');
    }
    if (!turn.timeline?.length) {
      for (const tool of turn.trace || []) {
        step(group, '工具调用', tool.name, tool.value, 'tool');
        toolResult(tool);
      }
      if (!turn.assistantDeleted && turn.reasoning) step(group, '思考内容', '', turn.reasoning);
      if (!turn.assistantDeleted && turn.output) step(group, '模型回复', '', turn.output);
    }
    const messages = [];
    let schemas;
    let historyRemoved = false;
    const executed = new Set(turn.timeline?.filter(event => event.type === 'tool').map(event => event.id));
    for (const [index, event] of (turn.timeline || []).entries()) {
      if (index < start && event.type !== 'request') continue;
      const time = new Date(event.time).toLocaleTimeString();
      const stats = [time, event.finish, event.duration != null && Math.round(event.duration) + ' ms',
        event.promptTokens != null && '↑ ' + event.promptTokens, event.completionTokens != null && '↓ ' + event.completionTokens].filter(Boolean).join(' · ');
      switch (event.type) {
        case 'compress':
          step(group, '上下文压缩', time + ' · POST /v1/chat/completions', event.payload ? JSON.stringify(event.payload, null, 2) : event.model);
          break;
        case 'summary':
          if (event.reasoning) step(group, '思考内容', '', event.reasoning);
          step(group, '已压缩早期对话', stats, event.output || event.characters + ' chars');
          if (event.response) responseDetails(group, event, event.output, event.reasoning);
          break;
        case 'compression-error':
          step(group, '压缩失败，已使用最近的对话', time, '', 'failed');
          break;
        case 'request': {
          historyRemoved ||= event.historyRemoved;
          messages.push(...(event.addedMessages || []));
          if (Array.isArray(event.schemas)) schemas = event.schemas;
          if (index < start) break;
          const payload = event.addedMessages
            ? { ...event.parameters, messages: messages.slice(), ...(event.schemas ? { tools: schemas } : {}) }
            : { ...event.parameters, message_count: event.messages, tools: event.tools };
          step(group, historyRemoved ? 'API 请求体（历史已移除）' : event.addedMessages ? 'API 请求体' : 'API 请求概览', time + ' · POST /v1/chat/completions',
            () => JSON.stringify(payload, null, 2), 'request');
          break;
        }
        case 'response': {
          const reasoning = event.reasoning ?? (event.final ? turn.reasoning : '');
          const output = event.output ?? (event.final ? turn.output : '');
          if (reasoning) step(group, '思考内容', time, reasoning);
          const hasCalls = event.calls?.length || event.omittedCalls;
          const label = output ? '模型回复' : hasCalls
            ? (reasoning ? '返回了思考内容和工具调用' : '仅返回工具调用')
            : (reasoning ? '仅返回思考内容' : '历史记录缺少响应内容');
          step(group, label, stats, output);
          responseDetails(group, event, output, reasoning);
          for (const call of event.calls || []) {
            step(group, turn !== live && !executed.has(call.id) ? '未执行的调用' : '工具调用', [call.name, call.id].filter(Boolean).join(' · '),
              [argumentsText(call), call.problem].filter(Boolean).join('\n'), 'tool');
          }
          break;
        }
        case 'tool':
          toolResult(turn.trace[event.index], time + (event.id ? ' · ' + event.id : ''));
          break;
      }
    }
    if (turn.contextStatus) step(group, turn.contextStatus);
    if (turn.error) step(group, '请求已中断', '', turn.error, 'failed');
    if (turn === live) step(group, '进行中…', '', '', 'in-progress');
  }

  function render(reset = false) {
    if (!dialog.open) return;
    const turns = [...(current()?.turns || []), interrupted, live?.session === current()?.id ? live : null].filter(Boolean);
    const opened = new Set([...list.querySelectorAll(':scope > details[open]')].map(node => node.dataset.id));
    const scroll = list.scrollTop;
    const follow = reset || list.scrollHeight - list.clientHeight - scroll < 32;
    list.replaceChildren();
    if (!turns.length) list.append(el('p', '', '当前会话暂无轨迹'));
    turns.forEach((turn, index) => {
      const group = el('details');
      group.dataset.id = turn.id || (turn === live ? 'active' : 'interrupted');
      const title = el('summary', '', (index + 1) + ' · ' + (turn.prompt || turn.files?.join(', ') || turn.output || '…').slice(0, 90));
      title.setAttribute('data-no-translate', '');
      group.append(title);
      const populate = async () => {
        if (!group.open || group.dataset.loaded) return;
        group.dataset.loaded = '1';
        try {
          const timeline = turn.traceFile ? await api['test:timeline'](current().id, turn.id) : turn.timeline;
          if (!group.isConnected) return;
          showTurn(group, turn.traceFile ? { ...turn, timeline } : turn);
        } catch (error) {
          group.append(el('p', '', error.message));
        }
      };
      group.ontoggle = populate;
      group.open = (!reset && opened.has(group.dataset.id)) || index === turns.length - 1;
      list.append(group);
      void populate();
    });
    list.scrollTop = follow ? list.scrollHeight : scroll;
  }

  document.getElementById('test-timeline').onclick = () => {
    dialog.showModal();
    render(true);
  };
  dialog.onclose = () => list.replaceChildren();
  api['on:test-timeline'](event => {
    if (!live) return;
    live.timeline.push(event);
    if (!dialog.open || current()?.id !== live.session) return;
    const group = list.querySelector('[data-id="active"]');
    if (!group?.dataset.loaded) return;
    const follow = list.scrollHeight - list.clientHeight - list.scrollTop < 32;
    group.querySelector('.in-progress')?.remove();
    const start = live.timeline.length - 1;
    if (!start) group.querySelector('.timeline-step')?.remove();
    showTurn(group, live, start);
    if (follow) list.scrollTop = list.scrollHeight;
  });
  return {
    close: () => dialog.close(),
    begin(model, prompt, files) {
      interrupted = null;
      live = { session: current().id, model, prompt, files, timeline: [], trace: [] };
      render();
    },
    tool(tool) { live?.trace.push(tool); },
    fail(error) { if (live) interrupted = { ...live, error }; },
    sync(changed, active) {
      if (!changed || !active) live = null;
      if (changed) interrupted = null;
      render(changed);
    }
  };
}
