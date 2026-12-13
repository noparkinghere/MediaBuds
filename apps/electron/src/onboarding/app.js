(() => {
  const api = window.associationGuide;
  const $ = (id) => document.getElementById(id);
  const steps = [
    { kind: 'video', title: '视频文件' },
    { kind: 'audio', title: '音频文件' },
    { kind: 'image', title: '图片文件' }
  ];
  let step = 0;
  let formats;
  let selected;
  let initialSelection;
  let busy = false;
  let defaults;
  let checking = false;
  let retry = false;

  async function refresh() {
    if (!formats || step !== steps.length - 1) return;
    if (checking) { retry = true; return; }
    checking = true;
    defaults = undefined;
    updateSelection();
    try { defaults = new Set(await api.defaults()); }
    catch { defaults = null; }
    checking = false;
    updateSelection();
    if (retry) { retry = false; refresh(); }
  }

  function updateSelection() {
    const extensions = formats[steps[step].kind];
    const count = extensions.filter((extension) => selected.has(extension)).length;
    $('selected-count').textContent = `本页已选 ${count} / ${extensions.length}`;
    $('select-all').textContent = count === extensions.length ? '取消本页全选' : '全选本页';
    $('review').hidden = step !== steps.length - 1 || selected.size === 0;
    const pending = [...selected].filter(item => !defaults?.has(item));
    $('selected-formats').textContent = pending.length
      ? (defaults ? '待确认 ' : '已选 ') + pending.map(item => '.' + item).join('、') : '';
    $('status').textContent = checking ? '正在检查 Windows 默认应用…' : defaults
      ? `已生效 ${selected.size - pending.length} / ${selected.size}` : '无法读取默认应用，请在 Windows 中核对。';
    $('next').textContent = step < steps.length - 1 ? '下一步'
      : pending.length ? '去 Windows 设置 ↗' : '完成';
  }

  function render(focus = false) {
    const { kind, title } = steps[step];
    $('title').textContent = `选择${title}格式`;
    document.querySelectorAll('[data-step]').forEach((button, index) => {
      if (step === index) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    const options = formats[kind].map((extension) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = selected.has(extension);
      input.addEventListener('change', () => {
        if (input.checked) selected.add(extension);
        else selected.delete(extension);
        updateSelection();
      });
      label.append(input, `.${extension}`);
      return label;
    });
    $('formats').replaceChildren(...options);
    $('back').disabled = step === 0;
    updateSelection();
    if (focus) {
      $('title').focus();
      $('title').scrollIntoView({ block: 'nearest' });
    }
  }

  function moveTo(index) {
    if (busy || !formats) return;
    step = index;
    render(true);
    refresh();
  }

  async function run(operation) {
    if (busy || !formats) return;
    busy = true;
    $('error').hidden = true;
    try { await operation(); }
    catch (_) {
      $('error').textContent = '操作未完成，请重试。';
      $('error').hidden = false;
    } finally { busy = false; }
  }

  $('back').addEventListener('click', () => moveTo(step - 1));
  $('next').addEventListener('click', () => {
    if (step < steps.length - 1) moveTo(step + 1);
    else if ([...selected].some(item => !defaults?.has(item))) run(async () => {
      const snapshot = [...selected];
      await api.openSettings(snapshot);
      initialSelection = snapshot;
      $('review').scrollIntoView({ block: 'nearest' });
      $('skip').textContent = '关闭';
    });
    else run(() => api.finish([...selected]));
  });
  $('skip').addEventListener('click', () => run(() => api.finish(initialSelection)));
  $('finish').addEventListener('click', () => run(() => api.finish([...selected])));
  $('refresh').addEventListener('click', refresh);
  window.addEventListener('focus', refresh);
  $('select-all').addEventListener('click', () => {
    if (!formats) return;
    const extensions = formats[steps[step].kind];
    const all = extensions.every((extension) => selected.has(extension));
    for (const extension of extensions) {
      if (all) selected.delete(extension);
      else selected.add(extension);
    }
    render();
  });
  document.querySelectorAll('[data-step]').forEach((button) => {
    button.addEventListener('click', () => moveTo(Number(button.dataset.step)));
  });

  api.load().then((result) => {
    formats = result.formats;
    initialSelection = result.selected;
    selected = new Set(initialSelection);
    render();
  }).catch(() => {
    $('error').textContent = '无法加载媒体格式。请关闭此窗口后重试。';
    $('error').hidden = false;
  });
})();
