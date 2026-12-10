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

  function updateSelection() {
    const extensions = formats[steps[step].kind];
    const count = extensions.filter((extension) => selected.has(extension)).length;
    $('selected-count').textContent = `本页已选 ${count} / ${extensions.length}`;
    $('select-all').textContent = count === extensions.length ? '取消本页全选' : '全选本页';
    $('review').hidden = step !== steps.length - 1 || selected.size === 0;
    $('selected-formats').textContent = Object.values(formats).flat().filter((item) => selected.has(item))
      .map((item) => `.${item}`).join('、');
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
    $('next').textContent = step === steps.length - 1 ? '开始使用' : '下一步';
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
    else run(() => api.finish([...selected]));
  });
  $('skip').addEventListener('click', () => run(() => api.finish(initialSelection)));
  $('settings').addEventListener('click', () => run(() => api.openSettings()));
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
