(() => {
  const t = window.i18n.text;
  const recorders = {
    audio: { weba: 'audio/webm;codecs=opus' },
    video: { mp4: 'video/mp4;codecs=avc1,mp4a.40.2', webm: 'video/webm;codecs=vp8,opus' }
  };
  const canRecord = typeof MediaRecorder === 'function' && typeof HTMLMediaElement.prototype.captureStream === 'function';
  const recordingFormats = kind => Object.keys(recorders[kind]).filter(ext =>
    canRecord && MediaRecorder.isTypeSupported(recorders[kind][ext]));
  const formatName = extension => extension === 'webm' ? 'WebM' : extension.toUpperCase();

  window.createSpeedExporter = (api, notify) => {
    const byId = id => document.getElementById(id);
    const dialog = byId('speed-export');
    const status = byId('speed-export-status');
    const progress = byId('speed-export-progress');
    const cancel = byId('cancel-speed-export');
    const options = byId('video-export-options');
    const format = byId('video-export-format');
    const save = byId('save-video');
    let running = null;

    cancel.addEventListener('click', () => running?.abort());
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      if (!cancel.disabled) running?.abort();
    });

    async function chooseVideo(item, url, rate, duration, signal) {
      status.textContent = t('正在检查可用格式…');
      dialog.showModal();
      let plan;
      try {
        const library = await window.loadVideoIndex();
        signal.throwIfAborted();
        plan = await library.prepareExport(url, item.size, signal, mediaTags.readRange, rate);
      } catch {
        // If this container has no readable packet index, fall back to capture
        // on devices that can play and record it through the media element.
        signal.throwIfAborted();
      }
      signal.throwIfAborted();
      const supported = new Set([...(plan?.formats || []), ...recordingFormats('video')]);
      const extensions = ['mp4', 'mov', 'mkv', 'webm'].filter(ext => supported.has(ext));
      if (!extensions.length) throw new Error(t('此设备无法保存该视频，请尝试其他文件'));
      format.replaceChildren(...extensions.map(ext => new Option(formatName(ext), ext)));
      byId('video-export-rate').textContent = rate + '×';
      byId('video-export-duration').textContent = Number.isFinite(duration) && duration > 0
        ? mediaTools.formatTime(Math.max(1, Math.round(duration / rate))) : '—';
      options.hidden = save.hidden = false;
      status.textContent = t('按当前速度保存整段视频，原文件保持不变。');
      format.focus();
      const extension = await new Promise(resolve => {
        save.addEventListener('click', () => resolve(format.value), { once: true, signal });
        signal.addEventListener('abort', () => resolve(null), { once: true });
      });
      signal.throwIfAborted();
      return { extension, plan: plan?.formats.includes(extension) ? plan : null };
    }

    return {
      available: kind => typeof api.beginSpeedExport === 'function' &&
        (kind === 'video' || recordingFormats(kind).length > 0),
      async save(item, url, rate, duration) {
        if (running) return;
        const job = new AbortController();
        const { signal } = job;
        running = job;
        const video = item.kind === 'video';
        let token;
        try {
          cancel.disabled = false;
          options.hidden = save.hidden = progress.hidden = true;
          byId('speed-export-title').textContent = t(video ? '保存视频' : '保存音频');
          byId('export-file-name').textContent = item.name;
          const { extension, plan } = video ? await chooseVideo(item, url, rate, duration, signal)
            : { extension: recordingFormats('audio')[0] };
          options.hidden = save.hidden = true;
          status.textContent = t('正在准备保存…');
          token = await api.beginSpeedExport(item.id, rate, extension);
          if (!token) return;
          signal.throwIfAborted();
          progress.hidden = false;
          progress.removeAttribute('value');
          const summary = formatName(extension) + ' · ' + rate + '×';
          status.textContent = summary;
          if (!dialog.open) dialog.showModal();
          cancel.focus();
          const update = time => {
            if (!Number.isFinite(duration) || duration <= 0) return;
            const percent = Math.max(0, Math.min(99, Math.floor(time / duration * 100)));
            if (progress.hasAttribute('value') && percent <= Math.round(progress.value * 100)) return;
            progress.value = percent / 100;
            status.textContent = summary + ' · ' + percent + '%';
          };
          let writing = false;
          const write = (bytes, position) => {
            writing = true;
            return api.appendSpeedExport(token, bytes, position);
          };
          const capture = () => record(item.kind, url, rate, recorders[item.kind][extension], signal, write, update);
          if (plan) {
            try { await plan.convert(extension, write, update); }
            catch (error) {
              signal.throwIfAborted();
              // A fallback must never append a second container to a partial file.
              if (!writing && recordingFormats('video').includes(extension)) {
                status.textContent = t('正在按播放速度转换…');
                await capture();
              } else {
                console.warn('Video export failed', error.stack || error.message);
                throw new Error(t('视频保存失败，请检查可用空间或选择其他格式'));
              }
            }
          } else await capture();
          signal.throwIfAborted();
          progress.value = 1;
          cancel.disabled = true;
          status.textContent = t('正在写入文件…');
          const saved = await api.finishSpeedExport(token, true);
          token = null;
          if (saved) notify(t(video ? '视频已保存' : '音频已保存'));
        } catch (error) {
          if (!signal.aborted) notify(error.message);
        } finally {
          job.abort();
          if (token) await api.finishSpeedExport(token, false).catch(() => {});
          if (dialog.open) dialog.close();
          running = null;
        }
      }
    };
  };

  async function record(kind, url, rate, mimeType, signal, write, update) {
    const media = document.createElement(kind);
    let stream, recorder;
    try {
      media.crossOrigin = 'anonymous';
      media.muted = true;
      media.playsInline = true;
      media.preload = 'auto';
      media.defaultPlaybackRate = media.playbackRate = rate;
      media.preservesPitch = true;
      const ready = new Promise((resolve, reject) => {
        media.addEventListener('loadeddata', resolve, { once: true });
        media.addEventListener('error', () => reject(new Error(t('无法读取原始媒体文件'))), { once: true });
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
      media.src = url;
      await ready;
      signal.throwIfAborted();
      stream = media.captureStream();
      if (!(kind === 'video' ? stream.getVideoTracks() : stream.getAudioTracks()).length)
        throw new Error(t('无法捕获媒体轨道'));
      recorder = new MediaRecorder(stream, { mimeType });
      let pending = Promise.resolve(), failed, bytes = 0;
      const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
      const stopped = new Promise(resolve => recorder.addEventListener('stop', resolve, { once: true }));
      const fail = error => { failed = error; stop(); };
      recorder.addEventListener('error', () => fail(new Error(t('媒体文件未能完整编码'))));
      recorder.addEventListener('dataavailable', ({ data }) => {
        if (!data.size || failed || signal.aborted) return;
        bytes += data.size;
        pending = pending.then(async () => {
          if (!failed && !signal.aborted) await write(await data.arrayBuffer());
        }).catch(fail);
      });
      media.addEventListener('timeupdate', () => update(media.currentTime));
      media.addEventListener('ended', stop, { once: true });
      media.addEventListener('error', () => fail(new Error(t('读取媒体时发生错误'))), { once: true });
      signal.addEventListener('abort', stop, { once: true });
      recorder.start(1000);
      await media.play();
      await stopped;
      await pending;
      signal.throwIfAborted();
      if (failed) throw failed;
      if (!bytes || !media.ended) throw new Error(t('媒体文件未能完整编码'));
    } finally {
      media.pause();
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      stream?.getTracks().forEach(track => track.stop());
      media.removeAttribute('src');
      media.load();
    }
  }
})();
