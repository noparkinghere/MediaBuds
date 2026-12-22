(() => {
  const $ = id => document.getElementById(id);
  const t = i18n.text;
  const videoKey = 'mediabuds-video';
  const pendingKey = 'mediabuds-imported-defaults';
  const rate = $('video-rate');
  const remember = $('remember-rate');
  const multiWindow = $('video-multi-window');
  $('video-window-options').hidden = typeof window.mediaBuds?.openVideos !== 'function';
  for (const value of portable.rates) rate.add(new Option(value + '×', String(value)));
  function setVideo(value, persist = true) {
    if (persist) localStorage.setItem(videoKey, JSON.stringify(value));
    rate.value = String(value.rate);
    remember.checked = value.remember;
    multiWindow.checked = value.multiWindow !== false;
  }
  function readVideo() {
    try {
      const saved = JSON.parse(localStorage.getItem(videoKey));
      if (portable.rates.includes(saved?.rate) && typeof saved.remember === 'boolean') return saved;
    } catch { /* Storage unavailable or invalid. */ }
    return { rate: 1, remember: false, multiWindow: true };
  }
  setVideo(readVideo(), false);
  // Apply shared defaults to future opens without changing a peer's current speed.
  window.addEventListener('storage', event => {
    if (event.key === videoKey || event.key === null) setVideo(readVideo(), false);
  });
  function currentVideo() {
    return { rate: Number(rate.value), remember: remember.checked, multiWindow: multiWindow.checked };
  }
  function saveVideo(value) {
    try { setVideo(value); } catch { setVideo(value, false); }
  }
  function applySpeed() { document.dispatchEvent(new Event('videoratechange')); }
  rate.addEventListener('change', () => { saveVideo(currentVideo()); applySpeed(); });
  multiWindow.addEventListener('change', () => saveVideo(currentVideo()));
  remember.addEventListener('change', () => {
    const value = currentVideo();
    const video = document.querySelector('#video-view video');
    if (value.remember && video.hasAttribute('src') && portable.rates.includes(video.playbackRate))
      value.rate = video.playbackRate;
    saveVideo(value);
  });
  window.videoPreferences = {
    get: currentVideo,
    changed(value) {
      if (remember.checked && portable.rates.includes(value)) saveVideo({ ...currentVideo(), rate: value });
    }
  };

  const musicKey = 'mediabuds-music';
  let music = { mode: 'sequence', bands: [0, 0, 0, 0, 0] };
  try {
    const saved = JSON.parse(localStorage.getItem(musicKey));
    if (portable.validMusic(saved)) music = saved;
  } catch { /* Use the default order and unmodified sound. */ }
  window.musicPreferences = {
    get: () => ({ mode: music.mode, bands: [...music.bands] }),
    set(value, save = true) {
      if (!portable.validMusic(value)) return;
      music = { mode: value.mode, bands: [...value.bands] };
      if (save) {
        try { localStorage.setItem(musicKey, JSON.stringify(music)); } catch { /* Keep this session. */ }
      }
      document.dispatchEvent(new Event('musicpreferenceschange'));
    }
  };

  window.setupBackup = (api, themes, defaults) => {
    const method = $('backup-method');
    const secret = $('backup-secret');
    const preview = $('config-preview');
    const status = $('config-status');
    const reveal = $('show-secret');
    let candidate;
    let running = false;
    let revision = 0;
    function pending() {
      try {
        const value = JSON.parse(localStorage.getItem(pendingKey));
        return portable.validExtensions(value) ? value : null;
      } catch { return null; }
    }
    function discard() { localStorage.removeItem(pendingKey); }
    function labels() {
      $('secret-label').textContent = t(method.value === 'key' ? '备份密钥（43 个字符）' : '备份密码（12 至 256 个字符）');
      reveal.textContent = t(secret.type === 'text' ? '隐藏' : '显示');
      $('generate-key').hidden = method.value !== 'key';
    }
    function clear() {
      revision++;
      candidate = null;
      preview.hidden = true;
      secret.value = '';
      secret.type = 'password';
      status.textContent = '';
      labels();
    }
    method.addEventListener('change', clear);
    document.addEventListener('languagechange', labels);
    reveal.addEventListener('click', () => {
      secret.type = secret.type === 'text' ? 'password' : 'text';
      labels();
    });
    $('generate-key').addEventListener('click', () => {
      clear();
      secret.value = portable.generateKey();
      secret.type = 'text';
      secret.select();
      labels();
    });
    async function transfer(exporting) {
      if (running) return;
      if (defaults.busy()) { status.textContent = t('请等待默认应用检查完成。'); return; }
      const password = secret.value;
      const mode = method.value;
      if (!portable.validSecret(mode, password)) {
        status.textContent = t(mode === 'key' ? '请输入有效的备份密钥。' : '请输入 12 至 256 个字符的非空密码。');
        secret.focus();
        return;
      }
      const ticket = ++revision;
      candidate = null;
      preview.hidden = true;
      running = true;
      const controls = $('backup').querySelectorAll('button,input,select');
      controls.forEach(control => { control.disabled = true; });
      status.textContent = t('正在处理配置…');
      try {
        if (exporting) {
          const defaultApps = pending() ?? (defaults.available() ? (await api.loadDefaults()).selected : null);
          const envelope = await portable.seal({
            theme: document.documentElement.dataset.theme, language: document.documentElement.lang,
            features: { video: currentVideo(), music: musicPreferences.get(), defaultApps }
          }, mode, password, themes.has);
          if (ticket !== revision) return;
          const saved = await api.exportConfig(envelope);
          if (ticket === revision) status.textContent = saved ? t('配置已导出，请妥善保存解密凭据。') : '';
        } else {
          const file = await api.importConfig();
          if (ticket !== revision) return;
          if (!file) { status.textContent = ''; return; }
          const data = await portable.restore(file, mode, password, themes.has);
          if (ticket !== revision) return;
          candidate = data;
          const name = document.querySelector('#theme-grid [data-theme-mode="' + data.theme + '"]').textContent;
          const video = data.features.video;
          $('config-summary').textContent = ['MediaBuds ' + data.exportedWith, name,
            data.language === 'en' ? 'English' : '简体中文', video.rate + '×',
            t(video.remember ? '记住倍速' : '固定倍速'),
            ...(video.multiWindow === undefined ? [] : [t(video.multiWindow ? '允许视频多开' : '单窗口播放视频')]),
            ...(data.features.music ? [t('音乐播放模式与均衡器')] : []),
            ...(data.features.defaultApps === null ? [] : [t('默认应用') + ' · ' + data.features.defaultApps.length])
          ].join(' / ');
          status.textContent = '';
          preview.hidden = false;
          preview.scrollIntoView({ block: 'nearest' });
        }
      } catch {
        if (ticket === revision) status.textContent = t(exporting ? '配置导出失败，请检查保存位置和可用空间。' :
          '导入失败，请检查密码或密钥、文件完整性和配置版本。');
      } finally {
        running = false;
        controls.forEach(control => { control.disabled = false; });
      }
    }
    $('export-config').addEventListener('click', () => transfer(true));
    $('import-config').addEventListener('click', () => transfer(false));
    $('cancel-config').addEventListener('click', clear);
    $('restore-config').addEventListener('click', () => {
      if (!candidate || running || defaults.busy()) return;
      const data = candidate;
      // Backups made before window preferences were added keep the local choice.
      const video = { multiWindow: multiWindow.checked, ...data.features.video };
      const before = new Map();
      try {
        const entries = [
          ['mediabuds-theme', data.theme], ['mediabuds-language', data.language],
          [videoKey, JSON.stringify(video)]
        ];
        if (data.features.music) entries.push([musicKey, JSON.stringify(data.features.music)]);
        if (data.features.defaultApps !== null) entries.push([pendingKey, JSON.stringify(data.features.defaultApps)]);
        for (const [key, value] of entries) {
          before.set(key, localStorage.getItem(key));
          localStorage.setItem(key, value);
        }
      } catch {
        for (const [key, value] of before) {
          if (value === null) localStorage.removeItem(key);
          else localStorage.setItem(key, value);
        }
        status.textContent = t('无法保存配置，请检查本机存储。');
        return;
      }
      setVideo(video, false);
      if (data.features.music) musicPreferences.set(data.features.music, false);
      applySpeed();
      document.querySelector('#theme-grid [data-theme-mode="' + data.theme + '"]').click();
      document.querySelector('#general [data-language="' + data.language + '"]').click();
      clear();
      status.textContent = t('配置已恢复。');
      if (data.features.defaultApps !== null && defaults.available()) {
        defaults.refresh();
        document.querySelector('[data-page=defaults]').click();
      }
    });
    labels();
    return { pending, discard, clear };
  };
})();
