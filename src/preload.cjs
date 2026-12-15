const { contextBridge, ipcRenderer, webUtils } = require('electron');

const actions = [
  'snapshot', 'clipboard:write', 'release:check', 'release:install', 'release:activate', 'release:remove', 'release:page', 'release:folder', 'release:current-folder',
  'release:link', 'release:choose', 'release:import',
  'model:source', 'model:convert', 'model:discard', 'model:converter-download', 'model:converter-status', 'model:converter-files', 'model:import', 'model:select', 'model:remove', 'model:folder',
  'market:search', 'market:files', 'market:download', 'market:source-only', 'market:token', 'transfer:pause', 'transfer:clear',
  'profile:catalog', 'profile:scan', 'profile:preview', 'profile:import', 'profile:api-key', 'profile:save',
  'docs:catalog', 'docs:page', 'docs:image', 'docs:search', 'docs:assist', 'docs:cancel', 'docs:open-link',
  'settings:save', 'settings:launcher', 'settings:startup', 'settings:proxy', 'settings:directory', 'settings:python', 'settings:diagnose', 'settings:locale', 'settings:harness',
  'settings:platforms', 'settings:config-docs', 'settings:api-docs', 'settings:data',
  'service:start', 'service:stop', 'service:restart', 'service:page-bounds', 'service:page-reload', 'service:open-browser',
  'api:catalog', 'api:request', 'api:cancel', 'test:select-model', 'test:cancel', 'test:session', 'test:sessions', 'test:approval', 'test:regenerate',
  'launcher:project', 'launcher-update:info', 'launcher-update:check', 'launcher-update:download', 'launcher-update:stop-download',
  'launcher-update:releases', 'launcher-update:choose', 'launcher-update:cancel', 'launcher-update:apply'
];

const desktop = {};
for (const action of actions) desktop[action] = (...args) => ipcRenderer.invoke(action, ...args);
desktop['test:run'] = (input, files = []) => ipcRenderer.invoke('test:run', input, files.map(file => webUtils.getPathForFile(file)));
desktop['launcher-update:drop'] = file => ipcRenderer.invoke('launcher-update:inspect', webUtils.getPathForFile(file));
for (const event of ['state', 'log', 'log-reset', 'test-delta', 'test-timeline', 'test-tool', 'test-approval', 'service-page-status', 'api-event', 'docs-progress', 'launcher-update-progress']) {
  desktop['on:' + event] = callback => ipcRenderer.on('desktop:' + event, (_event, value) => callback(value));
}
contextBridge.exposeInMainWorld('desktop', desktop);
