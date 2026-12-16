(() => {
  const t = globalThis.i18n?.text ?? (source => source);
  const videoId = /^(BV[0-9A-Za-z]{10}|av[1-9]\d{0,15})$/;
  const episodeId = /^(ep|ss)([1-9]\d{0,15})$/;
  const pageHosts = new Set(['bilibili.com', 'www.bilibili.com', 'm.bilibili.com']);
  const positiveInteger = /^[1-9]\d{0,8}$/;

  function parseBilibili(input) {
    const value = input.trim();
    const raw = videoId.test(value) ? `https://www.bilibili.com/video/${value}`
      : episodeId.test(value) ? `https://www.bilibili.com/bangumi/play/${value}` : value;
    let url;
    try {
      url = new URL(/^(?:(?:www|m)\.)?bilibili\.com\/|^b23\.tv\//i.test(raw) ? `https://${raw}` : raw);
    } catch (_) {
      throw new Error(t('请输入 B 站视频链接或 BV / AV 号'));
    }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port)
      throw new Error(t('请输入有效的 B 站视频链接'));

    const segments = url.pathname.replace(/\/$/, '').split('/').slice(1);
    let id;
    if (url.hostname === 'b23.tv' && segments.length === 1 && /^[A-Za-z0-9]{1,40}$/.test(segments[0])) {
      if (!videoId.test(segments[0]) && !episodeId.test(segments[0])) return { shortCode: segments[0] };
      id = segments[0];
    } else if (pageHosts.has(url.hostname)) {
      if (segments[0] === 'video' && segments.length === 2 && videoId.test(segments[1])) id = segments[1];
      if (segments[0] === 'bangumi' && segments[1] === 'play' && segments.length === 3 && episodeId.test(segments[2])) id = segments[2];
    }
    if (!id) throw new Error(t('仅支持 B 站视频或番剧链接'));

    const part = url.searchParams.get('p');
    const start = url.searchParams.get('t');
    return { id, playerUrl: playerUrl(id, part, start) };
  }

  function playerUrl(id, part, start) {
    const player = new URL('https://player.bilibili.com/player.html');
    const key = { BV: 'bvid', av: 'aid', ep: 'episodeId', ss: 'seasonId' }[id.slice(0, 2)];
    player.searchParams.set(key, key === 'bvid' ? id : id.slice(2));
    if (positiveInteger.test(part ?? '') && videoId.test(id)) player.searchParams.set('p', part);
    if (positiveInteger.test(start ?? '')) player.searchParams.set('t', start);
    player.searchParams.set('autoplay', '1');
    return player.href;
  }

  function bilibiliDetails(id, response) {
    if (response?.code !== 0) throw new Error(t('B 站暂未返回分集信息'));
    if (videoId.test(id)) {
      const data = response.data;
      const collection = (data?.ugc_season?.sections || []).flatMap(section =>
        (section.episodes || []).filter(episode => videoId.test(episode.bvid)).map(episode => ({
          id: episode.bvid, part: 1, title: episode.title
        }))
      );
      const currentId = videoId.test(data?.bvid) ? data.bvid : id;
      const parts = (data?.pages || []).filter(page => positiveInteger.test(page.page)).map(page => ({
        id: currentId, part: page.page, title: page.part
      }));
      const entries = collection.flatMap(entry => entry.id === currentId && parts.length ? parts : [entry]);
      if (!entries.some(entry => entry.id === currentId)) entries.unshift(...parts);
      const unique = [...new Map(entries.map(entry => [`${entry.id}:${entry.part}`, entry])).values()];
      const rights = data?.rights;
      return { title: data?.title, currentId, entries: unique,
        download: rights?.download === 1 && !rights.ugc_pay && !rights.pay && !rights.movie };
    }
    const season = response.result;
    const entries = [...(season?.episodes || []), ...(season?.section || []).flatMap(section => section.episodes || [])]
      .filter(episode => positiveInteger.test(episode.id))
      .map(episode => ({ id: `ep${episode.id}`, part: 1, title: [episode.title, episode.long_title].filter(Boolean).join(' ') }));
    return { title: season?.title, currentId: id.startsWith('ss') ? entries[0]?.id : id, entries, download: false };
  }

  const provider = { parseBilibili, playerUrl, bilibiliDetails };
  if (typeof module === 'object' && module.exports) module.exports = provider;
  else window.bilibili = provider;
})();
