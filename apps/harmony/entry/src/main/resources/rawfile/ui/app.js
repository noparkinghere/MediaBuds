(() => {
  const t = window.i18n.text;
  const $ = (id) => document.getElementById(id);
  const api = window.mediaBuds;
  const themes = window.createThemes();
  const themeKey = 'mediabuds-theme';
  let themeMode = 'sky';
  try {
    const saved = localStorage.getItem(themeKey);
    if (themes.has(saved)) themeMode = saved;
    else if (saved) localStorage.setItem(themeKey, themeMode);
  } catch (_) { /* The current session still supports theme changes. */ }
  function applyTheme() {
    themes.apply(themeMode);
    document.querySelectorAll('[data-theme-mode]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.themeMode === themeMode));
    });
  }
  function closeThemeMenu() {
    $('theme-menu').hidden = true;
    $('theme-toggle').setAttribute('aria-expanded', 'false');
  }
  applyTheme();
  let records = [];
  let playlists = [];
  let activeList = 'default';
  let initialRefresh = true;
  let queueListId = 'all';
  let windowGroup = null;
  let selected = null;
  let filter = 'all';
  let mediaExpanded = true;
  const expandedListIds = new Set();
  let toastTimer;
  let dialogResolve = null;
  let layout = null;
  let suppressClickUntil = 0;
  const closedFolders = new Set();
  let selectionSerial = 0;
  let mediaReady = Promise.resolve(false);
  let lastPlaylistClick = null;
  const nameSort = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

  const pane = document.querySelector('.player-pane');
  const speedExporter = window.createSpeedExporter(api, notify);
  const actions = { adjacent, fullscreen: toggleFullscreen, notify, speedExporter,
    api, bindContextMenu, showMenu, locationActions, queueItems, mediaTitle,
    openPhoto: id => api.openPhotos([id], queueListId),
    windowActions: item => windowActions(item, queueListId),
    isCurrent: id => selected?.id === id, pick: id => select(id),
    lyrics: api.lyrics, playTrack: (id, rewind = false) => select(id, { autoplay: true, rewind }),
    async importSiblings(id) {
      const items = await api.mediaFile(id, 'siblings');
      await refresh();
      if (selected?.id !== id || !items?.length) return;
      items.sort((a, b) => nameSort.compare(a.name, b.name));
      windowGroup = null;
      await addImportedList(items, [], 'folder', id);
      notify(i18n.en ? 'Photos in folder: ' + items.length : '同目录图片共 ' + items.length + ' 张');
    },
    resizeAudio: expanded => api.compactWindow?.(expanded ? 'expanded' : 'audio'),
    currentItem: () => selected, favorite: () => toggleFavorite({ addOnly: true }),
    windowDrag: api.videoWindowDrag, resetVideoWindow };
  const views = {
    video: window.createVideoView($('video-view'), actions),
    audio: window.createAudioView($('audio-view'), actions),
    image: window.createImageView($('image-view'), actions),
    online: window.createOnlineView($('online-view'), { api, notify, setTitle: (value) => {
      $('track-title').textContent = $('track-title').title = value;
    } })
  };
  i18n.bindPage();
  let activeView = null;
  let focused = false;
  let selectionRequest = 0;

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        setFocused(true);
        if (document.fullscreenEnabled) await document.body.requestFullscreen();
      }
    } catch (_) { notify(t('当前设备无法切换全屏')); }
  }
  async function resetVideoWindow() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      if (activeView !== views.video) return;
      setFocused(true, { refit: true });
    } catch (error) { notify(error.message); }
  }
  function setFocused(value, { refit = false } = {}) {
    const entering = value && !focused;
    focused = value;
    const kind = value ? selected?.kind : null;
    if (kind !== 'audio') views.audio.collapse();
    document.body.classList.toggle('media-focus', value);
    if (kind === 'video') {
      if (entering || refit) views.video.fitWindow();
    } else {
      api.compactWindow?.(kind === 'image' ? 'image' : kind === 'audio' ?
        (views.audio.expanded() ? 'expanded' : 'audio') : null).catch(error => notify(error.message));
    }
    if (value) {
      document.body.classList.remove('library-open');
      document.body.classList.add('library-collapsed');
      $('back-to-library').classList.remove('hidden');
      pane.focus({ preventScroll: true });
    } else {
      document.body.classList.remove('library-collapsed', 'video-controls-hidden');
      $('back-to-library').classList.add('hidden');
    }
    $('video-mode').textContent = value ? t('主窗口') : t('极简模式');
    $('video-mode').setAttribute('aria-pressed', String(value));
    if (activeView === views.video) views.video.showControls();
    if (activeView === views.image) views.image.showControls();
  }
  function closeCurrent() {
    hideMenu();
    document.querySelector('dialog.media-tool[open]')?.close();
    views.audio.stopSession();
    selectionSerial++;
    selectionRequest++;
    lastPlaylistClick = null;
    mediaReady = Promise.resolve(false);
    activeView?.clear();
    activeView = null;
    selected = null;
    queueListId = 'all';
    windowGroup = null;
    showView();
    setFocused(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (layout === 'mobile') document.body.classList.add('library-open');
    updateSelectionHighlights();
    updateFavoriteButton();
    $('toggle-library').focus({ preventScroll: true });
  }
  function showView() {
    const kind = activeView === views.online ? 'online' : selected?.kind || '';
    for (const view of Object.keys(views)) $(`${view}-view`).hidden = kind !== view;
    document.body.dataset.mediaKind = kind;
    if (!['image', 'video'].includes(kind)) document.title = 'MediaBuds';
    $('stage').parentElement.classList.toggle('hidden', Boolean(kind));
    for (const id of ['close-current', 'favorite-button', 'add-to-list'])
      $(id).classList.toggle('hidden', !selected);
    $('track-title').classList.toggle('hidden', !kind);
    $('open-online').textContent = kind === 'online' ? t('更换链接') : t('在线流媒体');
    $('video-mode').classList.toggle('hidden', !selected);
    $('video-mode').textContent = focused ? t('主窗口') : t('极简模式');
  }
  async function openOnline(service) {
    try {
      if (typeof api.onlinePlaybackAvailable === 'function' && !await api.onlinePlaybackAvailable())
        throw new Error(t('请更新 Android System WebView 后再在线播放'));
      const input = await ask(t('哔哩哔哩'), t('粘贴 B 站视频、番剧或 b23.tv 分享链接'), '', { link: true });
      if (input === null) return;
      const request = ++selectionRequest;
      let parsed = service.parseBilibili(input);
      if (parsed.shortCode) parsed = service.parseBilibili(await api.resolveBilibiliShortLink(parsed.shortCode));
      if (request !== selectionRequest) return;
      if (!parsed.playerUrl) throw new Error(t('短链接没有指向可播放的 B 站视频'));

      selectionSerial++;
      views.audio.stopSession();
      activeView?.clear();
      selected = null;
      activeView = views.online;
      showView();
      updateSelectionHighlights();
      updateFavoriteButton();
      setFocused(true);
      views.online.open(service, parsed);
    } catch (error) { notify(error.message || String(error)); }
  }
  function chooseOnlineService() {
    const picker = $('online-services');
    picker.returnValue = '';
    picker.showModal();
    views.online.size();
  }
  async function toggleVideoMode() {
    if (!selected) return;
    const enter = !focused;
    if (!enter && document.fullscreenElement) await document.exitFullscreen();
    if (selected) setFocused(enter);
  }
  function queueItems() {
    if (windowGroup?.includes(selected?.id)) {
      const byId = new Map(records.map(item => [item.id, item]));
      return windowGroup.map(id => byId.get(id)).filter(item => item?.kind === selected.kind);
    }
    const items = queueListId === 'all' ? visibleRecords() : treeSorted(listItems(listFor(queueListId)));
    return items.filter((item) => item.kind === selected?.kind);
  }
  function mediaTitle(item) { return listFor(queueListId)?.names?.[item.id] || item.name; }
  function updateViewQueue() {
    if (!selected || !activeView) return;
    const queue = queueItems();
    const index = queue.findIndex((item) => item.id === selected.id);
    const name = mediaTitle(selected);
    if (selected.kind === 'image' || selected.kind === 'video') document.title = name + ' · MediaBuds';
    $('track-title').textContent = name;
    $('track-title').title = name;
    activeView.setTitle?.(name);
    activeView.updateQueue(index, queue.length, queue[index + 1] && mediaTitle(queue[index + 1]));
    if (activeView === views.audio) views.audio.setTracks(queue);
  }
  async function select(id, { autoplay = false, focus = false, rewind = false } = {}) {
    const item = records.find((entry) => entry.id === id);
    if (!item) return;
    const request = ++selectionRequest;
    if (selected?.id !== id) {
      hideMenu();
      const tool = document.querySelector('dialog.media-tool[open]');
      if (tool && (item.kind !== 'audio' || !tool.classList.contains('music-equalizer'))) tool.close();
      if (item.kind !== 'audio') views.audio.stopSession();
      const serial = ++selectionSerial;
      activeView?.clear();
      selected = item;
      const view = views[item.kind];
      activeView = view;
      showView();
      updateSelectionHighlights();
      updateFavoriteButton();
      mediaReady = api.mediaUrl(id).then((url) => {
        if (serial !== selectionSerial) return false;
        view.load(url, { autoplay });
        return true;
      }).catch((error) => {
        if (serial === selectionSerial) notify(error.message || String(error));
        return false;
      });
    } else if (rewind) activeView.rewind();
    updateViewQueue();
    if (focus) setFocused(true);
    const ready = await mediaReady;
    if (autoplay && ready && request === selectionRequest) await activeView.play();
  }
  function notify(message) {
    $('toast').textContent = t(String(message).replace(/^Error invoking remote method .*?: Error: /, ''));
    $('toast').classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.add('hidden'), 3500);
  }
  function ask(title, message, value, { link = false } = {}) {
    if (dialogResolve) return Promise.resolve(null);
    $('dialog-title').textContent = title;
    $('dialog-message').textContent = message;
    const input = $('dialog-input');
    input.classList.toggle('hidden', value === undefined);
    input.maxLength = link ? 2048 : 60;
    input.inputMode = link ? 'url' : 'text';
    input.placeholder = link ? 'https://www.bilibili.com/video/BV…' : '';
    input.setAttribute('aria-label', link ? t('B 站视频链接') : t('输入名称'));
    input.value = value === undefined ? '' : value;
    $('dialog-backdrop').classList.remove('hidden');
    views.online.size();
    if (value !== undefined) setTimeout(() => input.focus(), 0);
    return new Promise((resolve) => { dialogResolve = resolve; });
  }
  function finishDialog(value) {
    $('dialog-backdrop').classList.add('hidden');
    views.online.size();
    const resolve = dialogResolve;
    dialogResolve = null;
    if (resolve) resolve(value);
  }
  function sizeLabel(bytes) {
    return bytes >= 1073741824 ? `${(bytes / 1073741824).toFixed(1)} GB` : `${(bytes / 1048576).toFixed(1)} MB`;
  }
  function listFor(id) { return playlists.find((list) => list.id === id); }
  function sorted(items) { return [...items].sort((a, b) => nameSort.compare(a.name, b.name)); }
  function treeSorted(items) {
    const root = { files: [], folders: new Map() };
    for (const item of items) {
      let node = root;
      for (const part of String(item.folderPath || '').split('/').filter(Boolean)) {
        if (!node.folders.has(part)) node.folders.set(part, { files: [], folders: new Map() });
        node = node.folders.get(part);
      }
      node.files.push(item);
    }
    const result = [];
    function visit(node) {
      result.push(...sorted(node.files));
      for (const [, child] of [...node.folders].sort(([a], [b]) => nameSort.compare(a, b))) visit(child);
    }
    visit(root);
    return result;
  }
  function displayName(list) {
    return ['default', 'favorites'].includes(list.id) ? t(list.name) : list.name;
  }
  function renderPlaylists() {
    $('playlist-preview').textContent = (i18n.en ? `Files: ${records.length} · Lists: ${playlists.length - 1}` : `${records.length} 个文件 · ${playlists.length - 1} 个列表`);
    const target = $('playlist-list');
    const scroller = $('library-tree-content');
    const scrollTop = scroller.scrollTop;
    target.replaceChildren();
    for (const list of playlists.filter((entry) => entry.id !== 'favorites')) {
      const entry = document.createElement('div');
      entry.className = `playlist-entry${activeList === list.id ? ' active' : ''}`;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `playlist-chip${activeList === list.id ? ' active' : ''}`;
      button.setAttribute('aria-expanded', String(expandedListIds.has(list.id)));
      const chevron = document.createElement('span');
      chevron.className = 'tree-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      const title = document.createElement('span');
      title.className = 'tree-label playlist-title';
      title.textContent = displayName(list);
      const count = document.createElement('span');
      count.className = 'playlist-count';
      count.textContent = (i18n.en ? `${list.mediaIds.length} ${list.mediaIds.length === 1 ? 'item' : 'items'}` : `${list.mediaIds.length} 项`);
      button.append(chevron, title, count);
      button.title = displayName(list);
      button.addEventListener('click', () => {
        activeList = list.id;
        if (expandedListIds.has(list.id)) expandedListIds.delete(list.id);
        else expandedListIds.add(list.id);
        renderPlaylists(); renderTree();
      });
      bindContextMenu(button, () => playlistActions(list.id));
      entry.append(button);
      if (expandedListIds.has(list.id)) {
        const tree = document.createElement('div');
        if (activeList === list.id) tree.id = 'folder-tree';
        tree.className = 'folder-tree';
        tree.dataset.listId = list.id;
        tree.setAttribute('role', 'tree');
        tree.setAttribute('aria-label', i18n.en ? displayName(list) : `${list.name}的内容`);
        entry.append(tree);
      }
      target.append(entry);
    }
    scroller.scrollTop = scrollTop;
  }
  async function savePlaylists() {
    playlists = await api.savePlaylists(playlists);
    renderPlaylists(); renderTree(); renderList(); updateFavoriteButton(); updateViewQueue();
  }
  function updateFavoriteButton() {
    const favorite = !!selected && listFor('favorites')?.mediaIds.includes(selected.id);
    $('favorite-button').textContent = favorite ? '♥' : '♡';
    $('favorite-button').classList.toggle('is-favorite', favorite);
  }
  function visibleRecords() {
    const term = $('search').value.trim().toLocaleLowerCase();
    const favorites = listFor('favorites')?.mediaIds || [];
    return sorted(records.filter((item) => (filter === 'all' || item.kind === filter || (filter === 'favorites' && favorites.includes(item.id)))
      && item.name.toLocaleLowerCase().includes(term)));
  }
  function setMediaExpanded(expanded) {
    mediaExpanded = expanded;
    $('media-section').classList.toggle('collapsed', !expanded);
    $('toggle-media-list').setAttribute('aria-expanded', String(expanded));
  }
  function listItems(list) {
    return (list?.mediaIds || []).map((id) => {
      const item = records.find((entry) => entry.id === id);
      return item && { ...item, name: list.names?.[id] || item.name, folderPath: list.paths?.[id] ?? item.folderPath };
    }).filter(Boolean);
  }
  let menuOwner, menuBack;
  function hideMenu(restoreFocus = false) {
    const menu = $('item-menu');
    if (menu.classList.contains('hidden')) return;
    menu.classList.add('hidden');
    if (restoreFocus && menuOwner?.isConnected) menuOwner.focus({ preventScroll: true });
    menuOwner = menuBack = null;
  }
  function showMenu(event, actions, back = null) {
    if (!actions?.length) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    const menu = $('item-menu');
    if (menu.classList.contains('hidden')) menuOwner = document.activeElement;
    menuBack = back;
    menu.replaceChildren();
    const options = back ? [{ label: '‹  ' + t('返回上一级'), back }, ...actions] : actions;
    for (const action of options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.textContent = action.label;
      button.disabled = Boolean(action.disabled);
      if (action.group) button.classList.add('menu-divider');
      if (action.children) button.setAttribute('aria-haspopup', 'menu');
      if (action.hint || action.children) {
        const hint = document.createElement('span');
        hint.textContent = action.children ? '›' : action.hint;
        button.append(hint);
      }
      button.addEventListener('click', async (click) => {
        click.stopPropagation();
        if (action.back) return action.back();
        if (action.children) {
          const anchor = { clientX: menu.offsetLeft, clientY: menu.offsetTop };
          showMenu(anchor, action.children, () => {
            showMenu(anchor, actions, back);
            if (!click.detail) menu.children[options.indexOf(action)]?.focus();
          });
          if (!click.detail) menu.querySelector('button:nth-child(2):not(:disabled)')?.focus();
          return;
        }
        hideMenu(true);
        try { await action.run(); } catch (error) { notify(error.message || String(error)); }
      });
      menu.append(button);
    }
    menu.classList.remove('hidden');
    menu.scrollTop = 0;
    menu.style.left = menu.style.top = '4px';
    menu.style.left = Math.max(4, Math.min(event.clientX, innerWidth - menu.offsetWidth - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(event.clientY, innerHeight - menu.offsetHeight - 4)) + 'px';
  }
  function bindContextMenu(element, actions) {
    let timer;
    element.addEventListener('click', (event) => {
      if (Date.now() < suppressClickUntil) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    element.addEventListener('contextmenu', (event) => {
      clearTimeout(timer);
      showMenu(event, actions(event));
    });
    element.addEventListener('touchstart', (event) => {
      clearTimeout(timer);
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      const point = { clientX: touch.clientX, clientY: touch.clientY, target: event.target };
      timer = setTimeout(() => {
        if (!element.isConnected) return;
        const options = actions(point);
        if (!options?.length) return;
        suppressClickUntil = Date.now() + 700;
        showMenu(point, options);
      }, 650);
    }, { passive: true });
    for (const name of ['touchend', 'touchcancel', 'touchmove']) element.addEventListener(name, () => clearTimeout(timer), { passive: true });
  }
  function renderList() {
    const list = $('media-list');
    list.replaceChildren();
    const visible = visibleRecords();
    $('item-count').textContent = (i18n.en ? `${visible.length} ${visible.length === 1 ? 'item' : 'items'}` : `${visible.length} 项`);
    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'list-empty';
      empty.textContent = records.length ? t('没有找到匹配的媒体') : t('暂无媒体文件');
      list.append(empty);
      return;
    }
    for (const item of visible) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `media-item${selected?.id === item.id ? ' active' : ''}`;
      button.dataset.mediaId = item.id;
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(selected?.id === item.id));
      const icon = document.createElement('span');
      icon.className = 'media-icon';
      icon.textContent = item.kind === 'video' ? '▣' : item.kind === 'image' ? '▧' : '♫';
      const copy = document.createElement('span');
      copy.className = 'media-copy';
      const title = document.createElement('strong');
      title.textContent = item.name;
      const detail = document.createElement('small');
      detail.textContent = `${item.kind === 'video' ? t('视频') : item.kind === 'image' ? t('图片') : t('音频')} · ${sizeLabel(item.size)}`;
      copy.append(title, detail);
      button.append(icon, copy);
      button.addEventListener('click', event => {
        if (openModifiedMedia(event, item, 'all')) return;
        windowGroup = null;
        queueListId = 'all';
        const now = performance.now();
        const key = `all:${item.id}`;
        const doubleClick = lastPlaylistClick?.id === key && now - lastPlaylistClick.at < 500;
        lastPlaylistClick = doubleClick ? null : { id: key, at: now };
        select(item.id, { autoplay: doubleClick && item.kind !== 'image', focus: doubleClick, rewind: !doubleClick });
      });
      bindContextMenu(button, () => libraryActions(item));
      list.append(button);
    }
  }
  function updateSelectionHighlights() {
    for (const button of document.querySelectorAll('.media-item, .tree-item')) {
      const active = button.dataset.mediaId === selected?.id;
      button.classList.toggle('active', active);
      if (button.classList.contains('media-item')) button.setAttribute('aria-selected', String(active));
    }
  }
  function renderTree() {
    for (const target of document.querySelectorAll('.folder-tree')) renderListTree(target);
  }
  function renderListTree(target) {
    target.replaceChildren();
    const list = listFor(target.dataset.listId);
    if (!list) return;
    const items = listItems(list);
    if (!items.length && !(list?.folders || []).length) {
      const empty = document.createElement('div');
      empty.className = 'list-empty';
      empty.textContent = t('暂无条目');
      target.append(empty);
      return;
    }
    const root = { folders: new Map(), items: [] };
    function ensureFolder(path) {
      let folder = root;
      for (const part of String(path || '').split('/').filter(Boolean)) {
        if (!folder.folders.has(part)) folder.folders.set(part, { folders: new Map(), items: [] });
        folder = folder.folders.get(part);
      }
      return folder;
    }
    for (const path of list?.folders || []) ensureFolder(path);
    for (const item of items) ensureFolder(item.folderPath).items.push(item);
    function append(parent, node, prefix = '') {
      for (const item of sorted(node.items)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `tree-item${selected?.id === item.id ? ' active' : ''}`;
        button.dataset.mediaId = item.id;
        button.title = item.name;
        const icon = document.createElement('span');
        icon.className = 'tree-icon';
        icon.textContent = item.kind === 'video' ? '▣' : item.kind === 'image' ? '▧' : '♫';
        const name = document.createElement('span');
        name.textContent = item.name;
        button.append(icon, name);
        button.addEventListener('click', event => {
          if (openModifiedMedia(event, item, list.id)) return;
          windowGroup = null;
          queueListId = list.id;
          const now = performance.now();
          const key = `${list.id}:${item.id}`;
          const doubleClick = lastPlaylistClick?.id === key && now - lastPlaylistClick.at < 500;
          lastPlaylistClick = doubleClick ? null : { id: key, at: now };
          select(item.id, { autoplay: doubleClick && item.kind !== 'image', focus: doubleClick, rewind: !doubleClick });
        });
        bindContextMenu(button, () => fileActions(list.id, item.id));
        parent.append(button);
      }
      for (const [name, child] of [...node.folders].sort(([a], [b]) => nameSort.compare(a, b))) {
        const details = document.createElement('details');
        details.className = 'tree-folder';
        const key = prefix ? `${prefix}/${name}` : name;
        const closedKey = `${list.id}:${key}`;
        details.open = !closedFolders.has(closedKey);
        details.addEventListener('toggle', () => { if (details.open) closedFolders.delete(closedKey); else closedFolders.add(closedKey); });
        const summary = document.createElement('summary');
        const chevron = document.createElement('span');
        chevron.className = 'tree-chevron';
        chevron.setAttribute('aria-hidden', 'true');
        const title = document.createElement('span');
        title.className = 'tree-label';
        title.textContent = name;
        summary.append(chevron, title);
        bindContextMenu(summary, () => folderActions(list.id, key));
        details.append(summary);
        append(details, child, key);
        parent.append(details);
      }
    }
    append(target, root);
  }
  async function refresh() {
    records = await api.list();
    playlists = await api.getPlaylists();
    let changed = false;
    if (!listFor('favorites')) {
      playlists.unshift({ id: 'favorites', name: '我的收藏', mediaIds: [], paths: {}, names: {}, folders: [], treeVersion: 2 });
      changed = true;
    }
    if (!listFor('default')) {
      const assigned = new Set(playlists.filter((list) => list.id !== 'favorites').flatMap((list) => list.mediaIds));
      const unassigned = initialRefresh ? records.filter((item) => !assigned.has(item.id)) : [];
      playlists.splice(1, 0, { id: 'default', name: '默认播放列表', mediaIds: unassigned.map((item) => item.id),
        paths: Object.fromEntries(unassigned.map((item) => [item.id, ''])), names: {}, folders: [], treeVersion: 2 });
      changed = true;
    }
    if (listFor('default').name !== '默认播放列表') { listFor('default').name = '默认播放列表'; changed = true; }
    for (const list of playlists) if (list.id.startsWith('folder-') && list.treeVersion !== 2) {
      const relative = (path) => String(path || '').split('/').filter(Boolean).slice(1).join('/');
      list.paths = Object.fromEntries(list.mediaIds.map((id) => [id, relative(list.paths?.[id] ?? records.find((item) => item.id === id)?.folderPath)]));
      list.folders = (list.folders || []).map(relative).filter(Boolean);
      list.treeVersion = 2;
      changed = true;
    }
    if (changed) await savePlaylists();
    if (initialRefresh) {
      activeList = 'default';
      expandedListIds.add(activeList);
      initialRefresh = false;
    }
    if (!listFor(activeList)) activeList = 'default';
    for (const id of expandedListIds) if (!listFor(id)) expandedListIds.delete(id);
    if (selected) {
      const item = records.find((entry) => entry.id === selected.id);
      if (item) selected = item;
      else closeCurrent();
    }
    updateViewQueue();
    renderPlaylists(); renderList(); renderTree(); updateFavoriteButton();
  }
  // Single/double clicks and next/previous stay in the active player. Only file
  // opens and explicit new-window actions can start additional players.
  async function openImported(added, external) {
    const first = added[0];
    const photos = added.filter(item => item.kind === 'image');
    const splitVideos = videoWindowsEnabled();
    const videos = splitVideos ? added.filter(item => item.kind === 'video') : [];
    const separate = kind => kind === 'image' ? Boolean(api.openPhotos) : kind === 'video' && splitVideos;
    const keep = separate(first.kind) && separate(selected?.kind);
    if (!keep) {
      const editor = document.querySelector('dialog.picture-editor[open]');
      if (editor) await new Promise(resolve => editor.addEventListener('close', resolve, { once: true }));
      if (!api.openPhotos && first.kind === 'image') {
        // Mobile shells share a single WebView. Keep the open photos in order.
        const prior = selected?.kind === 'image' ? windowGroup || [selected.id] : [];
        windowGroup = [...new Set([...prior, ...photos.map(item => item.id)])];
        if (windowGroup.length < 2) windowGroup = null;
      } else windowGroup = null;
      if (external) {
        if (settings.open) settings.close();
        // Reveal the receiver only for a reused window. A new player should
        // leave a minimized or fullscreen video in its previous state.
        await api.windowAction?.('activate');
      }
      queueListId = 'default';
      const focus = external || added.length === 1 || first.kind === 'video';
      await select(first.id, { autoplay: focus && first.kind !== 'image', focus });
    }
    const extraIds = items => items.filter(item => keep || first.id !== item.id).map(item => item.id);
    const imageIds = extraIds(photos);
    const videoIds = extraIds(videos);
    if (imageIds.length && api.openPhotos) await api.openPhotos(imageIds, 'default');
    if (videoIds.length) await api.openVideos(videoIds, 'default');
  }
  async function importFiles() {
    try {
      const added = await api.importFiles();
      await refresh();
      if (added?.length) {
        activeList = 'default';
        expandedListIds.add('default');
        setMediaExpanded(false);
        await addToDefault(added);
        renderPlaylists(); renderTree();
        await openImported(added, false);
        notify((i18n.en ? `Files imported: ${added.length}` : `已导入 ${added.length} 个文件`));
      }
    } catch (error) { notify(error.message || String(error)); }
  }
  async function addToDefault(items) {
    // Desktop imports already updated the shared list in the main process.
    // Mobile shells and newly initialized lists still need the missing entries.
    const list = listFor('default');
    if (!list) return;
    const ids = new Set(list.mediaIds);
    for (const item of items) {
      if (ids.has(item.id)) continue;
      ids.add(item.id);
      list.paths[item.id] = '';
    }
    if (ids.size !== list.mediaIds.length) {
      list.mediaIds = [...ids];
      await savePlaylists();
    }
  }
  async function addImportedList(items, folders, type, firstId) {
    const sequence = playlists.filter((list) => /^(folder|file)-/.test(list.id)).length + 1;
    let name = sequence === 1 ? t('当前播放列表') : `${t('当前播放列表')} ${sequence}`;
    for (let n = sequence + 1; playlists.some((list) => list.name === name); n++) name = `${t('当前播放列表')} ${n}`;
    const id = `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    playlists.push({ id, name, mediaIds: [...new Set(items.map((item) => item.id))],
      paths: Object.fromEntries(items.map((item) => [item.id, item.folderPath || ''])), names: {},
      folders: [...new Set(folders)], treeVersion: 2 });
    activeList = id;
    expandedListIds.add(id);
    queueListId = id;
    setMediaExpanded(false);
    await savePlaylists();
    if (items.length) await select(firstId || items[0].id);
  }
  async function importFolder() {
    try {
      const result = await api.importFolder();
      const added = Array.isArray(result) ? result : result?.items || [];
      const folders = Array.isArray(result?.folders) ? result.folders : [];
      await refresh();
      if (result?.selected || added.length || folders.length) {
        await addImportedList(added, folders, 'folder');
        notify((i18n.en ? `Files loaded: ${added.length}` : `已加载 ${added.length} 个媒体文件`));
      }
      else notify(t('文件夹中没有找到支持的媒体文件'));
    } catch (error) { notify(error.message || String(error)); }
  }
  async function createList() {
    const name = await ask(t('新建播放列表'), t('给这个播放列表起一个名称。'), '');
    if (name === null) return;
    const clean = name.trim().slice(0, 60);
    if (!clean) { notify(t('请输入播放列表名称')); return; }
    if (playlists.some((list) => list.name === clean)) { notify(t('播放列表名称已存在')); return; }
    const id = `list-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    playlists.push({ id, name: clean, mediaIds: [], paths: {}, names: {}, folders: [], treeVersion: 2 });
    try { activeList = id; expandedListIds.add(id); setMediaExpanded(false); await savePlaylists(); }
    catch (error) { notify(error.message || String(error)); }
  }
  async function toggleFavorite({ addOnly = false } = {}) {
    if (!selected) return;
    const ids = listFor('favorites').mediaIds;
    const index = ids.indexOf(selected.id);
    if (index >= 0 && addOnly) { notify(t('已在收藏中')); return; }
    if (index < 0) ids.push(selected.id); else ids.splice(index, 1);
    const favorite = listFor('favorites');
    if (!favorite.paths) favorite.paths = {};
    if (index < 0) favorite.paths[selected.id] = selected.folderPath || '';
    else delete favorite.paths[selected.id];
    try { await savePlaylists(); notify(index < 0 ? t('已加入收藏') : t('已移出收藏')); }
    catch (error) { notify(error.message || String(error)); }
  }
  async function addToList() {
    if (!selected) return;
    const custom = playlists.filter((list) => list.id !== 'favorites');
    const name = await ask(t('移至播放列表'), `${i18n.en ? 'Enter a playlist name:' : '输入播放列表名称：'}\n${custom.map(displayName).join(i18n.en ? ', ' : '、')}`, displayName(listFor(queueListId) || custom[0]));
    if (name === null) return;
    const target = custom.find((list) => displayName(list) === name.trim());
    if (!target) { notify(t('找不到该播放列表')); return; }
    if (!target.mediaIds.includes(selected.id)) target.mediaIds.push(selected.id);
    if (!target.paths) target.paths = {};
    target.paths[selected.id] = selected.folderPath || '';
    for (const source of playlists.filter((list) => list.id === queueListId || list.id === 'default')) {
      if (source.id === target.id || source.id === 'favorites') continue;
      source.mediaIds = source.mediaIds.filter((id) => id !== selected.id);
      delete source.paths[selected.id];
      delete source.names[selected.id];
    }
    queueListId = target.id;
    activeList = target.id;
    expandedListIds.add(target.id);
    try { await savePlaylists(); notify((i18n.en ? `Moved to “${displayName(target)}”` : `已移至「${target.name}」`)); }
    catch (error) { notify(error.message || String(error)); }
  }
  function pathWithin(path, folder) { return path === folder || path.startsWith(`${folder}/`); }
  function childPath(path, folder) { return path === folder ? '' : path.slice(folder.length + 1); }
  async function deleteList(id) {
    const current = listFor(id);
    if (!current || id === 'default') return;
    if (id === 'favorites') {
      if (!await ask(t('清空收藏'), t('清空收藏中的所有条目？媒体文件仍保留在媒体列表。'))) return;
      current.mediaIds = []; current.paths = {}; current.names = {}; current.folders = [];
    } else {
      if (!await ask(t('移除播放列表'), (i18n.en ? `Remove “${current.name}”? Your files will stay in the library.` : `移除「${current.name}」？媒体文件仍保留在媒体列表。`))) return;
      playlists = playlists.filter((list) => list.id !== id);
      if (activeList === id) activeList = 'default';
      expandedListIds.delete(id);
    }
    if (queueListId === id) queueListId = 'all';
    await savePlaylists();
  }
  async function renameList(id) {
    const current = listFor(id);
    if (!current || id === 'default') return;
    const name = await ask(t('重命名播放列表'), t('输入新的播放列表名称。'), current.name);
    if (name === null) return;
    const clean = name.trim().slice(0, 60);
    if (!clean) { notify(t('请输入播放列表名称')); return; }
    if (playlists.some((list) => list.id !== current.id && list.name === clean)) { notify(t('播放列表名称已存在')); return; }
    current.name = clean;
    try { await savePlaylists(); } catch (error) { notify(error.message || String(error)); }
  }
  async function removeFromList(listId, mediaId) {
    const list = listFor(listId);
    if (!list) return;
    list.mediaIds = list.mediaIds.filter((id) => id !== mediaId);
    if (list.paths) delete list.paths[mediaId];
    if (list.names) delete list.names[mediaId];
    if (selected?.id === mediaId && queueListId === listId) queueListId = 'all';
    await savePlaylists();
  }
  async function renameFile(listId, mediaId) {
    const list = listFor(listId);
    const item = records.find((record) => record.id === mediaId);
    if (!list || !item) return;
    const name = await ask(t('重命名文件'), t('仅修改此播放列表中的显示名称，原文件不会改名。'), list.names?.[mediaId] || item.name);
    if (name === null) return;
    const clean = name.trim().slice(0, 240);
    if (!clean) { notify(t('请输入文件名称')); return; }
    if (!list.names) list.names = {};
    if (clean === item.name) delete list.names[mediaId]; else list.names[mediaId] = clean;
    await savePlaylists();
  }
  async function removeFolder(listId, folder) {
    const list = listFor(listId);
    if (!list) return;
    if (!await ask(t('移除目录'), (i18n.en ? `Remove “${folder.split('/').pop()}” and its subfolders from “${displayName(list)}”? Your files will stay in the library.` : `从「${list.name}」移除「${folder.split('/').pop()}」及其子目录？媒体文件仍保留在媒体列表。`))) return;
    const removed = list.mediaIds.filter((id) => pathWithin(String(list.paths?.[id] || ''), folder));
    list.mediaIds = list.mediaIds.filter((id) => !removed.includes(id));
    for (const id of removed) { if (list.paths) delete list.paths[id]; if (list.names) delete list.names[id]; }
    list.folders = (list.folders || []).filter((path) => !pathWithin(path, folder));
    if (selected && removed.includes(selected.id) && queueListId === listId) queueListId = 'all';
    await savePlaylists();
  }
  async function renameFolder(listId, folder) {
    const list = listFor(listId);
    if (!list) return;
    const oldName = folder.split('/').pop();
    const answer = await ask(t('重命名目录'), t('仅修改此播放列表中的目录名称，原文件夹不会改名。'), oldName);
    if (answer === null) return;
    const name = answer.trim().slice(0, 120);
    if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) { notify(t('目录名称不能包含斜杠')); return; }
    const parent = folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : '';
    const replacement = parent ? `${parent}/${name}` : name;
    const existingPaths = [...(list.folders || []), ...Object.values(list.paths || {})];
    if (replacement !== folder && existingPaths.some((path) => pathWithin(String(path), replacement))) {
      notify(t('同级目录名称已存在')); return;
    }
    const replace = (path) => pathWithin(path, folder) ? replacement + path.slice(folder.length) : path;
    list.paths = Object.fromEntries(list.mediaIds.map((id) => [id, replace(String(list.paths?.[id] || ''))]));
    list.folders = [...new Set((list.folders || []).map(replace))];
    await savePlaylists();
  }
  async function exportList(listId, mediaIds = null, nameOverride = null, rootPath = null, flat = false) {
    const current = listFor(listId);
    if (!current) return;
    const ids = mediaIds || current.mediaIds;
    const items = ids.map((id) => records.find((item) => item.id === id)).filter(Boolean)
      .map((item) => {
        const path = String(current.paths?.[item.id] ?? item.folderPath ?? '');
        return { id: item.id, name: current.names?.[item.id] || item.name, sourceName: item.name,
          kind: item.kind, size: item.size, folderPath: flat ? '' : rootPath ? childPath(path, rootPath) : path };
      });
    const folders = flat ? [] : rootPath
      ? (current.folders || []).filter((path) => path !== rootPath && pathWithin(path, rootPath)).map((path) => childPath(path, rootPath))
      : current.folders || [];
    const name = nameOverride || displayName(current);
    try {
      const saved = await api.exportPlaylistFile({ format: 'MediaBudsPlaylist', version: 1, name, items, folders });
      if (saved) notify((i18n.en ? `Saved playlist “${name}”` : `已保存「${name}」播放列表文件`));
    } catch (error) { notify(error.message || String(error)); }
  }
  function playlistActions(id) {
    const list = listFor(id);
    if (!list) return [];
    if (id === 'default') return [{ label: t('保存为播放列表文件'), run: () => exportList(id) }];
    return [
      { label: t('重命名播放列表'), run: () => renameList(id) },
      { label: t('保存为播放列表文件'), run: () => exportList(id) },
      { label: t('移除播放列表'), run: () => deleteList(id) }
    ];
  }
  function locationActions(id) {
    return typeof api.showInFolder === 'function'
      ? [{ label: t('打开文件所在位置'), run: () => api.showInFolder(id) }]
      : [];
  }
  function videoWindowsEnabled() {
    return typeof api.openVideos === 'function' && videoPreferences.get().multiWindow;
  }
  function windowOpener(item) {
    if (item.kind === 'image') return api.openPhotos;
    if (item.kind === 'video' && videoWindowsEnabled()) return api.openVideos;
  }
  function openModifiedMedia(event, item, listId) {
    if (!(event.ctrlKey || event.metaKey)) return false;
    const open = windowOpener(item);
    if (!open) return false;
    lastPlaylistClick = null;
    open([item.id], listId).catch(error => notify(error.message));
    return true;
  }
  function windowActions(item, listId) {
    const open = windowOpener(item);
    return open ? [
      { label: t('在新窗口打开'), hint: t('Ctrl + 单击'), run: () => open([item.id], listId) }
    ] : [];
  }
  function fileActions(listId, mediaId) {
    const list = listFor(listId);
    const item = records.find((record) => record.id === mediaId);
    if (!list || !item) return [];
    return [
      ...windowActions(item, listId),
      ...locationActions(mediaId),
      ...views.audio.queueActions(item),
      { label: t('重命名文件'), run: () => renameFile(listId, mediaId) },
      { label: t('保存为播放列表文件'), run: () => exportList(listId, [mediaId], list.names?.[mediaId] || item.name, null, true) },
      { label: t('从当前播放列表移除'), run: () => removeFromList(listId, mediaId) }
    ];
  }
  function folderActions(listId, folder) {
    const list = listFor(listId);
    if (!list) return [];
    return [
      { label: t('重命名目录'), run: () => renameFolder(listId, folder) },
      { label: t('保存为播放列表文件'), run: () => exportList(listId,
        list.mediaIds.filter((id) => pathWithin(String(list.paths?.[id] || ''), folder)), folder.split('/').pop(), folder) },
      { label: t('从当前播放列表移除目录'), run: () => removeFolder(listId, folder) }
    ];
  }
  function libraryActions(item) {
    return [
      ...windowActions(item, 'all'),
      ...locationActions(item.id),
      ...views.audio.queueActions(item),
      { label: t('加入当前播放列表'), run: async () => {
        const list = listFor(activeList);
        if (!list) return;
        if (!list.mediaIds.includes(item.id)) list.mediaIds.push(item.id);
        if (!list.paths) list.paths = {};
        list.paths[item.id] = '';
        await savePlaylists();
      } },
      { label: t('从媒体列表移除'), run: () => removeItem(item) }
    ];
  }
  async function clearAllLists() {
    if (!await ask(t('清空全部播放列表'), t('移除所有播放列表并清空收藏？媒体列表和原始文件仍会保留。'))) return;
    const favorite = listFor('favorites') || { id: 'favorites', name: '我的收藏' };
    playlists = [{ ...favorite, mediaIds: [], paths: {}, names: {}, folders: [], treeVersion: 2 },
      { id: 'default', name: '默认播放列表', mediaIds: [], paths: {}, names: {}, folders: [], treeVersion: 2 }];
    activeList = 'default';
    expandedListIds.clear();
    expandedListIds.add('default');
    queueListId = 'all';
    await savePlaylists();
  }
  async function importList() {
    try {
      const data = await api.importPlaylistFile();
      if (!data) return;
      if (data.format !== 'MediaBudsPlaylist' || data.version !== 1 || !Array.isArray(data.items) || data.items.length > 10000) throw new Error(t('播放列表文件格式无效'));
      const ids = [];
      const paths = {};
      const names = {};
      let missing = 0;
      for (const entry of data.items) {
        if (!entry || typeof entry.name !== 'string') { missing++; continue; }
        const sourceName = typeof entry.sourceName === 'string' ? entry.sourceName : entry.name;
        let item = records.find((media) => media.id === entry.id);
        if (!item) {
          const matches = records.filter((media) => media.name === sourceName && Number(media.size) === Number(entry.size)
            && String(media.folderPath || '') === String(entry.folderPath || ''));
          if (matches.length === 1) item = matches[0];
          else if (!matches.length) {
            const withoutPath = records.filter((media) => media.name === sourceName && Number(media.size) === Number(entry.size));
            if (withoutPath.length === 1) item = withoutPath[0];
          }
        }
        if (item && !ids.includes(item.id)) {
          ids.push(item.id);
          paths[item.id] = String(entry.folderPath || '');
          if (entry.name !== item.name) names[item.id] = entry.name.slice(0, 240);
        }
        else if (!item) missing++;
      }
      const base = String(data.name || t('导入的播放列表')).trim().slice(0, 60) || t('导入的播放列表');
      let name = base;
      for (let n = 2; playlists.some((list) => list.name === name); n++) name = `${base} (${n})`;
      const id = `list-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      playlists.push({ id, name, mediaIds: ids, paths, names,
        folders: Array.isArray(data.folders) ? data.folders.filter((folder) => typeof folder === 'string').slice(0, 10000) : [],
        treeVersion: 2 });
      activeList = id;
      expandedListIds.add(id);
      setMediaExpanded(false);
      await savePlaylists();
      notify(missing ? (i18n.en ? `Imported: ${ids.length}. Missing from library: ${missing}.` : `已导入 ${ids.length} 项，${missing} 项未在媒体库找到`) : (i18n.en ? `Imported “${name}”` : `已导入「${name}」`));
    } catch (error) { notify(error.message || String(error)); }
  }
  async function removeItem(item) {
    if (!await ask(t('移出媒体库'), (i18n.en ? `Remove “${item.name}” from your library? The original file will stay on disk.` : `从媒体库移除「${item.name}」？原始文件不会被删除。`))) return;
    try {
      await api.remove(item.id);
      await refresh();
    } catch (error) { notify(error.message || String(error)); }
  }

  function adjacent(step, autoplay, stopAtEnd = false) {
    const queue = queueItems();
    const index = queue.findIndex((item) => item.id === selected?.id);
    if (index < 0 || queue.length < 2 || (stopAtEnd && index === queue.length - 1)) return;
    select(queue[(index + step + queue.length) % queue.length].id, { autoplay });
  }
  function updateLayout() {
    const ratio = innerWidth / Math.max(innerHeight, 1);
    const next = ratio > 1.5 ? 'desktop' : ratio < 2 / 3 ? 'mobile' : layout || (innerWidth >= innerHeight ? 'desktop' : 'mobile');
    if (next !== layout) {
      layout = next;
      document.body.classList.toggle('layout-mobile', next === 'mobile');
      document.body.classList.toggle('layout-desktop', next === 'desktop');
      document.body.classList.remove('library-open');
      if (next === 'mobile' && !activeView) document.body.classList.add('library-open');
    }
  }
  $('import-button').addEventListener('click', importFiles);
  const settings = $('settings-dialog');
  const languageMenu = $('language-menu');
  const languageToggle = $('language-toggle');
  function showLanguages(open) {
    languageMenu.hidden = !open;
    languageToggle.setAttribute('aria-expanded', String(open));
  }
  function updatePreferences() {
    for (const button of document.querySelectorAll('[data-language]')) {
      button.setAttribute('aria-pressed', String(button.dataset.language === document.documentElement.lang));
    }
  }
  updatePreferences();
  window.setupPreferences(api, themes, () => {
    closeThemeMenu();
    showLanguages(false);
    views.online.size();
  });
  languageToggle.addEventListener('click', () => {
    closeThemeMenu();
    showLanguages(languageMenu.hidden);
  });
  document.addEventListener('click', event => {
    if (!languageToggle.contains(event.target) && !languageMenu.contains(event.target)) showLanguages(false);
  });
  for (const button of document.querySelectorAll('[data-language]')) {
    button.addEventListener('click', () => {
      i18n.select(button.dataset.language);
      showLanguages(false);
      if (!settings.open) languageToggle.focus();
      updatePreferences();
      $('video-mode').textContent = focused ? t('主窗口') : t('极简模式');
      $('open-online').textContent = activeView === views.online ? t('更换链接') : t('在线流媒体');
      renderPlaylists();
      renderList();
      renderTree();
      updateViewQueue();
    });
  }
  $('theme-toggle').addEventListener('click', () => {
    showLanguages(false);
    const opening = $('theme-menu').hidden;
    $('theme-menu').hidden = !opening;
    $('theme-toggle').setAttribute('aria-expanded', String(opening));
  });
  document.querySelectorAll('[data-theme-mode]').forEach((button) => button.addEventListener('click', () => {
    themeMode = button.dataset.themeMode;
    try { localStorage.setItem(themeKey, themeMode); } catch (_) { /* Keep the choice for this session. */ }
    applyTheme();
    closeThemeMenu();
    if (!settings.open) $('theme-toggle').focus();
  }));
  document.addEventListener('click', (event) => {
    if (!$('theme-menu').hidden && !$('theme-menu').contains(event.target) && !$('theme-toggle').contains(event.target)) closeThemeMenu();
  });
  $('app-dialog').addEventListener('submit', (event) => {
    event.preventDefault();
    finishDialog($('dialog-input').classList.contains('hidden') ? true : $('dialog-input').value);
  });
  $('dialog-cancel').addEventListener('click', () => finishDialog(null));
  $('dialog-backdrop').addEventListener('click', (event) => { if (event.target === $('dialog-backdrop')) finishDialog(null); });
  $('import-folder').addEventListener('click', importFolder);
  $('create-list').addEventListener('click', createList);
  $('import-list').addEventListener('click', importList);
  $('toggle-media-list').addEventListener('click', () => setMediaExpanded(!mediaExpanded));
  $('clear-playlists').addEventListener('click', () => clearAllLists().catch((error) => notify(error.message || String(error))));
  $('favorite-button').addEventListener('click', toggleFavorite);
  $('add-to-list').addEventListener('click', addToList);
  $('welcome-import').addEventListener('click', importFiles);
  $('open-online').addEventListener('click', () => {
    if (activeView === views.online) openOnline(window.bilibili);
    else chooseOnlineService();
  });
  $('library-online').addEventListener('click', chooseOnlineService);
  $('online-services').addEventListener('close', () => {
    const service = { bilibili: window.bilibili }[$('online-services').returnValue];
    if (service) openOnline(service);
    else views.online.size();
  });
  $('video-mode').addEventListener('click', () => toggleVideoMode().catch(error => notify(error.message)));
  $('search').addEventListener('input', () => {
    if ($('search').value.trim()) setMediaExpanded(true);
    renderList(); updateViewQueue();
  });
  document.querySelectorAll('.filter').forEach((button) => button.addEventListener('click', () => {
    filter = button.dataset.filter;
    setMediaExpanded(true);
    document.querySelectorAll('.filter').forEach((other) => other.classList.toggle('active', other === button));
    renderList(); updateViewQueue();
  }));

  $('close-current').addEventListener('click', closeCurrent);
  $('back-to-library').addEventListener('click', closeCurrent);
  if (typeof api.windowAction === 'function') {
    const windowControls = $('window-controls');
    windowControls.classList.remove('hidden');
    document.body.classList.add('custom-window');
    windowControls.addEventListener('click', (event) => {
      const action = event.target.closest('[data-window-action]')?.dataset.windowAction;
      if (action) api.windowAction(action).catch((error) => notify(error.message));
    });
  }
  document.addEventListener('click', event => {
    if (!$('item-menu').contains(event.target) && !event.target.closest?.('#photo-tools, #listen-more, #listen-sleep')) hideMenu();
  });
  document.addEventListener('scroll', event => {
    if (event.target !== $('item-menu') && !event.target.closest?.('#music-lyrics, #listening-lyrics')) hideMenu();
  }, true);
  window.addEventListener('blur', () => hideMenu());
  $('toggle-library').addEventListener('click', () => {
    if (layout === 'desktop') document.body.classList.toggle('library-collapsed');
    else document.body.classList.add('library-open');
  });
  $('close-library').addEventListener('click', () => {
    document.body.classList.remove('library-open');
    if (layout === 'desktop') document.body.classList.add('library-collapsed');
  });
  $('scrim').addEventListener('click', () => document.body.classList.remove('library-open'));

  document.addEventListener('keydown', (event) => {
    if (document.querySelector('dialog.media-tool[open]')) return;
    const menu = $('item-menu');
    if (!menu.classList.contains('hidden')) {
      if (['ArrowLeft', 'ArrowRight'].includes(event.code)) {
        if (event.code === 'ArrowLeft') menuBack?.();
        else menu.querySelector('button[aria-haspopup]:focus')?.click();
        event.preventDefault();
        return;
      }
      if (event.code === 'Escape' || event.code === 'Tab') {
        hideMenu(true);
        event.preventDefault();
        return;
      }
      if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.code)) {
        const buttons = [...menu.querySelectorAll('button:not(:disabled)')];
        const index = buttons.indexOf(document.activeElement);
        const at = event.code === 'Home' ? 0 : event.code === 'End' ? buttons.length - 1
          : event.code === 'ArrowDown' ? (index + 1) % buttons.length
          : index <= 0 ? buttons.length - 1 : index - 1;
        buttons[at]?.focus();
        event.preventDefault();
        return;
      }
      if (event.code === 'Enter' || event.code === 'Space') return;
      hideMenu(true);
    }
    if (settings.open || $('online-services').open || $('speed-export').open) return;
    if ($('video-help').open && event.code !== 'KeyH') return;
    if (event.code === 'Escape') {
      if (!languageMenu.hidden) { showLanguages(false); languageToggle.focus(); }
      else if (!$('theme-menu').hidden) { closeThemeMenu(); $('theme-toggle').focus(); }
      else if (dialogResolve) finishDialog(null);
      else if (document.fullscreenElement) {
        event.preventDefault();
        document.exitFullscreen().catch(() => {});
      } else if (focused && activeView !== views.video) closeCurrent();
      else document.body.classList.remove('library-open');
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (dialogResolve || target?.closest('input:not([type="range"]), textarea, [contenteditable="true"]')) return;
    if (activeView === views.image && activeView.command(event)) {
      event.preventDefault();
      return;
    }
    const control = target?.closest('button, input[type="range"], select');
    // A play/pause click leaves the button focused. Keep horizontal seeking
    // available there, while sliders and selects retain their own arrow keys.
    const seekFromButton = control?.matches('#video-view button') && !event.shiftKey &&
      (event.code === 'ArrowLeft' || event.code === 'ArrowRight');
    if (activeView === views.video && (event.altKey || seekFromButton || (event.code === 'Space' && !event.shiftKey)) &&
        activeView.keydown(event)) {
      event.preventDefault();
      return;
    }
    if (control && (activeView !== views.video || (control.matches(':focus-visible') &&
        ['Space', 'Enter', 'NumpadEnter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.code)))) return;
    if (activeView?.keydown?.(event)) event.preventDefault();
  });
  addEventListener('resize', updateLayout);
  updateLayout();
  const ready = refresh().then(async () => {
    const initial = await api.initialMedia?.();
    if (!initial) return;
    queueListId = listFor(initial.listId)?.mediaIds.includes(initial.id) ? initial.listId : 'all';
    windowGroup = initial.group;
    await select(initial.id, { focus: true, autoplay: initial.kind === 'video' });
    if (windowGroup && selected?.kind === 'image') views.image.gallery();
    if (windowGroup && selected?.kind === 'video')
      notify(i18n.en ? windowGroup.length + ' videos queued in this window' : '此窗口已加入 ' + windowGroup.length + ' 个视频');
  });
  let externalOpen = Promise.resolve();
  function scheduleExternalOpen() {
    if (typeof api.takePendingOpen !== 'function') return;
    externalOpen = externalOpen.then(async () => {
      await ready;
      const added = await api.takePendingOpen();
      if (!added.length) return;
      await refresh();
      await addToDefault(added);
      await openImported(added, true);
    }).catch((error) => notify(error.message || String(error)));
  }
  let refreshTimer;
  function schedulePeerRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      // Do not hold up incoming file opens while an edit is in progress.
      const editor = document.querySelector('dialog.picture-editor[open]');
      if (editor) {
        editor.addEventListener('close', schedulePeerRefresh, { once: true });
        return;
      }
      externalOpen = externalOpen.then(() => ready).then(() => refresh()).catch(error => notify(error.message));
    }, 60);
  }
  api.onLibraryChange?.(schedulePeerRefresh);
  if (typeof api.onExternalOpen === 'function') api.onExternalOpen(scheduleExternalOpen);
  scheduleExternalOpen();
  ready.catch((error) => notify(error.message || String(error)));
})();
