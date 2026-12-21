(() => {
  const t = window.i18n.text;
  const { element, button, menuFor, formatTime } = window.mediaTools;
  const { PlayOrder, parseLyrics, activeLine } = window.musicTools;
  const $ = id => document.getElementById(id);
  window.createAudioView = (root, actions) => {
    const { notify, api, currentItem, mediaTitle } = actions;
    const audio = root.querySelector('audio');
    audio.crossOrigin = 'anonymous';
    const tools = window.createMediaTools(actions);
    const order = new PlayOrder();
    const transport = window.createMediaTransport(audio, root.querySelector('[data-controls]'), {
      ...actions, adjacent: advance
    });
    const title = root.querySelector('.audio-title');
    const queue = root.querySelector('.audio-queue');
    const label = root.querySelector('.audio-label');
    const panel = $('music-panel');
    const tracks = $('music-tracks');
    const lyrics = $('music-lyrics');
    const mainLyrics = $('listening-lyrics');
    const mainTracks = $('listening-tracks');
    const upcoming = $('listen-upcoming');
    const cover = $('album-cover');
    const expand = element('button');
    expand.id = 'music-expand';
    expand.type = 'button';
    expand.setAttribute('aria-controls', panel.id);
    root.querySelector('.av-row').append(expand);
    let items = [], fileTitle = '', tags = {}, coverUrl, request;
    let lines = [], rawLyrics = '', highlighted, offset = 0, manualLyrics = false;
    let markerA, markerB, sleepUntil, sleepTimer, countdown;
    const sound = window.createMusicSound(audio, notify, mode => {
      if (currentItem()?.kind === 'audio' && order.mode !== mode) updateOrder();
    });

    function advance(step, autoplay, ended = false) {
      if (ended && sleepUntil === 'end') {
        stopSleep();
        notify(t('本曲已结束，定时停止'));
        return;
      }
      if (ended && markerB != null) {
        audio.currentTime = markerA;
        transport.play();
        return;
      }
      if (!order.priority.length && !order.history.length && order.mode === 'sequence') {
        actions.adjacent(step, autoplay, ended);
        return;
      }
      const id = order.take(step, ended);
      if (id) actions.playTrack(id, id === currentItem()?.id);
    }
    function updateOrder() {
      order.sync(items.map(item => item.id), currentItem()?.id, musicPreferences.get().mode);
      const nextId = order.peek();
      const next = items.find(item => item.id === nextId);
      const index = order.ids.indexOf(order.current);
      const count = items.length;
      const suffix = next ? (i18n.en ? ' · Next: ' : ' · 下一首：') + mediaTitle(next) : '';
      queue.textContent = count > 1 && index >= 0
        ? (i18n.en ? 'Track ' : '第 ') + (index + 1) + ' / ' + count + (i18n.en ? '' : ' 首') + suffix : '';
      $('listen-count').textContent = count || '';
      $('clear-upcoming').hidden = !order.priority.length;
      upcoming.replaceChildren();
      if (order.priority.length) {
        const map = new Map(items.map(entry => [entry.id, entry]));
        upcoming.append(element('strong', '', t('优先播放')));
        for (const [i, id] of order.priority.entries()) {
          const row = element('div', 'track-row');
          const item = map.get(id);
          const promote = button('↑', () => { order.enqueue(id, true); updateOrder(); });
          promote.title = t('移到最前');
          promote.disabled = i === 0;
          const remove = button('×', () => { order.remove(id); updateOrder(); });
          remove.title = t('从待播队列移除');
          row.append(trackButton(item), promote, remove);
          upcoming.append(row);
        }
      }
    }
    function enqueue(item, first) {
      order.enqueue(item.id, first);
      updateOrder();
      notify(t(first ? '已设为下一首' : '已加入待播队列'));
    }
    function queueActions(item) {
      if (item?.kind !== 'audio' || item.id === currentItem()?.id || !order.ids.includes(item.id)) return [];
      const entries = [{ label: t('下一首播放'), run: () => enqueue(item, true) }];
      if (order.priority.includes(item.id)) entries.push({
        label: t('从待播队列移除'), run: () => { order.remove(item.id); updateOrder(); }
      });
      else entries.push({ label: t('加入待播队列'), run: () => enqueue(item, false) });
      return entries;
    }
    function trackButton(item) {
      const track = button('', () => actions.playTrack(item.id), 'play-track');
      track.title = track.textContent = mediaTitle(item);
      if (item.id === currentItem()?.id) track.setAttribute('aria-current', 'true');
      return track;
    }
    const search = $('queue-search');
    const pageSize = 80;
    let page = 0;
    function showTracks(locate = false) {
      const term = search.value.trim().toLocaleLowerCase();
      const matches = [];
      let index = -1;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (term && !mediaTitle(item).toLocaleLowerCase().includes(term) && !item.name.toLocaleLowerCase().includes(term)) continue;
        if (item.id === currentItem()?.id) index = matches.length;
        matches.push(i);
      }
      const totalPages = Math.ceil(matches.length / pageSize);
      page = locate && index >= 0 ? Math.floor(index / pageSize) : Math.max(0, Math.min(page, totalPages - 1));
      $('queue-pages').hidden = totalPages < 2;
      $('queue-page').textContent = (page + 1) + ' / ' + totalPages;
      $('queue-prev').disabled = !page;
      $('queue-next').disabled = page + 1 >= totalPages;
      const large = document.createDocumentFragment();
      if (term && !matches.length) large.append(element('p', 'tool-tip', t('没有匹配的歌曲')));
      for (const i of matches.slice(page * pageSize, (page + 1) * pageSize)) {
        const item = items[i];
        const row = element('div', 'track-row');
        row.dataset.track = item.id;
        const playing = item.id === currentItem()?.id;
        if (playing) row.setAttribute('aria-current', 'true');
        row.append(element('span', '', playing ? '♫' : String(i + 1).padStart(2, '0')), trackButton(item));
        if (!playing) {
          const plus = button('＋', () => enqueue(item, false));
          plus.title = t('加入待播队列');
          plus.setAttribute('aria-label', plus.title + ' ' + mediaTitle(item));
          row.append(plus);
        }
        large.append(row);
      }
      mainTracks.replaceChildren(large);
      const selected = mainTracks.querySelector('.track-row[aria-current]');
      const scroller = mainTracks.parentElement;
      scroller.scrollTop = locate && selected ? Math.max(0, selected.offsetTop - scroller.clientHeight / 2) : 0;
    }
    function setTracks(entries) {
      items = entries;
      updateOrder();
      const compact = document.createDocumentFragment();
      for (const item of items) {
        const track = trackButton(item);
        track.dataset.track = item.id;
        compact.append(track);
      }
      tracks.replaceChildren(compact);
      $('queue-filter').hidden = items.length < 7;
      if ($('queue-filter').hidden) search.value = '';
      showTracks(true);
    }
    search.addEventListener('input', () => { page = 0; showTracks(); });
    $('queue-current').addEventListener('click', () => { search.value = ''; showTracks(true); });
    $('queue-next').addEventListener('click', () => { page++; showTracks(); });
    $('queue-prev').addEventListener('click', () => { page--; showTracks(); });
    $('clear-upcoming').addEventListener('click', () => { order.priority = []; updateOrder(); });

    function syncLyrics(force = false) {
      if (!lines.length) return;
      const line = lines[activeLine(lines, audio.currentTime - offset)];
      if (!force && highlighted === line) return;
      highlighted?.nodes.forEach(node => node.removeAttribute('aria-current'));
      highlighted = line;
      line?.nodes.forEach(node => {
        node.setAttribute('aria-current', 'true');
        const container = node.parentElement;
        if (container.clientHeight) container.scrollTop = node.offsetTop - container.clientHeight / 2 + node.offsetHeight / 2;
      });
    }
    function adjustLyrics(seconds) {
      offset = Math.max(-60, Math.min(60, seconds));
      $('lyrics-offset').textContent = (offset > 0 ? '+' : '') + offset.toFixed(1) + ' s';
      syncLyrics(true);
    }
    function renderLyrics(text) {
      rawLyrics = text.trim();
      lines = parseLyrics(rawLyrics);
      highlighted = null;
      for (const container of [lyrics, mainLyrics]) {
        container.replaceChildren();
        if (!lines.length) container.textContent = rawLyrics || t('暂无歌词 · 可在歌曲旁放置同名 .lrc 文件');
        else {
          const fragment = document.createDocumentFragment();
          for (const line of lines) {
            const node = element('p', '', line.content);
            node.title = t('跳转到此处') + ' ' + formatTime(Math.max(0, line.time + offset));
            node.setAttribute('role', 'button');
            node.tabIndex = 0;
            const seek = () => {
              if (Number.isFinite(audio.duration))
                audio.currentTime = Math.max(0, Math.min(audio.duration, line.time + offset));
            };
            node.addEventListener('click', seek);
            node.addEventListener('keydown', event => {
              if (event.code === 'Enter') { event.preventDefault(); seek(); }
            });
            (line.nodes ||= []).push(node);
            fragment.append(node);
          }
          container.append(fragment);
        }
        container.scrollTop = 0;
      }
      for (const id of ['lyrics-earlier', 'lyrics-later', 'lyrics-offset']) $(id).disabled = !lines.length;
      adjustLyrics(0);
    }
    $('lyrics-earlier').addEventListener('click', () => adjustLyrics(offset - 0.5));
    $('lyrics-later').addEventListener('click', () => adjustLyrics(offset + 0.5));
    $('lyrics-offset').addEventListener('click', () => adjustLyrics(0));
    new ResizeObserver(() => syncLyrics(true)).observe(mainLyrics);
    async function openLyrics() {
      const signal = request?.signal;
      if (!signal) return;
      function accept(text) {
        if (signal.aborted) return;
        if (!text.trim()) { notify(t('歌词文件为空')); return; }
        manualLyrics = true;
        renderLyrics(text);
      }
      try {
        if (api.importLyrics) {
          const text = await api.importLyrics();
          if (text != null) accept(text);
          return;
        }
        const input = element('input');
        input.type = 'file';
        input.accept = '.lrc,.txt';
        input.addEventListener('change', async () => {
          const file = input.files?.[0];
          if (!file) return;
          if (file.size > 1024 * 1024) { notify(t('歌词文件不能超过 1 MB')); return; }
          try {
            const bytes = await file.arrayBuffer();
            let text;
            try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
            catch { text = new TextDecoder('gb18030').decode(bytes); }
            accept(text);
          } catch { notify(t('无法读取歌词文件')); }
        });
        input.click();
      } catch (error) { notify(t(error.message)); }
    }
    $('lyrics-open').addEventListener('click', openLyrics);

    function setExpanded(value) {
      panel.hidden = !value;
      expand.setAttribute('aria-expanded', String(value));
      expand.title = value ? t('收起歌单和歌词') : t('展开歌单和歌词');
      expand.setAttribute('aria-label', expand.title);
      expand.textContent = value ? t('收起 ︿') : t('歌单 · 歌词 ﹀');
      if (value) syncLyrics(true);
    }
    setExpanded(false);
    expand.addEventListener('click', () => {
      setExpanded(panel.hidden);
      actions.resizeAudio(!panel.hidden);
    });
    function updateLabel() {
      label.textContent = !audio.hasAttribute('src') ? t('音频') : audio.ended ? t('播放结束') : audio.paused ? t('已暂停') : t('正在播放');
    }
    function updateMetadata() {
      const item = currentItem();
      title.textContent = fileTitle === item?.name && tags.title ? tags.title : fileTitle;
      title.title = [tags.title, item?.name].filter(Boolean).join(' · ');
      $('album-artist').textContent = [tags.artist, tags.album, tags.year].filter(Boolean).join(' · ');
      $('album-format').textContent = [
        tags.codec || item?.name.split('.').pop().toUpperCase(), tags.lossless && t('无损'),
        tags.sampleRate && tags.sampleRate / 1000 + ' kHz', tags.bits && tags.bits + ' bit',
        tags.bitrate && Math.round(tags.bitrate / 1000) + ' kbps'
      ].filter(Boolean).join('  ·  ');
    }
    function clearCover() {
      if (coverUrl) URL.revokeObjectURL(coverUrl);
      coverUrl = null;
      cover.hidden = true;
      cover.removeAttribute('src');
      $('album-open').hidden = true;
      $('album-open').previousElementSibling.hidden = false;
    }
    cover.addEventListener('error', clearCover);
    async function readTags(url, item, signal) {
      lyrics.textContent = mainLyrics.textContent = t('正在读取…');
      const sidecar = actions.lyrics?.(item.id).catch(() => '') || '';
      const metadata = mediaTags.music(url, item, signal).catch(() => ({}));
      const lrc = await sidecar;
      if (signal.aborted) return;
      if (!manualLyrics) renderLyrics(lrc || '');
      const result = await metadata;
      if (signal.aborted) return;
      tags = result;
      updateMetadata();
      if (tags.cover) {
        coverUrl = URL.createObjectURL(tags.cover);
        $('album-open').hidden = false;
        $('album-open').previousElementSibling.hidden = true;
        cover.hidden = false;
        cover.src = coverUrl;
      }
      if (!manualLyrics && !lrc?.trim() && tags.lyrics) renderLyrics(tags.lyrics);
    }
    function info() {
      return tools.details('歌曲信息', currentItem(), [
        ['歌曲', tags.title], ['艺术家', tags.artist], ['专辑', tags.album], ['年份', tags.year],
        ['流派', tags.genre], ['音轨', tags.track], ['时长', formatTime(audio.duration)],
        ['音频格式', $('album-format').textContent], ['声道数', tags.channels]
      ]);
    }
    async function exportCover(action, status) {
      if (!coverUrl || !cover.naturalWidth) return;
      const canvas = mediaTools.canvas(cover.naturalWidth, cover.naturalHeight);
      canvas.getContext('2d').drawImage(cover, 0, 0);
      await tools.send(canvas, action, 'png', 1, status);
    }
    $('album-open').addEventListener('click', () => {
      if (!coverUrl || !cover.naturalWidth) return;
      const { body, footer, status } = mediaTools.openTool('专辑封面', 'album-art');
      const full = element('img');
      full.src = coverUrl;
      full.alt = tags.album || tags.title || title.textContent;
      body.append(full);
      status.textContent = cover.naturalWidth + ' × ' + cover.naturalHeight;
      for (const action of ['copy', 'save']) {
        const control = button(action === 'copy' ? '复制封面' : '保存封面', async () => {
          control.disabled = true;
          try { await exportCover(action, status); }
          catch (error) { status.textContent = t(error.message); }
          finally { control.disabled = false; }
        });
        footer.append(control);
      }
    });
    function loopLabel() {
      const control = $('listen-loop');
      control.textContent = markerA == null ? t('A–B 复读') : markerB == null
        ? 'A ' + formatTime(markerA) + ' · ' + t('设定 B') : formatTime(markerA) + ' – ' + formatTime(markerB) + ' ×';
      control.setAttribute('aria-pressed', String(markerA != null));
      control.title = t(markerA == null ? '标记需要反复播放的片段' : markerB == null ? '在当前位置设定终点' : '取消复读');
    }
    function resetLoop() {
      markerA = markerB = undefined;
      loopLabel();
    }
    function toggleLoop() {
      if (!Number.isFinite(audio.duration)) return;
      if (markerA == null) markerA = audio.currentTime;
      else if (markerB == null) {
        if (audio.currentTime - markerA < 0.3) { notify(t('终点需比起点至少晚 0.3 秒')); return; }
        markerB = audio.currentTime;
        audio.currentTime = markerA;
        if (sleepUntil === 'end') stopSleep();
      } else resetLoop();
      loopLabel();
    }
    $('listen-loop').addEventListener('click', toggleLoop);
    audio.addEventListener('timeupdate', () => {
      if (markerB != null && audio.currentTime >= markerB && !audio.paused) audio.currentTime = markerA;
      syncLyrics();
    });

    function sleepLabel() {
      const control = $('listen-sleep');
      control.setAttribute('aria-pressed', String(Boolean(sleepUntil)));
      control.textContent = sleepUntil === 'end' ? t('本曲结束停止') : sleepUntil
        ? t('定时停止') + ' ' + formatTime(Math.max(0, Math.ceil((sleepUntil - Date.now()) / 1000))) : t('定时停止');
    }
    function stopSleep() {
      clearTimeout(sleepTimer);
      clearInterval(countdown);
      sleepUntil = undefined;
      sleepLabel();
    }
    function schedule(minutes) {
      stopSleep();
      if (minutes === 'end') {
        resetLoop();
        sleepUntil = 'end';
      } else {
        sleepUntil = Date.now() + minutes * 60000;
        countdown = setInterval(sleepLabel, 1000);
        sleepTimer = setTimeout(() => {
          stopSleep();
          transport.pause();
          notify(t('定时已到，音乐已暂停'));
        }, minutes * 60000);
      }
      sleepLabel();
    }
    const sleepChoices = () => [
      { label: t('本曲结束停止'), run: () => schedule('end') },
      ...[15, 30, 45, 60, 90].map(value => ({
        label: value + (i18n.en ? ' min' : ' 分钟'), run: () => schedule(value)
      })),
      { label: t('自定义分钟数'), run: () => mediaTools.promptValue('定时停止', t('分钟数（1–1440）'), '20', value => {
        const minutes = Number(value);
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return '请输入 1 至 1440 的整数';
        schedule(minutes);
      }, true) },
      { label: t('取消定时'), group: true, disabled: !sleepUntil, run: stopSleep }
    ];
    $('listen-sleep').addEventListener('click', () => menuFor($('listen-sleep'), actions, sleepChoices()));
    $('listen-eq').addEventListener('click', sound.show);
    function menu(event) {
      const item = currentItem();
      if (item?.kind !== 'audio') return [];
      const trackId = event?.target.closest?.('[data-track]')?.dataset.track;
      const target = items.find(entry => entry.id === trackId);
      if (target && target.id !== item.id) return [...queueActions(target), ...tools.files(target)];
      const entries = [
        { label: t('歌曲信息'), run: info },
        mediaTools.jumpTo(audio),
        { label: t('载入歌词'), run: openLyrics },
        { label: t('复制歌词'), disabled: !rawLyrics, run: () => tools.copy(rawLyrics) }
      ];
      if (coverUrl) entries.push(
        { label: t('复制封面'), run: () => exportCover('copy') },
        { label: t('保存封面'), run: () => exportCover('save') });
      if (document.body.classList.contains('media-focus')) {
        for (const [mode, label] of Object.entries(sound.modes)) entries.push({
          label: t(label), hint: mode === order.mode ? '✓' : '', group: mode === 'sequence', run: () => sound.setMode(mode)
        });
        entries.push({ label: $('listen-loop').textContent, group: true, run: toggleLoop },
          { label: $('listen-sleep').textContent, children: sleepChoices() });
      }
      if (markerA != null) entries.push({ label: t('取消复读'), run: resetLoop });
      return [...entries, ...tools.files(item)];
    }
    $('listen-more').addEventListener('click', () => menuFor($('listen-more'), actions, menu()));
    actions.bindContextMenu(root, event => event.target.closest('input, select') ? [] : menu(event));

    for (const event of ['play', 'pause', 'ended', 'loadedmetadata']) audio.addEventListener(event, updateLabel);
    document.addEventListener('languagechange', () => {
      setExpanded(!panel.hidden);
      updateLabel();
      sleepLabel();
      loopLabel();
      if (currentItem()?.kind !== 'audio') return;
      updateMetadata();
      if (!rawLyrics) renderLyrics('');
      setTracks(items);
    });
    return {
      ...transport,
      load(url) {
        request = new AbortController();
        transport.load(url);
        readTags(url, currentItem(), request.signal);
      },
      collapse: () => setExpanded(false),
      expanded: () => !panel.hidden,
      setTracks, queueActions,
      setTitle(name) { fileTitle = name; updateMetadata(); },
      stopSession() { stopSleep(); order.reset(); search.value = ''; page = 0; },
      clear() {
        request?.abort();
        request = undefined;
        clearCover();
        resetLoop();
        fileTitle = rawLyrics = '';
        tags = {};
        manualLyrics = false;
        lines = [];
        items = [];
        highlighted = null;
        for (const el of [lyrics, mainLyrics, tracks, mainTracks, upcoming]) el.replaceChildren();
        transport.clear();
        label.textContent = t('音频');
      }
    };
  };
})();
