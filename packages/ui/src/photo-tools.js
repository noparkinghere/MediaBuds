(() => {
  const { element, button, openTool, canvas } = window.mediaTools;
  const t = window.i18n.text;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  // Crop coordinates are expressed in oriented source pixels. Window position and zoom
  // are deliberately excluded from the exported bitmap.
  function paint(target, photo, pose, crop, adjustments = {}) {
    const ctx = target.getContext('2d');
    if (!ctx) throw new Error(t('尺寸超出限制，请先裁剪或缩小图片'));
    ctx.save();
    ctx.clearRect(0, 0, target.width, target.height);
    if (adjustments.format === 'jpg') {
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, target.width, target.height);
    }
    ctx.imageSmoothingQuality = 'high';
    if (adjustments.light !== undefined) {
      ctx.filter = 'brightness(' + adjustments.light + '%) contrast(' + adjustments.contrast +
        '%) saturate(' + adjustments.saturation + '%)';
    }
    ctx.scale(target.width / crop.w, target.height / crop.h);
    ctx.translate(pose.width / 2 - crop.x, pose.height / 2 - crop.y);
    ctx.scale(pose.flipX, pose.flipY);
    ctx.rotate(pose.rotation * Math.PI / 180);
    ctx.drawImage(photo, -photo.naturalWidth / 2, -photo.naturalHeight / 2);
    ctx.restore();
    return target;
  }

  function full(pose) { return { x: 0, y: 0, w: pose.width, h: pose.height }; }
  function pixel(photo, pose, point) {
    if (!point) return;
    const rect = photo.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.floor((point.clientX - rect.left) * pose.width / rect.width);
    const y = Math.floor((point.clientY - rect.top) * pose.height / rect.height);
    if (x < 0 || x >= pose.width || y < 0 || y >= pose.height) return;
    const ctx = paint(canvas(1, 1), photo, pose, { x, y, w: 1, h: 1 }).getContext('2d');
    const values = [...ctx.getImageData(0, 0, 1, 1).data];
    if (values[3] === 255) values.pop();
    return '#' + values.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function histogram(photo, pose) {
    const scale = Math.min(1, 512 / Math.max(pose.width, pose.height));
    const sample = canvas(Math.max(1, Math.round(pose.width * scale)), Math.max(1, Math.round(pose.height * scale)));
    const pixels = paint(sample, photo, pose, full(pose)).getContext('2d')
      .getImageData(0, 0, sample.width, sample.height).data;
    const channels = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    for (let i = 0; i < pixels.length; i += 4) {
      if (!pixels[i + 3]) continue;
      for (let c = 0; c < 3; c++) channels[c][pixels[i + c]] += pixels[i + 3];
    }
    const peak = Math.max(1, ...channels[0], ...channels[1], ...channels[2]);
    const figure = element('figure', 'photo-histogram');
    const graph = canvas(512, 108);
    const ctx = graph.getContext('2d');
    ctx.globalCompositeOperation = 'lighter';
    for (let c = 0; c < 3; c++) {
      ctx.fillStyle = ['#ec3e50a6', '#37d977a6', '#419bffa6'][c];
      for (let i = 0; i < 256; i++) {
        const h = Math.sqrt(channels[c][i] / peak) * graph.height;
        ctx.fillRect(i * 2, graph.height - h, 2, h);
      }
    }
    figure.append(element('figcaption', '', t('RGB 直方图 · 采样预览')), graph);
    return figure;
  }

  async function metadata(url, item, signal) {
    const data = await mediaTags.photo(url, item, signal);
    if (!data) return [];
    const speed = data.ExposureTime;
    return [
      ['拍摄时间', data.DateTimeOriginal?.toLocaleString()],
      ['相机', [data.Make, data.Model].filter(Boolean).join(' ')],
      ['镜头', data.LensModel],
      ['焦距', data.FocalLength && data.FocalLength + ' mm'],
      ['光圈', data.FNumber && 'ƒ/' + data.FNumber],
      ['快门', speed && (speed < 1 ? '1/' + Math.round(1 / speed) : speed) + ' s'],
      ['ISO', data.ISO], ['色彩空间', data.ColorSpace], ['软件', data.Software]
    ];
  }

  window.createPhotoTools = (actions, view) => {
    const { api, currentItem, notify, queueItems } = actions;
    const { photo, viewport, orientation } = view;
    const tools = window.createMediaTools(actions);
    let pending = 0;
    function ready() { return photo.complete && photo.naturalWidth > 0 && currentItem()?.kind === 'image'; }
    async function perform(task) {
      if (pending) return;
      ++pending;
      try { await task(); }
      catch (error) { notify(error.name === 'SecurityError' ? t('无法读取图片像素') : t(error.message)); }
      finally { --pending; }
    }
    function picture(action) {
      return perform(() => {
        const pose = orientation();
        return tools.send(paint(canvas(pose.width, pose.height), photo, pose, full(pose)), action);
      });
    }
    function info() {
      const item = currentItem();
      const url = photo.src;
      let chart;
      try { if (ready()) chart = histogram(photo, orientation()); } catch { /* Details remain usable without pixel access. */ }
      return tools.details('图片信息', item, [
        ['分辨率', photo.naturalWidth + ' × ' + photo.naturalHeight],
        ['像素', (photo.naturalWidth * photo.naturalHeight / 1e6).toFixed(2) + ' MP'],
        ['文件格式', item.name.split('.').pop().toUpperCase()]
      ], signal => metadata(url, item, signal), chart);
    }
    function printPicture() {
      const pose = orientation();
      document.getElementById('print-photo')?.remove();
      const output = paint(canvas(pose.width, pose.height), photo, pose, full(pose));
      output.id = 'print-photo';
      document.body.append(output);
      const clean = () => output.remove();
      window.addEventListener('afterprint', clean, { once: true });
      try { window.print(); }
      catch (error) { clean(); throw error; }
    }
    function menu(event) {
      const item = currentItem();
      if (item?.kind !== 'image') return [];
      const disabled = !ready();
      const pose = orientation();
      let color;
      try { if (!disabled) color = pixel(photo, pose, event); } catch { /* Pixel access is optional. */ }
      const entries = [
        { label: t('复制图片'), hint: 'Ctrl+C', disabled, run: () => picture('copy') },
        { label: t('另存为 PNG'), hint: 'Ctrl+S', disabled, run: () => picture('save') },
        { label: t('裁剪与调整'), disabled, run: () => editor(photo, pose, tools) },
        { label: t('图片信息'), run: info }
      ];
      if (api.mediaFile && typeof window.print === 'function') entries.push({ label: t('打印图片'), disabled, run: printPicture });
      if (color) entries.push({ label: t('复制此处颜色'), hint: color, run: () => tools.copy(color) });
      const count = queueItems().length;
      entries.push(
        { label: t('缩略图浏览'), group: true, disabled: !count, run: () => gallery(actions, false) },
        { label: t('并排对比'), disabled: count < 2, run: () => gallery(actions, true) });
      if (api.mediaFile) entries.push({
        label: t('导入同目录图片'), run: () => perform(() => actions.importSiblings(item.id))
      });
      const views = [
        ['顺时针旋转 90 度', () => view.rotate()], ['逆时针旋转', () => view.rotate(-90)],
        ['水平翻转', () => view.flip('x')], ['垂直翻转', () => view.flip('y')],
        ['适应宽度', () => view.fitAxis('x')], ['适应高度', () => view.fitAxis('y')],
        ['复位视图', view.reset]
      ];
      const backgrounds = ['', 'grid', 'white', 'black'];
      const files = tools.files(item);
      if (api.mediaFile) files.push({
        label: t('另存原始文件'), run: () => perform(async () => {
          if (await api.mediaFile(item.id, 'original')) notify(t('已保存副本'));
        })
      });
      entries.push(
        { label: t('旋转、翻转与缩放'), group: true, disabled,
          children: views.map(([label, run]) => ({ label: t(label), run })) },
        { label: t('切换背景'), children: ['默认', '棋盘格', '白色', '黑色'].map((name, i) => ({
          label: t(name), hint: (viewport.dataset.background || '') === backgrounds[i] ? '✓' : '',
          run: () => { viewport.dataset.background = backgrounds[i]; }
        })) },
        api.mediaFile ? { label: t('原文件'), children: files } : files[0]);
      return entries;
    }
    function command(event) {
      if (!ready() || event.shiftKey || event.altKey || !(event.ctrlKey || event.metaKey)) return false;
      if (event.code === 'KeyC' && !window.getSelection()?.toString()) {
        if (!event.repeat) picture('copy');
      } else if (event.code === 'KeyS') {
        if (!event.repeat) picture('save');
      } else return false;
      return true;
    }
    return {
      menu, command, busy: () => pending > 0,
      clear() {
        document.getElementById('print-photo')?.remove();
        delete viewport.dataset.background;
        document.querySelector('dialog.media-tool[open]')?.close();
      }
    };
  };

  function gallery(actions, compare) {
    const { api, mediaTitle, currentItem, queueItems, pick } = actions;
    const items = queueItems();
    const current = currentItem();
    if (!items.length) return;
    if (compare && !items.some(item => item.id === current.id)) items.unshift(current);
    const selected = Math.max(0, items.findIndex(item => item.id === current.id));
    const { dialog, body, footer, status, signal } = openTool(compare ? '并排对比' : '缩略图浏览', 'photo-gallery');
    async function load(img, item) {
      img.removeAttribute('src');
      img.dataset.mediaId = item.id;
      img.alt = img.title = mediaTitle(item);
      try {
        const url = await api.mediaUrl(item.id);
        if (!signal.aborted && img.dataset.mediaId === item.id) img.src = url;
      } catch { /* The filename remains visible for unavailable files. */ }
    }
    const jump = item => { dialog.close(); pick(item.id); };
    if (!compare) {
      const size = 36;
      let page = Math.floor(selected / size);
      const grid = element('div', 'contact-sheet');
      const previous = button('上一页', () => show(page - 1));
      const next = button('下一页', () => show(page + 1));
      function show(index) {
        page = index;
        const start = page * size;
        grid.replaceChildren();
        for (const item of items.slice(start, start + size)) {
          const tile = button('', () => jump(item));
          const img = element('img');
          img.loading = 'lazy';
          img.decoding = 'async';
          if (item.id === current.id) tile.setAttribute('aria-current', 'true');
          tile.append(img, element('span', '', mediaTitle(item)));
          grid.append(tile);
          load(img, item);
        }
        body.scrollTop = 0;
        status.textContent = (start + 1) + '–' + Math.min(start + size, items.length) + ' / ' + items.length;
        previous.disabled = !page;
        next.disabled = start + size >= items.length;
      }
      body.append(grid);
      footer.append(previous, next);
      show(page);
      grid.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
      return;
    }
    body.classList.add('compare-pair');
    let scale = 1, x = 0, y = 0, drag;
    const photos = [];
    const choices = [];
    function draw() {
      x = clamp(x, (1 - scale) / 2, (scale - 1) / 2);
      y = clamp(y, (1 - scale) / 2, (scale - 1) / 2);
      for (const img of photos) img.style.transform = 'translate(' + (100 * x) + '%, ' + (100 * y) + '%) scale(' + scale + ')';
      status.textContent = Math.round(scale * 100) + '%';
    }
    for (const index of [selected, (selected + 1) % items.length]) {
      const column = element('section');
      const select = element('select');
      select.setAttribute('aria-label', t(photos.length ? '第二张图片' : '第一张图片'));
      for (const item of items) select.add(new Option(mediaTitle(item), item.id));
      select.selectedIndex = index;
      const pane = element('div', 'compare-viewport');
      const img = element('img');
      img.draggable = false;
      photos.push(img);
      choices.push(select);
      select.onchange = () => load(img, items[select.selectedIndex]);
      select.onchange();
      pane.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        pane.setPointerCapture(event.pointerId);
        drag = { x, y, startX: event.clientX, startY: event.clientY, id: event.pointerId };
      });
      pane.addEventListener('pointermove', event => {
        if (drag?.id !== event.pointerId) return;
        x = drag.x + (event.clientX - drag.startX) / pane.clientWidth;
        y = drag.y + (event.clientY - drag.startY) / pane.clientHeight;
        draw();
      });
      pane.addEventListener('lostpointercapture', () => { drag = null; });
      pane.addEventListener('wheel', event => {
        event.preventDefault();
        scale = clamp(scale * (event.deltaY < 0 ? 1.2 : 1 / 1.2), 1, 8);
        draw();
      }, { passive: false });
      pane.append(img);
      column.append(select, pane);
      body.append(column);
    }
    footer.append(button('−', () => { scale = Math.max(1, scale / 1.25); draw(); }),
      button('＋', () => { scale = Math.min(8, scale * 1.25); draw(); }),
      button('复位视图', () => { scale = 1; draw(); }),
      button('打开第二张', () => jump(items[choices[1].selectedIndex]), 'primary'));
    draw();
  }

  function editor(photo, pose, tools) {
    const { body, dialog, footer, status } = openTool('裁剪与调整', 'picture-editor');
    const preview = element('div', 'editor-preview');
    const stage = element('div', 'editor-stage');
    const factor = Math.min(1, 1600 / Math.max(pose.width, pose.height));
    const surface = canvas(Math.max(1, Math.round(pose.width * factor)), Math.max(1, Math.round(pose.height * factor)));
    const frame = element('div', 'crop-frame');
    const handle = element('span', 'crop-handle');
    frame.append(handle);
    stage.append(surface, frame);
    preview.append(stage);
    const panel = element('div', 'editor-panel');
    body.append(preview, panel);
    const defaults = () => ({
      ...full(pose), light: 100, contrast: 100, saturation: 100, ratio: 0, quality: 92,
      width: pose.width, height: pose.height, format: 'png'
    });
    let state = defaults(), drag, saving = false;
    const inputs = {};
    const past = [], future = [];
    let committed = { ...state };
    function commit() {
      if (Object.keys(state).every(key => committed[key] === state[key])) return;
      past.push(committed);
      if (past.length > 80) past.shift();
      future.length = 0;
      committed = { ...state };
      historyButtons();
    }
    function historyButtons() {
      undo.disabled = !past.length;
      redo.disabled = !future.length;
    }
    function restore(stack, other) {
      if (!stack.length) return;
      other.push(committed);
      committed = stack.pop();
      state = { ...committed };
      draw();
    }
    function dimensions() {
      const scale = Math.min(preview.clientWidth / pose.width, preview.clientHeight / pose.height);
      stage.style.width = Math.max(1, pose.width * scale) + 'px';
      stage.style.height = Math.max(1, pose.height * scale) + 'px';
    }
    const observer = new ResizeObserver(dimensions);
    observer.observe(preview);
    dialog.addEventListener('close', () => observer.disconnect());
    function draw(skip) {
      const { x, y, w, h } = state;
      frame.style.left = x / pose.width * 100 + '%';
      frame.style.top = y / pose.height * 100 + '%';
      frame.style.width = w / pose.width * 100 + '%';
      frame.style.height = h / pose.height * 100 + '%';
      for (const [key, input] of Object.entries(inputs)) {
        if (key !== skip) input.value = state[key];
        if (input.type === 'range') input.nextSibling.textContent = state[key] + '%';
      }
      inputs.quality.parentElement.hidden = state.format === 'png';
      status.textContent = w + ' × ' + h + ' → ' + state.width + ' × ' + state.height;
      historyButtons();
      const filter = [state.light, state.contrast, state.saturation, state.format].join(',');
      if (surface.dataset.filter !== filter) {
        paint(surface, photo, pose, full(pose), state);
        surface.dataset.filter = filter;
      }
    }
    function crop(x, y, w, h) {
      w = clamp(Math.round(w), 1, pose.width);
      h = clamp(Math.round(h), 1, pose.height);
      if (state.ratio) {
        w = Math.max(1, Math.round(Math.min(w, h * state.ratio)));
        h = Math.max(1, Math.min(h, Math.round(w / state.ratio)));
      }
      state.x = clamp(Math.round(x), 0, pose.width - w);
      state.y = clamp(Math.round(y), 0, pose.height - h);
      if (w !== state.w || h !== state.h) {
        state.width = state.w = w;
        state.height = state.h = h;
      }
    }
    function edit(key, value) {
      if (key === 'format') state.format = value;
      else if (key === 'ratio') {
        state.ratio = Number(value);
        crop(0, 0, pose.width, pose.height);
        state.x = Math.floor((pose.width - state.w) / 2);
        state.y = Math.floor((pose.height - state.h) / 2);
      } else if (key === 'width' || key === 'height') {
        state[key] = clamp(Math.round(Number(value)), 1, 16384);
        if (key === 'width') state.height = Math.max(1, Math.round(state.width * state.h / state.w));
        else state.width = Math.max(1, Math.round(state.height * state.w / state.h));
      } else if (['x', 'y', 'w', 'h'].includes(key)) {
        const box = { ...state, [key]: Number(value) };
        if (key === 'w' && state.ratio) box.h = Math.round(box.w / state.ratio);
        if (key === 'h' && state.ratio) box.w = Math.round(box.h * state.ratio);
        crop(box.x, box.y, box.w, box.h);
      } else state[key] = Number(value);
    }
    function field(parent, key, name, options) {
      const label = element('label', '', t(name));
      const input = element(Array.isArray(options) ? 'select' : 'input');
      inputs[key] = input;
      input.name = key;
      label.append(input);
      if (Array.isArray(options)) {
        for (const [value, caption] of options) input.add(new Option(t(caption), value));
      } else {
        Object.assign(input, options);
        if (input.type === 'range') {
          label.className = 'tone-slider';
          label.append(element('output'));
          input.oninput = () => { edit(key, input.value); draw(key); };
        }
      }
      input.onchange = () => {
        if (input.value !== '') edit(key, input.value);
        commit();
        draw();
      };
      parent.append(label);
    }
    panel.append(element('p', 'tool-tip', t('拖动图片框选区域，拖动选框移动，右下角调整大小。')));
    field(panel, 'ratio', '裁剪比例', [[0, '自由'], [pose.width / pose.height, '原始比例'], [1, '1:1'],
      [4 / 3, '4:3'], [3 / 2, '3:2'], [16 / 9, '16:9'], [9 / 16, '9:16']]);
    const values = element('div', 'editor-pair');
    panel.append(values);
    const numeric = { type: 'number', min: 1, max: 16384, step: 1 };
    field(values, 'x', 'X', { ...numeric, min: 0, max: pose.width - 1 });
    field(values, 'y', 'Y', { ...numeric, min: 0, max: pose.height - 1 });
    field(values, 'w', '裁剪宽度', { ...numeric, max: pose.width });
    field(values, 'h', '裁剪高度', { ...numeric, max: pose.height });
    field(panel, 'light', '亮度', { type: 'range', min: 0, max: 200 });
    field(panel, 'contrast', '对比度', { type: 'range', min: 0, max: 200 });
    field(panel, 'saturation', '饱和度', { type: 'range', min: 0, max: 200 });
    const output = element('div', 'editor-pair');
    panel.append(output);
    field(output, 'width', '输出宽度', numeric);
    field(output, 'height', '输出高度', numeric);
    field(panel, 'format', '导出格式', [['png', 'PNG'], ['jpg', 'JPEG'], ['webp', 'WebP']]);
    field(panel, 'quality', '质量', { type: 'range', min: 5, max: 100 });
    panel.append(element('p', 'tool-tip', t('输出保持比例。JPEG 使用白底，副本不含原始元数据。')));

    function point(event) {
      const bounds = stage.getBoundingClientRect();
      return {
        x: clamp(Math.round((event.clientX - bounds.left) / bounds.width * pose.width), 0, pose.width),
        y: clamp(Math.round((event.clientY - bounds.top) / bounds.height * pose.height), 0, pose.height)
      };
    }
    stage.addEventListener('pointerdown', event => {
      if (event.button !== 0 || drag) return;
      const mode = event.target === handle ? 'size'
        : event.target === frame && (state.w < pose.width || state.h < pose.height) ? 'move' : 'draw';
      drag = { ...point(event), mode, box: { ...state }, id: event.pointerId };
      stage.setPointerCapture(event.pointerId);
    });
    stage.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      const { x, y } = point(event);
      const { box, mode } = drag;
      if (mode === 'move') {
        state.x = clamp(box.x + x - drag.x, 0, pose.width - box.w);
        state.y = clamp(box.y + y - drag.y, 0, pose.height - box.h);
      } else {
        const startX = mode === 'size' ? box.x : drag.x;
        const startY = mode === 'size' ? box.y : drag.y;
        crop(Math.min(startX, x), Math.min(startY, y), Math.abs(x - startX), Math.abs(y - startY));
        if (x < startX) state.x = startX - state.w;
        if (y < startY) state.y = startY - state.h;
      }
      draw();
    });
    stage.addEventListener('lostpointercapture', event => {
      if (drag?.id !== event.pointerId) return;
      drag = null;
      commit();
    });
    async function outputImage(action) {
      if (saving) return;
      saving = save.disabled = copy.disabled = true;
      try {
        const format = action === 'copy' ? 'png' : state.format;
        const image = paint(canvas(state.width, state.height), photo, pose, state, { ...state, format });
        await tools.send(image, action, format, state.quality / 100, status);
      } catch (error) { status.textContent = t(error.message); }
      finally { saving = save.disabled = copy.disabled = false; }
    }
    const undo = button('撤销', () => restore(past, future));
    const redo = button('重做', () => restore(future, past));
    const reset = button('重置', () => { state = defaults(); commit(); draw(); });
    const copy = button('复制图片', () => outputImage('copy'));
    const save = button('另存副本', () => outputImage('save'), 'primary');
    footer.append(undo, redo, reset, copy, save);
    dialog.addEventListener('keydown', event => {
      if (!(event.ctrlKey || event.metaKey) || event.target.closest('input,select')) return;
      if (event.code === 'KeyZ') (event.shiftKey ? redo : undo).click();
      else if (event.code === 'KeyY') redo.click();
      else if (event.code === 'KeyS') save.click();
      else return;
      event.preventDefault();
    });
    dimensions();
    draw();
  }
})();
