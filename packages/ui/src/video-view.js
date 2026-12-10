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
      if (!root.hidden && document.body.classList.contains('media-focus') &&
          !document.activeElement?.matches('.player-header :focus-visible, .video-view .av-controls :focus-visible, .window-controls :focus-visible')) {
        hideTimer = setTimeout(() => document.body.classList.add('video-controls-hidden'), 2000);
      }
    }
    document.addEventListener('pointermove', () => { if (!root.hidden) showControls(); });
    document.addEventListener('focusin', (event) => {
      if (!root.hidden && event.target.matches(':focus-visible') && event.target !== root.parentElement) showControls();
    });
    document.addEventListener('focusout', (event) => {
      if (!root.hidden && event.target.closest('.player-header, .video-view .av-controls, .window-controls'))
        queueMicrotask(showControls);
    });
    document.addEventListener('fullscreenchange', () => {
      const label = document.fullscreenElement ? '退出全屏' : '全屏';
      fullscreen.title = label;
      fullscreen.setAttribute('aria-label', label);
    });
    video.addEventListener('click', (event) => {
      if (event.pointerType === 'touch') showControls();
      else if (!document.body.classList.contains('video-controls-hidden')) transport.toggle();
    });
    video.addEventListener('dblclick', actions.fullscreen);

    return {
      ...transport,
      showControls,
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
        if (event.code === 'KeyF') actions.fullscreen();
        else return transport.keydown(event);
        return true;
      }
    };
  };
})();
