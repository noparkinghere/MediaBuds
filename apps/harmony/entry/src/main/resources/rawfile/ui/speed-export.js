(() => {
  const t = window.i18n.text;
  const formats = {
    audio: [['weba', 'audio/webm;codecs=opus']],
    video: [['webm', 'video/webm;codecs=vp8,opus']]
  };

  window.createSpeedExporter = (api, notify) => {
    const dialog = document.getElementById('speed-export');
    const status = document.getElementById('speed-export-status');
    const progress = document.getElementById('speed-export-progress');
    const cancel = document.getElementById('cancel-speed-export');
    let running = null;
    const available = typeof api.beginSpeedExport === 'function' && typeof MediaRecorder === 'function' &&
      typeof HTMLMediaElement.prototype.captureStream === 'function';
    const formatFor = kind => available && formats[kind].find(([, mime]) => MediaRecorder.isTypeSupported(mime));

    cancel.addEventListener('click', () => running?.abort());
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      running?.abort();
    });

    return {
      available: kind => Boolean(formatFor(kind)),
      async save(item, source, rate) {
        const format = formatFor(item.kind);
        if (!format || running) return;
        const [extension, mimeType] = format;
        const job = new AbortController();
        running = job;
        const media = document.createElement(item.kind === 'video' ? 'video' : 'audio');
        let token;
        let stream;
        let recorder;
        try {
          token = await api.beginSpeedExport(item.id, rate, extension);
          if (!token) return;
          cancel.disabled = false;
          progress.value = 0;
          status.textContent = (i18n.en ? `Processing ${item.name} at ${rate}×` : `正在以 ${rate}× 处理 ${item.name}`);
          dialog.showModal();
          media.crossOrigin = 'anonymous';
          media.muted = true;
          media.playsInline = true;
          media.preload = 'auto';
          media.defaultPlaybackRate = rate;
          media.playbackRate = rate;
          media.preservesPitch = true;
          const ready = new Promise((resolve, reject) => {
            media.addEventListener('loadeddata', resolve, { once: true });
            media.addEventListener('error', () => reject(new Error(t('无法读取原始媒体文件'))), { once: true });
            job.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true });
          });
          media.src = source;
          await ready;
          if (!Number.isFinite(media.duration) || media.duration <= 0) throw new Error(t('无法读取媒体时长'));
          stream = media.captureStream();
          if (!stream.getTracks().length) throw new Error(t('无法捕获媒体轨道'));
          recorder = new MediaRecorder(stream, { mimeType });
          let pending = Promise.resolve();
          let failed;
          let bytes = 0;
          const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
          const stopped = new Promise(resolve => recorder.addEventListener('stop', resolve, { once: true }));
          const fail = error => { failed = error; stop(); };
          recorder.addEventListener('error', ({ error }) => fail(new Error(`${i18n.en ? 'Encoding failed' : '编码倍速文件失败'}${error?.message ? `（${error.message}）` : ''}`)));
          recorder.addEventListener('dataavailable', ({ data }) => {
            if (!data.size || failed || job.signal.aborted) return;
            bytes += data.size;
            pending = pending.then(async () => {
              if (!failed && !job.signal.aborted) await api.appendSpeedExport(token, await data.arrayBuffer());
            }).catch(fail);
          });
          media.addEventListener('timeupdate', () => { progress.value = media.currentTime / media.duration; });
          media.addEventListener('ended', stop, { once: true });
          media.addEventListener('error', () => fail(new Error(t('读取媒体时发生错误'))), { once: true });
          job.signal.addEventListener('abort', stop, { once: true });
          recorder.start(1000);
          await media.play();
          await stopped;
          await pending;
          if (job.signal.aborted) return;
          if (failed) throw failed;
          if (!bytes || !media.ended) throw new Error(t('倍速文件未能完整编码'));
          cancel.disabled = true;
          const saved = await api.finishSpeedExport(token, true);
          token = null;
          if (saved) notify(t('倍速文件已保存'));
        } catch (error) {
          if (!job.signal.aborted) notify(error.message);
        } finally {
          media.pause();
          if (recorder && recorder.state !== 'inactive') recorder.stop();
          stream?.getTracks().forEach(track => track.stop());
          media.removeAttribute('src');
          media.load();
          if (token) await api.finishSpeedExport(token, false).catch(() => {});
          if (dialog.open) dialog.close();
          running = null;
        }
      }
    };
  };
})();
