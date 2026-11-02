(() => {
  const $ = (id) => document.getElementById(id);
  const api = window.mediaBuds;
  const themeKey = 'mediabuds-theme';
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
  let themeMode = 'system';
  try {
    const saved = localStorage.getItem(themeKey);
    if (['system', 'light', 'dark'].includes(saved)) themeMode = saved;
  } catch (_) { /* The current session still supports theme changes. */ }
  function applyTheme() {
    const resolved = themeMode === 'system' ? (systemTheme.matches ? 'dark' : 'light') : themeMode;
    document.documentElement.dataset.theme = resolved;
    document.querySelector('meta[name="theme-color"]').content = resolved === 'dark' ? '#123b3a' : '#0a756b';
    document.querySelectorAll('[data-theme-mode]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.themeMode === themeMode));
    });
    $('theme-toggle').title = `界面主题：${{ system: '跟随系统', light: '浅色', dark: '深色' }[themeMode]}`;
  }
  function closeThemeMenu() {
    $('theme-menu').hidden = true;
    $('theme-toggle').setAttribute('aria-expanded', 'false');
  }
  applyTheme();
  if (systemTheme.addEventListener) systemTheme.addEventListener('change', () => { if (themeMode === 'system') applyTheme(); });
  else systemTheme.addListener(() => { if (themeMode === 'system') applyTheme(); });
  const video = $('video');
  const audio = $('audio');
  const photo = $('photo');
  const photoViewport = $('photo-viewport');
  let records = [];
  let playlists = [];
  let activeList = 'default';
  let initialRefresh = true;
  let queueListId = 'all';
  let selected = null;
  let filter = 'all';
  let mediaExpanded = true;
  const expandedListIds = new Set();
  let playing = false;
  let toastTimer;
  let dialogResolve = null;
  let layout = null;
  let suppressClickUntil = 0;
  const closedFolders = new Set();
  let selectionSerial = 0;
  let mediaReady = Promise.resolve(false);
  let lastPlaylistClick = null;
  const nameSort = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
  const speeds = [1, 1.25, 1.5, 2, 0.75];
  let speedIndex = 0;
  const slideIntervals = [3, 5, 8, 12];
  let slideIntervalIndex = 1;
  let slideTimer = null;
  let photoScale = null;
  let photoRotation = 0;
  let photoPan = { x: 0, y: 0 };
  const photoPointers = new Map();
  let photoGesture = null;

  function notify(message) {
    $('toast').textContent = message;
    $('toast').classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.add('hidden'), 3500);
  }
  function ask(title, message, value) {
    if (dialogResolve) return Promise.resolve(null);
    $('dialog-title').textContent = title;
    $('dialog-message').textContent = message;
    const input = $('dialog-input');
    input.classList.toggle('hidden', value === undefined);
    input.value = value === undefined ? '' : value;
    $('dialog-backdrop').classList.remove('hidden');
    if (value !== undefined) setTimeout(() => input.focus(), 0);
    return new Promise((resolve) => { dialogResolve = resolve; });
  }
  function finishDialog(value) {
    $('dialog-backdrop').classList.add('hidden');
    const resolve = dialogResolve;
    dialogResolve = null;
    if (resolve) resolve(value);
  }
  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const total = Math.floor(seconds);
    const mins = Math.floor(total / 60);
    const rest = String(total % 60).padStart(2, '0');
    return mins >= 60 ? `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}:${rest}` : `${mins}:${rest}`;
  }
  function sizeLabel(bytes) {
    return bytes >= 1073741824 ? `${(bytes / 1073741824).toFixed(1)} GB` : `${(bytes / 1048576).toFixed(1)} MB`;
  }
  function activeMedia() { return selected?.kind === 'video' ? video : audio; }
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
  function renderPlaylists() {
    $('playlist-preview').textContent = `${records.length} 个文件 · ${playlists.length - 1} 个列表`;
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
      const title = document.createElement('span');
      title.className = 'playlist-title';
      title.textContent = `${expandedListIds.has(list.id) ? '▾' : '▸'}  ${list.name}`;
      const count = document.createElement('span');
      count.className = 'playlist-count';
      count.textContent = `${list.mediaIds.length} 项`;
      button.append(title, count);
      button.title = list.name;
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
        tree.setAttribute('aria-label', `${list.name}的内容`);
        entry.append(tree);
      }
      target.append(entry);
    }
    scroller.scrollTop = scrollTop;
  }
  async function savePlaylists() {
    playlists = await api.savePlaylists(playlists);
    renderPlaylists(); renderTree(); renderList(); updateFavoriteButton();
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
  function hideMenu() { $('item-menu').classList.add('hidden'); }
  function showMenu(event, actions) {
    event.preventDefault();
    event.stopPropagation?.();
    const menu = $('item-menu');
    menu.replaceChildren();
    for (const action of actions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.textContent = action.label;
      button.addEventListener('click', async (click) => {
        click.stopPropagation();
        hideMenu();
        try { await action.run(); } catch (error) { notify(error.message || String(error)); }
      });
      menu.append(button);
    }
    menu.classList.remove('hidden');
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    menu.style.left = `${Math.max(4, Math.min(event.clientX, innerWidth - width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(event.clientY, innerHeight - height - 4))}px`;
  }
  function bindContextMenu(element, actions) {
    element.addEventListener('click', (event) => {
      if (Date.now() < suppressClickUntil) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    element.addEventListener('contextmenu', (event) => showMenu(event, actions()));
    let timer;
    element.addEventListener('touchstart', (event) => {
      const touch = event.touches[0];
      if (!touch) return;
      const point = { clientX: touch.clientX, clientY: touch.clientY, preventDefault() {} };
      timer = setTimeout(() => { timer = null; suppressClickUntil = Date.now() + 700; showMenu(point, actions()); }, 650);
    }, { passive: true });
    for (const name of ['touchend', 'touchcancel', 'touchmove']) element.addEventListener(name, () => { clearTimeout(timer); timer = null; }, { passive: true });
  }
  function renderList() {
    const list = $('media-list');
    list.replaceChildren();
    const visible = visibleRecords();
    $('item-count').textContent = `${visible.length} 项`;
    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'list-empty';
      empty.textContent = records.length ? '没有找到匹配的媒体' : '媒体库还是空的，导入文件开始播放。';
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
      detail.textContent = `${item.kind === 'video' ? '视频' : item.kind === 'image' ? '图片' : '音频'} · ${sizeLabel(item.size)}`;
      copy.append(title, detail);
      button.append(icon, copy);
      button.addEventListener('click', () => {
        queueListId = 'all';
        const now = performance.now();
        const key = `all:${item.id}`;
        const doubleClick = lastPlaylistClick?.id === key && now - lastPlaylistClick.at < 500;
        lastPlaylistClick = doubleClick ? null : { id: key, at: now };
        if (doubleClick) { select(item.id, true); return; }
        if (selected?.id === item.id && item.kind !== 'image') { activeMedia().pause(); activeMedia().currentTime = 0; }
        select(item.id, false);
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
      empty.textContent = '当前播放列表为空，可在媒体条目上右击或用上方 ＋ 加入。';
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
        button.addEventListener('click', () => {
          queueListId = list.id;
          const now = performance.now();
          const key = `${list.id}:${item.id}`;
          const doubleClick = lastPlaylistClick?.id === key && now - lastPlaylistClick.at < 500;
          lastPlaylistClick = doubleClick ? null : { id: key, at: now };
          if (doubleClick) { select(item.id, true); return; }
          if (selected?.id === item.id && item.kind !== 'image') {
            activeMedia().pause();
            activeMedia().currentTime = 0;
          }
          select(item.id, false);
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
        summary.textContent = name;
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
    if (selected) selected = records.find((item) => item.id === selected.id) || null;
    renderPlaylists(); renderList(); renderTree(); updateFavoriteButton();
  }
  function updatePlayButton() {
    $('play').textContent = playing ? 'Ⅱ' : '▶';
    $('play').style.paddingLeft = playing ? '0' : '4px';
    $('play').title = selected?.kind === 'image' ? (playing ? '暂停幻灯片' : '播放幻灯片') : '播放或暂停';
  }
  function stopSlideshow() {
    clearInterval(slideTimer);
    slideTimer = null;
    if (selected?.kind === 'image') { playing = false; updatePlayButton(); }
  }
  function startSlideshow() {
    if (selected?.kind !== 'image') return;
    const current = listFor(queueListId);
    const images = (queueListId === 'all' ? visibleRecords() : treeSorted(listItems(current))).filter((item) => item.kind === 'image');
    if (images.length < 2) { stopSlideshow(); notify('幻灯片至少需要两张图片'); return; }
    stopSlideshow();
    playing = true;
    updatePlayButton();
    slideTimer = setInterval(() => adjacent(1, true), slideIntervals[slideIntervalIndex] * 1000);
  }
  function fittedPhotoScale() {
    if (!photo.naturalWidth || !photo.naturalHeight) return 1;
    const rotated = photoRotation % 180 !== 0;
    const width = rotated ? photo.naturalHeight : photo.naturalWidth;
    const height = rotated ? photo.naturalWidth : photo.naturalHeight;
    return Math.min((photoViewport.clientWidth - 28) / width, (photoViewport.clientHeight - 28) / height, 1);
  }
  function drawPhoto() {
    if (!photo.naturalWidth || !photo.naturalHeight) return;
    const scale = photoScale ?? fittedPhotoScale();
    photo.style.width = `${photo.naturalWidth}px`;
    photo.style.height = `${photo.naturalHeight}px`;
    photo.style.transform = `translate(-50%, -50%) translate(${photoPan.x}px, ${photoPan.y}px) rotate(${photoRotation}deg) scale(${scale})`;
    $('photo-scale').textContent = photoScale === null ? '适应窗口' : `${Math.round(scale * 100)}%`;
    $('track-detail').textContent = `${photo.naturalWidth} × ${photo.naturalHeight} · ${sizeLabel(selected.size)}`;
  }
  function setPhotoScale(scale, resetPan = true) {
    photoScale = scale === null ? null : Math.max(0.05, Math.min(8, scale));
    if (resetPan) photoPan = { x: 0, y: 0 };
    drawPhoto();
  }
  function resetMedia() {
    stopSlideshow();
    for (const media of [video, audio]) {
      media.pause();
      media.removeAttribute('src');
      media.load();
    }
    photo.removeAttribute('src');
    photoScale = null;
    photoRotation = 0;
    photoPan = { x: 0, y: 0 };
    playing = false;
    updatePlayButton();
    $('seek').value = 0;
    $('current-time').textContent = '0:00';
    $('duration').textContent = '0:00';
  }
  function closeCurrent() {
    selectionSerial++;
    mediaReady = Promise.resolve(false);
    resetMedia();
    selected = null;
    queueListId = 'all';
    $('welcome').classList.remove('hidden');
    $('stage').classList.add('empty');
    $('audio-art').classList.add('hidden');
    video.classList.add('hidden');
    photoViewport.classList.add('hidden');
    document.body.classList.remove('view-image');
    $('photo-toolbar').classList.add('hidden');
    $('slide-interval').classList.add('hidden');
    $('fullscreen-button').classList.add('hidden');
    $('close-current').classList.add('hidden');
    $('favorite-button').classList.add('hidden');
    $('add-to-list').classList.add('hidden');
    $('track-kind').textContent = '准备好播放';
    $('track-title').textContent = '选择音乐、视频或图片';
    $('track-detail').textContent = '支持从设备上的文件导入';
    $('stage-label').textContent = '媒体伴侣';
    document.body.classList.remove('library-collapsed');
    if (layout === 'mobile') document.body.classList.add('library-open');
    renderList(); renderTree(); updateFavoriteButton();
  }
  async function select(id, autoplay = false, closeLibrary = true) {
    const item = records.find((entry) => entry.id === id);
    if (!item) return;
    const serial = selected?.id !== id ? ++selectionSerial : selectionSerial;
    if (selected?.id === id && item.kind === 'image' && !autoplay) stopSlideshow();
    if (selected?.id !== id) {
      resetMedia();
      selected = item;
      $('welcome').classList.add('hidden');
      $('stage').classList.remove('empty');
      $('audio-art').classList.toggle('hidden', item.kind !== 'audio');
      video.classList.toggle('hidden', item.kind !== 'video');
      photoViewport.classList.toggle('hidden', item.kind !== 'image');
      document.body.classList.toggle('view-image', item.kind === 'image');
      $('photo-toolbar').classList.toggle('hidden', item.kind !== 'image');
      $('slide-interval').classList.toggle('hidden', item.kind !== 'image');
      photo.alt = item.name;
      $('fullscreen-button').classList.toggle('hidden', item.kind === 'audio');
      $('close-current').classList.remove('hidden');
      $('favorite-button').classList.remove('hidden');
      $('add-to-list').classList.remove('hidden');
      $('track-kind').textContent = item.kind === 'video' ? 'VIDEO' : item.kind === 'image' ? 'PHOTO' : 'AUDIO';
      $('stage-label').textContent = item.kind === 'image' ? '正在浏览' : '正在播放';
      $('track-title').textContent = listFor(queueListId)?.names?.[id] || item.name;
      $('track-detail').textContent = `${sizeLabel(item.size)} · 保存在本地设备`;
      mediaReady = api.mediaUrl(id).then((url) => {
        if (serial !== selectionSerial) return false;
        if (item.kind === 'image') {
          photo.src = url;
          return true;
        }
        const media = activeMedia();
        if (item.kind === 'video' && !autoplay) media.addEventListener('loadedmetadata', () => {
          if (serial !== selectionSerial || !media.paused) return;
          try { media.currentTime = Number.isFinite(media.duration) ? Math.min(0.01, media.duration) : 0.01; }
          catch (_) { /* Some media cannot seek until more data is loaded. */ }
        }, { once: true });
        media.src = url;
        media.volume = Number($('volume').value) / 100;
        media.playbackRate = speeds[speedIndex];
        return true;
      }).catch((error) => { notify(error.message || String(error)); return false; });
      updateSelectionHighlights();
      updateFavoriteButton();
    }
    if (closeLibrary && autoplay) document.body.classList.remove('library-open');
    if (autoplay && layout === 'desktop') document.body.classList.add('library-collapsed');
    const ready = await mediaReady;
    if (autoplay && ready && serial === selectionSerial) {
      if (item.kind === 'image') { startSlideshow(); return; }
      try { await activeMedia().play(); } catch (error) { notify('无法播放此文件；请检查系统是否支持该编码'); }
    }
  }
  async function importFiles() {
    try {
      const added = await api.importFiles();
      await refresh();
      if (added?.length) {
        await addToDefault(added);
        activeList = 'default';
        expandedListIds.add('default');
        queueListId = 'default';
        setMediaExpanded(false);
        await savePlaylists();
        await select(added[0].id, false);
        notify(`已导入 ${added.length} 个文件`);
      }
    } catch (error) { notify(error.message || String(error)); }
  }
  function addToDefault(items) {
    const list = listFor('default');
    if (!list) return;
    for (const item of items) {
      if (!list.mediaIds.includes(item.id)) list.mediaIds.push(item.id);
      list.paths[item.id] = '';
    }
  }
  async function addImportedList(items, folders, type) {
    const sequence = playlists.filter((list) => /^(folder|file)-/.test(list.id)).length + 1;
    let name = sequence === 1 ? '当前播放列表' : `当前播放列表 ${sequence}`;
    for (let n = sequence + 1; playlists.some((list) => list.name === name); n++) name = `当前播放列表 ${n}`;
    const id = `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    playlists.push({ id, name, mediaIds: [...new Set(items.map((item) => item.id))],
      paths: Object.fromEntries(items.map((item) => [item.id, item.folderPath || ''])), names: {},
      folders: [...new Set(folders)], treeVersion: 2 });
    activeList = id;
    expandedListIds.add(id);
    queueListId = id;
    setMediaExpanded(false);
    await savePlaylists();
    if (items.length) await select(items[0].id, false);
  }
  async function importFolder() {
    try {
      const result = await api.importFolder();
      const added = Array.isArray(result) ? result : result?.items || [];
      const folders = Array.isArray(result?.folders) ? result.folders : [];
      await refresh();
      if (result?.selected || added.length || folders.length) {
        await addImportedList(added, folders, 'folder');
        notify(`已加载 ${added.length} 个媒体文件`);
      }
      else notify('文件夹中没有找到支持的媒体文件');
    } catch (error) { notify(error.message || String(error)); }
  }
  async function createList() {
    const name = await ask('新建播放列表', '给这个播放列表起一个名称。', '');
    if (name === null) return;
    const clean = name.trim().slice(0, 60);
    if (!clean) { notify('请输入播放列表名称'); return; }
    if (playlists.some((list) => list.name === clean)) { notify('播放列表名称已存在'); return; }
    const id = `list-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    playlists.push({ id, name: clean, mediaIds: [], paths: {}, names: {}, folders: [], treeVersion: 2 });
    try { activeList = id; expandedListIds.add(id); setMediaExpanded(false); await savePlaylists(); }
    catch (error) { notify(error.message || String(error)); }
  }
  async function toggleFavorite() {
    if (!selected) return;
    const ids = listFor('favorites').mediaIds;
    const index = ids.indexOf(selected.id);
    if (index < 0) ids.push(selected.id); else ids.splice(index, 1);
    const favorite = listFor('favorites');
    if (!favorite.paths) favorite.paths = {};
    if (index < 0) favorite.paths[selected.id] = selected.folderPath || '';
    else delete favorite.paths[selected.id];
    try { await savePlaylists(); notify(index < 0 ? '已加入收藏' : '已移出收藏'); }
    catch (error) { notify(error.message || String(error)); }
  }
  async function addToList() {
    if (!selected) return;
    const custom = playlists.filter((list) => list.id !== 'favorites');
    const name = await ask('移至播放列表', `输入播放列表名称：\n${custom.map((list) => list.name).join('、')}`, listFor(queueListId)?.name || custom[0].name);
    if (name === null) return;
    const target = custom.find((list) => list.name === name.trim());
    if (!target) { notify('找不到该播放列表'); return; }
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
    try { await savePlaylists(); notify(`已移至「${target.name}」`); }
    catch (error) { notify(error.message || String(error)); }
  }
  function pathWithin(path, folder) { return path === folder || path.startsWith(`${folder}/`); }
  function childPath(path, folder) { return path === folder ? '' : path.slice(folder.length + 1); }
  async function deleteList(id) {
    const current = listFor(id);
    if (!current || id === 'default') return;
    if (id === 'favorites') {
      if (!await ask('清空收藏', '清空收藏中的所有条目？媒体文件仍保留在媒体列表。')) return;
      current.mediaIds = []; current.paths = {}; current.names = {}; current.folders = [];
    } else {
      if (!await ask('移除播放列表', `移除「${current.name}」？媒体文件仍保留在媒体列表。`)) return;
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
    const name = await ask('重命名播放列表', '输入新的播放列表名称。', current.name);
    if (name === null) return;
    const clean = name.trim().slice(0, 60);
    if (!clean) { notify('请输入播放列表名称'); return; }
    if (playlists.some((list) => list.id !== current.id && list.name === clean)) { notify('播放列表名称已存在'); return; }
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
    const name = await ask('重命名文件', '仅修改此播放列表中的显示名称，原文件不会改名。', list.names?.[mediaId] || item.name);
    if (name === null) return;
    const clean = name.trim().slice(0, 240);
    if (!clean) { notify('请输入文件名称'); return; }
    if (!list.names) list.names = {};
    if (clean === item.name) delete list.names[mediaId]; else list.names[mediaId] = clean;
    if (selected?.id === mediaId && queueListId === listId) $('track-title').textContent = clean;
    await savePlaylists();
  }
  async function removeFolder(listId, folder) {
    const list = listFor(listId);
    if (!list) return;
    if (!await ask('移除目录', `从「${list.name}」移除「${folder.split('/').pop()}」及其子目录？媒体文件仍保留在媒体列表。`)) return;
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
    const answer = await ask('重命名目录', '仅修改此播放列表中的目录名称，原文件夹不会改名。', oldName);
    if (answer === null) return;
    const name = answer.trim().slice(0, 120);
    if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) { notify('目录名称不能包含斜杠'); return; }
    const parent = folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : '';
    const replacement = parent ? `${parent}/${name}` : name;
    const existingPaths = [...(list.folders || []), ...Object.values(list.paths || {})];
    if (replacement !== folder && existingPaths.some((path) => pathWithin(String(path), replacement))) {
      notify('同级目录名称已存在'); return;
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
    const name = nameOverride || current.name;
    try {
      const saved = await api.exportPlaylistFile({ format: 'MediaBudsPlaylist', version: 1, name, items, folders });
      if (saved) notify(`已保存「${name}」播放列表文件`);
    } catch (error) { notify(error.message || String(error)); }
  }
  function playlistActions(id) {
    const list = listFor(id);
    if (!list) return [];
    if (id === 'default') return [{ label: '保存为播放列表文件', run: () => exportList(id) }];
    return [
      { label: '重命名播放列表', run: () => renameList(id) },
      { label: '保存为播放列表文件', run: () => exportList(id) },
      { label: '移除播放列表', run: () => deleteList(id) }
    ];
  }
  function fileActions(listId, mediaId) {
    const list = listFor(listId);
    const item = records.find((record) => record.id === mediaId);
    if (!list || !item) return [];
    return [
      { label: '重命名文件', run: () => renameFile(listId, mediaId) },
      { label: '保存为播放列表文件', run: () => exportList(listId, [mediaId], list.names?.[mediaId] || item.name, null, true) },
      { label: '从当前播放列表移除', run: () => removeFromList(listId, mediaId) }
    ];
  }
  function folderActions(listId, folder) {
    const list = listFor(listId);
    if (!list) return [];
    return [
      { label: '重命名目录', run: () => renameFolder(listId, folder) },
      { label: '保存为播放列表文件', run: () => exportList(listId,
        list.mediaIds.filter((id) => pathWithin(String(list.paths?.[id] || ''), folder)), folder.split('/').pop(), folder) },
      { label: '从当前播放列表移除目录', run: () => removeFolder(listId, folder) }
    ];
  }
  function libraryActions(item) {
    return [
      { label: '加入当前播放列表', run: async () => {
        const list = listFor(activeList);
        if (!list) return;
        if (!list.mediaIds.includes(item.id)) list.mediaIds.push(item.id);
        if (!list.paths) list.paths = {};
        list.paths[item.id] = '';
        await savePlaylists();
      } },
      { label: '从媒体列表移除', run: () => removeItem(item) }
    ];
  }
  async function clearAllLists() {
    if (!await ask('清空全部播放列表', '移除所有播放列表并清空收藏？媒体列表和原始文件仍会保留。')) return;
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
      if (data.format !== 'MediaBudsPlaylist' || data.version !== 1 || !Array.isArray(data.items) || data.items.length > 10000) throw new Error('播放列表文件格式无效');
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
      const base = String(data.name || '导入的播放列表').trim().slice(0, 60) || '导入的播放列表';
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
      notify(missing ? `已导入 ${ids.length} 项，${missing} 项未在媒体库找到` : `已导入「${name}」`);
    } catch (error) { notify(error.message || String(error)); }
  }
  async function removeItem(item) {
    if (!await ask('移出媒体库', `从媒体库移除「${item.name}」？原始文件不会被删除。`)) return;
    try {
      if (selected?.id === item.id) closeCurrent();
      await api.remove(item.id);
      await refresh();
    } catch (error) { notify(error.message || String(error)); }
  }
  function adjacent(step, autoplay = selected?.kind !== 'image' || playing) {
    const current = listFor(queueListId);
    const items = queueListId === 'all' ? visibleRecords() : treeSorted(listItems(current));
    const list = selected?.kind === 'image' ? items.filter((item) => item.kind === 'image') : items;
    if (!list.length) return;
    const index = list.findIndex((item) => item.id === selected?.id);
    select(list[(index + step + list.length) % list.length].id, autoplay, false);
  }
  function updateLayout() {
    const ratio = innerWidth / Math.max(innerHeight, 1);
    const next = ratio > 1.5 ? 'desktop' : ratio < 2 / 3 ? 'mobile' : layout || (innerWidth >= innerHeight ? 'desktop' : 'mobile');
    if (next !== layout) {
      layout = next;
      document.body.classList.toggle('layout-mobile', next === 'mobile');
      document.body.classList.toggle('layout-desktop', next === 'desktop');
      document.body.classList.remove('library-open');
      if (next === 'mobile' && !selected) document.body.classList.add('library-open');
    }
  }
  for (const media of [video, audio]) {
    media.addEventListener('play', () => { playing = true; updatePlayButton(); });
    media.addEventListener('pause', () => { playing = false; updatePlayButton(); });
    media.addEventListener('timeupdate', () => {
      if (media !== activeMedia()) return;
      $('current-time').textContent = formatTime(media.currentTime);
      $('seek').value = Number.isFinite(media.duration) && media.duration ? Math.round(media.currentTime / media.duration * 1000) : 0;
    });
    media.addEventListener('loadedmetadata', () => { $('duration').textContent = formatTime(media.duration); });
    media.addEventListener('ended', () => adjacent(1));
    media.addEventListener('error', () => { if (selected && media === activeMedia()) notify('该文件无法播放，可能是不支持的编码或原文件已移动'); });
  }
  photo.addEventListener('load', () => {
    if (selected?.kind === 'image') drawPhoto();
  });
  photo.addEventListener('error', () => {
    if (selected?.kind === 'image') { stopSlideshow(); notify('图片无法显示；请检查格式、文件或设备解码支持'); }
  });
  $('photo-fit').addEventListener('click', () => setPhotoScale(null));
  $('photo-actual').addEventListener('click', () => setPhotoScale(1));
  $('photo-zoom-in').addEventListener('click', () => setPhotoScale((photoScale ?? fittedPhotoScale()) * 1.25, false));
  $('photo-zoom-out').addEventListener('click', () => setPhotoScale((photoScale ?? fittedPhotoScale()) / 1.25, false));
  $('photo-rotate').addEventListener('click', () => { photoRotation = (photoRotation + 90) % 360; photoPan = { x: 0, y: 0 }; drawPhoto(); });
  $('slide-interval').addEventListener('click', () => {
    slideIntervalIndex = (slideIntervalIndex + 1) % slideIntervals.length;
    $('slide-interval').textContent = `${slideIntervals[slideIntervalIndex]} 秒`;
    if (playing && selected?.kind === 'image') startSlideshow();
  });
  photoViewport.addEventListener('wheel', (event) => {
    if (selected?.kind !== 'image') return;
    event.preventDefault();
    setPhotoScale((photoScale ?? fittedPhotoScale()) * (event.deltaY < 0 ? 1.15 : 1 / 1.15), false);
  }, { passive: false });
  photoViewport.addEventListener('dblclick', () => setPhotoScale(photoScale === null ? 1 : null));
  photoViewport.addEventListener('pointerdown', (event) => {
    if (selected?.kind !== 'image') return;
    photoViewport.setPointerCapture(event.pointerId);
    photoPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (photoPointers.size === 1) photoGesture = { x: event.clientX, y: event.clientY, panX: photoPan.x, panY: photoPan.y };
    else if (photoPointers.size === 2) {
      const [a, b] = [...photoPointers.values()];
      photoGesture = { distance: Math.hypot(a.x - b.x, a.y - b.y), scale: photoScale ?? fittedPhotoScale() };
    }
  });
  photoViewport.addEventListener('pointermove', (event) => {
    if (!photoPointers.has(event.pointerId)) return;
    photoPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (photoPointers.size === 2 && photoGesture?.distance) {
      const [a, b] = [...photoPointers.values()];
      photoScale = Math.max(0.05, Math.min(8, photoGesture.scale * Math.hypot(a.x - b.x, a.y - b.y) / photoGesture.distance));
      drawPhoto();
    } else if (photoPointers.size === 1 && photoGesture && photoScale !== null) {
      photoPan = { x: photoGesture.panX + event.clientX - photoGesture.x, y: photoGesture.panY + event.clientY - photoGesture.y };
      drawPhoto();
    }
  });
  function endPhotoPointer(event) {
    if (!photoPointers.has(event.pointerId)) return;
    const first = photoGesture;
    photoPointers.delete(event.pointerId);
    if (!photoPointers.size && first && !first.distance && photoScale === null && event.pointerType === 'touch') {
      const distance = event.clientX - first.x;
      if (Math.abs(distance) > 70 && Math.abs(event.clientY - first.y) < Math.abs(distance)) adjacent(distance < 0 ? 1 : -1, playing);
    }
    if (!photoPointers.size) photoGesture = null;
  }
  photoViewport.addEventListener('pointerup', endPhotoPointer);
  photoViewport.addEventListener('pointercancel', endPhotoPointer);
  addEventListener('resize', drawPhoto);
  $('import-button').addEventListener('click', importFiles);
  $('theme-toggle').addEventListener('click', () => {
    const opening = $('theme-menu').hidden;
    $('theme-menu').hidden = !opening;
    $('theme-toggle').setAttribute('aria-expanded', String(opening));
  });
  document.querySelectorAll('[data-theme-mode]').forEach((button) => button.addEventListener('click', () => {
    themeMode = button.dataset.themeMode;
    try { localStorage.setItem(themeKey, themeMode); } catch (_) { /* Keep the choice for this session. */ }
    applyTheme();
    closeThemeMenu();
    $('theme-toggle').focus();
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
  $('search').addEventListener('input', () => {
    if ($('search').value.trim()) setMediaExpanded(true);
    renderList();
  });
  document.querySelectorAll('.filter').forEach((button) => button.addEventListener('click', () => {
    filter = button.dataset.filter;
    setMediaExpanded(true);
    document.querySelectorAll('.filter').forEach((other) => other.classList.toggle('active', other === button));
    renderList();
  }));
  $('play').addEventListener('click', async () => {
    if (!selected) { importFiles(); return; }
    if (selected.kind === 'image') { if (playing) stopSlideshow(); else startSlideshow(); return; }
    try { if (activeMedia().paused) await activeMedia().play(); else activeMedia().pause(); }
    catch (_) { notify('无法播放此文件'); }
  });
  $('previous').addEventListener('click', () => adjacent(-1));
  $('next').addEventListener('click', () => adjacent(1));
  $('seek').addEventListener('input', () => { if (selected?.kind === 'image') return; const media = activeMedia(); if (Number.isFinite(media.duration)) media.currentTime = Number($('seek').value) / 1000 * media.duration; });
  $('volume').addEventListener('input', () => { video.volume = audio.volume = Number($('volume').value) / 100; });
  $('speed').addEventListener('click', () => { speedIndex = (speedIndex + 1) % speeds.length; video.playbackRate = audio.playbackRate = speeds[speedIndex]; $('speed').textContent = `${speeds[speedIndex]}×`; });
  $('fullscreen-button').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else (selected?.kind === 'image' ? $('stage') : video).requestFullscreen?.(); });
  $('close-current').addEventListener('click', closeCurrent);
  document.addEventListener('click', (event) => { if (!$('item-menu').contains(event.target)) hideMenu(); });
  document.addEventListener('scroll', hideMenu, true);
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
    if (event.code === 'Escape' && !$('theme-menu').hidden) { closeThemeMenu(); $('theme-toggle').focus(); return; }
    if (event.code === 'Escape' && dialogResolve) { finishDialog(null); return; }
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLButtonElement) return;
    if (event.code === 'Space') { event.preventDefault(); $('play').click(); }
    else if (event.code === 'ArrowRight' && selected) { if (selected.kind === 'image') adjacent(1); else activeMedia().currentTime += 5; }
    else if (event.code === 'ArrowLeft' && selected) { if (selected.kind === 'image') adjacent(-1); else activeMedia().currentTime -= 5; }
    else if (event.code === 'Escape') { if (dialogResolve) finishDialog(null); else document.body.classList.remove('library-open'); }
  });
  addEventListener('resize', updateLayout);
  updateLayout();
  const ready = refresh();
  let externalOpen = Promise.resolve();
  function scheduleExternalOpen() {
    if (typeof api.takePendingOpen !== 'function') return;
    externalOpen = externalOpen.then(async () => {
      await ready;
      const added = await api.takePendingOpen();
      if (!added.length) return;
      await refresh();
      addToDefault(added);
      await savePlaylists();
      queueListId = 'default';
      await select(added[0].id, added[0].kind !== 'image');
      if (layout === 'desktop') document.body.classList.add('library-collapsed');
      document.body.classList.remove('library-open');
    }).catch((error) => notify(error.message || String(error)));
  }
  if (typeof api.onExternalOpen === 'function') api.onExternalOpen(scheduleExternalOpen);
  scheduleExternalOpen();
  ready.catch((error) => notify(error.message || String(error)));
})();
