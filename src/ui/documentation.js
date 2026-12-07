function createDocumentEditor({ api, el, button, cleanError }) {
  const byId = key => document.getElementById('docs-' + key);
  const article = byId('article');
  const explanation = byId('explanation');
  const explanationBody = byId('explanation-body');
  const tree = byId('tree');
  const query = byId('query');
  const results = byId('search-results');
  const searchScope = byId('search-scope');
  const language = byId('language');
  const languages = byId('languages');
  const availableLanguages = ['简体中文', '繁體中文', 'English', '日本語', '한국어', 'Français', 'Deutsch', 'Español'];
  let languageIndex = -1;
  let tag = '';
  let model = '';
  let paths = [];
  let currentPath = '';
  let original = '';
  let translation = '';
  let translatedLabels = {};
  let showTranslatedLabels = false;
  let selection;
  let discussion;
  let pageEpoch = 0;
  let searchEpoch = 0;
  let requestId = 0;
  let searchTimer;
  let job;
  let catalogReady = Promise.resolve();
  const sanitizer = {
    elements: [
      'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em',
      'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'kbd', 'li', 'mark', 'ol', 'p',
      'picture', 'pre', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody',
      'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul', 'var'
    ],
    attributes: ['align', 'alt', 'colspan', 'data-doc-start', 'data-doc-end', 'data-doc-marker', 'dir', 'height', 'href',
      'id', 'lang', 'name', 'open', 'rowspan', 'scope', 'src', 'start', 'title', 'width']
  };

  function feedback(message, error = false, inExplanation = false) {
    const notice = byId(inExplanation ? 'explanation-notice' : 'notice');
    notice.textContent = message;
    notice.hidden = !message;
    notice.classList.toggle('error', error);
  }

  function setButtons() {
    const markdown = /\.(?:md|markdown)$/i.test(currentPath);
    const hasModel = !job && Boolean(model && language.value.trim());
    const canRequest = hasModel && original && markdown;
    byId('model').textContent = model ? '当前模型 · ' + model : '模型加载后可翻译或解释';
    byId('translate').disabled = !canRequest;
    byId('explain').disabled = !canRequest;
    byId('explain-more').disabled = !canRequest || !selection?.answer;
    byId('translate-names').disabled = !hasModel || !paths.length;
    const toggle = byId('toggle-names');
    toggle.hidden = !Object.keys(translatedLabels).length;
    toggle.textContent = showTranslatedLabels ? '显示原名' : '显示译名';
    byId('cancel').hidden = !job;
  }

  function documentUrl() {
    return new URL('https://docs.invalid/' + currentPath.split('/').map(encodeURIComponent).join('/'));
  }

  function showHTML(target, html) {
    const template = el('template');
    template.setHTML(html, { sanitizer });
    const fragment = template.content;
    for (const node of fragment.querySelectorAll('[id], [name]')) {
      node.dataset.docAnchor = node.id || node.getAttribute('name');
      node.removeAttribute('id');
      node.removeAttribute('name');
    }
    const base = documentUrl();
    for (const image of fragment.querySelectorAll('img')) {
      const placeholder = el('span', 'doc-image-alt', image.alt);
      image.replaceWith(placeholder);
      try {
        const src = image.getAttribute('src');
        const url = src && new URL(src, base);
        if (!url || url.origin !== base.origin) continue;
        void api['docs:image'](tag, decodeURIComponent(url.pathname.slice(1))).then(data => {
          if (!data || !placeholder.isConnected) return;
          image.src = data;
          placeholder.replaceWith(image);
        }).catch(() => {});
      } catch { /* Show the image description when the path is invalid. */ }
    }
    target.replaceChildren(fragment);
  }

  function showArticle(useTranslation) {
    showHTML(article, useTranslation ? translation : original);
    byId('mode').hidden = !translation;
    byId('original').setAttribute('aria-pressed', String(!useTranslation));
    byId('translated').setAttribute('aria-pressed', String(useTranslation));
    selection = null;
    setButtons();
  }

  function selectTree(path) {
    for (const item of tree.querySelectorAll('[data-doc-path]')) {
      const active = item.dataset.docPath === path;
      if (!active) { item.removeAttribute('aria-current'); continue; }
      item.setAttribute('aria-current', 'page');
      for (let parent = item.parentElement; parent && parent !== tree; parent = parent.parentElement) {
        if (parent.tagName === 'DETAILS') parent.open = true;
      }
    }
  }

  function jumpTo({ line, fragment } = {}) {
    const blocks = [...article.querySelectorAll('[data-doc-start]')];
    const match = fragment ? [...article.querySelectorAll('[data-doc-anchor]')].find(item => item.dataset.docAnchor === fragment)
      : Number.isInteger(line) ? blocks.filter(item => +item.dataset.docStart <= line && +item.dataset.docEnd >= line)
        .sort((a, b) => (a.dataset.docEnd - a.dataset.docStart) - (b.dataset.docEnd - b.dataset.docStart)).at(0)
        || blocks.find(item => +item.dataset.docStart >= line)
      : null;
    const destination = match?.hasAttribute('data-doc-marker') ? match.nextElementSibling || match : match;
    if (destination) {
      article.querySelector('.doc-jump')?.classList.remove('doc-jump');
      for (let parent = destination.parentElement; parent && parent !== article; parent = parent.parentElement) {
        if (parent.tagName === 'DETAILS') parent.open = true;
      }
      destination.classList.add('doc-jump');
      destination.scrollIntoView({ block: 'center' });
    } else document.getElementById('main').scrollTop = 0;
  }

  async function openPage(path, target) {
    if (!paths.includes(path)) return;
    if (currentPath === path && original) {
      showArticle(false);
      jumpTo(target);
      return;
    }
    const attempt = ++pageEpoch;
    currentPath = path;
    if (searchScope.value === 'current') scheduleSearch();
    original = '';
    translation = '';
    closeExplanation();
    feedback('');
    showArticle(false);
    selectTree(path);
    byId('toolbar').hidden = false;
    byId('path').textContent = path;
    try {
      const html = await api['docs:page'](tag, path);
      if (attempt !== pageEpoch) return;
      original = html;
      showArticle(false);
      jumpTo(target);
    } catch (error) {
      if (attempt === pageEpoch) article.replaceChildren(el('p', 'error', cleanError(error)));
    }
  }

  function renderTree() {
    const expanded = new Map([...tree.querySelectorAll('[data-doc-folder]')].map(node => [node.dataset.docFolder, node.open]));
    const root = { directories: new Map(), files: [] };
    const folders = [];
    const readme = paths.find(path => /^readme\.md$/i.test(path));
    const listed = paths.filter(path => path.startsWith('docs/'));
    for (const path of readme ? [readme, ...listed] : listed) {
      const names = path.split('/');
      let parent = root;
      let prefix = '';
      for (const directory of names.slice(0, -1)) {
        prefix += directory + '/';
        if (!parent.directories.has(directory)) {
          parent.directories.set(directory, { path: prefix, name: directory, directories: new Map(), files: [] });
          folders.push(prefix.slice(0, -1));
        }
        parent = parent.directories.get(directory);
      }
      parent.files.push({ path, name: names.at(-1) });
    }
    function label(path, name) {
      return showTranslatedLabels && Object.hasOwn(translatedLabels, path) ? translatedLabels[path] : name;
    }
    function drawBranch(branch) {
      const list = el('ul', 'docs-branches');
      const byName = (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true });
      for (const folder of [...branch.directories.values()].sort(byName)) {
        const row = el('li');
        const group = el('details');
        group.dataset.docFolder = folder.path;
        group.open = expanded.get(folder.path) ?? folder.path === 'docs/';
        const summary = el('summary', 'docs-folder');
        summary.title = folder.path;
        const arrow = el('i', 'ph ph-caret-right docs-folder-arrow');
        const folderIcon = el('i', 'ph ph-folder');
        arrow.setAttribute('aria-hidden', 'true');
        folderIcon.setAttribute('aria-hidden', 'true');
        summary.append(arrow, folderIcon, el('span', '', label(folder.path, folder.name)));
        group.append(summary, drawBranch(folder));
        row.append(group);
        list.append(row);
      }
      for (const file of branch.files.sort(byName)) {
        const row = el('li');
        const leaf = button(label(file.path, file.name), 'ghost', /\.(?:md|markdown)$/i.test(file.name) ? 'file-text' : 'file');
        leaf.classList.add('docs-file');
        leaf.dataset.docPath = file.path;
        leaf.title = file.path;
        leaf.addEventListener('click', () => void openPage(file.path));
        row.append(leaf);
        list.append(row);
      }
      return list;
    }
    tree.replaceChildren(drawBranch(root));
    const previous = searchScope.value;
    searchScope.replaceChildren(...[['all', '全部文档'], ['current', '当前文档'],
      ...folders.sort().map(folder => [folder, folder + '/'])].map(([value, name]) => {
      const option = el('option', '', name);
      option.value = value;
      return option;
    }));
    searchScope.value = [...searchScope.options].some(option => option.value === previous) ? previous : 'all';
    selectTree(currentPath);
    setButtons();
  }

  async function search(exact = false, preferred = []) {
    const attempt = ++searchEpoch;
    const term = query.value.trim();
    if (!term) { results.hidden = true; return; }
    results.hidden = false;
    results.replaceChildren(el('p', '', '正在搜索…'));
    try {
      await catalogReady;
      if (attempt !== searchEpoch) return;
      const found = await api['docs:search'](tag, { query: term, regex: byId('regex').checked, exact,
        scope: searchScope.value, path: currentPath });
      if (attempt !== searchEpoch) return;
      const matches = found.results;
      const primary = matches[0];
      const files = Map.groupBy(matches, item => item.path);
      results.replaceChildren(el('p', '', matches.length ? files.size + ' 份文档 · ' + matches.length + ' 处匹配'
        + (found.truncated ? ' · 仅显示前 250 处' : '') : '未找到匹配内容。'));
      for (const [path, hits] of files) {
        const group = el('details', 'docs-search-file');
        group.open = true;
        const header = el('summary');
        const arrow = el('i', 'ph ph-caret-right docs-folder-arrow');
        arrow.setAttribute('aria-hidden', 'true');
        header.append(arrow, el('strong', '', path));
        const lines = el('div', 'docs-search-lines');
        for (const item of hits) {
          const link = el('button', 'docs-search-hit');
          link.type = 'button';
          link.append(el('strong', '', '第 ' + (item.line + 1) + ' 行'), el('small', '', item.excerpt));
          link.addEventListener('click', () => void openPage(path, item));
          lines.append(link);
        }
        group.append(header, lines);
        results.append(group);
      }
      if (exact && primary) await openPage(primary.path, primary);
      else if (exact && preferred.length) await openPage(preferred[0]);
    } catch (error) {
      if (attempt === searchEpoch) results.replaceChildren(el('p', 'error', cleanError(error)));
    }
  }

  function positionExplanation() {
    const anchor = discussion.anchor;
    const margin = 16;
    const gap = 10;
    const top = Math.max(margin, byId('toolbar').getBoundingClientRect().bottom);
    const above = anchor.top - top - gap;
    const below = window.innerHeight - Math.max(anchor.bottom, top) - margin - gap;
    const placeBelow = below >= 270 || below >= above;
    const available = placeBelow ? below : above;
    const anchored = available >= 180;
    explanation.style.left = Math.max(margin, Math.min(anchor.left, window.innerWidth - explanation.offsetWidth - margin)) + 'px';
    explanation.style.top = anchored && !placeBelow ? 'auto' : (anchored ? Math.max(anchor.bottom, top) + gap : margin) + 'px';
    explanation.style.bottom = anchored && !placeBelow ? window.innerHeight - anchor.top + gap + 'px' : 'auto';
    explanation.style.maxHeight = Math.min(540, anchored ? available : window.innerHeight - 2 * margin) + 'px';
  }

  function closeExplanation() {
    if (!discussion) return;
    discussion = null;
    selection = null;
    explanation.close();
    if (job?.mode === 'explain') void api['docs:cancel']();
    setButtons();
  }

  function addExplanation(text, html) {
    const turn = el('section', 'docs-explanation-turn');
    const quote = el('blockquote', '', text);
    quote.title = text;
    const answer = el('div', 'doc-markdown docs-answer');
    showHTML(answer, html);
    turn.append(quote, answer);
    explanationBody.append(turn);
    turn.scrollIntoView({ block: 'start', container: 'nearest' });
  }

  async function modelAction(mode, followup = false) {
    const explaining = mode === 'explain';
    const picked = selection;
    if (explaining && (!picked || followup !== Boolean(picked.answer))) {
      feedback('请先选中要解释的正文。');
      return;
    }
    if (explaining && !followup) {
      discussion = { source: picked.text, anchor: picked.anchor, line: picked.line };
      explanationBody.replaceChildren();
      explanation.showModal();
      positionExplanation();
    }
    const thread = discussion;
    const epoch = pageEpoch;
    const currentJob = { id: ++requestId, tag, path: currentPath, mode };
    const current = () => currentJob.tag === tag && (mode === 'names' || epoch === pageEpoch) && (!explaining || thread === discussion);
    job = currentJob;
    setButtons();
    const report = (message, error) => feedback(message, error, explaining);
    if (explaining) feedback('');
    report({ translate: '正在准备翻译…', explain: '正在解释选中文字…', names: '正在翻译目录名称…' }[mode]);
    try {
      const context = followup ? { source: thread.source, answer: picked.answer.textContent } : undefined;
      const result = await api['docs:assist']({ ...currentJob, selection: picked?.text, line: thread?.line, context, language: language.value });
      if (!current()) return;
      if (result.cancelled) { report('请求已停止。'); return; }
      report('');
      if (mode === 'names') {
        translatedLabels = result.names;
        showTranslatedLabels = true;
        renderTree();
      } else if (mode === 'translate') {
        translation = result.html;
        showArticle(true);
      } else addExplanation(picked.text, result.html);
    } catch (error) {
      if (current()) report(cleanError(error), true);
    } finally {
      if (job === currentJob) job = null;
      setButtons();
    }
  }

  function followLink(event) {
    const link = event.target.closest('a[href]');
    if (!link) return;
    event.preventDefault();
    const inExplanation = explanation.contains(link);
    const report = message => feedback(message, true, inExplanation);
    try {
      const base = documentUrl();
      const url = new URL(link.getAttribute('href'), base);
      if (url.origin !== base.origin) {
        void api['docs:open-link'](url.href).catch(error => report(cleanError(error)));
        return;
      }
      const path = decodeURIComponent(url.pathname.slice(1));
      const file = paths.includes(path) ? path : path + (path.endsWith('/') ? '' : '/') + 'index.md';
      if (paths.includes(file)) {
        if (inExplanation) closeExplanation();
        void openPage(file, { fragment: decodeURIComponent(url.hash.slice(1)) });
      } else report('当前发行包没有这份文档。');
    } catch { report('文档链接无效。'); }
  }

  byId('search-form').addEventListener('submit', event => {
    event.preventDefault();
    clearTimeout(searchTimer);
    void search();
  });
  function scheduleSearch() {
    clearTimeout(searchTimer);
    searchEpoch++;
    if (!query.value.trim()) {
      results.hidden = true;
    } else searchTimer = setTimeout(() => void search(), 250);
  }
  function resetSearch() {
    clearTimeout(searchTimer);
    searchEpoch++;
    query.value = '';
    searchScope.value = 'all';
    byId('regex').checked = false;
    results.hidden = true;
    results.replaceChildren();
    article.querySelector('.doc-jump')?.classList.remove('doc-jump');
  }
  query.addEventListener('input', scheduleSearch);
  byId('regex').addEventListener('change', scheduleSearch);
  searchScope.addEventListener('change', scheduleSearch);
  article.addEventListener('click', followLink);
  explanationBody.addEventListener('click', followLink);
  document.addEventListener('selectionchange', () => {
    const selected = window.getSelection();
    const text = selected?.toString().trim();
    const anchor = selected?.anchorNode;
    const element = anchor?.nodeType === Node.ELEMENT_NODE ? anchor : anchor?.parentElement;
    const answer = text && element?.closest('.docs-answer');
    if (answer && explanationBody.contains(answer) && answer.contains(selected.focusNode)) selection = { text, answer };
    else if (text && article.contains(selected.anchorNode) && article.contains(selected.focusNode)) {
      const range = selected.getRangeAt(0);
      const viewportTop = byId('toolbar').getBoundingClientRect().bottom;
      const bounds = [...range.getClientRects()].find(rect => rect.height && rect.bottom > viewportTop) || range.getBoundingClientRect();
      const block = element?.closest('[data-doc-start]');
      const line = block && byId('original').getAttribute('aria-pressed') === 'true' ? Number(block.dataset.docStart) : undefined;
      selection = { text, anchor: bounds, line };
    } else if (![byId('explain'), byId('explain-more')].includes(document.activeElement)) selection = null;
    setButtons();
  });
  byId('explain').addEventListener('mousedown', event => event.preventDefault());
  byId('explain-more').addEventListener('mousedown', event => event.preventDefault());
  byId('translate').addEventListener('click', () => void modelAction('translate'));
  byId('explain').addEventListener('click', () => void modelAction('explain'));
  byId('explain-more').addEventListener('click', () => void modelAction('explain', true));
  byId('translate-names').addEventListener('click', () => void modelAction('names'));
  byId('toggle-names').addEventListener('click', () => {
    showTranslatedLabels = !showTranslatedLabels;
    renderTree();
  });
  byId('cancel').addEventListener('click', () => void api['docs:cancel']());
  byId('original').addEventListener('click', () => showArticle(false));
  byId('translated').addEventListener('click', () => showArticle(true));
  byId('dismiss-explanation').addEventListener('click', closeExplanation);
  explanation.addEventListener('cancel', event => { event.preventDefault(); closeExplanation(); });
  api['on:docs-progress'](({ id, completed, total }) => {
    if (job?.id === id && job.tag === tag && (job.mode === 'names' || job.path === currentPath) && total > 1) {
      feedback('正在翻译第 ' + (completed + 1) + ' / ' + total + (job.mode === 'names' ? ' 组目录名称…' : ' 段…'));
    }
  });

  function closeLanguages() {
    languages.hidden = true;
    language.setAttribute('aria-expanded', 'false');
    language.removeAttribute('aria-activedescendant');
    languageIndex = -1;
  }
  function chooseLanguage(value) {
    language.value = value;
    closeLanguages();
    setButtons();
  }
  function showLanguages() {
    const term = language.value.trim().toLowerCase();
    languageIndex = -1;
    language.removeAttribute('aria-activedescendant');
    languages.replaceChildren(...availableLanguages.filter(value => value.toLowerCase().includes(term)).map((value, index) => {
      const item = button(value, 'ghost');
      item.id = 'docs-lang-option-' + index;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', 'false');
      item.tabIndex = -1;
      item.addEventListener('mousedown', event => event.preventDefault());
      item.addEventListener('click', () => chooseLanguage(value));
      return item;
    }));
    languages.hidden = !languages.childElementCount;
    language.setAttribute('aria-expanded', String(!languages.hidden));
  }
  language.addEventListener('input', () => { showLanguages(); setButtons(); });
  language.addEventListener('keydown', event => {
    if (event.key === 'Escape') { closeLanguages(); return; }
    if (event.key === 'Enter' && !languages.hidden && languageIndex >= 0) {
      event.preventDefault();
      chooseLanguage(languages.children[languageIndex].textContent);
      return;
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    if (languages.hidden) showLanguages();
    const count = languages.childElementCount;
    if (!count) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    languageIndex = languageIndex < 0 ? (step === 1 ? 0 : count - 1) : (languageIndex + step + count) % count;
    [...languages.children].forEach((item, index) => item.setAttribute('aria-selected', String(index === languageIndex)));
    const selected = languages.children[languageIndex];
    language.setAttribute('aria-activedescendant', selected.id);
    selected.scrollIntoView({ block: 'nearest' });
  });
  byId('language-toggle').addEventListener('click', () => {
    language.value = '';
    language.focus();
    showLanguages();
    setButtons();
  });
  language.closest('.docs-language').addEventListener('focusout', event => {
    if (!event.currentTarget.contains(event.relatedTarget)) closeLanguages();
  });

  return {
    update(state) {
      model = state.service.active && state.service.reachable && state.service.phase !== 'stopping'
        ? state.service.loadedModel || '' : '';
      setButtons();
      const next = state.settings.activeTag;
      if (tag === next) return;
      tag = next;
      resetSearch();
      pageEpoch++;
      currentPath = '';
      original = '';
      translation = '';
      translatedLabels = {};
      showTranslatedLabels = false;
      paths = [];
      byId('toolbar').hidden = true;
      byId('mode').hidden = true;
      closeExplanation();
      byId('version').textContent = next;
      tree.replaceChildren();
      article.replaceChildren(el('p', '', '正在读取文档…'));
      catalogReady = api['docs:catalog'](next).then(async files => {
        if (tag !== next) return;
        paths = files;
        renderTree();
        const readme = paths.find(path => /^readme\.md$/i.test(path));
        const first = readme || paths[0];
        if (first) await openPage(first);
        else article.replaceChildren(el('p', '', '当前发行包没有可阅读的文档。'));
      }).catch(error => {
        if (tag === next) article.replaceChildren(el('p', 'error', cleanError(error)));
      });
    },
    async findSetting(key, preferred) {
      await catalogReady;
      resetSearch();
      query.value = key;
      await search(true, preferred);
    },
    resetSearch
  };
}
