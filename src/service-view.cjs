const { WebContentsView, session } = require('electron');

async function serviceSession() {
  const isolated = session.fromPartition('persist:basalt-service');
  await isolated.setProxy({ mode: 'direct' });
  isolated.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write');
  });
  isolated.setPermissionCheckHandler((_contents, permission) => permission === 'clipboard-sanitized-write');
  return isolated;
}

function createServiceView(window, isolated, status) {
  let panel;
  isolated.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = details.requestHeaders;
    if (panel && details.webContentsId === panel.view.webContents.id && (sameOrigin(details.url, panel.origin) || panel.apiOrigin && sameOrigin(details.url,panel.apiOrigin))) {
      Object.assign(headers, panel.apiHeaders);
    }
    callback({ requestHeaders: headers });
  });

  function close() {
    if (!panel) return;
    const { view } = panel;
    panel = null;
    if (!window.isDestroyed()) window.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
  }

  function load(next, url) {
    const navigation = ++next.navigation;
    next.ready = false;
    next.view.setVisible(false);
    status('loading');
    void next.view.webContents.loadURL(url).then(() => {
      if (panel !== next || navigation !== next.navigation) return;
      next.ready = true;
      next.view.setVisible(next.visible);
      status('ready');
    }).catch(() => {
      if (panel !== next || navigation !== next.navigation) return;
      status('error');
    });
  }

  function setup(url, apiHeaders, apiOrigin) {
    const view = new WebContentsView({
      webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false }
    });
    view.setBackgroundColor('#11151c');
    view.setVisible(false);
    window.contentView.addChildView(view);
    const next = { view, url, apiHeaders, apiOrigin, origin: new URL(url).origin, visible: false, ready: false, navigation: 0 };
    panel = next;

    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const guardNavigation = event => {
      const allowedSubframe = !event.isMainFrame && ['about:blank', 'about:srcdoc'].includes(event.url);
      if (!allowedSubframe && !sameOrigin(event.url, next.origin)) event.preventDefault();
    };
    view.webContents.on('will-frame-navigate', guardNavigation);
    view.webContents.on('will-redirect', guardNavigation);
    view.webContents.on('render-process-gone', () => {
      if (panel !== next) return;
      next.navigation += 1;
      next.ready = false;
      view.setVisible(false);
      status('error');
    });
    load(next, url);
  }

  return {
    place(url, rect, apiHeaders, apiOrigin) {
      const bounds = rect && panelBounds(window, rect);
      if (!url || !bounds) {
        if (panel) {
          panel.visible = false;
          panel.view.setVisible(false);
        }
        return;
      }
      if (panel?.url !== url) {
        close();
        setup(url, apiHeaders, apiOrigin);
      }
      panel.visible = true;
      panel.view.setBounds(bounds);
      panel.view.setVisible(panel.ready);
    },
    reload() {
      if (!panel?.visible) return;
      const url = panel.view.webContents.getURL();
      load(panel, panel.ready && sameOrigin(url, panel.origin) ? url : panel.url);
    },
    close
  };
}

function sameOrigin(url, origin) {
  try {
    const address = new URL(url);
    return address.protocol === 'http:' && address.origin === origin && !address.username && !address.password;
  } catch { return false; }
}

function panelBounds(window, rect) {
  const { x, y, width, height } = rect;
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
  const scale = window.webContents.getZoomFactor();
  const [windowWidth, windowHeight] = window.getContentSize();
  const left = Math.max(0, Math.round(x * scale));
  const top = Math.max(0, Math.round(y * scale));
  const right = Math.min(windowWidth, Math.round((x + width) * scale));
  const bottom = Math.min(windowHeight, Math.round((y + height) * scale));
  return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

module.exports = { createServiceView, serviceSession };
