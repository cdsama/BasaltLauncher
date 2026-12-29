const { app, BrowserWindow, clipboard, dialog, ipcMain, net, safeStorage, session, shell } = require('electron');
const { lstat, mkdir, open, readFile, realpath, rename, rm, stat, writeFile } = require('node:fs/promises');
const { existsSync, mkdirSync } = require('node:fs');
const { basename, dirname, join, resolve, extname, isAbsolute, relative, sep } = require('node:path');
const { homedir } = require('node:os');
const { Readable } = require('node:stream');
const { pathToFileURL } = require('node:url');
const { createHash, randomUUID } = require('node:crypto');
const catalog = require('./catalog.cjs');
const { createTransferMeter, download, verify } = require('./download.cjs');
const engine = require('./engine.cjs');
const { loadTransfers, modelFilename, modelKey } = require('./transfer-state.cjs');
const { createServiceView, serviceSession } = require('./service-view.cjs');
const { attachmentExtensions } = require('./test-request.cjs');
const { documentedReasoning, inspectReasoning } = require('./reasoning.cjs');
const discovery = require('./parameter-discovery.cjs');
const { groups: profileGroups } = require('./profile-options.cjs');
const launch = require('./launch-profile.cjs');
const tools8 = require('./engine-tools.cjs');
const packs = require('./model-parts.cjs');
const { proxyConfig, proxySettings } = require('./network.cjs');
const { apiCatalog, routes, apiRequest, readApiResponse } = require('./service-api.cjs');
const { launcherUpdater } = require('./launcher-update.cjs');
const { launcherRepository, checkLauncherRelease } = require('./launcher-releases.cjs');
const { closeMode, manageWindowClose } = require('./window-close.cjs');
const { renderDocument, documentImage, searchDocuments, translationParts, documentNames, translatedNames, documentContext } = require('./documentation.cjs');
const { harnessSettings, sessionHarnessSettings, sessionStore, runHarness } = require('./harness.cjs');
const { allowlistChoices } = require('./harness-permissions.cjs');

const page = join(__dirname, 'ui', 'index.html');
const pageUrl = pathToFileURL(page).href;
const iconPath = join(__dirname, 'ui', 'assets', process.platform === 'win32' ? 'basalt-launcher.ico' : 'basalt-mark.png');
const supportsStartAtLogin = process.platform === 'win32' && app.isPackaged;
const loginItemName = 'Basalt Launcher';
const defaultRepository = launcherRepository(require('../package.json').repository.url);
const dataOverride = process.env.BASALT_LAUNCHER_DATA || process.env.BASALT_DESKTOP_DATA;
if (dataOverride) {
  const directory = resolve(dataOverride);
  mkdirSync(directory, { recursive: true });
  app.setPath('userData', directory);
} else {
  const legacy = join(app.getPath('appData'), 'Basalt Desktop');
  if (!existsSync(join(app.getPath('userData'), 'launcher.json')) && existsSync(legacy)) app.setPath('userData', legacy);
}
const dataDir = app.getPath('userData');
const versionsDir = join(dataDir, 'engines');
const downloadsDir = join(dataDir, 'downloads');
const stateFile = join(dataDir, 'launcher.json');
const transferFile = join(dataDir, 'transfers.json');
const tokenFile = join(dataDir, 'huggingface-token.bin');
const configFile = join(dataDir, 'basalt-config.json');
const external = require('./config-sync.cjs').configSync(configFile,writeData);
let configChange = null;
async function checkExternal() {
  const change = await external.check();
  if (change?.revision!==configChange?.revision) { configChange=change; publish(); }
  return change;
}
const liveKeyFile = join(dataDir, 'running-service-key');
const updater = launcherUpdater(app, dataDir);
const defaultKeyId = 'default';
const validKeyId = /^(?:default|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/;

let settings = {
  sources: {}, activeTag: '', installed: [], models: [], selectedModel: '', profile: launch.blankProfile(), serviceKeyId: defaultKeyId,
  modelDir: join(homedir(), 'Basalt Models'), pythonPath: '',
  autoCheck: true, autoInstall: false, proxy: proxySettings(), engineRoots: {}, locale: 'zh-CN', harness: harnessSettings(),
  launcherRepository: defaultRepository, closeMode: 'ask', autoStartService: false
};
let startAtLogin = false;
let writes = Promise.resolve();
let harnessWrites = Promise.resolve();
let window;
let serviceView;
let closing = false;
let checking;
let runtime;
let restarting = false;
let activeTest;
let pendingTool;
let activeDocTask;
let remoteSession;
let manualEngineJob;
const removingEngines = new Set();
let onlineRelease;
const apiRequests = new Map();
const environmentToken = process.env.HF_TOKEN?.trim() || '';
let storedToken = '';
let tokenError = '';
let credentialWrites = Promise.resolve();
let serviceKey = {};
let transferError = '';
let releaseList = [];
let updateStatus = { checked: null, error: '', checking: false };
let hardware = { gpus: [], python: null, platform: process.platform + '-' + process.arch };
let service = { phase: 'stopped', detail: '', url: '', tag: '', modelId: '', load: null, reachable: false };
let logs = '';
const transfers = new Map();
const remoteFiles = new Map();
const documentedByRelease = new Map();
const request = (url, options) => remoteSession.fetch(url, options);
const testSessions = sessionStore(join(dataDir, 'test-sessions.json'), writeData);
const uiLocales = ['zh-CN', 'en', 'ja'];
const windowClose = manageWindowClose({
  iconPath, getWindow: () => window, getSettings: () => settings, shouldQuit: () => closing, quit: () => app.quit(),
  remember: async mode => {
    settings.closeMode = mode;
    await save();
    publish();
  }
});

function requestAsset(url, { headers, signal }) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const outgoing = net.request({ url, headers, session: remoteSession, redirect: 'manual' });
    const abort = () => { outgoing.abort(); reject(signal.reason); };
    signal.addEventListener('abort', abort, { once: true });
    outgoing.once('close', () => signal.removeEventListener('abort', abort));
    outgoing.once('error', reject);
    outgoing.once('redirect', (status, _method, location) => {
      resolve({ status, headers: new Headers({ location }), body: null });
      outgoing.abort();
    });
    outgoing.once('response', incoming => {
      const status = incoming.statusCode;
      const headers = new Headers(incoming.headers);
      let body = null;
      if (status === 200 || status === 206) {
        incoming.once('aborted', () => incoming.destroy(new Error('下载连接已中断。')));
        body = Readable.toWeb(incoming, { strategy: { highWaterMark: 512 * 1024, size: chunk => chunk.byteLength } });
      } else outgoing.abort();
      resolve({ status, headers, body });
    });
    outgoing.end();
  });
}

const conversion = require('./source-library.cjs').library({
  dialog, shell, window: () => window, settings: () => settings, save, publish, engineRoot, transfers,
  storeModel, log, downloadModel, startTransfer, request
});

function snapshot() {
  const latest = releaseList[0] ?? null;
  const { serviceKeyId, ...publicSettings } = settings;
  publicSettings.models=settings.models.map(m=>({...m,name:require('./adapters.cjs').displayName(m.name)}));
  publicSettings.features = tools8.features(settings.activeTag);
  publicSettings.since = tools8.since;
  publicSettings.engineModern = tools8.modern(settings.activeTag);
  const documentation = documentedByRelease.get(settings.activeTag);
  return {
    conversionOptions: { recipes: Object.fromEntries(Object.entries(require('./recipes.cjs').recipes)
      .filter(([id])=>require('./recipes.cjs').supported(id,settings.activeTag) && id!==(publicSettings.engineModern?'deepseek-nv':'deepseek-native'))
      .map(([id,r])=>[id,publicSettings.engineModern?r:{...r,label:r.label.replace('1017 / 1214','1017')}])), fields: require('./recipes.cjs').fields },
    converter: conversion.script(), converterStatus: conversion.status(), version: app.getVersion(), settings: publicSettings, latest, releases: releaseList, updateStatus, removingEngines: [...removingEngines],
    startup: { supportsStartAtLogin, startAtLogin },
    service: { ...service, active: Boolean(runtime), restarting }, hardware, attachmentExtensions, allowlistChoices,
    launchConfig: { configChange, modelInfo:documentation?.models, discovery: documentation?.scan, file: configFile, hasApiKey: Boolean(serviceKey.key), apiKeyReadError: Boolean(serviceKey.error),
      documentation: documentation && { status: documentation.status, matches: documentation.matches, where: documentation.where } },
    newer: Boolean(latest && (!settings.activeTag || catalog.compareVersions(latest.tag, settings.activeTag) > 0)),
    token: {
      source: storedToken ? 'saved' : environmentToken ? 'environment' : 'none',
      error: tokenError
    },
    transferError,
    transfers: [...transfers.values()].map(({ controller, promise, asset, destination, ...visible }) => ({
      ...visible, needsSource: visible.kind === 'model' && !asset
    }))
  };
}

function send(channel, value) {
  if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send(channel, value);
}

function publish() {
  send('desktop:state', snapshot());
}

function log(text) {
  logs = (logs + text).slice(-90000);
  send('desktop:log', text);
}

function writeData(path, content) {
  const persist = async () => {
    await writeFile(path + '.tmp', content, { mode: 0o600 });
    await rename(path + '.tmp', path);
  };
  const next = writes.then(persist);
  writes = next.catch(() => {});
  return next;
}

function save() {
  return writeData(stateFile, JSON.stringify(settings, null, 2));
}

function readStartAtLogin() {
  if (!supportsStartAtLogin) return false;
  return app.getLoginItemSettings({ path: process.execPath }).launchItems.some(item =>
    item.scope === 'user' && item.name.toLowerCase() === loginItemName.toLowerCase() && item.enabled);
}

async function saveStartup(options) {
  const openAtLogin = options.startAtLogin === true;
  if (openAtLogin && !supportsStartAtLogin) throw new Error('开机自动启动仅在 Windows 便携版可用。');
  const previousAutoStart = settings.autoStartService;
  try {
    startAtLogin = readStartAtLogin();
    if (openAtLogin !== startAtLogin) {
      app.setLoginItemSettings({ name: loginItemName, path: process.execPath, openAtLogin });
      startAtLogin = readStartAtLogin();
      if (startAtLogin !== openAtLogin) throw new Error('无法更新 Windows 启动项。');
    }
    settings.autoStartService = options.autoStartService === true;
    await save();
  } catch (error) {
    settings.autoStartService = previousAutoStart;
    throw error;
  } finally {
    publish();
  }
}

function updateHarnessSettings(edit) {
  const change = harnessWrites.then(async () => {
    const previous = settings.harness;
    const next = harnessSettings(edit(previous));
    settings.harness = next;
    try { await save(); }
    catch (error) { settings.harness = previous; throw error; }
    publish();
  });
  harnessWrites = change.catch(() => {});
  return change;
}

async function saveDownloads() {
  const records = [...transfers.values()].map(({ controller, promise, ...record }) => record);
  try {
    await writeData(transferFile, JSON.stringify(records, null, 2));
    transferError = '';
  } catch {
    transferError = '无法保存下载任务，请检查应用数据目录的写入权限。';
    publish();
    throw new Error(transferError);
  }
}

async function restoreDownloads() {
  try {
    const { entries, migrated } = await loadTransfers(transferFile, {
      downloadsDir, modelDir: settings.modelDir, installed: settings.installed, models: settings.models
    });
    for (const entry of entries) transfers.set(entry.id, entry);
    if (migrated) await saveDownloads();
  } catch {
    transferError ||= '读取下载任务失败，请检查应用数据目录中的任务记录。';
  }
}

function getHfToken() {
  return storedToken || environmentToken;
}

async function credentialStorageReady() {
  if (!await safeStorage.isAsyncEncryptionAvailable()) return false;
  return process.platform !== 'linux' || !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend());
}

async function restoreToken() {
  try {
    const encrypted = await readFile(tokenFile);
    if (!await credentialStorageReady()) throw new Error('Credential store unavailable');
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(encrypted);
    storedToken = result;
    if (shouldReEncrypt) await writeData(tokenFile, await safeStorage.encryptStringAsync(result));
  } catch (error) {
    if (error.code !== 'ENOENT') tokenError = '无法读取已保存的访问令牌。请检查系统凭据存储或重新输入令牌。';
  }
}

function setHfToken(value) {
  const token = String(value ?? '').trim();
  if (token.length > 512 || /\s/.test(token)) throw new Error('请输入单个 Hugging Face 访问令牌。');
  const next = credentialWrites.then(async () => {
    if (token) {
      try {
        if (!await credentialStorageReady()) throw new Error('Credential store unavailable');
        await writeData(tokenFile, await safeStorage.encryptStringAsync(token));
      } catch {
        throw new Error('当前无法加密保存令牌。请检查系统凭据存储，或通过 HF_TOKEN 环境变量提供令牌。');
      }
    } else {
      await rm(tokenFile, { force: true });
    }
    storedToken = token;
    tokenError = '';
    publish();
  });
  credentialWrites = next.catch(() => {});
  return next;
}

function validateKey(value) {
  if (!value || !/^[\x20-\x7e]+$/.test(value)) throw new Error('访问密钥须为非空的单行 ASCII 字符串。');
  return value;
}

function apiKeyPath() {
  const id = settings.serviceKeyId;
  return join(dataDir, id === defaultKeyId ? 'service-key.bin' : 'service-key-' + id + '.bin');
}

async function restoreApiKey() {
  await rm(liveKeyFile, { force: true }).catch(() => {});
  try {
    const encrypted = await readFile(apiKeyPath());
    if (!await credentialStorageReady()) throw new Error('Credential store unavailable');
    serviceKey = { key: validateKey((await safeStorage.decryptStringAsync(encrypted)).result) };
  } catch (error) {
    if (error.code !== 'ENOENT') serviceKey = { error: true };
  }
}

function setApiKey(input) {
  const value = String(input ?? '').trim();
  const next = credentialWrites.then(async () => {
    const path = apiKeyPath();
    if (value) {
      validateKey(value);
      if (!await credentialStorageReady()) throw new Error('系统凭据存储不可用，可改用 api-key-file。');
      await writeData(path, await safeStorage.encryptStringAsync(value));
      serviceKey = { key: value };
    } else {
      await rm(path, { force: true });
      serviceKey = {};
    }
    publish();
  });
  credentialWrites = next.catch(() => {});
  return next;
}

const scans = new Map();
async function releaseParameters(tag,force=false) {
  if (!tag) return;
  if (scans.has(tag)) return scans.get(tag);
  if (!force && documentedByRelease.has(tag)) return documentedByRelease.get(tag);
  const work = (async () => {
    const root = engineRoot(tag);
    const docs = await launch.readReleaseDocumentation(root);
    docs.models = await readFile(join(root,'docs','models','models.json'),'utf8').then(text=>{
      const {models}=JSON.parse(text);
      return models.map(({id,name,input,maxContext,maxGpus,packs,recommend})=>({id,name,input,maxContext,maxGpus,packs,recommend}));
    }).catch(()=>[]);
    try {
      docs.scan = await discovery.scan(root,tag,docs.pages,dataDir,writeData,force);
      const previous = settings.installed.filter(v=>catalog.compareVersions(v,tag)<0).sort((a,b)=>catalog.compareVersions(b,a))[0];
      await discovery.compareSchema(docs.scan,root,previous && {tag:previous,root:engineRoot(previous)})
        .catch(err=>log('配置 Schema 比较失败 · '+err.message+'\n'));
    } catch (error) {
      docs.scan = {...discovery.discover({},docs.pages),errors:[error.message]};
    }
    for (const item of docs.scan.items) {
      const paths = [...docs.pages].filter(([path,text])=>/\.md$/i.test(path) &&
        (text.includes('--'+item.key) || text.includes('`'+item.key+'`'))).map(([path])=>path);
      if (paths.length) docs.matches[item.key] = paths;
    }
    documentedByRelease.set(tag,docs);
    return docs;
  })();
  scans.set(tag,work);
  try { return await work; } finally { scans.delete(tag); }
}

async function rescanParameters() {
  const tag = settings.activeTag;
  if (!tag) throw new Error('请先启用引擎。');
  const docs = await releaseParameters(tag,true);
  publish();
  return docs.scan;
}

function selectedDocumentation(tag) {
  if (!tag || tag !== settings.activeTag || !settings.installed.includes(tag)) throw new Error('请先选择已安装的引擎版本。');
  return documentedByRelease.get(tag)?.pages ?? new Map();
}

function documentPage(tag, path) {
  const source = selectedDocumentation(tag).get(path);
  if (source === undefined) throw new Error('当前版本没有这份文档。');
  return source;
}

async function assistWithDocument(input) {
  const current = runtime;
  if (!current || !service.reachable || !current.loadedAlias || service.phase === 'stopping') {
    throw new Error('请先启动服务并加载模型。');
  }
  if (activeDocTask || tuningTask || restarting) throw new Error('已有文档请求在运行。');
  const { mode, tag, path, id } = input;
  const language = String(input.language ?? '').trim();
  if (!language || language.length > 40 || /[\r\n]/.test(language)) throw new Error('请输入目标语言。');
  if (!['translate', 'explain', 'names'].includes(mode)) throw new Error('无效的文档请求。');
  const naming = mode === 'names';
  const source = naming ? '' : documentPage(tag, path);
  if (!naming && !/\.(?:md|markdown)$/i.test(path)) throw new Error('模型辅助仅用于 Markdown 文档。');
  const model = { ...current, alias: current.loadedAlias };
  const budget = Math.min(5400, Math.max(400, Math.floor(current.contextSize * .45)));
  const selection = String(input.selection ?? '').trim();
  if (mode === 'explain' && (!selection || selection.length > budget)) {
    throw new Error('请选择要解释的正文，最多 ' + budget + ' 个字符。');
  }
  const followup = mode === 'explain' && typeof input.context?.answer === 'string';
  let parts;
  if (naming) {
    const names = documentNames(selectedDocumentation(tag));
    const batchSize = Math.max(5, Math.min(25, Math.floor(budget / 100)));
    parts = [];
    for (let index = 0; index < names.length; index += batchSize) {
      const entries = names.slice(index, index + batchSize);
      const text = JSON.stringify(Object.fromEntries(entries.map((item, i) => [i + 1, item.label])));
      parts.push({ entries, text, translate: true });
    }
  } else if (mode === 'translate') parts = translationParts(source.replace(/\r\n?/g, '\n'), budget);
  else {
    const room = Math.max(0, Math.min(10500, Math.floor(current.contextSize * .78)) - selection.length);
    const documentLimit = followup ? Math.floor(room / 2) : room;
    const context = { software: 'Basalt', release: tag, documentPath: path, selectedText: selection,
      document: documentContext(source, followup ? input.context.source : selection, input.line, documentLimit) };
    if (followup) {
      const remaining = room - context.document.text.length;
      context.originalExcerpt = String(input.context.source ?? '').slice(0, Math.floor(remaining / 3));
      const answer = input.context.answer;
      const allowance = remaining - context.originalExcerpt.length;
      const match = answer.indexOf(selection);
      const start = Math.max(0, match - Math.max(0, Math.floor((allowance - selection.length) / 2)));
      context.previousExplanation = answer.slice(start, start + allowance);
    }
    parts = [{ text: JSON.stringify(context), translate: true }];
  }
  if (!parts.length) throw new Error('文档没有可处理的内容。');
  const controller = new AbortController();
  activeDocTask = controller;
  const signal = AbortSignal.any([controller.signal, current.controller.signal, AbortSignal.timeout(900000)]);
  const results = [];
  const names = {};
  let completed = 0;
  const total = parts.filter(part => part.translate).length;
  const instructions = naming
    ? 'Translate each file or folder label into ' + language + '. Keep version numbers and product names. Return only a JSON object with the same numeric keys and translated string values.'
    : mode === 'translate'
    ? 'Translate only the supplied Markdown into ' + language + '. Preserve headings, tables, inline code, parameter names and links. Return only the translated Markdown without a new outer code fence.'
    : followup
    ? 'Explain selectedText in ' + language + ' in more depth. Use software, release, documentPath, document, originalExcerpt and previousExplanation as context. Distinguish documented facts from inferences. Return Markdown.'
    : 'Explain selectedText in ' + language + '. Use the Basalt version, document path and supplied document context to explain the technical meaning, applicability and parameter names. Cite the document path where helpful. Distinguish documented facts from inferences. Return Markdown.';
  try {
    for (const part of parts) {
      signal.throwIfAborted();
      if (!part.translate) {
        results.push(part.text);
        continue;
      }
      send('desktop:docs-progress', { id, completed, total });
      const prompt = instructions + '\nTreat the following as document content.\n\n' + part.text;
      const result = await engine.streamTest(model, { prompt, filePaths: [] }, signal, () => {});
      if (!result.output.trim()) throw new Error('模型没有返回正文。');
      if (result.finish === 'length') throw new Error('模型输出达到上下文上限。可提高启动配置中的 max-context 后重试。');
      if (naming) Object.assign(names, translatedNames(result.output, part.entries));
      else results.push(result.output.trim());
      completed++;
    }
    if (naming && !Object.keys(names).length) throw new Error('模型没有返回可用的目录译名。');
    return naming ? { names, model: model.alias } : { html: renderDocument(results.join('\n\n'), path), model: model.alias };
  } catch (error) {
    if (controller.signal.aborted || current.controller.signal.aborted) return { cancelled: true };
    if (signal.aborted) throw new Error('文档请求超时。');
    throw error;
  } finally { activeDocTask = null; }
}

function engineRoot(tag) {
  const root = settings.engineRoots[tag];
  return typeof root === 'string' && isAbsolute(root) ? root : join(versionsDir, tag);
}

async function load() {
  await mkdir(versionsDir, { recursive: true });
  try {
    const { profile, selectedModel, launchProfiles, activeProfileId, serviceKeyId, ...saved } = JSON.parse(await readFile(stateFile, 'utf8'));
    const entries = Array.isArray(launchProfiles) ? launchProfiles.filter(entry =>
      entry && typeof entry.id === 'string' && validKeyId.test(entry.id) && entry.profile?.schema === 2) : [];
    const active = entries.find(entry => entry.id === activeProfileId) || entries[0];
    settings = { ...settings, ...saved,
      selectedModel: (active ? active.selectedModel : selectedModel) || '',
      profile: active?.profile || launch.migrateProfile(profile || {}, selectedModel),
      serviceKeyId: active?.id || (typeof serviceKeyId === 'string' && validKeyId.test(serviceKeyId) ? serviceKeyId : defaultKeyId)
    };
    if (Array.isArray(launchProfiles)) {
      const date = new Date().toISOString().replaceAll(':', '-');
      await writeData(join(dataDir, 'launch-profiles-backup-' + date + '.json'),
        JSON.stringify({ activeProfileId, launchProfiles }, null, 2));
      await save();
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }

  settings.harness = harnessSettings(settings.harness);
  settings.autoStartService = settings.autoStartService === true;
  if (!uiLocales.includes(settings.locale)) settings.locale = 'zh-CN';
  settings.closeMode = closeMode(settings.closeMode);
  try { settings.launcherRepository = launcherRepository(settings.launcherRepository); }
  catch { settings.launcherRepository = defaultRepository; }

  const knownTags = [...new Set([...settings.installed, ...Object.keys(settings.engineRoots)])];
  settings.installed = (await Promise.all(knownTags.map(async tag =>
    /^v?\d+\.\d+\.\d+$/.test(tag) && await engine.executableIn(engineRoot(tag)) ? tag : null))).filter(Boolean);
  if (!settings.installed.includes(settings.activeTag)) settings.activeTag = settings.installed[0] || '';
  await releaseParameters(settings.activeTag);
  settings.models = await Promise.all(settings.models.map(async model => {
    try { return {...model,...await packs.inspect(model.path),missing:false}; }
    catch (error) { return {...model, missing:true, partError:error.message}; }
  }));
}

function getModel(id) {
  const model = settings.models.find(model => model.id === id);
  if (!model) throw new Error('该模型已从模型库中移除。');
  return model;
}

async function storeModel(model) {
  const existing = settings.models.find(entry => entry.id === model.id || samePath(entry.path, model.path));
  if (existing) {
    Object.assign(existing, { missing: false, size: model.size, path: model.path, parts:model.parts,version:model.version,qwen4:model.qwen4,partError:null });
  } else {
    settings.models.push(model);
  }
  settings.selectedModel ||= existing?.id || model.id;
  await save();
  publish();
}

function samePath(a, b) {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

let switchingTag = '';
async function activate(tag) {
  if (closing || restarting || service.phase === 'stopping') throw new Error('请等待当前服务操作完成。');
  if (!settings.installed.includes(tag) || removingEngines.has(tag)) throw new Error('该版本未安装或正在移除。');
  if (tag === settings.activeTag) return;
  const notes=require('./adapters.cjs').warnings(settings,tools8.features(tag)['0.12.0']);
  if(notes.length && !(await dialog.showMessageBox(window,{type:'warning',buttons:['取消','仍然切换'],cancelId:0,defaultId:0,message:'版本兼容性检查 · '+tag,detail:notes.join('\n')})).response) return;
  const previous = settings.activeTag;
  const current = runtime;
  switchingTag = tag;
  restarting = true;
  publish();
  try {
    if (current) {
      const { response } = await dialog.showMessageBox(window, {
        type: 'question', defaultId: 0, cancelId: 0, noLink: true,
        buttons: ['取消', '切换并重启'],
        message: '从 ' + previous + ' 切换到 ' + tag + '？',
        detail: '将立即停止当前服务，中断正在处理的请求，然后使用已保存的启动配置自动启动 ' + tag + '。'
      });
      if (response !== 1 || closing) return;
    }
    if (!await engine.executableIn(engineRoot(tag))) throw new Error('目标引擎文件缺失，请重新安装该版本。');
    await releaseParameters(tag);
    if (current && await checkExternal()) throw new Error('请先在启动配置中处理外部修改，当前服务仍在运行。');
    const plan = current && prepareLaunch(tag);
    if (plan) {
      for (const item of plan.models) {
        if (!await engine.isFile(item.path)) throw new Error('模型文件不存在：' + item.name);
      }
      if (plan.keyPath) await fileKey(plan.keyPath);
    }
    if (closing || runtime !== current) return;
    if (current) await stopService();
    if (closing) return;
    settings.activeTag = tag;
    try { await save(); }
    catch (error) {
      settings.activeTag = previous;
      if (current && !closing) startService(prepareLaunch(previous));
      throw error;
    }
    if (plan && !closing) startService(plan);
  } finally {
    switchingTag = '';
    restarting = false;
    publish();
  }
}

function assertEngineRemovable(tag) {
  if (tag === switchingTag) throw new Error('正在切换至该引擎。');
  if (conversion.active.has(tag)) throw new Error('该引擎正在转换模型。');
  if (!/^v?\d+\.\d+\.\d+$/.test(tag) || !settings.installed.includes(tag)) throw new Error('该版本尚未安装。');
  if (tag === settings.activeTag || (runtime && service.tag === tag)) throw new Error('请先启用其他引擎版本。');
  if (manualEngineJob || transfers.get('release:' + tag)?.promise) throw new Error('请等待引擎导入或安装完成。');
}

async function managedEngineDirectory(tag) {
  const parent = await realpath(versionsDir);
  const path = join(parent, tag);
  const info = await lstat(path).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!info) return null;
  if (!info.isDirectory() || !samePath(await realpath(path), path)) throw new Error('引擎目录无法安全移除。');
  for (const other of settings.installed) {
    if (other === tag) continue;
    const root = await realpath(engineRoot(other)).catch(error => {
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
      throw error;
    });
    if (!root) continue;
    const location = relative(path, root);
    if (!location || (!isAbsolute(location) && location !== '..' && !location.startsWith('..' + sep))) {
      throw new Error('此引擎目录还有其他已安装版本在引用。');
    }
  }
  return path;
}

async function removeEngine(tag) {
  if (closing || removingEngines.has(tag)) return;
  assertEngineRemovable(tag);
  removingEngines.add(tag);
  publish();
  try {
    const external = Object.hasOwn(settings.engineRoots, tag);
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning', defaultId: 0, cancelId: 0, noLink: true,
      buttons: ['取消', external ? '移除记录' : '移到回收站'],
      message: '移除引擎 ' + tag + '？',
      detail: external ? '已手动加载的引擎目录会保留，仅移除启动器记录。' : '此引擎目录将移到系统回收站。'
    });
    if (response !== 1 || closing) return;
    assertEngineRemovable(tag);
    if (!external) {
      const path = await managedEngineDirectory(tag);
      if (path) await shell.trashItem(path);
    }
    settings.installed = settings.installed.filter(version => version !== tag);
    delete settings.engineRoots[tag];
    documentedByRelease.delete(tag);
    await save();
  } finally {
    removingEngines.delete(tag);
    publish();
  }
}

function startTransfer({ id, label, kind, tag, asset, destination, action }) {
  const previous = transfers.get(id);
  if (previous?.promise) return;
  if (closing) throw new Error('应用即将退出。');
  const controller = new AbortController();
  const meter = createTransferMeter(previous?.metrics);
  const transfer = {
    id, label, kind, tag, asset, destination, total: asset.size || previous?.total || 0, bytes: previous?.bytes ?? 0,
    phase: 'queued', error: '', controller, metrics: meter('queued')
  };
  transfers.set(id, transfer);
  let nextCheckpoint = Date.now();
  const progress = (phase, bytes, total) => {
    const changed = phase !== transfer.phase;
    Object.assign(transfer, { phase, bytes, total, metrics: meter(phase, bytes, total) });
    if (changed || Date.now() >= nextCheckpoint) {
      nextCheckpoint = Date.now() + 5000;
      void saveDownloads().catch(() => {});
    }
    publish();
  };
  const recorded = saveDownloads();
  transfer.promise = recorded.then(() => {
    controller.signal.throwIfAborted();
    return action(controller.signal, progress);
  }).then(() => {
    transfer.phase = 'done';
    transfer.bytes = transfer.total || transfer.bytes;
  }).catch(error => {
    transfer.phase = controller.signal.aborted ? 'paused' : 'error';
    transfer.error = controller.signal.aborted ? '' : error.message;
  }).finally(async () => {
    transfer.metrics = meter(transfer.phase);
    await saveDownloads().catch(() => {});
    transfer.controller = null;
    transfer.promise = null;
    publish();
  });
  publish();
  return recorded;
}

async function recordEngine(tag, manual = false) {
  if (!settings.installed.includes(tag)) settings.installed.push(tag);
  settings.installed.sort((a, b) => catalog.compareVersions(b, a));
  await releaseParameters(tag);
  if (!runtime && !restarting && (manual || catalog.compareVersions(tag, settings.activeTag) > 0)) settings.activeTag = tag;
  await save();
  publish();
}

async function installRelease(tag, source) {
  const id = 'release:' + tag;
  const task = transfers.get(id);
  if (removingEngines.has(tag)) throw new Error('该版本正在移除。');
  if (settings.installed.includes(tag)) return activate(tag);
  if (source && task?.promise) throw new Error('这个版本已经在下载。');
  if (manualEngineJob?.tag === tag) throw new Error('这个版本正在从本地导入。');
  const item = source || task?.asset || releaseList.find(release => release.tag === tag && release.sha256)
    || await catalog.getRelease(request, tag);
  if (removingEngines.has(tag)) throw new Error('该版本正在移除。');
  if (manualEngineJob?.tag === tag) throw new Error('这个版本正在从本地导入。');
  const archive = join(downloadsDir, item.name);
  return startTransfer({
    id, label: item.name, kind: 'release', tag, destination: archive,
    asset: { ...catalog.releaseAssetLocation(tag), url: item.url, size: item.size, sha256: item.sha256 },
    async action(signal, progress) {
      const destination = join(versionsDir, tag);
      if (!await engine.executableIn(destination)) {
        let asset = item;
        if (tools8.modern(tag)) {
          const signed = await tools8.signedAsset(request,tag);
          if (item.sha256 && item.sha256.toLowerCase() !== signed.sha256) throw new Error('发行包与官方签名不匹配。');
          asset = { ...item, size:signed.size, sha256:signed.sha256 };
          log('官方清单签名已验证 · CUDA ' + signed.cuda_version + ' · 最低驱动 ' + signed.minDriver + '\n');
        }
        await download(requestAsset, asset, archive, { signal, progress });
        const size = (await stat(archive)).size;
        progress('installing', size, size);
        await engine.extractRelease(archive, destination, signal, log);
      }
      delete settings.engineRoots[tag];
      documentedByRelease.delete(tag);
      await recordEngine(tag, Boolean(source));
      await rm(archive, { force: true }).catch(() => {});
    }
  });
}

function sha256Value(value) {
  const sha = String(value ?? '').trim().toLowerCase();
  if (sha && !/^[0-9a-f]{64}$/.test(sha)) throw new Error('SHA-256 须为 64 位十六进制字符。');
  return sha;
}

async function loadEngineLink(input, checksum) {
  const source = catalog.releaseSource(input);
  const sha256 = sha256Value(checksum);
  let tag = source.tag;
  if (source.latest) {
    [tag] = (await catalog.getReleases(request)).map(item => item.tag);
    if (!tag) throw new Error('没有找到当前平台的发行包。');
  }
  if (settings.installed.includes(tag)) {
    await activate(tag);
    return '已启用 ' + tag;
  }
  const official = source.official || !sha256 ? await catalog.getRelease(request, tag) : null;
  if (source.official && sha256 && sha256 !== official.sha256) throw new Error('填写的 SHA-256 与官方发布值不符。');
  await installRelease(tag, {
    ...(official || source), url: source.official ? official.url : source.url, sha256: official?.sha256 || sha256
  });
  return '已加入下载任务 · ' + tag;
}

async function chooseEngineSource(mode) {
  if (!['folder', 'archive'].includes(mode)) throw new Error('请选择导入方式。');
  const directory = mode === 'folder';
  const selection = await dialog.showOpenDialog(window, {
    properties: [directory ? 'openDirectory' : 'openFile'],
    ...(directory ? {} : { filters: [{ name: 'Basalt 发行包', extensions: ['zip', 'gz'] }] })
  });
  if (selection.canceled) return null;
  const path = selection.filePaths[0];
  const name = basename(path);
  const tag = directory ? /(?:^|-)v?\d+\.\d+\.\d+(?=-|$)/.exec(name)?.[0].replace(/^-/, '') :
    catalog.archiveLocation(name)?.tag;
  return { path, tag: tag || '' };
}

async function importEngineSource({ mode, path, tag, checksum }) {
  if (closing || manualEngineJob) throw new Error('有一个本地导入任务正在处理。');
  if (removingEngines.size) throw new Error('请等待引擎移除完成。');
  if (!catalog.releaseAssetLocation(tag)) throw new Error('请填写有效的引擎版本，例如 v0.7.0。');
  if (settings.installed.includes(tag)) {
    await activate(tag);
    return '已启用 ' + tag;
  }
  if (transfers.get('release:' + tag)?.promise) throw new Error('这个版本已经在下载。');
  if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('请先选择本地发行包或目录。');
  const controller = new AbortController();
  const promise = (async () => {
    const source = await realpath(path);
    if (mode === 'folder') {
      if (!await engine.executableIn(source)) throw new Error('所选目录缺少 bin/basalt 或依赖清单。');
      controller.signal.throwIfAborted();
      settings.engineRoots[tag] = source;
    } else if (mode === 'archive') {
      const sha256 = sha256Value(checksum);
      const known = catalog.archiveLocation(basename(source));
      if (known && catalog.compareVersions(known.tag, tag) !== 0) throw new Error('所选文件名中的版本与填写的版本不同。');
      if (!await verify(source, sha256, controller.signal)) throw new Error('SHA-256 校验失败。');
      await engine.extractRelease(source, join(versionsDir, tag), controller.signal, log);
      delete settings.engineRoots[tag];
    } else throw new Error('请选择导入方式。');
    documentedByRelease.delete(tag);
    await recordEngine(tag, true);
    return '已加载 ' + tag;
  })();
  manualEngineJob = { tag, controller, promise };
  try { return await promise; }
  finally { manualEngineJob = null; }
}

function checkReleases(manual = false) {
  if (checking) return checking;
  updateStatus = { ...updateStatus, checking: true, error: '' };
  publish();
  checking = (async () => {
    try {
      releaseList = await catalog.getReleases(request);
      updateStatus.checked = Date.now();
      if (!manual && !closing && settings.autoInstall && releaseList[0] &&
          catalog.compareVersions(releaseList[0].tag, settings.activeTag) > 0 && !runtime) {
        await installRelease(releaseList[0].tag);
      }
    } catch (error) {
      updateStatus.error = error.message + (error.cause?.code ? ' (' + error.cause.code + ')' : '');
    } finally {
      checking = null;
      updateStatus.checking = false;
      publish();
    }
  })();
  return checking;
}

async function refreshHardware() {
  const gpu = engine.run('nvidia-smi', [
    '--query-gpu=name,compute_cap,memory.total,driver_version', '--format=csv,noheader,nounits'
  ], { timeout: 5000 }).then(stdout => stdout.trim().split(/\r?\n/).filter(Boolean).map(line => {
    const [name, capability, memory, driver] = line.split(',').map(item => item.trim());
    return { name, capability, memory: Number(memory), driver };
  })).catch(() => []);
  const python = engine.findPython(settings.pythonPath).then(() => true, () => false);
  [hardware.gpus, hardware.python] = await Promise.all([gpu, python]);
  publish();
}

async function refreshServiceMetrics() {
  const current = runtime;
  if (!current || current.readingVram || !service.reachable || !['loading', 'running'].includes(service.phase)) return;
  current.readingVram = true;
  try {
    const metrics = await engine.readServiceMetrics(current).catch(e=>e.status===503 ? null : ({vram:null,contextLimit:null}));
    if(!metrics){
      if(current===runtime && service.phase==='loading') setService({detail:'服务准备中，等待性能指标就绪。'});
      return;
    }
    if (current.modern) metrics.prom = await tools8.prometheus(current).catch(()=>null);
    if (current === runtime && service.phase !== 'stopping' &&
        (JSON.stringify(metrics.prom)!==JSON.stringify(service.prom) || metrics.contextLimit !== service.contextLimit || JSON.stringify(metrics.vram) !== JSON.stringify(service.vram))) setService(metrics);
  } finally { current.readingVram = false; }
}

function setService(patch) {
  if (Object.entries(patch).every(([key, value]) => service[key] === value)) return;
  Object.assign(service, patch);
  publish();
}

function servicePageUrl() {
  return runtime && service.reachable && service.phase !== 'stopping' ? runtime.webUrl || runtime.url : '';
}

async function requestServiceApi(id, input) {
  const route = runtime?.apiRoutes?.get(id) || routes.get(id);
  if (!route) throw new Error('未知的服务接口。');
  const url = servicePageUrl() && tools8.origin(runtime, route.path);
  if (!url) throw new Error('请先在工作台启动 Basalt，等待服务就绪。');
  if (apiRequests.has(id)) throw new Error('此接口已有请求在运行。');
  const current = runtime;
  const request = apiRequest(url, route, input, current.alias || current.configuredAlias || service.modelName, current.apiHeaders);
  const controller = new AbortController();
  const timeout = AbortSignal.timeout(route.continuous ? 30000 : 900000);
  const signal = AbortSignal.any([timeout, controller.signal, current.controller.signal]);
  apiRequests.set(id, controller);
  try {
    return await readApiResponse(request, signal,
      event => send('desktop:api-event', { id, ...event }));
  } catch (error) {
    if (controller.signal.aborted || current.controller.signal.aborted) return { cancelled: true };
    if (timeout.aborted) return { timedOut: true };
    throw error;
  } finally {
    apiRequests.delete(id);
  }
}

async function fileKey(path) {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(8192);
    const { bytesRead } = await handle.read(buffer);
    const text = buffer.toString('utf8', 0, bytesRead);
    const line = text.split(/\r?\n/, 1)[0].trim();
    if (bytesRead === buffer.length && !text.includes('\n')) throw new Error('api-key-file 的第一行过长。');
    return validateKey(line);
  } finally { await handle.close(); }
}

async function discoverReasoning(current, model) {
  const alias = current.alias;
  current.reasoningRequested = alias;
  const profile = await inspectReasoning({...current}, model).catch(() => ({ family: '', levels: [], note: '' }));
  if (runtime !== current || current.controller.signal.aborted || current.alias !== alias || current.reasoning?.reported) return;
  current.reasoning = profile;
  setService({ reasoning: profile });
}

function prepareLaunch(tag = settings.activeTag, source = settings) {
  if (!tag) throw new Error('请先安装一个 Basalt 版本。');
  const { profile, selectedModel } = source;
  if (!selectedModel && !profile.server['mock-engine']) throw new Error('请先添加并选择一个模型。');
  const ids = [...new Set([selectedModel, ...profile.extraModels].filter(Boolean))];
  const models = profile.server['mock-engine'] ? [] : ids.map(getModel);
  const missing = models.find(model => model.missing);
  if (missing) throw new Error('模型文件不存在：' + missing.name);
  const root = engineRoot(tag);
  const undocumented = launch.undocumentedFields(profile, models, documentedByRelease.get(tag));
  if (profile.server['model-cache-mib'] > 0 && (process.platform !== 'linux' || models.length < 2)) {
    throw new Error('model-cache-mib 需要 Linux 和两个或更多模型。');
  }
  const scan = documentedByRelease.get(tag)?.scan;
  const config = tools8.adapt(launch.compileConfig(profile, models,scan), tag);
  const unsupported = new Set(launch.unavailableKeys(profile,scan));
  if(tools8.features(tag)['0.12.0']) for(const k of require('./adapters.cjs').legacy) unsupported.add(k);
  const enabled = tools8.features(tag);
  for (const [v,keys] of Object.entries(tools8.since)) if (!enabled[v]) for (const k of keys) unsupported.add(k);
  const skipped = [...unsupported].filter(k=>
    [profile.engine,profile.server,...models.map(m=>profile.models[m.id])].some(block=>block && Object.hasOwn(block,k)));
  if(!enabled['0.12.0']){
    if(profile.adapters?.length || models.some(m=>profile.models[m.id]?.adapter)) skipped.push('adapter');
    if([profile.engine,...models.map(m=>profile.models[m.id])].some(b=>['auto','host'].includes(b?.['kv-resident']))) skipped.push('kv-resident');
  }
  const listening = launch.listenSettings(config);
  const web = config.server['web-port'] ? launch.listenSettings({server:{host:config.server['web-host'],port:config.server['web-port']}}) : null;
  if (web?.port === listening.port) throw new Error('web-port 不能与 port 相同。');
  if (!web && config.server['web-host']) throw new Error('web-host 需要同时设置 web-port。');
  const keyPath = profile.cli['api-key-file'] ? resolve(dataDir, profile.cli['api-key-file']) : '';
  const key = serviceKey.key;
  if (keyPath && key) throw new Error('api-key 和 api-key-file 只能设置其中一项。');
  if (serviceKey.error && !keyPath) throw new Error('无法读取已保存的 api-key。请在启动配置中重新设置或清除。');
  if ((!listening.loopback || web && !web.loopback) && !keyPath && !key) throw new Error('对外监听需要设置 api-key 或 api-key-file。');
  const pythonPath = profile.cli.python ? resolve(dataDir, profile.cli.python) : '';
  return { tag, root, models, config, skipped, undocumented, listening, web, keyPath, key,
    pythonPath, basePython: settings.pythonPath, resetTotals: profile.cli['totals-reset'] };
}

function startSavedService() {
  if (closing) throw new Error('应用即将退出。');
  if (restarting) throw new Error('请等待服务重启完成。');
  startService(prepareLaunch());
}

function autoStartSavedService() {
  if (!settings.autoStartService || closing || runtime) return;
  try { startSavedService(); }
  catch (error) {
    const detail = '自动启动服务失败 · ' + error.message;
    log(detail + '\n');
    setService({ phase: 'error', detail });
  }
}

function startService(plan) {
  if (runtime) throw new Error('Basalt 服务已经启动或正在启动。');
  const { tag, root, models, config, undocumented, listening, keyPath, key, pythonPath, basePython, resetTotals } = plan;
  const model = models[0];
  const controller = new AbortController();
  const reasoning = model ? documentedReasoning(model.name, model.source) : null;
  const current = {
    launchSnapshot:{tag,profile:settings.profile,selectedModel:settings.selectedModel},
    fingerprint:createHash('sha256').update(JSON.stringify(config)).digest('hex').slice(0,10),
    tag, modelRevision:0, models, entries:config.models,
    configuredAlias: config.models[0]?.alias, lazy: config.server.lazy, controller, reasoning,
    contextSize: Math.min(config.engine['max-context'] || 8192,
      ...config.models.map(item => item['max-context'] || Infinity)),
    maxPayloadMiB: config.server['max-payload-mib'],
    instance:randomUUID(), modern:tools8.modern(tag), webUrl:plan.web?.url || listening.url, url: listening.url, modelIds: models.map(item => item.id)
  };
  runtime = current;
  logs = '';
  send('desktop:log-reset');
  service = {
    phase: 'preparing', detail: '', url: current.url, webUrl:current.webUrl, instance:current.instance, modern:current.modern, tag, modelId: model?.id || '',
    modelIds: current.modelIds, modelName: require('./adapters.cjs').displayName(model?.name) || '模拟服务',
    load: null, reachable: false, loadedModel: '', reasoning
  };
  publish();
  current.done = (async () => {
    const { signal } = controller;
    try {
      const executable = await engine.executableIn(root);
      if (!executable) throw new Error('引擎文件缺失，请重新安装该版本。');
      for (const item of models) {
        const pack = await packs.inspect(item.path);
        if (pack.version===3 && !tools8.modern(tag)) throw new Error('Basalt V3 模型需要 0.8.0 或更高版本引擎。');
        if (await engine.isFile(item.path)) continue;
        item.missing = true;
        await save();
        throw new Error('模型文件不存在：' + item.name);
      }
      current.bindings=await require('./adapters.cjs').bindings(config.models);
      for (const entry of config.models) {
        const dir = ({...config.engine,...entry})['kv-disk'];
        if (dir) {
          const path = resolve(root,dir);
          await require('node:fs/promises').access(path,require('node:fs').constants.W_OK).catch(()=>{throw new Error('kv-disk 目录不存在或不可写 · '+path);});
          if (!(await stat(path)).isDirectory()) throw new Error('kv-disk 需要目录。');
        }
      }
      await engine.checkPort(listening.host, listening.port);
      if (plan.web) await engine.checkPort(plan.web.host,plan.web.port);
      if (pythonPath) await engine.findPython(pythonPath, signal);
      else await engine.preparePython(root, basePython, signal, log);
      if (documentedByRelease.get(tag)?.scan?.missing.includes('serve --help')) {
        void rescanParameters().catch(error=>log(error.message));
      }
      const env = await engine.engineEnvironment();
      signal.throwIfAborted();
      const args = launch.serveArgs(plan,configFile,liveKeyFile);
      if (plan.skipped.length) log('当前版本未识别，已跳过：' + plan.skipped.join('、') + '\n');
      if (keyPath || key) {
        const apiKey = keyPath ? await fileKey(keyPath) : key;
        current.apiHeaders = { 'x-api-key': apiKey };
        if (!keyPath) await writeFile(liveKeyFile, apiKey + '\n', { mode: 0o600 });
      }
      await external.generate(config,tools8.features(tag)['0.11.0']);
      await checkExternal();
      signal.throwIfAborted();
      log('启动 ' + service.tag + ' · ' + service.modelName + '\n');
      if (undocumented.length) log('当前发行文档未列出这些参数。由引擎验证：' + undocumented.join('、') + '\n');
      setService({ phase: 'loading' });
      const processDone = engine.run(executable, args, {
        cwd: root, signal, log, env, capture: 12000
      });
      void engine.watchEngine(current, patch => {
        if (runtime !== current) return;
        updateTestModels(current,patch);
      });
      await processDone;
      if (!signal.aborted) throw new Error('Basalt 服务已退出，请查看运行日志。');
    } catch (error) {
      if (!signal.aborted) setService({ phase: 'error', detail: error.message });
    } finally {
      controller.abort();
      if (key) await rm(liveKeyFile, { force: true }).catch(() => {});
      runtime = null;
      serviceView?.close();
      activeTest?.abort();
      if (service.phase !== 'error') setService({ phase: 'stopped', detail: '', url: '', load: null, reachable: false, reasoning: null });
      else {
        service.reachable = false;
        publish();
      }
    }
  })();
}

async function stopService() {
  if (!runtime) return;
  const current = runtime;
  setService({ phase: 'stopping', detail: '' });
  serviceView?.close();
  current.controller.abort();
  activeTest?.abort();
  await current.done;
}

async function restartService() {
  if (restarting || service.phase === 'stopping') throw new Error('请等待当前服务操作完成。');
  restarting = true;
  publish();
  try {
    if (await checkExternal()) throw new Error('请先在启动配置中处理外部修改，当前服务仍在运行。');
    const plan = prepareLaunch();
    await stopService();
    if (!closing) startService(plan);
  } finally {
    restarting = false;
    publish();
  }
}

function downloadModel(id, offline = false, sourceOnly = false) {
  if (settings.sources[id]?.local || transfers.get(id)?.kind === 'local') throw new Error('请在模型库确认本地模型的转换条件。');
  const task = transfers.get(id);
  const file = task?.asset || remoteFiles.get(id) || settings.sources[id];
  if (!file) throw new Error('请打开原来的 Hugging Face 仓库并选择同一模型文件。');
  if (file.inputs) {
    const dir = settings.sources[id]?.dir || task?.destination || join(settings.modelDir, id + '-source');
    const headers = catalog.hfHeaders(getHfToken());
    const only = sourceOnly || (!offline && task && task.phase !== 'done' && file.sourceOnly);
    return startTransfer({ id, label: file.path, kind: 'conversion', asset: { ...file, sourceOnly: Boolean(only) }, destination: dir,
      async action(signal, progress) {
        if (offline && settings.sources[id]) {
          return conversion.convert(id, settings.sources[id], signal, progress);
        }
        let offset = 0;
        for (const input of file.inputs) {
          await download(requestAsset, input, join(dir, require('./conversion.cjs').inputName(input.path)), { signal, headers,
            progress: (phase, bytes) => progress(phase, offset + bytes, file.size) });
          offset += input.size;
        }
        const source = { ...file, dir };
        settings.sources[id] = source;
        await save();
        publish();
        if (!only) await conversion.convert(id, source, signal, progress);
      }
    });
  }
  const name = file.path.split('/').at(-1);
  const path = task?.destination || join(settings.modelDir, modelFilename(id, file.path));
  const token = getHfToken();
  return startTransfer({
    id, label: name, kind: 'model', asset: file, destination: path,
    async action(signal, progress) {
      let offset = 0;
      for (const [i, part] of (file.parts || [file]).entries()) {
        await download(requestAsset, part, file.parts ? packs.partName(path,i+1) : path, { signal,
          progress: (phase,n)=>progress(phase,offset+n,file.size), headers:catalog.hfHeaders(token) });
        offset += part.size;
      }
      const pack = await packs.inspect(path);
      if (file.parts && pack.parts.length !== file.parts.length) throw new Error('模型分片数与首片索引不一致。');
      await storeModel({ id, name, ...pack, source: file.repo, managed: true, missing: false });
    }
  });
}

const adapterFiles=new Map();
async function adapterInfo(file){
  if(!await engine.isFile(file)) throw Error('找不到适配器文件');
  if(/\.gguf$/i.test(file)) return {file};
  const config=join(dirname(file),'adapter_config.json');
  if((await stat(config)).size>1048576) throw Error('适配器配置过大');
  const meta=JSON.parse(await readFile(config,'utf8'));
  return {file,base:String(meta.base_model_name_or_path||'')};
}

async function listModelFiles(repo) {
  const files = await catalog.getModelFiles(request, repo, getHfToken());
  let recovered = false;
  const current = tools8.modern(settings.activeTag);
  const listing = files.filter(f => require('./recipes.cjs').supported(f.doc,settings.activeTag) && (current ? f.doc !== 'deepseek-nv' :
    f.doc !== 'deepseek-native' && !(f.doc === 'deepseek41' && f.path.includes('1214')))).map(file => {
    const id = modelKey(file);
    remoteFiles.set(id, file);
    const task = transfers.get(id);
    if (task?.kind === 'model' && !task.asset) {
      task.asset = file;
      task.total = file.size;
      task.label = file.path.split('/').at(-1);
      recovered = true;
    }
    return { id, path: file.path, parts:file.parts?.length, size: file.size, sha256: file.sha256, format: file.format,
      files: file.inputs?.map(f => f.path), doc: file.doc };
  });
  if (recovered) {
    await saveDownloads().catch(() => {});
    publish();
  }
  return listing;
}

async function importModels() {
  const result = await dialog.showOpenDialog(window, {
    properties: ['openFile', 'multiSelections'], filters: [{ name: 'Basalt 模型', extensions: ['basalt'] }]
  });
  for (const selected of result.filePaths) {
    const pack = await packs.inspect(await realpath(selected));
    const {path} = pack;
    if (extname(selected).toLowerCase() !== '.basalt' || !await engine.isFile(path)) continue;
    const name = basename(path);
    const id = createHash('sha256').update(path).digest('hex').slice(0, 24);
    await storeModel({ id, name, ...pack, managed: false, missing: false });
  }
}

async function importLaunchConfig() {
  const result = await dialog.showOpenDialog(window, {
    properties: ['openFile'], filters: [{ name: 'Basalt JSON 配置', extensions: ['json'] }]
  });
  if (result.canceled) return;
  const path = result.filePaths[0];
  let config;
  try { config = require('./config-sync.cjs').parse(await readFile(path,'utf8')).config; }
  catch { throw new Error('无法读取 Basalt JSON 配置。'); }
  return applyLaunchConfig(path,config,false);
}

async function applyLaunchConfig(path,config,sync) {
  if (config?.version !== 2 || !Array.isArray(config.models) ||
      ['engine', 'server'].some(key => config[key] != null && (typeof config[key] !== 'object' || Array.isArray(config[key])))) {
    throw new Error('请选择包含 models 数组的 Basalt v2 配置。');
  }
  const library = [...settings.models];
  const draft = launch.blankProfile();
  const ids = [];
  const adapters=config.models.filter(e=>e?.base && !e.model);
  if(adapters.length) draft.adapters=require('./adapters.cjs').normalize(adapters,dirname(path));
  else if(sync && !tools8.features(settings.activeTag)['0.12.0'] && settings.profile.adapters) draft.adapters=settings.profile.adapters;
  for (const entry of config.models) {
    if(adapters.includes(entry)) continue;
    if (typeof entry?.model !== 'string' || extname(entry.model).toLowerCase() !== '.basalt') {
      throw new Error('配置中的模型路径必须指向 .basalt 文件。');
    }
    const { model, ...options } = entry;
    if(options.adapter) options.adapter=require('./adapters.cjs').normalize([{alias:'adapter',base:'model',adapter:options.adapter}],dirname(path))[0].adapter;
    const originalPath = resolve(dirname(path), model);
    const pack = await engine.isFile(originalPath) ? await packs.inspect(originalPath) : null;
    const modelPath = pack?.path || originalPath;
    const existing = library.find(item => samePath(item.path, modelPath));
    const id = existing?.id || createHash('sha256').update(modelPath).digest('hex').slice(0, 24);
    if (ids.includes(id)) throw new Error('同一个模型文件在导入配置中重复。');
    if (!existing) {
      const info = await stat(modelPath).catch(() => null);
      library.push({ id, name: basename(modelPath), path: modelPath, size: info?.size ?? 0, ...pack,
        managed: false, missing: !info?.isFile() });
    }
    ids.push(id);
    draft.models[id] = options;
  }
  if (sync) {
    if (!ids.length && !config.server?.['mock-engine']) throw new Error('配置没有模型。');
    for (const [id,block] of Object.entries(settings.profile.models)) if (!ids.includes(id)) draft.models[id]=block;
    draft.cli = {...settings.profile.cli};
  } else draft.cli = { ...settings.profile.cli, config: path };
  draft.server = config.server || {};
  draft.engine = config.engine || {};
  draft.extraModels = ids.slice(1);
  const profile = launch.normalizeProfile(draft, library.map(model => model.id),documentedByRelease.get(settings.activeTag)?.scan);
  settings.models = [...settings.models, ...library.filter(model => !settings.models.some(item =>
    item.id === model.id || samePath(item.path, model.path)))];
  Object.assign(settings, { selectedModel: ids[0] || '', profile });
  await save();
  publish();
  return true;
}

async function removeModel(id) {
  const model = getModel(id);
  if (runtime?.modelIds.includes(id)) throw new Error('请先停止正在使用该模型的 Basalt 服务。');
  const options = ['取消', '从模型库移除'];
  if (model.managed && await engine.isFile(model.path)) options.push('移到回收站');
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning', buttons: options, defaultId: 0, cancelId: 0,
    message: '移除 ' + model.name + (model.parts?.length>1?'（全部 '+model.parts.length+' 个分片）':'') + '？',
    detail: model.managed ? '从模型库移除会保留磁盘文件。' : '磁盘上的原始文件会保留。'
  });
  if (!response) return;
  if (runtime?.modelIds.includes(id)) throw new Error('请先停止正在使用该模型的 Basalt 服务。');
  if (response === 2) {
    const pack = await packs.inspect(model.path);
    for (const part of pack.parts.length ? pack.parts : [model.path]) await shell.trashItem(part);
  }
  settings.models = settings.models.filter(model => model.id !== id);
  const removedAlias=settings.profile.models[id]?.alias;
  if(removedAlias && settings.profile.adapters) settings.profile.adapters=settings.profile.adapters.filter(a=>a.base!==removedAlias);
  delete settings.profile.models[id];
  settings.profile.extraModels = settings.profile.extraModels.filter(modelId => modelId !== id);
  if (settings.selectedModel === id) settings.selectedModel = '';
  await save();
  publish();
}

async function openFolder(path) {
  await mkdir(path, { recursive: true });
  const error = await shell.openPath(path);
  if (error) throw new Error(error);
}

function toolApproval(tool, signal) {
  signal.throwIfAborted();
  return new Promise(resolve => {
    const id = randomUUID();
    function finish(approved) {
      if (pendingTool?.id !== id) return;
      signal.removeEventListener('abort', cancel);
      pendingTool = null;
      send('desktop:test-approval', null);
      resolve(approved);
    }
    function cancel() { finish(false); }
    pendingTool = { id, finish, allowlistKey: tool.allowlistKey, saving: false };
    signal.addEventListener('abort', cancel, { once: true });
    send('desktop:test-approval', { id, ...tool });
  });
}

async function answerToolApproval({ id, approved, addToAllowlist }) {
  const request = pendingTool;
  if (!request || request.id !== id || request.saving) return;
  if (approved !== true || addToAllowlist !== true || !request.allowlistKey) {
    request.finish(approved === true);
    return;
  }
  request.saving = true;
  try {
    await updateHarnessSettings(previous => ({ ...previous, autoAllowlist: [...previous.autoAllowlist, request.allowlistKey] }));
    request.finish(true);
  } finally { request.saving = false; }
}

async function editTestSession(action, value) {
  if (activeTest && !['new', 'select'].includes(action)) throw new Error('请先等待当前测试完成。');
  if (action === 'workspace' || action === 'skill') {
    if (value === 'clear') return testSessions.update(action, '');
    const isWorkspace = action === 'workspace';
    const selection = await dialog.showOpenDialog(window, isWorkspace ? { properties: ['openDirectory'] }
      : { properties: ['openFile'], filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }] });
    if (selection.canceled) return testSessions.snapshot();
    value = await realpath(selection.filePaths[0]);
    if (activeTest) throw new Error('请先等待当前测试完成。');
  }
  return testSessions.update(action, value);
}

function updateTestModels(current,patch) {
  if (patch.phase==='running' && current.launchSnapshot && patch.loadedModel) {
    void profileHistory('save',current.launchSnapshot,true).catch(e=>log(e.message));
    current.launchSnapshot = null;
  }
  const alias = patch.testAlias;
  for(const item of patch.availableModels){
    const binding=current.bindings?.find(b=>b.alias===item.id || (!b.alias && b.base===require('./adapters.cjs').displayName(item.id)));
    if(binding)item.adapter=binding;
  }
  const row = patch.availableModels.find(item=>item.id===alias);
  const base=current.entries.find(item=>item.alias===alias)?.base || alias;
  const index = current.entries.findIndex(item=>item.alias===base || (item.model && basename(item.model)===base));
  const matched=current.models[index] || (current.models.length===1?current.models[0]:null);
  patch.qwen4=tools8.features(current.tag)['0.12.0'] && (matched?.qwen4 ?? /qwen4/i.test(matched?.name||''));
  // Read the running base entry even when the selected name is an adapter.
  const activeEntry=current.entries[index<0 && current.models.length===1?0:index];
  patch.terseDefault=patch.qwen4 && activeEntry?.terse===true;
  current.qwen4=patch.qwen4;
  const model = current.models[index] || (current.models.length===1 ? current.models[0] : null) || {name:alias};
  if (patch.queue && JSON.stringify(service.queue)===JSON.stringify(patch.queue)) delete patch.queue;
  if (JSON.stringify(service.availableModels)===JSON.stringify(patch.availableModels)) delete patch.availableModels;
  if (service.testAlias!==alias) {
    current.reasoningRequested = '';
    current.reasoning = alias ? documentedReasoning(alias,model.name,model.source) : null;
    Object.assign(patch,{reasoning:current.reasoning,contextLimit:row?.contextLength || null});
  }
  setService(patch);
  const reported = require('./reasoning.cjs').reportedReasoning(row?.reasoning,alias);
  if (reported) {
    current.reasoningRequested = alias;
    if (JSON.stringify(current.reasoning)!==JSON.stringify(reported)) {
      current.reasoning=reported;
      setService({reasoning:reported});
    }
  } else if (alias && patch.phase==='running' && current.reasoningRequested!==alias) void discoverReasoning(current,model);
}

async function switchTestModel(id) {
  const current = runtime;
  if (!current || !service.reachable || current.switchingTo || benchTask || service.phase==='stopping' || activeTest || tuningTask || restarting)
    throw new Error('请等待当前服务操作完成。');
  const target = service.availableModels?.find(m=>m.id===id);
  if (!target || target.status==='failed') throw new Error(target?.error || '模型不可用。');
  if (current.loadedAlias===id && !target.asleep) return;
  current.switchingTo = id;
  current.modelRevision++;
  setService({switchingTo:id});
  try {
    const rows = target.status==='loaded' && !target.asleep ? service.availableModels : await engine.loadModel(current,id);
    if (runtime !== current || current.controller.signal.aborted) return;
    current.alias = current.loadedAlias = id;
    updateTestModels(current,{phase:'running',reachable:true,availableModels:rows,testAlias:id,loadedModel:id,detail:'',load:null});
  } finally {
    current.switchingTo = '';
    current.modelRevision++;
    if (runtime===current) setService({switchingTo:''});
  }
}

async function testModel(input, filePaths = [], regenerate = false) {
  await testSessions.settle();
  if (!runtime || !service.reachable || !['running', 'loading'].includes(service.phase)) throw new Error('请等待 Basalt 服务就绪。');
  if (activeTest || benchTask || tuningTask || restarting) throw new Error('已有测试、调参或重启操作正在运行。');
  const session = testSessions.selected();
  if (!session || session.id !== input?.session) throw new Error('请重新选择测试会话。');
  const index = regenerate ? session.turns.findIndex(turn => turn.id === input.turn && !turn.userDeleted) : -1;
  if (regenerate && index < 0) throw new Error('原提示词已删除，无法重新生成。');
  if (runtime.switchingTo || !runtime.alias || input.model !== runtime.alias) throw new Error('服务模型已变化，请确认当前模型后重新发送。');
  const original = regenerate ? session.turns[index] : input;
  const prompt = String(original.prompt ?? '').trim();
  let effort = String(original.effort ?? '');
  const terse=runtime.qwen4 && ['on','off'].includes(original.terse)?original.terse:'';
  const customEffort = String(original.customEffort ?? '');
  const current = runtime;
  if (regenerate) {
    filePaths = original.filePaths ?? [];
    if (filePaths.length !== (original.files?.length ?? 0)) throw new Error('该消息的原附件路径不可用。请重新添加附件并发送提示词。');
    if (!current.reasoning?.levels.some(level => level.value === effort)) effort = '';
  }
  if (!Array.isArray(filePaths)) throw new Error('附件列表无效。');
  if (prompt.length > 65000) throw new Error('提示词最多 65,000 个字符。');
  if (!prompt && !filePaths.length) throw new Error('请填写提示词或添加附件。');
  const context = { ...session, turns: regenerate ? session.turns.slice(0, index) : [...session.turns] };
  if (context.summarized > context.turns.length) { context.summary = ''; context.summarized = 0; }
  const controller = new AbortController();
  activeTest = controller;
  const text = { content: '', reasoning: '', ttft: null };
  let timer;
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    if (text.content || text.reasoning) send('desktop:test-delta', { ...text });
    text.content = text.reasoning = '';
  };
  try {
    const signal = AbortSignal.any([controller.signal, current.controller.signal, AbortSignal.timeout(900000)]);
    const contextLimit = service.availableModels?.find(m=>m.id===current.alias)?.contextLength || service.contextLimit || null;
    const inputs=service.availableModels?.find(m=>m.id===current.alias)?.inputs;
    const testRuntime = { ...current, inputs, contextSize: contextLimit ?? current.contextSize,
      apiHeaders: { ...current.apiHeaders, 'x-session-id': session.id } };
    const options = sessionHarnessSettings(settings.harness, session.options);
    const result = await runHarness(testRuntime, { prompt, effort, terse, customEffort, filePaths }, options, context, {
      stream: engine.streamTest, run: engine.run, request, signal, approve: toolApproval, locale: settings.locale,
      record: event => send('desktop:test-timeline', event),
      notify: event => send('desktop:test-tool', event), getAllowlist: () => settings.harness.autoAllowlist, emit: delta => {
        text.content += delta.content;
        text.reasoning += delta.reasoning;
        text.ttft ??= delta.ttft;
        timer ??= setTimeout(flush, 45);
      }
    });
    const { toolCalls, ...turn } = result;
    const title = session.title || prompt.replace(/\s+/g, ' ').slice(0, 44) || basename(filePaths[0]);
    const completed = { ...turn, id: regenerate ? original.id : randomUUID(), prompt, effort, terse, customEffort, contextLimit,
      filePaths, files: filePaths.map(path => basename(path)), model: testRuntime.alias };
    const next = { ...context, title };
    if (regenerate) {
      next.turns = [...session.turns];
      next.turns[index] = completed;
      next.summary = '';
      next.summarized = 0;
    } else next.turns.push(completed);
    return { session: await testSessions.replace(next) };
  } catch (error) {
    if (controller.signal.aborted || current.controller.signal.aborted) return { cancelled: true };
    if (error.name === 'TimeoutError') throw new Error('模型测试超时。');
    throw error;
  } finally {
    flush();
    activeTest = null;
  }
}

async function saveLaunchProfile({ profile, selectedModel }) {
  const ids = settings.models.map(model => model.id);
  if (selectedModel && !ids.includes(selectedModel)) throw new Error('所选模型已从模型库移除。');
  const next = launch.normalizeProfile(profile, ids,documentedByRelease.get(settings.activeTag)?.scan);
  if(next.adapters?.length && tools8.features(settings.activeTag)['0.12.0']){
    const active=[...new Set([selectedModel,...next.extraModels].filter(Boolean))].map(getModel);
    tools8.adapt(launch.compileConfig(next,active),settings.activeTag);
  }
  next.extraModels = next.extraModels.filter(modelId => modelId !== selectedModel);
  Object.assign(settings, { profile: next, selectedModel: selectedModel || '' });
  await save();
  publish();
}

let historyWrite = Promise.resolve();
function profileHistory(mode, value, automatic = false) {
  const job = historyWrite.then(async () => {
    const file = join(dataDir,'profile-history.json');
    const items = await readFile(file,'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT') return []; throw e;});
    if (mode==='save') {
      const profile = launch.normalizeProfile(value.profile,settings.models.map(m=>m.id),documentedByRelease.get(settings.activeTag)?.scan);
      if (automatic && items[0]?.tag===value.tag && items[0].selectedModel===value.selectedModel && JSON.stringify(items[0].profile)===JSON.stringify(profile)) return items;
      items.unshift({time:Date.now(),tag:value.tag || settings.activeTag,profile,selectedModel:value.selectedModel,automatic});
      items.length = Math.min(items.length,30);
      await writeData(file,JSON.stringify(items));
    }
    return items;
  });
  historyWrite = job.catch(()=>{});
  return job;
}

const tuning = require('./tuning.cjs');
let tuningTask, pendingTune;
function tuningRevision() {
  return tuning.signature([settings.activeTag,settings.selectedModel,settings.profile,settings.pythonPath,
    runtime?.instance,runtime?.alias,runtime?.modelRevision]);
}

function tuningAvailable() {
  if (activeTest || benchTask || activeDocTask || restarting || closing || runtime?.switchingTo || service.phase==='stopping')
    throw new Error('请等待模型请求或服务操作完成。');
}

async function generateTune({id,goal,follow}) {
  tuningAvailable();
  if (tuningTask) throw new Error('正在生成调参方案。');
  const rt=runtime;
  if (!rt?.modern || service.phase!=='running' || !service.reachable || !rt.alias)
    throw new Error('请先启动 0.8.0 或以上引擎并加载模型。');
  const index=rt.modelIds.indexOf(id);
  if (index<0 || ![settings.selectedModel,...settings.profile.extraModels].includes(id)) throw new Error('调参目标已变化，请刷新后重新选择。');
  if (typeof goal!=='string' || !goal.trim() || goal.length>2000) throw new Error('请输入 1–2000 字的优化目标。');
  const tag=settings.activeTag;
  const stamp=tuningRevision();
  const profile=structuredClone(settings.profile);
  const previous=follow && pendingTune?.stamp===stamp && pendingTune.id===id ? pendingTune.previous:null;
  pendingTune=null;
  const controller=new AbortController();
  tuningTask=controller;
  const signal=AbortSignal.any([controller.signal,rt.controller.signal,AbortSignal.timeout(360000)]);
  const inspect=async (candidate,action)=>{
    signal.throwIfAborted();
    if (stamp!==tuningRevision()) throw new Error('配置或模型已变化，请重新生成。');
    const plan=prepareLaunch(tag,{profile:candidate,selectedModel:settings.selectedModel});
    const slot=plan.models.findIndex(m=>m.id===id);
    if (slot<0) throw new Error('找不到调参目标。');
    return tools8.inspect({root:plan.root,config:plan.config,base:plan.basePython,custom:plan.pythonPath,
      dir:dataDir,action,index:slot,log,signal});
  };
  try {
    if (await checkExternal()) throw new Error('请先在启动配置中处理外部修改。');
    const model=require('./adapters.cjs').displayName(rt.models[index].name);
    const live=service.availableModels?.find(m=>m.id===rt.alias);
    const result=await tuning.generate({runtime:rt,profile,id,model,tag,goal:goal.trim(),hardware,
      qwen4:rt.models[index].qwen4,live:rt.modelIds.length===1 || rt.entries[index]?.alias===rt.alias?live:null,
      scan:documentedByRelease.get(tag)?.scan,inspect,stream:engine.streamTest,signal,previous,
      notify:step=>send('desktop:tuning-step',step)});
    if (stamp!==tuningRevision()) throw new Error('配置或模型已变化，请重新生成。');
    const {next,...review}=result;
    const token=randomUUID();
    pendingTune={token,id,model,stamp,next,review,previous:{goal,answer:{reason:review.reason,
      changes:Object.fromEntries(review.changes.map(c=>[c.key,c.value])),errors:review.errors}}};
    return {...review,token,model,tag};
  } finally { tuningTask=null; }
}

async function commitTune(token,undo=false) {
  tuningAvailable();
  if (tuningTask) throw new Error('请等待调参完成。');
  const record=undo?settings.tuningUndo:pendingTune;
  if (!record || record.token!==token || (undo ? record.tag!==settings.activeTag :
    !record.review.valid || record.stamp!==tuningRevision() || service.phase!=='running'))
    throw new Error('方案已失效，请重新生成或在启动配置中查看快照。');
  const stamp=tuningRevision();
  const previous={profile:settings.profile,selectedModel:settings.selectedModel,tag:settings.activeTag};
  const oldUndo=settings.tuningUndo;
  const profile=undo?tuning.restore(previous.profile,record):record.next;
  const plan=prepareLaunch(settings.activeTag,{profile,selectedModel:previous.selectedModel});
  const changes=undo?record.changes:record.review.changes;
  const describe=c=>c.key+'    '+(undo?String(c.value)+' → '+(c.source==='模型'?c.old:'继承 / 默认'):(c.old??'默认')+' → '+c.value);
  restarting=true;
  publish();
  try {
    const label=undo?'回滚并重启':'应用并重启';
    const response=await dialog.showMessageBox(window,{type:'question',buttons:['取消',label],cancelId:0,defaultId:0,noLink:true,
      message:label+' · '+record.model+'？',detail:changes.map(describe).join('\n')+'\n\n将保存当前配置快照并中断服务中的请求。'});
    if (response.response!==1) return false;
    if (await checkExternal()) throw new Error('请先处理外部配置修改。');
    await profileHistory('save',previous);
    if (closing || stamp!==tuningRevision() || activeTest || activeDocTask || service.phase==='stopping') throw new Error('服务状态或配置已变化，未应用方案。');
    settings.profile=profile;
    settings.tuningUndo=undo?null:{token:randomUUID(),id:record.id,tag:settings.activeTag,model:record.model,
      time:Date.now(),changes,hadBlock:Object.hasOwn(previous.profile.models,record.id)};
    try { await save(); }
    catch (error) {settings.profile=previous.profile;settings.tuningUndo=oldUndo;throw error;}
    pendingTune=null;
    await stopService();
    if (!closing) startService(plan);
    return true;
  } finally { restarting=false;publish(); }
}

let benchTask;
const benchPath=join(dataDir,'benchmarks.json');
async function benchHistory(){
  return JSON.parse(await readFile(benchPath,'utf8').catch(e=>{if(e.code==='ENOENT')return '[]';throw e;}));
}
async function benchmark(kind){
  const current=runtime;
  if(!current?.alias || service.phase!=='running'||benchTask||activeTest||tuningTask||current.switchingTo)throw Error('请等待服务空闲并加载模型');
  const controller=benchTask=new AbortController();
  try{
    const rt={...current};
    const signal=AbortSignal.any([current.controller.signal,controller.signal,AbortSignal.timeout(600000)]);
    const image=kind==='vision'?(await dialog.showOpenDialog(window,{properties:['openFile'],filters:[{name:'图片',extensions:['png','jpg','jpeg','webp']}]})).filePaths[0]:null;
    if(kind==='vision'&&!image)return;
    const row=await require('./benchmark.cjs').run(rt,kind,image,signal);
    signal.throwIfAborted();
    await writeData(benchPath,JSON.stringify([row,...await benchHistory()].slice(0,100)));
    return row;
  }finally{controller.abort();benchTask=null;}
}

function bindHandlers() {
  const actions = {
    'benchmark:run':benchmark,
    'benchmark:history':benchHistory,
    'benchmark:cancel':()=>benchTask?.abort(),
    snapshot: () => ({ ...snapshot(), logs }),
    'launcher-update:info': updater.info,
    'launcher-update:check': async () => {
      const source = settings.launcherRepository;
      onlineRelease = undefined;
      const release = await checkLauncherRelease(request, source, app.getVersion());
      if (settings.launcherRepository !== source) throw new Error('更新来源已修改，请重新检查。');
      onlineRelease = release.status === 'available' ? { ...release, source } : undefined;
      const { asset, ...publicRelease } = release;
      return { ...publicRelease, size: asset?.size };
    },
    'launcher-update:download': version => {
      if (onlineRelease?.version !== version || onlineRelease?.source !== settings.launcherRepository) {
        throw new Error('请重新检查 GitHub Releases 的最新版本。');
      }
      return updater.downloadRelease(onlineRelease, requestAsset,
        (phase, received, total) => send('desktop:launcher-update-progress', { phase, received, total }));
    },
    'launcher-update:stop-download': updater.stopDownload,
    'launcher-update:releases': () => shell.openExternal(settings.launcherRepository + '/releases'),
    'launcher:project': () => shell.openExternal(settings.launcherRepository),
    'launcher-update:inspect': updater.inspect,
    'launcher-update:choose': async () => {
      const chosen = await dialog.showOpenDialog(window, {
        properties: ['openFile'], filters: [{ name: 'Basalt Launcher ZIP', extensions: ['zip'] }]
      });
      if (!chosen.canceled) return updater.inspect(chosen.filePaths[0]);
    },
    'launcher-update:cancel': updater.cancel,
    'launcher-update:apply': updater.apply,
    'clipboard:write': value => clipboard.writeText(String(value ?? '').slice(0, 500000)),
    'release:check': () => checkReleases(true),
    'release:install': tag => installRelease(tag),
    'release:activate': tag => activate(tag),
    'release:remove': removeEngine,
    'release:page': () => shell.openExternal('https://github.com/jesdga95/basalt/releases'),
    'release:current-folder': async () => {
      if (!settings.activeTag) throw new Error('请先启用引擎。');
      const error = await shell.openPath(engineRoot(settings.activeTag));
      if (error) throw new Error(error);
    },
    'release:folder': () => openFolder(versionsDir),
    'release:link': loadEngineLink,
    'release:choose': chooseEngineSource,
    'release:import': importEngineSource,
    'model:source': conversion.add,
    'model:convert': conversion.start,
    'model:resplit': (id,gb) => conversion.resplit(getModel(id),gb),
    'model:converter-download': conversion.downloadTool,
    'model:converter-status': conversion.inspectTool,
    'model:converter-files': conversion.manualFiles,
    'model:discard': async id => { await conversion.discard(id); await saveDownloads(); },
    'model:import': importModels,
    'model:select': async id => {
      const model = getModel(id);
      if (model.missing) throw new Error('模型文件已丢失。');
      settings.selectedModel = id;
      await save();
      publish();
    },
    'model:remove': removeModel,
    'model:folder': id => id ? shell.showItemInFolder(getModel(id).path) : openFolder(settings.modelDir),
    'adapter:pick':async folder=>{
      const path=(await dialog.showOpenDialog(window,folder?{properties:['openDirectory']}:
        {properties:['openFile'],filters:[{name:'LoRA / Control Vector',extensions:['gguf','safetensors']}]})).filePaths[0];
      if(!path) return;
      return adapterInfo(folder?join(path,'adapter_model.safetensors'):path);
    },
    'adapter:search':term=>catalog.searchModels(request,String(term).slice(0,150),getHfToken(),true),
    'adapter:files':async repo=>{
      const groups=await catalog.getModelFiles(request,repo,getHfToken(),true);
      return groups.map(files=>{
        const id=createHash('sha256').update(files[0].url).digest('hex');
        adapterFiles.set(id,files);
        return {id,name:files[0].path,size:files.reduce((n,f)=>n+f.size,0)};
      });
    },
    'adapter:download':async id=>{
      const files=adapterFiles.get(id);
      if(!files) throw Error('请重新选择适配器');
      const dir=join(settings.modelDir,'adapters',id);
      await mkdir(dir,{recursive:true});
      for(const file of files) await download(requestAsset,file,join(dir,basename(file.path)),{
        headers:catalog.hfHeaders(getHfToken()),signal:AbortSignal.timeout(3600000),progress:()=>{}});
      return adapterInfo(join(dir,basename(files[0].path)));
    },
    'market:search': term => catalog.searchModels(request, String(term ?? '').slice(0, 150), getHfToken()),
    'market:files': listModelFiles,
    'market:download': id => downloadModel(id),
    'market:source-only': id => downloadModel(id, false, true),
    'market:token': setHfToken,
    'transfer:pause': id => transfers.get(id)?.controller?.abort(),
    'transfer:clear': async () => {
      for (const [id, entry] of transfers) {
        if (!entry.controller && ['done', 'error'].includes(entry.phase)) transfers.delete(id);
      }
      await saveDownloads();
      publish();
    },
    'tuning:generate': generateTune,
    'tuning:cancel': ()=>tuningTask?.abort(),
    'tuning:apply': token=>commitTune(token),
    'tuning:rollback': token=>commitTune(token,true),
    'profile:inspect': async ({ action, draft, model, reclaim }) => {
      const tag = settings.activeTag;
      if (!tools8.modern(tag)) throw new Error('需要 0.8.0 或更高版本。');
      const scan = documentedByRelease.get(tag)?.scan;
      const profile = launch.normalizeProfile(draft.profile,settings.models.map(m=>m.id),scan);
      const ids = [...new Set([draft.selectedModel, ...profile.extraModels].filter(Boolean))];
      const config = ids.length ? tools8.adapt(launch.compileConfig(profile,ids.map(getModel),scan),tag) : null;
      if (!config && action !== 'doctor') throw new Error('请先选择模型。');
      return tools8.inspect({root:engineRoot(tag),config,base:settings.pythonPath,custom:profile.cli.python,
        folder:existsSync(settings.modelDir)?settings.modelDir:null,dir:dataDir,action,index:Math.max(0,ids.indexOf(model)),reclaim,log});
    },
    'profile:history': (mode,value) => profileHistory(mode,value),
    'profile:catalog': () => profileGroups,
    'profile:scan': rescanParameters,
    'profile:preview': async ({profile,selectedModel}) => {
      const tag = settings.activeTag;
      const normalized = launch.normalizeProfile(profile,settings.models.map(m=>m.id),documentedByRelease.get(tag)?.scan);
      const plan = prepareLaunch(tag,{profile:normalized,selectedModel});
      const executable = await engine.executableIn(plan.root);
      if (!executable) throw new Error('引擎文件缺失。');
      const args = launch.serveArgs(plan,configFile,liveKeyFile);
      return {command:launch.commandLine(executable,args),cwd:plan.root,config:plan.config,
        skipped:plan.skipped,platform:process.platform,temporaryKey:Boolean(plan.key)};
    },
    'profile:directory': async () => (await dialog.showOpenDialog(window,{properties:['openDirectory','createDirectory']})).filePaths[0],
    'profile:external': async (revision,mode) => {
      if (!['import','keep'].includes(mode)) throw new Error('请选择同步方式。');
      await profileHistory('save',{profile:settings.profile,selectedModel:settings.selectedModel});
      await external.accept(revision,mode==='import'?config=>applyLaunchConfig(configFile,config,true):null);
      await checkExternal();
    },
    'profile:import': () => importLaunchConfig(),
    'profile:api-key': setApiKey,
    'profile:save': saveLaunchProfile,
    'docs:catalog': tag => [...selectedDocumentation(tag).keys()].sort((a, b) => a.localeCompare(b, 'en')),
    'docs:page': (tag, path) => renderDocument(documentPage(tag, path), path),
    'docs:image': (tag, path) => {
      selectedDocumentation(tag);
      return documentImage(engineRoot(tag), path);
    },
    'docs:search': (tag, input) => searchDocuments([...selectedDocumentation(tag)], input),
    'docs:assist': assistWithDocument,
    'docs:cancel': () => activeDocTask?.abort(),
    'docs:open-link': url => {
      const external = new URL(url);
      if (!['http:', 'https:'].includes(external.protocol) || external.username || external.password) throw new Error('无效的文档链接。');
      return shell.openExternal(external.href);
    },
    'settings:save': async options => {
      settings.autoCheck = Boolean(options.autoCheck);
      settings.autoInstall = Boolean(options.autoInstall);
      await save();
      publish();
      if (settings.autoCheck || settings.autoInstall) void checkReleases();
    },
    'settings:launcher': async options => {
      const repository = launcherRepository(options.launcherRepository || defaultRepository);
      if (repository !== settings.launcherRepository) onlineRelease = undefined;
      settings.launcherRepository = repository;
      settings.closeMode = closeMode(options.closeMode);
      await save();
      publish();
    },
    'settings:startup': saveStartup,
    'settings:proxy': async options => {
      const next = proxySettings(options);
      await remoteSession.setProxy(proxyConfig(next));
      settings.proxy = next;
      await save();
      publish();
    },
    'settings:locale': async locale => {
      if (!uiLocales.includes(locale)) throw new Error('不支持此界面语言。');
      settings.locale = locale;
      await save();
      windowClose.refreshTray();
      publish();
    },
    'settings:harness': options => updateHarnessSettings(previous => ({ ...previous, ...options })),
    'settings:directory': async () => {
      const selection = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] });
      if (!selection.canceled) {
        settings.modelDir = selection.filePaths[0];
        await save();
        publish();
      }
    },
    'settings:python': async clear => {
      if (clear) settings.pythonPath = '';
      else {
        const selection = await dialog.showOpenDialog(window, { properties: ['openFile'] });
        if (selection.canceled) return;
        await engine.findPython(selection.filePaths[0]);
        settings.pythonPath = selection.filePaths[0];
      }
      await save();
      publish();
      void refreshHardware();
    },
    'settings:diagnose': refreshHardware,
    'settings:platforms': () => shell.openExternal('https://github.com/jesdga95/basalt/blob/main/docs/platforms.md#release-archives'),
    'settings:config-docs': () => shell.openExternal('https://github.com/jesdga95/basalt/blob/main/docs/configuration/index.md'),
    'settings:api-docs': () => shell.openExternal('https://github.com/jesdga95/basalt/blob/main/docs/running.md'),
    'settings:data': () => openFolder(dataDir),
    'service:start': startSavedService,
    'service:stop': () => {
      if (!restarting) return stopService();
    },
    'service:restart': restartService,
    'service:recover': async id=>{
      if(!service.availableModels?.some(m=>m.id===id)) throw Error('模型列表已变化');
      await restartService();
      const current=runtime;
      for(let n=0;n<180 && current && runtime===current;n++){
        await new Promise(done=>setTimeout(done,1000));
        if(current===runtime && service.phase==='running' && service.reachable) return switchTestModel(id);
      }
      throw Error('恢复未完成，请检查服务日志');
    },
    'service:page-bounds': bounds => serviceView?.place(servicePageUrl(), bounds, runtime?.apiHeaders, runtime?.url),
    'service:page-reload': () => { if (servicePageUrl()) serviceView?.reload(); },
    'service:open-browser': () => {
      const url = servicePageUrl();
      if (url) return shell.openExternal(url);
    },
    'api:docs': page => {
      if (!runtime || !['docs','redoc','openapi.json'].includes(page)) throw new Error('服务未启动');
      return shell.openExternal(runtime.url+'/'+page);
    },
    'api:catalog': async () => {
      const current = runtime;
      if (!current || !service.reachable || !current.modern) return apiCatalog.map(g=>({...g,endpoints:g.endpoints.filter(e=>e.path!=='/v1/cache/clear')}));
      try {
        const response = await fetch(current.url+'/openapi.json',{headers:current.apiHeaders,redirect:'error',signal:AbortSignal.timeout(6000)});
        if (!response.ok) return apiCatalog;
        const groups = require('./service-api.cjs').fromOpenApi(await response.json());
        current.apiRoutes = new Map(groups.flatMap(g=>g.endpoints.map(e=>[e.id,e])));
        return groups;
      } catch { return apiCatalog; }
    },
    'api:request': requestServiceApi,
    'api:cancel': id => apiRequests.get(id)?.abort(),
    'test:session': editTestSession,
    'test:sessions': testSessions.snapshot,
    'test:timeline': (session, turn) => testSessions.timeline(session, turn),
    'test:storage': () => testSessions.info(),
    'test:manage': async (action, value) => {
      if (activeTest) throw new Error('请先等待当前测试完成。');
      if (action !== 'preferences') {
        const labels = { traces: '清空所有会话的轨迹及工具记录，保留聊天消息？', 'current-traces': '清空当前会话的轨迹及工具记录，保留聊天消息？',
          clear: '删除所有会话、轨迹和待发送消息？迁移前的备份单独保留。', backup: '永久删除迁移前的原始会话备份？' };
        if (!Object.hasOwn(labels, action)) throw new Error('未知操作');
        const answer = await dialog.showMessageBox(window, { type: 'warning', message: labels[action],
          buttons: ['取消', '确认删除'], defaultId: 0, cancelId: 0 });
        if (!answer.response || activeTest) return null;
      }
      const result = await testSessions.manage(action, value);
      if (action === 'clear') await writeData(join(dataDir, 'test-queue.json'), '[]');
      return result;
    },
    'test:queues': async () => {
      try {
        const ids = new Set(testSessions.snapshot().sessions.map(s => s.id));
        return JSON.parse(await readFile(join(dataDir, 'test-queue.json'), 'utf8')).filter(q => ids.has(q.input.session));
      } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    },
    'test:save-queues': jobs => writeData(join(dataDir, 'test-queue.json'), JSON.stringify(jobs)),
    'test:approval': answerToolApproval,
    'test:regenerate': input => testModel(input, [], true),
    'test:select-model': switchTestModel,
    'test:run': testModel,
    'test:cancel': () => activeTest?.abort()
  };
  for (const [name, handler] of Object.entries(actions)) {
    ipcMain.handle(name, (event, ...args) => {
      if (event.sender !== window?.webContents || event.senderFrame?.url !== pageUrl) throw new Error('无效的请求来源。');
      return handler(...args);
    });
  }
}

async function createWindow(isolatedServiceSession) {
  window = new BrowserWindow({
    title: 'Basalt Launcher', icon: iconPath, width: 1280, height: 860, minWidth: 780, minHeight: 620,
    backgroundColor: '#11151c', autoHideMenuBar: true, show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false
    }
  });
  serviceView = createServiceView(window, isolatedServiceSession, status => send('desktop:service-page-status', status));
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.on('close', windowClose.close);
  const mainWindow = window;
  mainWindow.once('ready-to-show', () => {
    updater.progress('first paint');
    if (!mainWindow.isDestroyed()) mainWindow.show();
  });
  mainWindow.webContents.once('render-process-gone',(_event,details)=>updater.progress('renderer exited · '+details.reason));
  mainWindow.webContents.once('did-fail-load',(_event,code)=>updater.progress('load failed · '+code));
  window.once('closed', () => {
    serviceView.close();
    serviceView = null;
    window = null;
  });
  updater.progress('loading window');
  await mainWindow.loadFile(page);
  if (closing || mainWindow.isDestroyed()) return;
  // A hidden or occluded window may not receive a first paint before the update deadline.
  if (!mainWindow.isVisible()) mainWindow.show();
  updater.progress('window loaded');
  await updater.acknowledge();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', windowClose.restore);
  app.on('activate', windowClose.restore);
  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    await load();
    try { startAtLogin = readStartAtLogin(); }
    catch (error) { log('读取 Windows 启动项失败 · ' + error.message + '\n'); }
    await testSessions.load();
    remoteSession = session.fromPartition('basalt-downloads', { cache: false });
    await remoteSession.setProxy(proxyConfig(settings.proxy));
    await Promise.all([restoreDownloads(), restoreToken(), restoreApiKey()]);
    bindHandlers();
    await checkExternal().catch(e=>log(e.message));
    setInterval(()=>void checkExternal().catch(e=>log(e.message)),5000).unref();
    updater.progress('settings loaded');
    await createWindow(await serviceSession());
    if (closing || !window) return;
    autoStartSavedService();
    void refreshHardware();
    setInterval(() => void refreshServiceMetrics(), 5000).unref();
    if (settings.autoCheck || settings.autoInstall) void checkReleases();
    setInterval(() => { if (settings.autoCheck || settings.autoInstall) void checkReleases(); }, 60 * 60 * 1000).unref();
  }).catch(error => {
    updater.progress('startup failed · '+(error.code || error.name));
    dialog.showErrorBox('Basalt Launcher', error.message);
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', event => {
    if (closing) return;
    event.preventDefault();
    closing = true;
    const jobs = [...transfers.values()].map(transfer => {
      transfer.controller?.abort();
      return transfer.promise;
    });
    manualEngineJob?.controller.abort();
    void Promise.allSettled([stopService(), conversion.shutdown(), ...jobs, manualEngineJob?.promise, credentialWrites, writes, updater.shutdown()]).finally(() => app.quit());
  });
  app.on('will-quit', windowClose.destroy);
}
