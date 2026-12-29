const { constants } = require('node:buffer');
const { readFile, realpath, stat } = require('node:fs/promises');
const { basename, extname, isAbsolute } = require('node:path');
const { pathToFileURL } = require('node:url');
const { effortFields } = require('./reasoning.cjs');

const MiB = 1024 ** 2;
const toolLimitBounds = { maxToolReply: [16, 1, 64], maxToolRounds: [10, 1, 30], maxToolCalls: [24, 1, 128], maxToolArgKi: [192, 16, 512] };

function normalizeToolLimits(options = {}) {
  return Object.fromEntries(Object.entries(toolLimitBounds).map(([name, [fallback, min, max]]) => {
    const raw = options[name];
    const value = typeof raw === 'number' || typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
    return [name, Number.isSafeInteger(value) ? Math.min(max, Math.max(min, value)) : fallback];
  }));
}
const documents = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.csv': 'text/csv',
  '.tsv': 'text/tab-separated-values',
  '.log': 'text/plain',
  '.json': 'application/json',
  '.jsonl': 'text/plain',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.xml': 'application/xml',
  '.html': 'text/html',
  '.htm': 'text/html'
};
const attachmentExtensions = {
  image: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff'],
  video: ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.mpeg', '.mpg'],
  document: Object.keys(documents)
};

async function inspectAttachment(selectedPath) {
  if (typeof selectedPath !== 'string' || !isAbsolute(selectedPath)) throw new Error('请从本机选择附件。');
  const name = basename(selectedPath);
  const ext = extname(name).toLowerCase();
  const kind = Object.keys(attachmentExtensions).find(type => attachmentExtensions[type].includes(ext));
  if (!kind) throw new Error('不支持此附件格式 · ' + name);
  let path, info;
  try {
    path = await realpath(selectedPath);
    info = await stat(path);
  } catch {
    throw new Error('无法读取附件，请重新选择 · ' + name);
  }
  if (!info.isFile() || !info.size) throw new Error('附件为空或不是常规文件 · ' + name);
  const limit = kind === 'image' ? 32 : kind === 'document' ? 64 : 1024;
  if (info.size > limit * MiB) throw new Error('附件超过 ' + limit + ' MiB · ' + name);
  return { path, name, kind, size: info.size, mime: documents[ext] };
}

function preparedPayload(input) {
  const { continuation = [], tools } = input;
  return { ...input.prepared,
    messages: [...input.prepared.messages, ...continuation], ...(tools ? {
      tools, ...(input.toolLimits?.maxToolReply === 1 ? { parallel_tool_calls: false } : {})
    } : {}) };
}

async function buildTestBody(runtime, input, signal) {
  const { history = [], tools } = input;
  if (input.prepared) return encodeTestPayload(runtime, preparedPayload(input));
  const { prompt, effort, customEffort, filePaths } = input;
  const reasoning = effortFields(effort, customEffort, runtime.reasoning);
  const attachments = [];
  for (const path of filePaths) {
    signal.throwIfAborted();
    attachments.push(await inspectAttachment(path));
  }
  let content = prompt;
  const inline = [];
  if (attachments.length) {
    content = prompt ? [{ type: 'text', text: prompt }] : [];
    let mediaBytes = 0;
    for (const file of attachments) {
      if (file.kind!=='document' && runtime.inputs?.length && !runtime.inputs.includes(file.kind))
        throw new Error('当前服务未启用'+(file.kind==='image'?'图片':'视频')+'输入。请检查模型及 vision 设置。');
      if (file.kind === 'document') {
        const details = { filename: file.name, file_data: 'data:' + file.mime + ';base64,' };
        content.push({ type: 'file', file: details });
        inline.push({ file, details });
      } else {
        mediaBytes += file.size;
        const type = file.kind + '_url';
        content.push({ type, [type]: { url: pathToFileURL(file.path).href } });
      }
    }
    if (mediaBytes > 1024 * MiB) throw new Error('一次请求的图片与视频合计最多 1 GiB。');
  }
  const payload = {
    model: runtime.alias, ...(['on','off'].includes(input.terse)?{chat_template_kwargs:{terse:input.terse==='on'}}:{}), messages: [...history, { role: 'user', content }],
    stream: true, stream_options: { include_usage: true }, ...reasoning, ...(tools ? { tools } : {})
  };

  const configuredLimit = Number(runtime.maxPayloadMiB);
  const serverLimit = (configuredLimit > 0 ? configuredLimit : 256) * MiB;
  const draft = JSON.stringify(payload);
  const bytes = Buffer.byteLength(draft) +
    inline.reduce((total, { file }) => total + 4 * Math.ceil(file.size / 3), 0);
  if (bytes > serverLimit || bytes > constants.MAX_STRING_LENGTH) {
    throw new Error('附件与提示词合计超过请求大小上限。请减少附件后重试。');
  }
  for (const { file, details } of inline) {
    let data;
    try { data = await readFile(file.path, { signal }); }
    catch {
      signal.throwIfAborted();
      throw new Error('无法读取附件，请重新选择 · ' + file.name);
    }
    if (data.length !== file.size) throw new Error('附件在发送前已修改，请重新选择 · ' + file.name);
    details.file_data += data.toString('base64');
  }
  return input.prepare ? payload : inline.length ? JSON.stringify(payload) : draft;
}

function encodeTestPayload(runtime, payload) {
  const body = JSON.stringify(payload);
  const limit = (Number(runtime.maxPayloadMiB) > 0 ? Number(runtime.maxPayloadMiB) : 256) * MiB;
  if (Buffer.byteLength(body) > limit) throw new Error('测试请求大小超过服务端上限。');
  return body;
}

module.exports = { preparedPayload, attachmentExtensions, buildTestBody, normalizeToolLimits };
