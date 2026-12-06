function bindLauncherUpdate({ api, el, cleanError, syncServiceBounds }) {
  const byId = id => document.getElementById('launcher-update-' + id);
  const dialog = byId('dialog');
  const close = byId('close');
  const choose = byId('choose');
  const status = byId('status');
  const preview = byId('preview');
  const apply = byId('apply');
  const discard = byId('discard');
  const check = byId('check');
  const download = byId('download');
  const stop = byId('stop');
  const progress = byId('progress');
  const progressWrap = byId('progress-wrap');
  const onlineInfo = byId('online-info');
  let candidate;
  let busy = false;
  let available = false;
  let onlineVersion;
  let checkID = 0;
  let checking = false;
  let downloading = false;

  function message(target, text = '', error = false) {
    target.hidden = !text;
    target.textContent = text;
    target.classList.toggle('error', error);
  }
  const showStatus = (text, error) => message(status, text, error);

  function setBusy(value) {
    busy = value;
    close.disabled = busy;
    discard.disabled = busy;
    apply.disabled = busy;
    choose.disabled = busy || !available;
    check.disabled = busy || checking;
    download.disabled = busy || !available;
    if (busy) dialog.classList.remove('dragging');
  }

  function showNotes(prefix, release) {
    const date = byId(prefix + '-date');
    date.textContent = release.date;
    date.dateTime = release.date;
    byId(prefix + '-notes').replaceChildren(...release.changes.map(line => el('li', '', line)));
  }

  async function inspect(readZip, online = false) {
    if (busy || !available) return;
    setBusy(true);
    if (online) {
      downloading = true;
      progressWrap.hidden = false;
      progress.removeAttribute('value');
      stop.hidden = false;
      stop.disabled = false;
    }
    showStatus(online ? '正在下载更新包…' : '正在校验 ZIP 和文件完整性…');
    try {
      const file = await readZip();
      if (!file) { showStatus(); return; }
      candidate = file;
      byId('next').textContent = 'v' + file.version;
      byId('file').textContent = file.name + ' · 校验通过';
      showNotes('next', file);
      preview.hidden = false;
      showStatus();
    } catch (error) {
      candidate = undefined;
      preview.hidden = true;
      showStatus(cleanError(error), true);
    } finally {
      downloading = false;
      progressWrap.hidden = true;
      setBusy(false);
    }
  }

  async function checkOnline() {
    if (busy || checking) return;
    const id = ++checkID;
    checking = true;
    onlineVersion = undefined;
    download.hidden = true;
    check.disabled = true;
    message(onlineInfo, '正在查询 GitHub Releases…');
    try {
      const release = await api['launcher-update:check']();
      if (checkID !== id) return;
      const messages = {
        empty: '项目暂未发布公开版本。',
        current: '已是最新版本。',
        'no-package': '新版本没有当前架构的便携包。',
        available: '发现新版本'
      };
      message(onlineInfo, messages[release.status]);
      if (release.version && ['available', 'no-package'].includes(release.status)) {
        onlineInfo.append(' ', el('code', '', 'v' + release.version));
      }
      if (release.status === 'available') {
        onlineVersion = release.version;
        download.hidden = false;
      }
    } catch (error) {
      if (checkID === id) message(onlineInfo, cleanError(error), true);
    } finally {
      if (checkID === id) {
        checking = false;
        check.disabled = busy;
      }
    }
  }

  document.getElementById('app-version-open').addEventListener('click', async () => {
    if (dialog.open) return;
    preview.hidden = true;
    showStatus();
    available = false;
    dialog.showModal();
    syncServiceBounds();
    setBusy(true);
    try {
      const current = await api['launcher-update:info']();
      byId('current').textContent = 'v' + current.version;
      showNotes('current', current);
      available = current.canUpdate;
      if (!available) showStatus('请使用解压后的 Windows 便携版来安装更新。');
      const result = current.lastResult;
      if (result?.status === 'failed') showStatus('更新未完成，已保留原版本。' + result.detail, true);
      else if (result?.status === 'recovery') showStatus('更新恢复未完成。备份目录 ' + result.recovery, true);
    } catch (error) { showStatus(cleanError(error), true); }
    finally { setBusy(false); }
    void checkOnline();
  });

  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    candidate = undefined;
    checkID++;
    checking = false;
    void api['launcher-update:cancel']();
    syncServiceBounds();
  });
  check.addEventListener('click', () => void checkOnline());
  download.addEventListener('click', () => {
    if (onlineVersion) void inspect(() => api['launcher-update:download'](onlineVersion), true);
  });
  byId('releases').addEventListener('click', () => void api['launcher-update:releases']().catch(error => showStatus(cleanError(error), true)));
  stop.addEventListener('click', () => {
    stop.disabled = true;
    void api['launcher-update:stop-download']().catch(error => showStatus(cleanError(error), true));
  });
  api['on:launcher-update-progress'](({ phase, received, total }) => {
    if (!downloading) return;
    if (phase === 'downloading' && total > 0) {
      progress.value = Math.min(1, received / total);
      const size = (received / 1024 ** 2).toFixed(1) + ' / ' + (total / 1024 ** 2).toFixed(1) + ' MiB';
      showStatus('正在下载更新包…');
      status.append(' ', el('code', '', size));
    } else {
      progress.removeAttribute('value');
      if (phase === 'verifying') showStatus('校验 SHA-256');
      if (phase === 'checking') {
        stop.hidden = true;
        showStatus('正在校验 ZIP 和文件完整性…');
      }
    }
  });
  choose.addEventListener('click', () => void inspect(() => api['launcher-update:choose']()));
  dialog.addEventListener('dragover', event => {
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = available && !busy ? 'copy' : 'none';
    dialog.classList.toggle('dragging', available && !busy);
  });
  dialog.addEventListener('dragleave', event => {
    if (!dialog.contains(event.relatedTarget)) dialog.classList.remove('dragging');
  });
  dialog.addEventListener('drop', event => {
    event.preventDefault();
    dialog.classList.remove('dragging');
    if (!available || busy) return;
    if (event.dataTransfer.files.length !== 1) {
      showStatus('请拖入一个 ZIP 更新包。', true);
      return;
    }
    void inspect(() => api['launcher-update:drop'](event.dataTransfer.files[0]));
  });
  discard.addEventListener('click', async () => {
    setBusy(true);
    try {
      await api['launcher-update:cancel']();
      candidate = undefined;
      preview.hidden = true;
      showStatus();
    } catch (error) { showStatus(cleanError(error), true); }
    finally { setBusy(false); }
  });
  apply.addEventListener('click', async () => {
    if (!candidate || busy) return;
    setBusy(true);
    showStatus('正在准备替换应用文件，请等待启动器重启…');
    try { await api['launcher-update:apply'](candidate.id); }
    catch (error) {
      showStatus(cleanError(error), true);
      setBusy(false);
    }
  });
}
