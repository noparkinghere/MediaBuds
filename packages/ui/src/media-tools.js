(() => {
  const t = window.i18n.text;
  function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function button(label, run, className) {
    const el = element('button', className, t(label));
    el.type = 'button';
    el.addEventListener('click', run);
    return el;
  }
  function openTool(title, className) {
    const dialog = element('dialog', 'media-tool ' + className);
    dialog.setAttribute('aria-label', t(title));
    const head = element('header');
    const close = button('×', () => {
      if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    }, 'tool-close');
    close.setAttribute('aria-label', t('关闭'));
    head.append(element('h2', '', t(title)), close);
    const body = element('div', 'tool-body');
    const status = element('span', 'tool-status');
    status.setAttribute('role', 'status');
    const footer = element('footer');
    footer.append(status);
    dialog.append(head, body, footer);
    document.body.append(dialog);
    const signal = new AbortController();
    dialog.addEventListener('close', () => {
      signal.abort();
      dialog.remove();
    }, { once: true });
    dialog.showModal();
    return { dialog, body, footer, status, signal: signal.signal };
  }
  const formatTime = seconds => {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const s = Math.floor(seconds);
    const mins = Math.floor(s / 60);
    return (mins >= 60 ? Math.floor(mins / 60) + ':' + String(mins % 60).padStart(2, '0') : mins)
      + ':' + String(s % 60).padStart(2, '0');
  };
  function canvas(width, height) {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
        width < 1 || height < 1 || Math.max(width, height) > 16384 || width * height > 40_000_000)
      throw new Error(t('尺寸超出限制，请先裁剪或缩小图片'));
    const target = document.createElement('canvas');
    target.width = width;
    target.height = height;
    return target;
  }
  function menuFor(button, actions, entries) {
    const rect = button.getBoundingClientRect();
    actions.showMenu({ clientX: rect.left, clientY: rect.bottom + 4 }, entries);
  }
  function promptValue(title, label, value, accept, numeric = false) {
    const { body, footer, status, dialog } = openTool(title, 'time-tool');
    const field = element('input');
    field.setAttribute('aria-label', t(title));
    field.type = numeric ? 'number' : 'text';
    if (numeric) { field.min = '1'; field.max = '1440'; }
    else field.maxLength = 16;
    field.value = value;
    body.append(element('span', 'tool-tip', label), field);
    const submit = () => {
      const error = accept(field.value.trim());
      if (error) { status.textContent = t(error); field.focus(); }
      else dialog.close();
    };
    footer.append(button('确定', submit, 'primary'));
    field.onkeydown = event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); submit(); }
    };
    field.select();
    field.focus();
  }
  function jumpTo(media) {
    return { label: t('跳到指定时间'), disabled: !Number.isFinite(media.duration), run: () => {
      const limit = formatTime(media.duration);
      promptValue('跳到指定时间', t('输入秒数或时分秒') + '  ·  0:00 – ' + limit, formatTime(media.currentTime), text => {
        const parts = text.replaceAll('：', ':').split(':');
        if (parts.length > 3 || !parts.every((value, i) =>
          (i === parts.length - 1 ? /^\d+(?:\.\d{1,3})?$/ : /^\d+$/).test(value) &&
          (i === 0 || Number(value) < 60))) return '时间格式无效';
        const seconds = parts.reduce((total, value) => total * 60 + Number(value), 0);
        if (seconds > media.duration || !Number.isFinite(media.duration)) return '时间超出播放范围';
        media.currentTime = seconds;
      });
    } };
  }
  window.mediaTools = { element, button, openTool, formatTime, canvas, menuFor, promptValue, jumpTo };
  window.createMediaTools = ({ api, notify, currentItem, locationActions }) => {
    async function copy(text, message = '已复制') {
      await api.copyText(text);
      notify(t(message));
    }
    function files(item) {
      const choices = [
        { label: t('复制文件名'), group: true, run: () => copy(item.name, '已复制文件名') }
      ];
      if (api.mediaFile) {
        for (const [label, key, message] of [['复制路径', 'path', '已复制路径'], ['复制原文件', 'file', '已复制原文件']]) {
          choices.push({ label: t(label), run: async () => {
            await api.mediaFile(item.id, key);
            notify(t(message));
          } });
        }
        choices.push(...locationActions(item.id));
      }
      return choices;
    }
    async function send(target, action, extension = 'png', quality = 0.92, status) {
      const id = currentItem()?.id;
      const type = extension === 'jpg' ? 'image/jpeg' : 'image/' + extension;
      let blob;
      try {
        blob = extension === 'bmp' ? new Blob([window.photoGraphics.bitmap(target)], { type })
          : await new Promise(resolve => target.toBlob(resolve, type, quality));
      } finally {
        target.width = target.height = 0;
      }
      if (!blob || blob.type !== type) throw new Error(t('当前设备无法导出此格式'));
      if (blob.size > 64 * 1024 * 1024) throw new Error(t('图片内容无效或超过 64 MB'));
      if (currentItem()?.id !== id) return;
      const saved = await api.putPicture(id, action, extension, await blob.arrayBuffer());
      const message = t(!saved ? '已取消' : action === 'copy' ? '已复制图片' : '已保存副本');
      if (status) status.textContent = message;
      else notify(message);
      return saved;
    }
    async function details(title, item, fields, readExtra, graphic) {
      const { body, footer, status, signal } = openTool(title, 'media-info');
      const list = element('dl');
      const rows = [];
      const add = (label, value) => {
        if (value == null || value === '' || typeof value === 'object') return;
        list.append(element('dt', '', t(label)), element('dd', '', String(value)));
        rows.push(t(label) + '  ' + value);
      };
      add('文件名', item.name);
      for (const field of fields) add(...field);
      if (graphic) body.append(graphic);
      body.append(list);
      status.textContent = t('正在读取…');
      const copyAll = button('复制信息', async () => {
        try { await api.copyText(rows.join('\n')); status.textContent = t('已复制'); }
        catch (error) { status.textContent = t(error.message); }
      }, 'primary');
      footer.append(copyAll);
      let stat;
      try { stat = await api.mediaFile?.(item.id, 'details'); } catch { /* The source can be offline. */ }
      if (signal.aborted) return;
      const size = stat?.size ?? item.size;
      if (size > 0) add('文件大小', (size / 1048576).toFixed(2) + ' MB (' + size.toLocaleString() + ' B)');
      if (stat?.modified) add('修改时间', new Date(stat.modified).toLocaleString());
      add('所在目录', stat?.folder || item.folderPath);
      try {
        if (readExtra) for (const field of await readExtra(signal)) add(...field);
      } catch { /* Optional tags may be absent or partially supported. */ }
      status.textContent = '';
    }
    return { files, copy, send, details };
  };
})();
