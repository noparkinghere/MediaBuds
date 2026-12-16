(() => {
  const $ = id => document.getElementById(id);
  const t = i18n.text;
  // Seed color, accessible action color, and header. Keep the original storage keys.
  const palettes = new Map([
    ['light', ['薄荷晨光', '#087E70', null, '#0A756B']],
    ['dark', ['松林夜色', '#6CDEC8', null, '#123B3A']],
    ['sky', ['晴空蓝', '#00AEEC', '#006F9C', '#006F9C']],
    ['teal', ['孔雀青', '#0097A7', '#006A76', '#006A76']],
    ['slate', ['午夜岩蓝', '#202736', '#ADC7FF', '#202736']],
    ['rose', ['蔷薇红', '#E11D48', '#BE123C', '#CE1740']],
    ['ocean', ['海湾蓝', '#0284C7', '#0369A1', '#0369A1']],
    ['sapphire', ['宝石蓝', '#2563EB', '#1D4ED8', '#2563EB']],
    ['amber', ['琥珀金', '#D97706', '#954900', '#994D00']],
    ['clay', ['赤陶橙', '#C2410C', '#A63609', '#B73C0B']],
    ['violet', ['紫罗兰', '#8C53EF', '#6D33C8', '#753BD8']],
    ['indigo', ['靛青', '#4F46E5', '#4338CA', '#4F46E5']],
    ['berry', ['莓果粉', '#BE185D', '#A51251', '#BE185D']],
    ['emerald', ['翡翠绿', '#059669', '#046C4E', '#047857']]
  ]);

  window.createThemes = () => {
    for (const [id, [label, seed, , header]] of palettes) {
      for (const container of [$('quick-themes'), $('theme-grid')]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.themeMode = id;
        const sample = document.createElement('span');
        sample.className = 'theme-sample';
        sample.setAttribute('aria-hidden', 'true');
        if (seed) {
          sample.style.setProperty('--sample', seed);
          sample.style.setProperty('--band', header);
        }
        button.append(sample, label);
        container.append(button);
      }
    }
    return {
      has: mode => palettes.has(mode),
      apply(mode) {
        const [, seed, action, header] = palettes.get(mode);
        const root = document.documentElement;
        root.dataset.theme = mode;
        root.style.setProperty('--seed', seed);
        root.style.setProperty('--action', action || seed);
        root.style.setProperty('--band', header);
        document.querySelector('meta[name="theme-color"]').content = header;
      }
    };
  };

  window.setupPreferences = (api, themes, onVisibilityChange) => {
    const dialog = $('settings-dialog');
    const content = dialog.querySelector('.settings-content');
    const nav = dialog.querySelectorAll('[data-page]');
    const controls = $('window-controls');
    const originalParent = controls.parentNode;
    function resetEditor() {
      selected = new Set(baseline);
      formats = null;
      groups.replaceChildren();
    }
    const editor = $('association-editor');
    const groups = $('format-groups');
    const apply = $('apply-defaults');
    const check = $('check-defaults');
    const close = $('settings-close');
    const titles = { video: '视频文件', audio: '音频文件', image: '图片文件' };
    let available = false;
    let formats;
    let baseline = new Set();
    let selected = new Set();
    let busy = false;
    let feedback = '';

    const backup = window.setupBackup(api, themes, {
      available: () => available,
      busy: () => busy,
      refresh() {
        resetEditor();
        if (available) reconcile();
      }
    });

    function differences() {
      return Object.values(formats || {}).flat().filter(ext => baseline.has(ext) !== selected.has(ext));
    }

    function update() {
      const pending = differences();
      for (const field of groups.children) {
        const type = field.dataset.type;
        const items = formats[type];
        const count = items.filter(ext => selected.has(ext)).length;
        field.querySelector('legend').textContent = t(titles[type]) + '  ·  ' + count + ' / ' + items.length;
        field.querySelector('button').textContent = t(count === items.length ? '取消全选' : '全选');
        field.disabled = busy;
        for (const input of field.querySelectorAll('input')) input.checked = selected.has(input.value);
      }
      $('pending-formats').textContent = pending.map(ext =>
        '.' + ext + ' → ' + (selected.has(ext) ? 'MediaBuds' : t('选择其他应用'))).join(i18n.en ? ', ' : '、');
      $('default-status').textContent = feedback ? t(feedback) : pending.length
        ? (i18n.en ? 'Pending: ' : '待处理：') + pending.length : t('没有待处理的更改');
      const imported = backup.pending() !== null;
      $('imported-defaults').hidden = !imported;
      $('discard-defaults').hidden = !imported;
      $('discard-defaults').disabled = busy;
      apply.disabled = busy || !pending.length;
      check.disabled = busy;
    }

    function buildGroups() {
      groups.replaceChildren();
      for (const [type, items] of Object.entries(formats)) {
        const field = document.createElement('fieldset');
        field.className = 'preference-card';
        field.dataset.type = type;
        const all = document.createElement('button');
        all.dataset.select = type;
        all.addEventListener('click', () => {
          const clear = items.every(ext => selected.has(ext));
          for (const ext of items) clear ? selected.delete(ext) : selected.add(ext);
          feedback = '';
          update();
        });
        const grid = document.createElement('div');
        grid.className = 'format-options';
        for (const ext of items) {
          const label = document.createElement('label');
          const input = document.createElement('input');
          input.type = 'checkbox';
          input.value = ext;
          input.addEventListener('change', () => {
            input.checked ? selected.add(ext) : selected.delete(ext);
            feedback = '';
            update();
          });
          label.append(input, '.' + ext);
          grid.append(label);
        }
        field.append(document.createElement('legend'), all, grid);
        groups.append(field);
      }
    }

    async function reconcile(submit = false) {
      if (!available || busy) return;
      const imported = !formats && backup.pending();
      const changed = differences();
      busy = true;
      feedback = submit ? '正在应用，请保持 Windows 设置窗口在前台…' : '正在检查 Windows 默认应用…';
      update();
      try {
        let actual;
        if (submit) {
          actual = await api.applyDefaults([...selected]);
        } else {
          const state = await api.loadDefaults();
          formats = state.formats;
          actual = state.selected;
          buildGroups();
        }
        // Keep only explicit edits, including removals awaiting Windows confirmation.
        baseline = new Set(actual);
        const desired = new Set(actual);
        for (const ext of changed) selected.has(ext) ? desired.add(ext) : desired.delete(ext);
        selected = imported ? new Set(imported) : desired;
        if (backup.pending() && !differences().length) backup.discard();
        feedback = !changed.length ? '' : differences().length
          ? '仍有格式未生效，请在 Windows 设置中确认后重新检查。' : '已核对，所有更改均已生效。';
        await api.finishDefaults();
      } catch {
        feedback = submit ? '操作未完成，请重试。' : '无法读取默认应用，请重试。';
      } finally {
        busy = false;
        if (!dialog.open) resetEditor();
        update();
      }
    }

    function showPage(page) {
      for (const button of nav) {
        const active = button.dataset.page === page;
        button.setAttribute('aria-current', active ? 'page' : 'false');
        $(button.dataset.page).hidden = !active;
      }
      if (page !== 'backup') backup.clear();
      content.scrollTop = 0;
      if (page === 'defaults' && !formats && !busy) reconcile();
    }
    function open(page) {
      if (!dialog.open) {
        dialog.querySelector('header').append(controls);
        dialog.showModal();
        onVisibilityChange();
      }
      showPage(page);
    }
    for (const button of nav) button.addEventListener('click', () => showPage(button.dataset.page));
    $('settings-toggle').addEventListener('click', () => open('general'));
    close.addEventListener('click', () => dialog.close());
    window.addEventListener('focus', () => {
      if (dialog.open && !$('defaults').hidden && formats && differences().length) reconcile();
    });
    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      backup.clear();
      originalParent.append(controls);
      if (!busy) resetEditor();
      onVisibilityChange();
    });
    $('discard-defaults').addEventListener('click', () => {
      backup.discard();
      selected = new Set(baseline);
      feedback = '';
      update();
    });
    check.addEventListener('click', () => reconcile());
    apply.addEventListener('click', () => reconcile(true));
    document.addEventListener('languagechange', update);
    api.associationInfo?.().then(info => {
      available = info.available;
      editor.hidden = !available;
      $('association-hint').hidden = available;
      if (info.welcome) open('defaults');
      else if (dialog.open && !$('defaults').hidden) reconcile();
    }).catch(() => { $('association-hint').textContent = t('无法读取默认应用，请重试。'); });
  };
})();
