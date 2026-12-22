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
    if (adjustments.format === 'jpg' || adjustments.format === 'bmp') {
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
    function edit(section = 'marks') {
      if (!ready() || document.querySelector('.picture-editor[open]')) return;
      const editor = window.openPhotoEditor(photo, orientation(), tools, paint, section);
      if (api.editingPhoto) {
        const report = id => api.editingPhoto(id).catch(error => notify(error.message));
        report(currentItem().id);
        editor.addEventListener('close', () => report(''), { once: true });
      }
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
      let color;
      try { if (!disabled) color = pixel(photo, orientation(), event); } catch { /* Pixel access is optional. */ }
      const entries = [
        { label: t('复制图片'), hint: 'Ctrl+C', disabled, run: () => picture('copy') },
        { label: t('另存为 PNG'), hint: 'Ctrl+S', disabled, run: () => picture('save') },
        { label: t('裁剪与调整'), disabled, run: () => edit('crop') },
        { label: t('添加标注'), hint: 'Ctrl+E', disabled, run: () => edit() },
        { label: t('另存为其他格式'), hint: 'Ctrl+Shift+S', disabled, run: () => edit('export') },
        { label: t('图片信息'), run: info }
      ];
      if (api.mediaFile && typeof window.print === 'function') entries.push({ label: t('打印图片'), disabled, run: printPicture });
      if (color) entries.push({ label: t('复制此处颜色'), hint: color, run: () => tools.copy(color) });
      if (api.openPhotos) entries.push({ label: t('在新窗口打开'), run: () => actions.openPhoto(item.id) });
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
      if (!ready() || event.altKey || !(event.ctrlKey || event.metaKey)) return false;
      if (event.shiftKey && event.code === 'KeyS') { if (!event.repeat) edit('export'); return true; }
      if (event.shiftKey) return false;
      if (event.code === 'KeyE') { if (!event.repeat) edit(); return true; }
      if (event.code === 'KeyC' && !window.getSelection()?.toString()) {
        if (!event.repeat) picture('copy');
      } else if (event.code === 'KeyS') {
        if (!event.repeat) picture('save');
      } else return false;
      return true;
    }
    return {
      menu, command, edit, gallery: () => gallery(actions, false), busy: () => pending > 0,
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
          const tile = button('', event => {
            if (api.openPhotos && (event.ctrlKey || event.metaKey))
              actions.openPhoto(item.id).catch(error => { status.textContent = t(error.message); });
            else jump(item);
          });
          if (api.openPhotos) tile.title = t('按住 Ctrl 单击可在新窗口打开');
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
})();
