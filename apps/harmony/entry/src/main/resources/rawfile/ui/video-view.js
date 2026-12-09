(() => {
  window.createVideoView = (root, actions) => {
    const video = root.querySelector('video');
    const controls = root.querySelector('[data-controls]');
    const transport = window.createMediaTransport(video, controls, actions);
    const fullscreen = document.createElement('button');
    fullscreen.type = 'button';
    fullscreen.title = '全屏';
    fullscreen.setAttribute('aria-label', '全屏');
    fullscreen.textContent = '⛶';
    fullscreen.addEventListener('click', actions.fullscreen);
    controls.querySelector('.av-options').append(fullscreen);

    let hideTimer;
    let preview = new AbortController();
    function showControls() {
      clearTimeout(hideTimer);
      document.body.classList.remove('video-controls-hidden');
      if (!root.hidden && !video.paused && !document.activeElement?.closest('.player-header :focus-visible, .video-view .av-controls :focus-visible, .window-controls :focus-visible')) {
        hideTimer = setTimeout(() => document.body.classList.add('video-controls-hidden'), 2400);
      }
    }
    for (const event of ['play', 'pause', 'ended', 'error']) video.addEventListener(event, showControls);
    document.addEventListener('pointermove', () => { if (!root.hidden) showControls(); });
    document.addEventListener('focusin', () => { if (!root.hidden) showControls(); });
    document.addEventListener('focusout', () => { if (!root.hidden) queueMicrotask(showControls); });
    document.addEventListener('fullscreenchange', () => {
      const label = document.fullscreenElement ? '退出全屏' : '全屏';
      fullscreen.title = label;
      fullscreen.setAttribute('aria-label', label);
      if (!root.hidden) showControls();
    });
    video.addEventListener('click', (event) => {
      if (event.pointerType !== 'touch' && !document.body.classList.contains('video-controls-hidden')) transport.toggle();
      showControls();
    });
    video.addEventListener('dblclick', actions.fullscreen);

    return {
      ...transport,
      load(url, { autoplay }) {
        transport.load(url);
        if (!autoplay) video.addEventListener('loadedmetadata', () => {
          if (video.paused && video.currentTime === 0 && video.duration > 0) video.currentTime = Math.min(0.01, video.duration / 2);
        }, { once: true, signal: preview.signal });
      },
      clear() {
        preview.abort();
        preview = new AbortController();
        transport.clear();
        showControls();
      },
      keydown(event) {
        showControls();
        if (event.code === 'KeyF') actions.fullscreen();
        else return transport.keydown(event);
        return true;
      }
    };
  };
})();
