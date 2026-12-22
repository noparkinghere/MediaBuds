(() => {
  const { element, button, openTool, canvas } = window.mediaTools;
  const graphics = window.photoGraphics;
  const t = window.i18n.text;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const full = pose => ({ x: 0, y: 0, w: pose.width, h: pose.height });

  const shapes = [
    ['select', '选择', 'M5 3l14 10-7 1-3 7z'],
    ['pen', '画笔', 'M4 16L16 4l4 4L8 20H4zM13 7l4 4'],
    ['highlight', '荧光笔', 'M8 11l9-9 5 5-9 9zM8 11l-3 5 3 3 5-3M3 21h17'],
    ['arrow', '箭头', 'M4 20L20 4M8 4h12v12'],
    ['line', '直线', 'M4 20L20 4'],
    ['rect', '矩形', 'M3 5h18v14H3z'],
    ['ellipse', '椭圆', 'M21 12a9 7 0 1 1-18 0 9 7 0 1 1 18 0'],
    ['text', '文字', 'M4 7V4h16v3M12 4v16M8 20h8'],
    ['number', '序号', 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M10 10l2-2v8M10 16h4']
  ];
  function annotationPanel(panel, stage, overlay, pose, get, update, commit) {
    const ctx = overlay.getContext('2d');
    const base = Math.min(pose.width, pose.height);
    const palette = ['#ef364f', '#ff8a24', '#ffdb2f', '#18be82', '#2285ff', '#ffffff', '#141820'];
    const style = {
      color: palette[0], width: Math.max(1, Math.round(base / 170)),
      size: Math.max(3, Math.round(base / 13)), filled: false, outline: true
    };
    const toolbar = element('div', 'mark-tools');
    const hint = element('p', 'tool-tip');
    const swatches = element('div', 'mark-colors');
    const color = element('input', 'mark-picker');
    const text = element('textarea', 'mark-text');
    const actions = element('div', 'editor-pair');
    const remove = button('删除选中', removeSelected);
    const clear = button('清除标注', () => {
      clearSelection();
      update([]);
    });
    const read = () => get().marks;
    let tool = 'arrow', selected = -1, gesture, anchor;
    const active = () => read()[selected];
    const isLabel = type => type === 'text' || type === 'number';
    const isShape = type => type === 'rect' || type === 'ellipse';
    let enabled = false;
    function clearSelection() {
      selected = -1;
      anchor = gesture = null;
      text.value = '';
    }
    function removeSelected() {
      if (!active()) return;
      const marks = read().filter((_, index) => index !== selected);
      clearSelection();
      update(marks);
    }
    function replace(mark, record = true) {
      if (!active() || active() === mark) return;
      const marks = read().slice();
      marks[selected] = mark;
      // Movement only changes geometry. Leave the sidebar and its focused input alone.
      if (gesture && !record) {
        get().marks = marks;
        render();
      } else update(marks, record);
    }
    function change(key, value, record = true) {
      style[key] = value;
      if (active() && active()[key] !== value) replace({ ...active(), [key]: value }, record);
      else sync();
    }
    function property(key, label, type, max) {
      const row = element('label', type === 'range' ? 'tone-slider' : 'mark-check');
      const input = element('input');
      input.name = 'mark-' + key;
      input.type = type;
      if (type === 'range') {
        input.min = '1';
        input.max = max;
        const out = element('output');
        row.append(element('span', '', t(label)), input, out);
        input.oninput = () => change(key, Number(input.value), false);
        input.onchange = () => { change(key, Number(input.value), false); commit(); };
      } else {
        row.append(input, element('span', '', t(label)));
        input.onchange = () => change(key, input.checked);
      }
      panel.append(row);
      return { key, row, input };
    }
    for (const [key, label, path] of shapes) {
      const choice = button(label, () => {
        commit();
        clearSelection();
        tool = key;
        sync();
        render();
      });
      choice.dataset.markTool = key;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const line = document.createElementNS(svg.namespaceURI, 'path');
      line.setAttribute('d', path);
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      svg.append(line);
      choice.prepend(svg);
      toolbar.append(choice);
    }
    for (const value of palette) {
      const choice = button('', () => change('color', value));
      choice.title = value;
      choice.setAttribute('aria-label', value);
      choice.style.setProperty('--mark-color', value);
      swatches.append(choice);
    }
    color.type = 'color';
    color.name = 'mark-color';
    color.title = t('自定义颜色');
    color.setAttribute('aria-label', color.title);
    color.oninput = () => change('color', color.value, false);
    color.onchange = () => { change('color', color.value, false); commit(); };
    swatches.append(color);
    text.name = 'mark-text';
    text.rows = 2;
    text.maxLength = 500;
    text.placeholder = t('输入标注文字');
    text.setAttribute('aria-label', text.placeholder);
    text.oninput = () => {
      if (active()?.type === 'text') replace({ ...active(), text: text.value }, false);
      else if (text.value) {
        const area = get();
        const at = anchor || { x: area.x + area.w / 10, y: area.y + area.h / 10 };
        selected = read().length;
        anchor = null;
        update([...read(), { ...makeMark('text', at), text: text.value }], false);
      }
    };
    text.onchange = () => {
      if (active()?.type === 'text' && !text.value.trim()) removeSelected();
      else commit();
    };
    panel.append(toolbar, hint, text, swatches);
    const line = property('width', '线宽', 'range', Math.max(8, Math.ceil(base / 14)));
    const size = property('size', '字号', 'range', Math.max(12, Math.ceil(base / 3)));
    const fill = property('filled', '实心填充', 'checkbox');
    const outline = property('outline', '文字描边', 'checkbox');
    actions.append(remove, clear);
    panel.append(actions);

    function sync() {
      for (const choice of toolbar.children)
        choice.setAttribute('aria-pressed', String(choice.dataset.markTool === tool));
      const mark = active();
      const type = mark?.type || tool;
      const options = mark || style;
      stage.dataset.mark = enabled ? tool : '';
      for (const choice of swatches.querySelectorAll('button'))
        choice.setAttribute('aria-pressed', String(choice.title === options.color));
      color.value = options.color;
      text.hidden = type !== 'text';
      if (document.activeElement !== text) text.value = type === 'text' && mark ? mark.text : '';
      size.row.hidden = !isLabel(type);
      line.row.hidden = isLabel(type) || type === 'select';
      fill.row.hidden = !isShape(type);
      outline.row.hidden = type !== 'text';
      for (const { key, input } of [line, size, fill, outline]) {
        if (input.type === 'checkbox') input.checked = options[key];
        else {
          input.value = options[key];
          input.nextSibling.textContent = options[key] + ' px';
        }
      }
      hint.textContent = t(tool === 'select' ? '单击标注即可修改，拖动可移动位置。'
        : tool === 'text' ? '在图上单击定位，然后输入文字。'
        : tool === 'number' ? '单击图片，可连续添加编号。'
        : '拖动绘制，切换到选择工具可移动标注。');
      remove.disabled = !mark;
      clear.disabled = !read().length;
    }
    function render() {
      ctx.clearRect(0, 0, overlay.width, overlay.height);
      const marks = anchor && enabled ? [...read(), makeMark('text', anchor)] : read();
      graphics.paint(overlay, marks, full(pose), enabled ? (anchor ? marks.length - 1 : selected) : -1);
    }
    function makeMark(type, at) {
      const mark = { type, ...style, ...at, x2: at.x, y2: at.y, text: '' };
      if (type === 'pen' || type === 'highlight') mark.points = [at];
      if (type === 'number') {
        const last = read().reduce((n, m) => m.type === 'number' ? Math.max(n, Number(m.text)) : n, 0);
        mark.text = String(last + 1);
      }
      return mark;
    }
    function begin(at, pointerId) {
      if (gesture) return;
      commit();
      clearSelection();
      if (tool === 'select') {
        const pad = 7 * pose.width / stage.getBoundingClientRect().width;
        selected = graphics.hit(read(), at, pad, ctx);
        if (active()) gesture = { at, pointerId, start: active(), original: read() };
        sync();
        render();
      } else if (tool === 'text') {
        anchor = at;
        sync();
        render();
        text.focus();
      } else {
        const next = makeMark(tool, at);
        const original = read();
        selected = original.length;
        if (tool !== 'number') gesture = { at, pointerId, start: next, original };
        update([...original, next], tool === 'number');
      }
    }
    function drag(at, id) {
      if (!gesture || gesture.pointerId !== id) return;
      const { start } = gesture;
      if (tool === 'select') {
        replace(graphics.move(start, at.x - gesture.at.x, at.y - gesture.at.y, pose, ctx), false);
      } else {
        if (start.points) {
          const prev = start.points[start.points.length - 1];
          if (prev.x === at.x && prev.y === at.y) return;
          // This array belongs exclusively to the uncommitted stroke.
          start.points.push(at);
        }
        replace({ ...start, x2: at.x, y2: at.y }, false);
      }
    }
    function finish(id, cancel) {
      if (gesture?.pointerId !== id) return;
      const { original } = gesture;
      gesture = null;
      const m = active();
      if (cancel || (tool !== 'select' && !m.points && m.x2 === m.x && m.y2 === m.y)) {
        clearSelection();
        update(original, false);
      } else commit();
    }
    function keydown(event) {
      if (!active() || !enabled || gesture) return false;
      if (event.code === 'Delete' || event.code === 'Backspace') removeSelected();
      else {
        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.code];
        if (!delta) return false;
        const step = event.shiftKey ? 10 : 1;
        replace(graphics.move(active(), delta[0] * step, delta[1] * step, pose, ctx));
      }
      return true;
    }
    return {
      begin, drag, finish, keydown, clearSelection,
      enable(value) { enabled = value; anchor = null; },
      draw() { sync(); render(); }
    };
  }

  window.openPhotoEditor = (photo, pose, tools, paint, initial) => {
    const { body, dialog, footer, status, signal } = openTool('编辑图片', 'picture-editor');
    const preview = element('div', 'editor-preview');
    const stage = element('div', 'editor-stage');
    const inkScale = 1600 / Math.max(pose.width, pose.height);
    const factor = Math.min(1, inkScale);
    const surface = canvas(Math.max(1, Math.round(pose.width * factor)), Math.max(1, Math.round(pose.height * factor)));
    const frame = element('div', 'crop-frame');
    const handle = element('span', 'crop-handle');
    frame.append(handle);
    const overlay = canvas(Math.max(1, Math.round(pose.width * inkScale)), Math.max(1, Math.round(pose.height * inkScale)));
    overlay.classList.add('mark-overlay');
    stage.append(surface, overlay, frame);
    preview.append(stage);
    const sidebar = element('div', 'editor-sidebar');
    const tabs = element('div', 'editor-tabs');
    tabs.setAttribute('role', 'tablist');
    const panels = {};
    let section;
    for (const [key, label] of [['crop', '裁剪'], ['marks', '标注'], ['adjust', '调色'], ['export', '导出']]) {
      const tab = button(label, () => switchSection(key));
      tab.id = 'edit-tab-' + key;
      tab.dataset.section = key;
      tab.setAttribute('role', 'tab');
      const page = element('section', 'editor-panel');
      page.id = 'edit-panel-' + key;
      page.setAttribute('role', 'tabpanel');
      tab.setAttribute('aria-controls', page.id);
      page.setAttribute('aria-labelledby', tab.id);
      panels[key] = page;
      tabs.append(tab);
      sidebar.append(page);
    }
    sidebar.prepend(tabs);
    body.append(preview, sidebar);
    const panel = panels.crop;
    function switchSection(key) {
      commit();
      section = dialog.dataset.section = key;
      for (const tab of tabs.children) {
        const current = tab.dataset.section === key;
        tab.setAttribute('aria-selected', String(current));
        tab.tabIndex = current ? 0 : -1;
        panels[tab.dataset.section].hidden = !current;
      }
      marks.enable(key === 'marks');
      draw();
    }
    tabs.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.code)) return;
      const choices = [...tabs.children];
      const index = choices.indexOf(event.target) + (event.code === 'ArrowLeft' ? -1 : 1);
      const choice = choices[event.code === 'Home' ? 0 : event.code === 'End' ? choices.length - 1
        : (index + choices.length) % choices.length];
      event.preventDefault();
      choice.click();
      choice.focus();
    };
    const defaults = () => ({
      ...full(pose), light: 100, contrast: 100, saturation: 100, ratio: 0, quality: 92,
      width: pose.width, height: pose.height, format: 'png', marks: []
    });
    let state = defaults(), drag, saving = false;
    const inputs = {};
    const past = [], future = [];
    let committed = { ...state }, saved = committed;
    const marks = annotationPanel(panels.marks, stage, overlay, pose, () => state, (items, record = true) => {
      state.marks = items;
      if (record) commit();
      draw();
    }, commit);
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
      marks.clearSelection();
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
      inputs.quality.parentElement.hidden = !['jpg', 'webp'].includes(state.format);
      marks.draw();
      save.textContent = t('另存副本') + ' · ' + (state.format === 'jpg' ? 'JPEG' : state.format.toUpperCase());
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
    panel.append(button('恢复完整画面', () => {
      Object.assign(state, full(pose), { width: pose.width, height: pose.height, ratio: 0 });
      commit();
      draw();
    }));
    field(panels.adjust, 'light', '亮度', { type: 'range', min: 0, max: 200 });
    field(panels.adjust, 'contrast', '对比度', { type: 'range', min: 0, max: 200 });
    field(panels.adjust, 'saturation', '饱和度', { type: 'range', min: 0, max: 200 });
    const output = element('div', 'editor-pair');
    const tones = element('div', 'editor-pair');
    const tone = (light, contrast, saturation) => {
      Object.assign(state, { light, contrast, saturation });
      commit();
      draw();
    };
    tones.append(button('黑白', () => tone(state.light, state.contrast, 0)),
      button('鲜明', () => tone(104, 115, 128)), button('柔和', () => tone(108, 88, 90)),
      button('原色', () => tone(100, 100, 100)));
    panels.adjust.append(tones);
    panels.export.append(output);
    field(output, 'width', '输出宽度', numeric);
    field(output, 'height', '输出高度', numeric);
    field(panels.export, 'format', '导出格式', [['png', 'PNG'], ['jpg', 'JPEG'], ['webp', 'WebP'], ['bmp', 'BMP']]);
    field(panels.export, 'quality', '质量', { type: 'range', min: 5, max: 100 });
    panels.export.append(element('p', 'tool-tip', t('保持宽高比，JPEG 和 BMP 使用白底。另存副本不包含原始元数据。')));

    function point(event) {
      const bounds = stage.getBoundingClientRect();
      return {
        x: clamp(Math.round((event.clientX - bounds.left) / bounds.width * pose.width), 0, pose.width),
        y: clamp(Math.round((event.clientY - bounds.top) / bounds.height * pose.height), 0, pose.height)
      };
    }
    stage.tabIndex = 0;
    stage.setAttribute('aria-label', t('图片预览'));
    stage.addEventListener('pointerdown', event => {
      if (event.button !== 0 || drag || !['crop', 'marks'].includes(section)) return;
      event.preventDefault();
      stage.focus({ preventScroll: true });
      stage.setPointerCapture(event.pointerId);
      const at = point(event);
      const mode = section === 'marks' ? 'marks' : event.target === handle ? 'size'
        : event.target === frame && (state.w < pose.width || state.h < pose.height) ? 'move' : 'draw';
      drag = { ...at, mode, box: { ...state }, id: event.pointerId };
      if (mode === 'marks') marks.begin(at, drag.id);
    });
    function movePointer(event) {
      if (drag?.id !== event.pointerId) return;
      const at = point(event);
      const { x, y } = at;
      const { box, mode } = drag;
      if (mode === 'marks') {
        marks.drag(at, drag.id);
        return;
      }
      if (mode === 'move') {
        state.x = clamp(box.x + x - drag.x, 0, pose.width - box.w);
        state.y = clamp(box.y + y - drag.y, 0, pose.height - box.h);
      } else {
        const startX = mode === 'size' ? box.x : drag.x;
        const startY = mode === 'size' ? box.y : drag.y;
        if (mode === 'draw' && (x === startX || y === startY)) return;
        crop(Math.min(startX, x), Math.min(startY, y), Math.abs(x - startX), Math.abs(y - startY));
        if (x < startX) state.x = Math.max(0, startX - state.w);
        if (y < startY) state.y = Math.max(0, startY - state.h);
      }
      draw();
    }
    function endPointer(event) {
      if (drag?.id !== event.pointerId) return;
      const cancel = event.type === 'pointercancel';
      if (event.type === 'pointerup') {
        const at = point(event);
        if (drag.mode === 'marks' || drag.x !== at.x || drag.y !== at.y) movePointer(event);
      }
      if (drag.mode === 'marks') marks.finish(drag.id, cancel);
      else if (cancel) { state = drag.box; draw(); }
      else commit();
      drag = null;
    }
    stage.addEventListener('pointermove', movePointer);
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(name, endPointer);

    async function outputImage(action) {
      if (saving || drag) return false;
      commit();
      const exporting = committed;
      saving = save.disabled = copy.disabled = true;
      try {
        const format = action === 'copy' ? 'png' : exporting.format;
        const image = paint(canvas(exporting.width, exporting.height), photo, pose, exporting, { ...exporting, format });
        graphics.paint(image, exporting.marks, exporting);
        const done = await tools.send(image, action, format, exporting.quality / 100, status);
        if (done && action === 'save') saved = exporting;
        return done;
      } catch (error) {
        status.textContent = t(error.message);
        return false;
      } finally { saving = save.disabled = copy.disabled = false; }
    }
    const undo = button('撤销', () => restore(past, future));
    const redo = button('重做', () => restore(future, past));
    const reset = button('重置', () => { marks.clearSelection(); state = defaults(); commit(); draw(); });
    const copy = button('复制图片', () => outputImage('copy'));
    const save = button('另存副本', () => outputImage('save'), 'primary');
    footer.append(undo, redo, reset, copy, save);
    dialog.addEventListener('keydown', event => {
      if (event.isComposing || event.defaultPrevented || drag) return;
      const typing = event.target.closest('input,textarea,select');
      if (event.ctrlKey || event.metaKey) {
        if (event.code === 'KeyS') save.click();
        else if (typing) return;
        else if (event.code === 'KeyZ') (event.shiftKey ? redo : undo).click();
        else if (event.code === 'KeyY') redo.click();
        else return;
      } else if (typing || !marks.keydown(event)) return;
      event.preventDefault();
    });

    function dirty() {
      return ['x', 'y', 'w', 'h', 'width', 'height', 'light', 'contrast', 'saturation'].some(key => state[key] !== saved[key])
        || (state.marks !== saved.marks && (state.marks.length > 0 || saved.marks.length > 0));
    }
    function confirmClose(closeWindow) {
      if (saving || document.querySelector('dialog.discard-editor[open]')) return;
      const ask = openTool('有未保存的修改', 'discard-editor');
      ask.body.append(element('p', '', t('另存副本可以保留修改，原图不会改变。')));
      const finish = () => {
        ask.dialog.close();
        dialog.close();
        if (closeWindow) window.mediaBuds.windowAction('close');
      };
      ask.footer.append(button('继续编辑', () => ask.dialog.close()), button('放弃修改', finish),
        button('另存并关闭', async () => {
          if (saving) return;
          ask.dialog.close();
          if (await outputImage('save') && !dirty()) finish();
        }, 'primary'));
    }
    dialog.addEventListener('cancel', event => {
      if (!dirty() && !saving) return;
      event.preventDefault();
      confirmClose(false);
    });
    if (window.mediaBuds.windowAction) window.addEventListener('beforeunload', event => {
      if (!dialog.open || (!saving && !dirty())) return;
      event.preventDefault();
      event.returnValue = false;
      confirmClose(true);
    }, { signal });
    dimensions();
    switchSection(initial);
    return dialog;
  };
})();
