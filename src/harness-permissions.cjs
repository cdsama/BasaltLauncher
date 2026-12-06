const { basename, extname } = require('node:path');
const { commandNames } = require('./harness-local.cjs');

const defaultTools = ['list_files', 'read_file', 'file_info', 'search_text'];
const optionalTools = ['web_search', 'web_fetch', 'create_directory', 'write_file', 'edit_file'];
const defaultCommands = ['pwd', 'list_directory', 'file_info', 'count_lines', 'sha256', 'search_text', 'git_version', 'git_workspace', 'git_branch'];
const allowlistChoices = [
  ...[...defaultTools, ...optionalTools].map(name => ({ key: name, name })),
  ...commandNames.map(command => ({ key: 'run_command:' + command, name: 'run_command', command }))
];
const allowedKeys = new Set(allowlistChoices.map(item => item.key));
const defaultAllowlist = [...defaultTools, ...defaultCommands.map(command => 'run_command:' + command)];

function normalizeAllowlist(value) {
  const selected = new Set(Array.isArray(value) ? value.filter(key => allowedKeys.has(key)) : defaultAllowlist);
  return allowlistChoices.map(item => item.key).filter(key => selected.has(key));
}

const documentTypes = new Set(['.md', '.markdown', '.txt', '.csv', '.tsv']);
const instructionFiles = new Set(['agents.md', 'skill.md', 'claude.md', 'gemini.md', 'copilot-instructions.md']);
const passiveTags = new Set('html head title body main article section header footer aside nav div span p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table thead tbody tfoot tr th td caption pre code strong em b i s u small mark blockquote hr br a style'.split(' '));
const sensitive = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:hf_|gh[pousr]_|sk-[a-z\d])[-\w]{10,}|\b(?:password|secret|authorization|access_token|api[_-]?key)\s*[:=]\s*[^\s]{6,}/i;

function passiveHtml(content) {
  if (/&(?:#|colon;|Tab;|NewLine;)|\\[\da-f]{1,6}|javascript\s*:|vbscript\s*:|data\s*:|(?:url|image-set|expression)\s*\(|@(?:import|font-face|namespace)/i.test(content)) return false;
  const markup = content.replace(/<!--[^<>]*-->|<!doctype html\s*>|<meta\s+charset\s*=\s*["']?utf-8["']?\s*\/?>|<meta\s+name=["']viewport["']\s+content=["'][\w,=. -]+["']\s*\/?>/gi, '');
  const remainder = markup.replace(/<\/?([a-z][\w:-]*)(\s[^<>]*)?\s*\/?>/gi, (tag, name, attributes = '') => {
    if (!passiveTags.has(name.toLowerCase()) || /\b(?:on[a-z]+|src|srcset|data|action|ping)\s*=/i.test(attributes)) return tag;
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes);
    if (href && !(href[1] ?? href[2] ?? href[3]).startsWith('#')) return tag;
    return '';
  });
  return !/<\s*[a-z!?/]/i.test(remainder);
}

function confirmationReason(name, input) {
  if (name === 'rename_files') return '重命名会改变已有文件的路径。';
  if (name === 'web_search' && sensitive.test(input.query)) return '搜索词可能包含凭据或敏感信息。';
  if (name === 'web_fetch') {
    const url = new URL(input.url);
    if (url.protocol !== 'https:') return '自动读取限于公开 HTTPS 链接。';
    const keys = [...url.searchParams.keys()];
    if (sensitive.test(url.href) || keys.some(key => /token|secret|auth|password|signature|api[_-]?key|^code$|^sig$|x-amz/i.test(key))) {
      return '链接可能包含凭据或签名参数。';
    }
  }
  if (name === 'write_file' || name === 'edit_file') {
    const ext = extname(input.path).toLowerCase();
    const filename = basename(input.path.replaceAll('\\', '/')).toLowerCase();
    if (instructionFiles.has(filename)) return '修改模型或仓库指令需要确认。';
    const text = name === 'write_file' ? input.content : input.new_text;
    if (sensitive.test(text) || (name === 'edit_file' && sensitive.test(input.old_text))) return '文件内容可能包含凭据。';
    if (name === 'write_file' && (ext === '.html' || ext === '.htm') && passiveHtml(text)) return '';
    if (!documentTypes.has(ext)) return '此操作可能修改代码、配置或含脚本的页面。';
  }
  return '';
}

function checkToolAllowlist(tool, input, allowlist) {
  const reason = confirmationReason(tool.name, input);
  if (reason) return { allow: false, reason };
  const key = tool.name === 'run_command' ? 'run_command:' + input.command : tool.name;
  if (!allowedKeys.has(key)) return { allow: false, reason: '此操作需要逐次确认。' };
  if (allowlist.includes(key)) return { allow: true, reason: '命中白名单 · ' + key };
  return { allow: false, reason: '此条目尚未加入白名单。', allowlistKey: key };
}

module.exports = { allowlistChoices, normalizeAllowlist, checkToolAllowlist };
