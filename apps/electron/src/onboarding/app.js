(() => {
  const t = window.i18n.text;
  i18n.bindPage();
  document.title = t(document.title);
  const api = window.associationGuide;
  const $ = (id) => document.getElementById(id);
  const steps = [
    { kind: 'video', title: t('视频文件') },
    { kind: 'audio', title: t('音频文件') },
    { kind: 'image', title: t('图片文件') }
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
    if (busy || !formats || step !== steps.length - 1) return;
    if (checking) { retry = true; return; }
    checking = true;
    $('error').hidden = true;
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
    $('selected-count').textContent = (i18n.en ? `Selected: ${count} / ${extensions.length}` : `本页已选 ${count} / ${extensions.length}`);
    $('select-all').textContent = count === extensions.length ? t('取消本页全选') : t('全选本页');
    const pending = pendingChanges();
    $('review').hidden = step !== steps.length - 1;
    $('selected-formats').textContent = pending.map(item => `.${item} → ${selected.has(item) ? 'MediaBuds' : t('选择其他应用')}`).join(i18n.en ? ', ' : '、');
    $('status').textContent = busy ? t('正在应用，请保持 Windows 设置窗口在前台…')
      : checking ? t('正在检查 Windows 默认应用…') : !defaults ? t('无法读取默认应用，请重试。')
      : pending.length ? (i18n.en ? `Pending: ${pending.length}` : `待处理 ${pending.length} 项`) : t('没有待处理的更改');
    $('next').textContent = step < steps.length - 1 ? t('下一步')
      : pending.length ? t('应用更改') : t('完成');
    $('next').disabled = busy || checking;
  }

  function pendingChanges() {
    return Object.values(formats).flat().filter(item =>
      selected.has(item) !== initialSelection.includes(item) && selected.has(item) !== defaults?.has(item));
  }

  function render(focus = false) {
    const { kind, title } = steps[step];
    $('title').textContent = (i18n.en ? `${title}` : `选择${title}格式`);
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
        $('error').hidden = true;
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
    document.querySelectorAll('button,input').forEach(el => { el.disabled = true; });
    updateSelection();
    try { await operation(); }
    catch (_) {
      $('error').classList.add('error');
      $('error').textContent = t('操作未完成，请重试。');
      $('error').hidden = false;
    } finally {
      busy = false;
      document.querySelectorAll('button,input').forEach(el => { el.disabled = false; });
      render();
    }
  }

  $('back').addEventListener('click', () => moveTo(step - 1));
  $('next').addEventListener('click', () => {
    if (step < steps.length - 1) moveTo(step + 1);
    else if (pendingChanges().length) run(async () => {
      defaults = new Set(await api.openSettings([...selected]));
      const pending = pendingChanges();
      initialSelection = [...defaults];
      selected = new Set(defaults);
      for (const item of pending) {
        if (defaults.has(item)) selected.delete(item);
        else selected.add(item);
      }
      $('error').hidden = false;
      $('error').textContent = pending.length
        ? t('仍有格式未生效，请在 Windows 设置中确认后重新检查。') : t('已核对，所有更改均已生效。');
      $('error').classList.toggle('error', Boolean(pending.length));
      $('review').scrollIntoView({ block: 'nearest' });
      $('skip').textContent = t('关闭');
    });
    else run(() => api.finish([...selected]));
  });
  $('skip').addEventListener('click', () => run(() => api.finish(initialSelection)));
  $('refresh').addEventListener('click', refresh);
  window.addEventListener('focus', refresh);
  $('select-all').addEventListener('click', () => {
    if (!formats) return;
    $('error').hidden = true;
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
    defaults = new Set(initialSelection);
    selected = new Set(initialSelection);
    render();
  }).catch(() => {
    $('error').textContent = t('无法加载媒体格式。请关闭此窗口后重试。');
    $('error').hidden = false;
  });
})();
