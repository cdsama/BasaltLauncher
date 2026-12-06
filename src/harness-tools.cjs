const local = require('./harness-local.cjs');
const { webSearch, webFetch, publicUrl } = require('./harness-web.cjs');

const string = (description, maxLength, minLength = 1) => ({ type: 'string', description, minLength, maxLength });
const integer = (description, minimum, maximum) => ({ type: 'integer', description, minimum, maximum });
const choice = (description, values) => ({ type: 'string', description, enum: values });
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });
const path = string('Relative path in the selected workspace. Use . for the root directory.', 450);
const filePath = string('Relative path to a workspace file.', 450);
const directoryPage = {
  offset: integer('Zero-based directory offset. Use next_offset from the previous page.', 0, Number.MAX_SAFE_INTEGER),
  limit: integer('Maximum number of directory entries on this page. The output budget may fit fewer complete names.', 1, local.directoryPageSize)
};

function definition(name, group, description, schema, task, preview) {
  return { name, group, api: { type: 'function', function: { name, description, parameters: schema } }, task, preview };
}

const tools = [
  definition('list_files', 'files', 'List one workspace directory. Returns complete names, a total, and next_offset. The listing is complete when next_offset is null.',
    object({ path, ...directoryPage }), (args, { session, outputLimit }) => local.list(session.workspace, args, outputLimit),
    args => ({ value: args.offset ? (args.path ?? '.') + ' · offset ' + args.offset : args.path ?? '.' })),
  definition('read_file', 'files', 'Read a range of UTF-8 text lines from a workspace file. Line numbers start at 1.',
    object({ path: filePath, start_line: integer('First line to read.', 1, 100000), max_lines: integer('Number of lines.', 1, 200) }, ['path']),
    (args, { session }) => local.readRange(session.workspace, args), args => ({ value: args.path })),
  definition('file_info', 'files', 'Get workspace file size in bytes, KiB and MiB, item type, and last modification time. Also reports whether the path exists.',
    object({ path }, ['path']), (args, { session }) => local.fileDetails(session.workspace, args.path), args => ({ value: args.path })),
  definition('search_text', 'files', 'Search for literal text in a workspace file or directory. Returns relative file paths, line numbers and excerpts.',
    object({ path, query: string('Literal text to find.', 400) }, ['query']),
    (args, { session, signal }) => local.searchText(session.workspace, args.path, args.query, signal),
    args => ({ value: [args.path ?? '.', args.query].join(' · ') })),
  definition('create_directory', 'writes', 'Create a directory and any missing parent folders in the workspace.', object({ path }, ['path']),
    (args, { session, signal }) => local.createDirectory(session.workspace, args.path, signal), args => ({ value: args.path })),
  definition('write_file', 'writes', 'Create a new UTF-8 text file such as HTML, Markdown or source code in the workspace. Use create_directory first if its parent does not exist. Existing files are preserved.',
    object({ path: filePath, content: string('Full text of the new file.', 20000, 0) }, ['path', 'content']),
    (args, { session, signal }) => local.writeText(session.workspace, args, signal), args => ({ value: args.path, preview: args.content })),
  definition('edit_file', 'writes', 'Replace a unique exact text excerpt in an existing workspace file. Read the file first. Include enough surrounding text to uniquely identify the excerpt.',
    object({ path: filePath, old_text: string('Exact existing text.', 12000), new_text: string('Replacement text.', 20000, 0) }, ['path', 'old_text', 'new_text']),
    (args, { session, signal }) => local.editText(session.workspace, args, signal),
    args => ({ value: args.path, preview: '- ' + args.old_text.split('\n').join('\n- ') + '\n+ ' + args.new_text.split('\n').join('\n+ ') })),
  definition('rename_files', 'writes', 'Rename one or more existing workspace files. List files first and supply each old and new relative name. Targets must be distinct and must not already exist.',
    object({ entries: { type: 'array', minItems: 1, maxItems: 40, items: object({ from: filePath, to: filePath }, ['from', 'to']) } }, ['entries']),
    (args, { session, signal }) => local.renameFiles(session.workspace, args.entries, signal),
    args => ({ value: args.entries[0].from + ' → ' + args.entries[0].to + (args.entries.length > 1 ? ' · ' + args.entries.length : ''),
      preview: args.entries.map(({ from, to }) => from + ' → ' + to).join('\n') })),
  definition('run_command', 'commands', 'Run a preset read-only workspace command. For list_directory, use next_offset to continue until it is null.',
    object({ command: choice('Preset name.', local.commandNames), path, query: string('Literal text to find for search_text.', 400), ...directoryPage }, ['command']),
    (args, { session, run, signal, outputLimit }) => local.runCommand(session.workspace, args, signal, run, outputLimit),
    args => ({ value: [args.command, args.path, args.query].filter(Boolean).join(' · ') })),
  definition('web_search', 'web', 'Search the public web for general pages and current information. Returns titles, URLs and snippets. Include date and place in time-sensitive queries and use web_fetch to verify promising results.',
    object({ query: string('Search query.', 500), limit: integer('Number of results.', 1, 8), freshness: choice('Prefer results from this period.', ['day', 'week', 'month', 'year']) }, ['query']),
    webSearch, args => ({ value: args.query, preview: args.freshness ? 'Freshness: ' + args.freshness : '' })),
  definition('web_fetch', 'web', 'Read the main text of a public HTTP or HTTPS page from its URL. Use a search result or user-provided link. Returns the source URL, title and excerpt.',
    object({ url: string('Public page URL.', 1700), max_chars: integer('Maximum excerpt length.', 500, 11000),
      find: string('Optional word or phrase to center the excerpt around.', 180) }, ['url']),
    webFetch, args => ({ value: args.url }))
];

function availableTools(session, options) {
  if (options.permission === 'chat') return [];
  return tools.filter(tool => options[tool.group] && (tool.group === 'web' || session.workspace) &&
    (options.permission !== 'read' || tool.group === 'files'));
}

function valid(value, schema) {
  if (schema.enum) return schema.enum.includes(value);
  if (schema.type === 'string') return typeof value === 'string' && !value.includes('\0') && value.length >= schema.minLength && value.length <= schema.maxLength;
  if (schema.type === 'integer') return Number.isSafeInteger(value) && value >= schema.minimum && value <= schema.maximum;
  if (schema.type === 'array') return Array.isArray(value) && value.length >= schema.minItems && value.length <= schema.maxItems && value.every(item => valid(item, schema.items));
  return value && typeof value === 'object' && !Array.isArray(value) && schema.required.every(key => Object.hasOwn(value, key)) &&
    Object.entries(value).every(([key, field]) => Object.hasOwn(schema.properties, key) && valid(field, schema.properties[key]));
}

function prepareCall(tool, raw) {
  const input = JSON.parse(raw || '{}');
  if (!valid(input, tool.api.function.parameters) || input.query !== undefined && !input.query.trim()) throw new Error('工具参数无效。');
  if (tool.name === 'web_fetch') publicUrl(input.url);
  return { input, ...tool.preview(input) };
}

function resultText(result, limit) {
  if (typeof result === 'string') return result.slice(0, limit);
  const serialized = JSON.stringify(result);
  if (serialized.length <= limit) return serialized;
  const copy = { ...result, truncated: true };
  const list = Array.isArray(copy.results) ? 'results' : Array.isArray(copy.matches) ? 'matches' : '';
  if (list) {
    copy[list] = [...copy[list]];
    while (copy[list].length && JSON.stringify(copy).length > limit) copy[list].pop();
  } else if (typeof copy.text === 'string') {
    while (copy.text.length && JSON.stringify(copy).length > limit) copy.text = copy.text.slice(0, Math.floor(copy.text.length * .8));
  } else return serialized.slice(0, limit);
  return JSON.stringify(copy);
}

module.exports = { availableTools, prepareCall, resultText };
