(() => {
  const t = window.i18n.text;
  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const total = Math.floor(seconds);
    const minutes = Math.floor(total / 60);
    const rest = String(total % 60).padStart(2, '0');
    return minutes >= 60 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
  }

  window.createMediaTransport = (media, controls, { adjacent, notify, currentItem, speedExporter }) => {
    controls.append(document.getElementById('av-controls-template').content.cloneNode(true));
    const action = (name) => controls.querySelector(`[data-action="${name}"]`);
    const seek = controls.querySelector('[data-input="seek"]');
    const volume = controls.querySelector('[data-input="volume"]');
    const current = controls.querySelector('[data-time="current"]');
    const duration = controls.querySelector('[data-time="duration"]');
    const speed = controls.querySelector('[data-input="speed"]');
    const exportSpeed = action('export-speed');
    exportSpeed.hidden = !speedExporter.available(media.localName);
    exportSpeed.disabled = true;
    let generation = 0;

    function updateTime() {
      const seekable = Number.isFinite(media.duration) && media.duration > 0;
      seek.disabled = !seekable;
      seek.value = seekable ? Math.round(media.currentTime / media.duration * 1000) : 0;
      current.textContent = formatTime(media.currentTime);
      duration.textContent = formatTime(media.duration);
      exportSpeed.disabled = !seekable;
    }
    function updatePlay() {
      const label = media.paused ? t('播放') : t('暂停');
      action('play').classList.toggle('is-playing', !media.paused);
      action('play').title = label;
      action('play').setAttribute('aria-label', label);
    }
    async function play() {
      if (!media.hasAttribute('src')) return;
      const request = generation;
      try { await media.play(); }
      catch (error) {
        if (request === generation && error.name !== 'AbortError' && !media.error)
          notify(t('无法开始播放，请使用播放按钮重试'));
      }
    }
    function toggle() {
      if (media.paused) play();
      else media.pause();
    }
    function shiftTime(seconds) {
      if (!seek.disabled) media.currentTime = Math.max(0, Math.min(media.duration, media.currentTime + seconds));
    }
    function setVolume(value) {
      media.volume = Math.max(0, Math.min(1, value));
      media.muted = false;
    }
    function setRate(rate) {
      if (media.localName === 'video') videoPreferences.changed(rate);
      speed.value = String(rate);
      media.defaultPlaybackRate = media.playbackRate = rate;
    }
    for (const event of ['timeupdate', 'durationchange', 'emptied']) media.addEventListener(event, updateTime);
    for (const event of ['play', 'pause', 'ended', 'emptied']) media.addEventListener(event, updatePlay);
    media.addEventListener('ended', () => { if (media.ended) adjacent(1, true, true); });
    media.addEventListener('error', () => {
      if (media.hasAttribute('src') && media.error) notify(t('该文件无法播放，请检查编码或原文件位置'));
    });
    function updateVolume() {
      volume.value = media.volume * 100;
      const label = media.muted ? t('取消静音') : t('静音');
      action('mute').textContent = media.muted ? t('已静音') : t('音量');
      action('mute').title = label;
      action('mute').setAttribute('aria-label', label);
      action('mute').setAttribute('aria-pressed', String(media.muted));
    }
    media.addEventListener('volumechange', updateVolume);
    document.addEventListener('languagechange', () => { updatePlay(); updateVolume(); });
    action('play').addEventListener('click', toggle);
    action('previous').addEventListener('click', () => adjacent(-1, true));
    action('next').addEventListener('click', () => adjacent(1, true));
    action('mute').addEventListener('click', () => { media.muted = !media.muted; });
    if (media.localName === 'video') {
      document.addEventListener('videoratechange', () => setRate(videoPreferences.get().rate));
    }
    speed.addEventListener('change', () => setRate(Number(speed.value)));
    exportSpeed.addEventListener('click', () => {
      const item = currentItem();
      if (item?.kind === media.localName && media.currentSrc)
        speedExporter.save(item, media.currentSrc, Number(speed.value));
    });
    seek.addEventListener('input', () => {
      if (!seek.disabled) media.currentTime = Number(seek.value) / 1000 * media.duration;
    });
    volume.addEventListener('input', () => setVolume(Number(volume.value) / 100));

    return {
      load(url) {
        if (media.localName === 'video') speed.value = String(videoPreferences.get().rate);
        media.defaultPlaybackRate = media.playbackRate = Number(speed.value);
        media.src = url;
      },
      clear() {
        generation++;
        media.pause();
        media.removeAttribute('src');
        media.load();
        updateTime();
        updatePlay();
      },
      play, toggle, shiftTime,
      pause() { media.pause(); },
      shiftVolume(step) { setVolume((Math.round(media.volume * 100) + step * 10) / 100); },
      toggleMute() { media.muted = !media.muted; },
      setRate,
      shiftRate(step) {
        const index = Math.max(0, Math.min(speed.options.length - 1, speed.selectedIndex + step));
        setRate(Number(speed.options[index].value));
      },
      reset() { setVolume(1); setRate(1); },
      rewind() {
        media.pause();
        if (media.readyState) media.currentTime = 0;
      },
      updateQueue(index, count) {
        action('previous').disabled = action('next').disabled = index < 0 || count < 2;
      },
      keydown(event) {
        if (event.code === 'Space') toggle();
        else if (event.code === 'ArrowLeft') shiftTime(-5);
        else if (event.code === 'ArrowRight') shiftTime(5);
        else return false;
        return true;
      }
    };
  };
})();
