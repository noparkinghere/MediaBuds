(() => {
  const t = window.i18n.text;
  window.createImageView = (root, actions) => {
    const { adjacent, fullscreen, notify } = actions;
    const viewport = root.querySelector('#photo-viewport');
    const photo = root.querySelector('#photo');
    const scaleLabel = root.querySelector('#photo-scale');
    const fit = root.querySelector('#photo-fit');
    const actual = root.querySelector('#photo-actual');
    const dimensions = root.querySelector('#photo-dimensions');
    const position = root.querySelector('#photo-position');
    const slideshow = root.querySelector('#photo-slideshow');
    const interval = root.querySelector('#slide-interval');
    const previous = root.querySelector('[data-action="previous"]');
    const next = root.querySelector('[data-action="next"]');
    const intervals = [3, 5, 8, 12];
    let intervalIndex = 1;
    let timer;
    let scale = null;
    let rotation = 0;
    let flipX = 1, flipY = 1;
    photo.crossOrigin = 'anonymous';
    let pan = { x: 0, y: 0 };
    const pointers = new Map();
    let gesture;

    function imageSize() {
      return rotation % 180
        ? { width: photo.naturalHeight, height: photo.naturalWidth }
        : { width: photo.naturalWidth, height: photo.naturalHeight };
    }
    function fittedScale() {
      const { width, height } = imageSize();
      if (!width || !height) return 1;
      return Math.min(Math.max(1, viewport.clientWidth - 24) / width, Math.max(1, viewport.clientHeight - 24) / height, 1);
    }
    function draw() {
      if (!photo.naturalWidth || !photo.naturalHeight || root.hidden) return;
      const zoom = scale ?? fittedScale();
      const { width, height } = imageSize();
      // Leave a grab area visible even when the fitted photo is dragged to an edge.
      const limit = (size, frame) => Math.max(0, (size * zoom + frame) / 2 - Math.min(64, size * zoom, frame));
      const limitX = limit(width, viewport.clientWidth);
      const limitY = limit(height, viewport.clientHeight);
      pan.x = Math.max(-limitX, Math.min(limitX, pan.x));
      pan.y = Math.max(-limitY, Math.min(limitY, pan.y));
      photo.style.width = `${photo.naturalWidth}px`;
      photo.style.height = `${photo.naturalHeight}px`;
      photo.style.transform = `translate(-50%, -50%) translate(${pan.x}px, ${pan.y}px) scale(${flipX}, ${flipY}) rotate(${rotation}deg) scale(${zoom})`;
      scaleLabel.textContent = `${Math.max(1, Math.round(zoom * 100))}%`;
      fit.setAttribute('aria-pressed', String(scale === null));
      actual.setAttribute('aria-pressed', String(scale === 1));
      dimensions.textContent = `${photo.naturalWidth} × ${photo.naturalHeight}`;
      viewport.classList.toggle('can-pan', limitX > 0 || limitY > 0);
    }
    function setScale(value, anchor) {
      const old = scale ?? fittedScale();
      scale = value === null ? null : Math.max(Math.min(0.05, fittedScale()), Math.min(8, value));
      if (anchor && scale !== null) {
        const rect = viewport.getBoundingClientRect();
        const x = anchor.clientX - rect.left - rect.width / 2;
        const y = anchor.clientY - rect.top - rect.height / 2;
        pan = { x: x - (x - pan.x) * scale / old, y: y - (y - pan.y) * scale / old };
      } else if (value === null || value === 1) pan = { x: 0, y: 0 };
      draw();
    }
    function stop() {
      clearInterval(timer);
      timer = undefined;
      slideshow.setAttribute('aria-pressed', 'false');
      slideshow.textContent = t('幻灯片');
    }
    function play() {
      if (next.disabled) return;
      stop();
      timer = setInterval(() => {
        if (!tools.busy() && !document.querySelector('dialog[open], #item-menu:not(.hidden)')) adjacent(1, true);
      }, intervals[intervalIndex] * 1000);
      slideshow.setAttribute('aria-pressed', 'true');
      slideshow.textContent = t('暂停');
    }
    document.addEventListener('languagechange', () => {
      slideshow.textContent = timer ? t('暂停') : t('幻灯片');
      interval.textContent = t(`${intervals[intervalIndex]} 秒`);
    });
    function toggle() { if (timer) stop(); else play(); }
    function browse(step) { adjacent(step, Boolean(timer)); }
    function rotate(step = 90) {
      rotation = (rotation + step * flipX * flipY + 360) % 360;
      pan = { x: 0, y: 0 };
      draw();
    }
    const tools = window.createPhotoTools(actions, {
      photo, viewport, rotate,
      orientation: () => ({ ...imageSize(), flipX, flipY, rotation }),
      flip(axis) {
        if (axis === 'x') flipX *= -1; else flipY *= -1;
        draw();
      },
      fitAxis(axis) {
        pan = { x: 0, y: 0 };
        setScale(axis === 'x' ? viewport.clientWidth / imageSize().width : viewport.clientHeight / imageSize().height);
      },
      reset() {
        rotation = 0;
        flipX = flipY = 1;
        setScale(null);
      }
    });
    actions.bindContextMenu(viewport, event => tools.menu(event));
    root.querySelector('#photo-edit').addEventListener('click', () => tools.edit());
    const more = root.querySelector('#photo-tools');
    more.addEventListener('click', () => mediaTools.menuFor(more, actions, tools.menu()));
    photo.addEventListener('load', draw);
    photo.addEventListener('error', () => {
      if (!photo.hasAttribute('src')) return;
      stop();
      notify(t('图片无法显示，请检查原文件和设备的解码支持'));
    });
    new ResizeObserver(draw).observe(viewport);
    fit.addEventListener('click', () => setScale(null));
    actual.addEventListener('click', () => setScale(1));
    root.querySelector('#photo-zoom-in').addEventListener('click', () => setScale((scale ?? fittedScale()) * 1.25));
    root.querySelector('#photo-zoom-out').addEventListener('click', () => setScale((scale ?? fittedScale()) / 1.25));
    root.querySelector('#photo-rotate').addEventListener('click', () => rotate());
    root.querySelector('[data-action="fullscreen"]').addEventListener('click', fullscreen);
    previous.addEventListener('click', () => browse(-1));
    next.addEventListener('click', () => browse(1));
    slideshow.addEventListener('click', toggle);
    interval.addEventListener('click', () => {
      intervalIndex = (intervalIndex + 1) % intervals.length;
      interval.textContent = t(`${intervals[intervalIndex]} 秒`);
      if (timer) play();
    });
    viewport.addEventListener('wheel', (event) => {
      event.preventDefault();
      setScale((scale ?? fittedScale()) * (event.deltaY < 0 ? 1.15 : 1 / 1.15), event);
    }, { passive: false });
    viewport.addEventListener('dblclick', (event) => setScale(scale === null ? 1 : null, event));

    const point = (event) => ({ x: event.clientX, y: event.clientY });
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    viewport.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || pointers.size >= 2) return;
      viewport.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, point(event));
      if (pointers.size === 1) gesture = { start: point(event), pan: { ...pan }, swipe: true };
      else gesture = { distance: distance(...pointers.values()), scale: scale ?? fittedScale() };
    });
    viewport.addEventListener('pointermove', (event) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, point(event));
      if (pointers.size === 2 && gesture.distance) {
        const [a, b] = pointers.values();
        setScale(gesture.scale * distance(a, b) / gesture.distance, { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
      } else if (gesture.start && (scale !== null || event.pointerType === 'mouse')) {
        pan = { x: gesture.pan.x + event.clientX - gesture.start.x, y: gesture.pan.y + event.clientY - gesture.start.y };
        draw();
      }
    });
    function releasePointer(event) {
      if (!pointers.delete(event.pointerId)) return;
      if (pointers.size) {
        const [start] = pointers.values();
        gesture = { start, pan: { ...pan }, swipe: false };
      } else {
        const start = gesture?.swipe && gesture.start;
        gesture = undefined;
        if (event.type !== 'pointerup' || !start || scale !== null || event.pointerType !== 'touch') return;
        const dx = event.clientX - start.x;
        if (Math.abs(dx) > 70 && Math.abs(event.clientY - start.y) < Math.abs(dx)) browse(dx < 0 ? 1 : -1);
      }
    }
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) viewport.addEventListener(event, releasePointer);

    let hideTimer;
    function showControls() {
      clearTimeout(hideTimer);
      document.body.classList.remove('photo-idle');
      if (!root.hidden && document.body.classList.contains('media-focus')) {
        hideTimer = setTimeout(() => {
          if (!root.hidden && !document.activeElement?.matches('button:focus-visible,select:focus-visible'))
            document.body.classList.add('photo-idle');
        }, 2300);
      }
    }
    for (const name of ['pointermove', 'pointerdown', 'focusin'])
      document.addEventListener(name, () => { if (!root.hidden) showControls(); });
    return {
      showControls,
      command: tools.command, gallery: tools.gallery,
      load(url) { photo.src = url; showControls(); },
      setTitle(name) { photo.alt = name; },
      clear() {
        clearTimeout(hideTimer);
        document.body.classList.remove('photo-idle');
        stop();
        tools.clear();
        flipX = flipY = 1;
        photo.removeAttribute('src');
        photo.removeAttribute('style');
        scale = null;
        rotation = 0;
        pan = { x: 0, y: 0 };
        pointers.clear();
        gesture = undefined;
        scaleLabel.textContent = '—';
        fit.setAttribute('aria-pressed', 'true');
        actual.setAttribute('aria-pressed', 'false');
        dimensions.textContent = '';
        viewport.classList.remove('can-pan');
      },
      play, rewind: stop,
      updateQueue(index, count) {
        previous.disabled = next.disabled = slideshow.disabled = interval.disabled = index < 0 || count < 2;
        if (slideshow.disabled) stop();
        position.textContent = index < 0 ? '' : `${index + 1} / ${count}`;
      },
      keydown(event) {
        if (event.code === 'Space') toggle();
        else if (event.code === 'ArrowLeft') browse(-1);
        else if (event.code === 'ArrowRight') browse(1);
        else if (event.code === 'KeyF') fullscreen();
        else return false;
        return true;
      }
    };
  };
})();
