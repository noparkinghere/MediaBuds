(() => {
  const t = window.i18n.text;
  window.createOnlineView = (root, { api, notify, setTitle }) => {
    const player = root.querySelector('#online-player');
    const entries = root.querySelector('#online-entries');
    const status = root.querySelector('#online-status');
    const account = root.querySelector('#online-account');
    const download = root.querySelector('#online-download');
    const signOut = root.querySelector('#online-sign-out');
    let provider;
    let current;
    let list = [];
    let revision = 0;
    let login = false;
    let busy = false;
    let canDownload = false;

    document.addEventListener('languagechange', () => {
      if (!current) return;
      setTitle(`${i18n.en ? 'Bilibili' : 'B 站'} · ${current.title || current.id}`);
      if (!account.disabled) account.textContent = login ? t('返回播放') : t('登录 B 站');
      download.textContent = busy ? t('正在下载…') : t('下载当前视频');
      status.textContent = list.length > 1 ? `${list.length} ${i18n.en ? 'items' : '项'}` : '';
    });
    function updateDownload() { download.disabled = busy || login || !canDownload; }

    function size() {
      if (!api.bilibiliPlayerBounds || !current) return;
      const { x, y, width, height } = player.getBoundingClientRect();
      const covered = !document.getElementById('dialog-backdrop').classList.contains('hidden') ||
        document.getElementById('online-services').open || document.getElementById('settings-dialog').open;
      api.bilibiliPlayerBounds(covered ? null : { x, y, width, height }).catch(() => {});
    }
    if (api.bilibiliPlayerBounds) new ResizeObserver(size).observe(player);

    function renderList() {
      const visible = list.length ? list : [current];
      entries.replaceChildren(...visible.map(item => {
        const row = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = item.title || item.id;
        button.title = button.textContent;
        if (current.id === item.id && current.part === item.part) button.setAttribute('aria-current', 'true');
        button.addEventListener('click', () => {
          if (current.id !== item.id || current.part !== item.part || login) show(item).catch(error => notify(error.message));
        });
        row.append(button);
        return row;
      }));
    }

    function play(address) {
      login = false;
      if (api.bilibiliPlayer) {
        size();
        return api.bilibiliPlayer(address, false);
      }
      const frame = document.createElement('iframe');
      frame.title = t('哔哩哔哩播放器');
      frame.sandbox = 'allow-scripts allow-same-origin';
      const origins = 'https://player.bilibili.com https://www.bilibili.com';
      frame.allow = `autoplay ${origins}; fullscreen ${origins}`;
      frame.allowFullscreen = true;
      frame.src = address;
      player.replaceChildren(frame);
    }

    async function refreshAccount(serial) {
      if (!api.bilibiliAccount) return;
      const name = await api.bilibiliAccount().catch(() => '');
      if (serial !== revision || login) return;
      account.textContent = name || t('登录 B 站');
      account.disabled = Boolean(name);
      signOut.hidden = !name;
    }

    async function show(item, address = provider.playerUrl(item.id, item.part)) {
      const serial = ++revision;
      current = { ...item, address };
      download.hidden = !api.bilibiliDownload || !/^(BV|av)/.test(item.id);
      canDownload = false;
      updateDownload();
      account.hidden = !api.bilibiliAccount;
      account.disabled = false;
      account.textContent = t('登录 B 站');
      signOut.hidden = true;
      status.textContent = t('正在读取分集');
      setTitle(`${i18n.en ? 'Bilibili' : 'B 站'} · ${item.title || item.id}`);
      renderList();
      Promise.resolve(play(address)).catch(error => { if (serial === revision) notify(error.message); });
      refreshAccount(serial);
      try {
        const details = provider.bilibiliDetails(item.id, await api.bilibiliDetails(item.id));
        if (serial !== revision) return;
        if (details.entries.length) {
          if (list.some(entry => entry.id === item.id) && list.some(entry => entry.id !== item.id)) {
            const replacements = details.entries.filter(entry => entry.id === details.currentId);
            if (replacements.length) {
              const index = list.findIndex(entry => entry.id === item.id);
              list = list.filter(entry => entry.id !== item.id);
              list.splice(index, 0, ...replacements);
            }
          } else list = details.entries;
        }
        current.id = details.currentId || item.id;
        current.title = list.find(entry => entry.id === current.id && entry.part === item.part)?.title || details.title || item.title;
        setTitle(`${i18n.en ? 'Bilibili' : 'B 站'} · ${current.title || current.id}`);
        status.textContent = list.length > 1 ? (i18n.en ? `${list.length} ${list.length === 1 ? 'item' : 'items'}` : `${list.length} 项`) : '';
        canDownload = details.download;
        updateDownload();
        renderList();
      } catch (_) {
        if (serial === revision) status.textContent = t('暂时无法获取分集');
      }
    }

    account.addEventListener('click', async () => {
      if (!current) return;
      if (login) {
        const entry = current;
        await show(entry, entry.address);
        return;
      }
      login = true;
      account.textContent = t('返回播放');
      signOut.hidden = true;
      updateDownload();
      try { await api.bilibiliPlayer(null, true); }
      catch (error) { notify(error.message); }
    });
    signOut.addEventListener('click', async () => {
      try {
        await api.bilibiliSignOut();
        if (current) await show(current, current.address);
      } catch (error) { notify(error.message); }
    });
    download.addEventListener('click', async () => {
      if (!current || busy) return;
      busy = true;
      updateDownload();
      download.textContent = t('正在下载…');
      try {
        if (await api.bilibiliDownload(current.id, current.part)) notify(t('视频已保存'));
      } catch (error) { notify(error.message); }
      finally {
        busy = false;
        updateDownload();
        download.textContent = t('下载当前视频');
      }
    });

    return {
      size,
      open(service, parsed) {
        provider = service;
        list = [];
        const part = Number(new URL(parsed.playerUrl).searchParams.get('p')) || 1;
        show({ id: parsed.id, part }, parsed.playerUrl);
      },
      clear() {
        revision++;
        current = null;
        list = [];
        login = false;
        entries.replaceChildren();
        player.replaceChildren();
        if (api.bilibiliPlayer) api.bilibiliPlayer(null, false).catch(() => {});
      }
    };
  };
})();
