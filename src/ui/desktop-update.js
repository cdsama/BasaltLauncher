function bindDesktopUpdate({ api, el, cleanError, syncServiceBounds }) {
  const byId = id => document.getElementById('desktop-update-' + id);
  const dialog = byId('dialog');
  const close = byId('close');
  const choose = byId('choose');
  const status = byId('status');
  const preview = byId('preview');
  const apply = byId('apply');
  const discard = byId('discard');
  let candidate;
  let busy = false;
  let available = false;

  function showStatus(message = '', error = false) {
    status.hidden = !message;
    status.textContent = message;
    status.classList.toggle('error', error);
  }

  function setBusy(value) {
    busy = value;
    close.disabled = busy;
    discard.disabled = busy;
    apply.disabled = busy;
    choose.disabled = busy || !available;
    if (busy) dialog.classList.remove('dragging');
  }

  function showNotes(prefix, release) {
    const date = byId(prefix + '-date');
    date.textContent = release.date;
    date.dateTime = release.date;
    byId(prefix + '-notes').replaceChildren(...release.changes.map(line => el('li', '', line)));
  }

  async function inspect(readZip) {
    if (busy || !available) return;
    setBusy(true);
    showStatus('正在校验 ZIP 和文件完整性…');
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
    } finally { setBusy(false); }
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
      const current = await api['desktop-update:info']();
      byId('current').textContent = 'v' + current.version;
      showNotes('current', current);
      available = current.canUpdate;
      if (!available) showStatus('请使用解压后的 Windows 便携版来安装更新。');
      const result = current.lastResult;
      if (result?.status === 'failed') showStatus('更新未完成，已保留原版本。' + result.detail, true);
      else if (result?.status === 'recovery') showStatus('更新恢复未完成。备份目录 ' + result.recovery, true);
    } catch (error) { showStatus(cleanError(error), true); }
    finally { setBusy(false); }
  });

  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    candidate = undefined;
    void api['desktop-update:cancel']();
    syncServiceBounds();
  });
  choose.addEventListener('click', () => void inspect(() => api['desktop-update:choose']()));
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
    void inspect(() => api['desktop-update:drop'](event.dataTransfer.files[0]));
  });
  discard.addEventListener('click', async () => {
    setBusy(true);
    try {
      await api['desktop-update:cancel']();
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
    try { await api['desktop-update:apply'](candidate.id); }
    catch (error) {
      showStatus(cleanError(error), true);
      setBusy(false);
    }
  });
}
