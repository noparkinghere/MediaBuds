(() => {
  const t = window.i18n.text;
  window.createAudioView = (root, actions) => {
    const audio = root.querySelector('audio');
    const transport = window.createMediaTransport(audio, root.querySelector('[data-controls]'), actions);
    const title = root.querySelector('.audio-title');
    const queue = root.querySelector('.audio-queue');
    const label = root.querySelector('.audio-label');
    const panel = root.querySelector('#music-panel');
    const tracks = root.querySelector('#music-tracks');
    const lyrics = root.querySelector('#music-lyrics');
    const expand = document.createElement('button');
    expand.id = 'music-expand';
    expand.type = 'button';
    expand.setAttribute('aria-controls', panel.id);
    root.querySelector('.av-row').append(expand);
    let lines = [];
    let highlighted;
    function syncLyrics() {
      if (panel.hidden) return;
      const line = lines.findLast(entry => entry.time <= audio.currentTime);
      if (highlighted === line) return;
      highlighted?.node.removeAttribute('aria-current');
      highlighted = line;
      if (line) {
        line.node.setAttribute('aria-current', 'true');
        lyrics.scrollTop = line.node.offsetTop - lyrics.clientHeight / 2 + line.node.offsetHeight / 2;
      }
    }
    function setExpanded(value) {
      panel.hidden = !value;
      expand.setAttribute('aria-expanded', String(value));
      expand.title = value ? t('收起歌单和歌词') : t('展开歌单和歌词');
      expand.setAttribute('aria-label', expand.title);
      expand.textContent = value ? t('收起 ︿') : t('歌单 · 歌词 ﹀');
      if (value) syncLyrics();
    }
    setExpanded(false);
    document.addEventListener('languagechange', () => {
      setExpanded(!panel.hidden);
      label.textContent = !audio.hasAttribute('src') ? t('音频') : audio.ended ? t('播放结束') : audio.paused ? t('已暂停') : t('正在播放');
      if (lyrics.dataset.empty) lyrics.textContent = t('暂无歌词 · 可在歌曲旁放置同名 .lrc 文件');
    });
    expand.addEventListener('click', () => {
      setExpanded(panel.hidden);
      actions.resizeAudio(!panel.hidden);
    });
    audio.addEventListener('timeupdate', syncLyrics);
    async function readLyrics(id) {
      delete lyrics.dataset.empty;
      lyrics.textContent = t('正在读取…');
      let text = '';
      try { text = await actions.lyrics?.(id) || ''; } catch { /* Optional sidecar. */ }
      if (actions.currentItem()?.id !== id) return;
      lines = [];
      for (const row of text.split(/\r?\n/)) {
        const content = row.replace(/\[.*?\]/g, '').trim();
        if (!content) continue;
        for (const match of row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) {
          const node = document.createElement('p');
          node.textContent = content;
          lines.push({ time: Number(match[1]) * 60 + Number(match[2]), node });
        }
      }
      lines.sort((a, b) => a.time - b.time);
      lyrics.replaceChildren(...lines.map(line => line.node));
      if (!lines.length && !text.trim()) lyrics.dataset.empty = "true";
      if (!lines.length) lyrics.textContent = text.trim() || t('暂无歌词 · 可在歌曲旁放置同名 .lrc 文件');
      syncLyrics();
    }
    audio.addEventListener('play', () => { label.textContent = t('正在播放'); });
    audio.addEventListener('pause', () => { label.textContent = t('已暂停'); });
    audio.addEventListener('ended', () => { label.textContent = t('播放结束'); });

    return {
      ...transport,
      load(url) {
        transport.load(url);
        readLyrics(actions.currentItem().id);
      },
      collapse: () => setExpanded(false),
      expanded: () => !panel.hidden,
      setTracks(items, titleFor) {
        tracks.replaceChildren(...items.map(item => {
          const button = document.createElement('button');
          button.type = 'button';
          button.title = button.textContent = titleFor(item);
          if (item.id === actions.currentItem().id) button.setAttribute('aria-current', 'true');
          button.addEventListener('click', () => actions.playTrack(item.id));
          return button;
        }));
      },
      setTitle(name) { title.textContent = name; },
      clear() {
        lines = [];
        highlighted = null;
        lyrics.replaceChildren();
        tracks.replaceChildren();
        transport.clear();
        label.textContent = t('音频');
      },
      updateQueue(index, count, nextTitle) {
        transport.updateQueue(index, count);
        queue.textContent = count > 1 && index >= 0
          ? (i18n.en ? `Track ${index + 1} / ${count}${nextTitle ? ` · Next: ${nextTitle}` : ''}` : `第 ${index + 1} / ${count} 首${nextTitle ? ` · 下一首：${nextTitle}` : ''}`)
          : '';
      }
    };
  };
})();
