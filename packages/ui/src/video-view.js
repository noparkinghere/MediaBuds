(() => {
  const t = window.i18n.text;
  window.createVideoView = (root, actions) => {
    const video = root.querySelector('video');
    const viewport = root.querySelector('.video-viewport');
    const pane = root.parentElement;
    const tools = window.createMediaTools(actions);
    video.crossOrigin = 'anonymous';
    const frames = window.createVideoStepper(video, actions);
    actions.bindContextMenu(viewport, () => {
      const item = actions.currentItem();
      if (item?.kind !== 'video') return [];
      const frame = action => {
        const canvas = mediaTools.canvas(video.videoWidth, video.videoHeight);
        canvas.getContext('2d').drawImage(frames.image(), 0, 0);
        return tools.send(canvas, action);
      };
      const disabled = video.readyState < 2;
      return [
        { label: t('复制当前画面'), disabled, run: () => frame('copy') },
        { label: t('保存当前画面'), disabled, run: () => frame('save') },
        { label: t('上一帧'), hint: 'Alt+←', group: true, disabled, run: () => frames.step(-1) },
        { label: t('下一帧'), hint: 'Alt+→', disabled, run: () => frames.step(1) },
        mediaTools.jumpTo(video),
        { label: t('视频信息'), run: () => tools.details('视频信息', item, [
          ['分辨率', video.videoWidth + ' × ' + video.videoHeight],
          ['时长', mediaTools.formatTime(video.duration)],
          ['当前位置', mediaTools.formatTime(video.currentTime)]
        ]) },
        ...actions.windowActions(item),
        ...tools.files(item)
      ];
    });
    const controls = root.querySelector('[data-controls]');
    const transport = window.createMediaTransport(video, controls, actions);
    const fullscreen = document.createElement('button');
    fullscreen.type = 'button';
    fullscreen.title = '全屏';
    fullscreen.setAttribute('aria-label', '全屏');
    fullscreen.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg>';
    fullscreen.addEventListener('click', actions.fullscreen);
    const help = root.querySelector('#video-help');
    const info = document.createElement('button');
    info.type = 'button';
    info.title = '快捷键说明 (H)';
    info.setAttribute('aria-label', info.title);
    info.setAttribute('aria-haspopup', 'dialog');
    info.setAttribute('aria-controls', help.id);
    info.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.2"/></svg>';
    let resumeAfterHelp = false;
    function closeHelp() {
      help.close();
      if (resumeAfterHelp) transport.play();
      resumeAfterHelp = false;
    }
    function toggleHelp() {
      if (help.open) return closeHelp();
      endDrag();
      resumeAfterHelp = !video.paused && !video.ended;
      transport.pause();
      help.showModal();
      help.scrollTop = 0;
    }
    info.addEventListener('click', toggleHelp);
    help.addEventListener('cancel', event => {
      event.preventDefault();
      closeHelp();
    });
    help.addEventListener('click', event => {
      event.stopPropagation();
      closeHelp();
    });
    controls.querySelector('.av-options').append(info, fullscreen);

    let hideTimer;
    let preview = new AbortController();
    let zoom = 1;
    let pan = { x: 0, y: 0 };
    let drag;
    let dragFrame;
    let suppressClick = false;
    let lastSeek = -Infinity;

    function setZoom(next, event) {
      if (event) {
        const bounds = viewport.getBoundingClientRect();
        const anchor = { x: (event.clientX - bounds.left) / bounds.width - 0.5,
          y: (event.clientY - bounds.top) / bounds.height - 0.5 };
        const limit = (next - 1) / 2;
        const anchored = (axis) => Math.max(-limit, Math.min(limit, anchor[axis] - (anchor[axis] - pan[axis]) * next / zoom));
        pan = { x: anchored('x'), y: anchored('y') };
      } else pan = { x: 0, y: 0 };
      zoom = next;
      video.style.transform = zoom === 1 ? '' : `translate(${pan.x * 100}%, ${pan.y * 100}%) scale(${zoom})`;
      if (frames.image() !== video) frames.image().style.transform = video.style.transform;
    }
    viewport.addEventListener('wheel', (event) => {
      if (!event.deltaY || !video.hasAttribute('src')) return;
      event.preventDefault();
      if (event.ctrlKey) {
        const next = Math.max(1, Math.min(4, zoom * (event.deltaY < 0 ? 1.2 : 1 / 1.2)));
        if (Math.abs(next - zoom) > 0.0001) setZoom(next < 1.0001 ? 1 : next, event);
      } else transport.shiftVolume(event.deltaY < 0 ? 1 : -1);
    }, { passive: false });

    function endDrag(event) {
      if (!drag || (event?.pointerId !== undefined && drag.id !== event.pointerId)) return;
      cancelAnimationFrame(dragFrame);
      if (drag.moving) {
        if (event?.type === 'pointerup') actions.windowDrag('move', event.screenX, event.screenY);
        actions.windowDrag('end');
      }
      drag = undefined;
    }
    if (actions.windowDrag) {
      pane.addEventListener('pointerdown', (event) => {
        suppressClick = false;
        if (root.hidden || event.pointerType !== 'mouse' || event.button !== 0 ||
            !document.body.classList.contains('media-focus') || document.fullscreenElement ||
            event.target.closest('button, input, select, dialog')) return;
        endDrag();
        drag = { id: event.pointerId, x: event.screenX, y: event.screenY, moving: false };
        event.target.setPointerCapture(event.pointerId);
      });
      pane.addEventListener('pointermove', (event) => {
        if (!drag || drag.id !== event.pointerId) return;
        if (!(event.buttons & 1)) { endDrag(event); return; }
        if (!drag.moving) {
          if (Math.hypot(event.screenX - drag.x, event.screenY - drag.y) < 5) return;
          drag.moving = suppressClick = true;
          actions.windowDrag('start', drag.x, drag.y);
        }
        cancelAnimationFrame(dragFrame);
        dragFrame = requestAnimationFrame(() => actions.windowDrag('move', event.screenX, event.screenY));
      });
      for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) pane.addEventListener(name, endDrag);
      addEventListener('blur', endDrag);
    }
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
    let fitOnExit = false;
    function fitWindow() {
      if (!actions.api.compactWindow || root.hidden || !document.body.classList.contains('media-focus') ||
          !video.videoWidth || !video.videoHeight) return;
      // A different clip may be selected while the OS owns the fullscreen bounds.
      fitOnExit = Boolean(document.fullscreenElement);
      if (!fitOnExit) actions.api.compactWindow('video', { width: video.videoWidth, height: video.videoHeight })
        .catch(error => actions.notify(error.message));
    }
    video.addEventListener('loadedmetadata', fitWindow);
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && fitOnExit) fitWindow();
      const label = document.fullscreenElement ? t('退出全屏') : t('全屏');
      fullscreen.title = label;
      fullscreen.setAttribute('aria-label', label);
    });
    viewport.addEventListener('click', (event) => {
      if (suppressClick) { suppressClick = false; return; }
      if (event.pointerType === 'touch') showControls();
      else if (event.button === 0) transport.toggle();
    });
    viewport.addEventListener('dblclick', actions.fullscreen);

    function keydown(event) {
      if (event.ctrlKey || event.metaKey || event.isComposing) return false;
      const { code, key, repeat, shiftKey } = event;
      if (event.altKey) {
        if (shiftKey || (code !== 'ArrowLeft' && code !== 'ArrowRight')) return false;
        if (!repeat) frames.step(code === 'ArrowLeft' ? -1 : 1);
        return true;
      }
      if (code === 'ArrowLeft' || code === 'ArrowRight') {
        const direction = code === 'ArrowLeft' ? -1 : 1;
        if (shiftKey) {
          if (!repeat) actions.adjacent(direction, true);
        } else if (!repeat || performance.now() - lastSeek >= 100) {
          lastSeek = performance.now();
          frames.cancel();
          transport.shiftTime(direction * 5);
        }
        return true;
      }
      if (key === '>' || key === '<') { if (!repeat) transport.shiftRate(key === '>' ? 1 : -1); return true; }
      if (shiftKey) return false;
      switch (code) {
        case 'ArrowUp': transport.shiftVolume(1); return true;
        case 'ArrowDown': transport.shiftVolume(-1); return true;
        case 'Space': if (!repeat) transport.toggle(); return true;
        case 'KeyH': if (!repeat) toggleHelp(); return true;
        case 'Enter':
        case 'NumpadEnter':
        case 'KeyF': if (!repeat) actions.fullscreen(); return true;
        case 'KeyM': if (!repeat) transport.toggleMute(); return true;
        case 'KeyE': if (!repeat) actions.favorite(); return true;
        case 'KeyR':
          if (!repeat) {
            endDrag();
            transport.reset();
            setZoom(1);
            actions.resetVideoWindow();
          }
          return true;
        default:
          if (key !== '0' && key !== '1' && key !== '2') return false;
          if (!repeat) transport.setRate(key === '0' ? 0.5 : Number(key));
          return true;
      }
    }

    return {
      ...transport,
      showControls, fitWindow,
      load(url, { autoplay }) {
        transport.load(url);
        if (!autoplay) video.addEventListener('loadedmetadata', () => {
          if (video.paused && video.currentTime === 0 && video.duration > 0) video.currentTime = Math.min(0.01, video.duration / 2);
        }, { once: true, signal: preview.signal });
      },
      clear() {
        frames.cancel();
        fitOnExit = false;
        resumeAfterHelp = false;
        if (help.open) help.close();
        endDrag();
        suppressClick = false;
        setZoom(1);
        preview.abort();
        preview = new AbortController();
        transport.clear();
        showControls();
      },
      keydown
    };
  };
})();
