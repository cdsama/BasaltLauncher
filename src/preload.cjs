const { contextBridge, ipcRenderer, webUtils } = require('electron');

const actions = [
  'model:details','adapter:manage','release:diff','monitor:abort','service:diagnosis','profiles:manage','network:check','adapter:local','service:recover','adapter:pick','adapter:search','adapter:files','adapter:download','monitor:read','benchmark:auto','benchmark:rank','benchmark:delete','benchmark:run','benchmark:history','benchmark:cancel','snapshot', 'clipboard:write', 'release:check', 'release:install', 'release:activate', 'release:remove', 'release:page', 'release:folder', 'release:current-folder',
  'release:link', 'release:choose', 'release:import',
  'model:source', 'model:convert', 'model:resplit', 'model:discard', 'model:converter-download', 'model:converter-status', 'model:converter-files', 'model:import', 'model:select', 'model:remove', 'model:folder',
  'market:search', 'market:files', 'market:download', 'market:source-only', 'market:token', 'transfer:cancel-release', 'transfer:pause', 'transfer:clear',
  'tuning:generate', 'tuning:apply', 'tuning:cancel', 'tuning:rollback',
  'profile:inspect', 'profile:history', 'profile:catalog', 'profile:scan', 'profile:preview', 'profile:external', 'profile:directory', 'profile:import', 'profile:api-key', 'profile:save',
  'docs:catalog', 'docs:page', 'docs:image', 'docs:search', 'docs:assist', 'docs:cancel', 'docs:open-link',
  'settings:save', 'settings:launcher', 'settings:startup', 'settings:proxy', 'settings:directory', 'settings:python', 'settings:diagnose', 'settings:locale', 'settings:harness',
  'settings:platforms', 'settings:config-docs', 'settings:api-docs', 'settings:data',
  'service:start', 'service:stop', 'service:restart', 'service:page-bounds', 'service:page-reload', 'service:open-browser',
  'api:docs', 'api:catalog', 'api:request', 'api:cancel', 'test:select-model', 'test:cancel', 'test:session', 'test:sessions', 'test:storage', 'test:manage', 'test:timeline', 'test:approval', 'test:regenerate',
  'launcher:project', 'launcher-update:info', 'launcher-update:check', 'launcher-update:download', 'launcher-update:stop-download',
  'launcher-update:releases', 'launcher-update:choose', 'launcher-update:cancel', 'launcher-update:apply'
];

const desktop = {};
for (const action of actions) desktop[action] = (...args) => ipcRenderer.invoke(action, ...args);
const restoredFiles = new Map();
function filePath(file) {
  return restoredFiles.get(file.queueKey) || webUtils.getPathForFile(file);
}
desktop['test:queues'] = async () => {
  const jobs = await ipcRenderer.invoke('test:queues');
  for (const job of jobs) for (const entry of job.sent) {
    const queueKey = crypto.randomUUID();
    restoredFiles.set(queueKey, entry.path);
    delete entry.path;
    entry.file.queueKey = queueKey;
  }
  return jobs;
};
desktop['test:save-queues'] = jobs => ipcRenderer.invoke('test:save-queues', jobs.map(({ input, sent }) => ({
  input, sent: sent.map(({ file, kind }) => ({ kind, path: filePath(file), file: { name: file.name, size: file.size } }))
})));
desktop['test:run'] = (input, files = []) => ipcRenderer.invoke('test:run', input, files.map(filePath));
desktop['launcher-update:drop'] = file => ipcRenderer.invoke('launcher-update:inspect', webUtils.getPathForFile(file));
for (const event of ['state','lab-step', 'tuning-step', 'log', 'log-reset', 'test-delta', 'test-timeline', 'test-tool', 'test-approval', 'service-page-status', 'api-event', 'docs-progress', 'launcher-update-progress']) {
  desktop['on:' + event] = callback => ipcRenderer.on('desktop:' + event, (_event, value) => callback(value));
}
contextBridge.exposeInMainWorld('desktop', desktop);
