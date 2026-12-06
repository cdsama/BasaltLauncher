const { Menu, Tray, dialog, nativeImage } = require('electron');

const labels = {
  'zh-CN': {
    message: '关闭 Basalt Launcher？', detail: '最小化到托盘后，服务和下载会继续运行。',
    tray: '最小化到托盘', exit: '退出应用', cancel: '取消', remember: '记住此次选项', open: '打开 Basalt Launcher'
  },
  en: {
    message: 'Close Basalt Launcher?', detail: 'The service and downloads continue in the system tray.',
    tray: 'Minimize to tray', exit: 'Quit', cancel: 'Cancel', remember: 'Remember this choice', open: 'Open Basalt Launcher'
  },
  ja: {
    message: 'Basalt Launcher を閉じますか？', detail: 'トレイに最小化してもサービスとダウンロードは継続します。',
    tray: 'トレイに最小化', exit: '終了', cancel: 'キャンセル', remember: 'この選択を記憶', open: 'Basalt Launcher を開く'
  }
};
const closeModes = ['ask', 'exit', 'tray'];
const closeMode = value => closeModes.includes(value) ? value : 'ask';

function manageWindowClose({ iconPath, getWindow, getSettings, remember, shouldQuit, quit }) {
  let tray;
  let prompting = false;
  const strings = () => labels[getSettings().locale] ?? labels['zh-CN'];

  function restore() {
    const window = getWindow();
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }

  function refreshTray() {
    if (!tray) return;
    const wording = strings();
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: wording.open, click: restore },
      { type: 'separator' },
      { label: wording.exit, click: quit }
    ]));
  }

  function ensureTray() {
    if (tray) return;
    const icon = nativeImage.createFromPath(iconPath);
    if (icon.isEmpty()) throw new Error('无法加载托盘图标。');
    tray = new Tray(icon);
    tray.setToolTip('Basalt Launcher');
    tray.on('click', restore);
    refreshTray();
  }

  async function close(event) {
    if (shouldQuit()) return;
    event.preventDefault();
    if (prompting) return;
    const window = getWindow();
    prompting = true;
    try {
      let mode = getSettings().closeMode;
      let persist = false;
      if (mode === 'ask') {
        const wording = strings();
        const choice = await dialog.showMessageBox(window, {
          type: 'question', title: 'Basalt Launcher', message: wording.message, detail: wording.detail,
          buttons: [wording.tray, wording.exit, wording.cancel], defaultId: 0, cancelId: 2,
          checkboxLabel: wording.remember, noLink: true
        });
        if (choice.response === 2 || shouldQuit()) return;
        mode = choice.response === 0 ? 'tray' : 'exit';
        persist = choice.checkboxChecked;
      }
      if (mode === 'tray') ensureTray();
      if (persist) await remember(mode);
      if (shouldQuit()) return;
      if (mode === 'tray') window.hide();
      else quit();
    } catch (error) {
      dialog.showErrorBox('Basalt Launcher', error.message);
    } finally { prompting = false; }
  }

  return { close, restore, refreshTray, destroy: () => tray?.destroy() };
}

module.exports = { closeMode, manageWindowClose };
