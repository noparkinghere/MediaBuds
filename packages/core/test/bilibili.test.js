const assert = require('node:assert/strict');
const test = require('node:test');
const { parseBilibili, bilibiliDetails, playerUrl } = require('../../ui/src/bilibili');

test('Bilibili URLs map to the official player and preserve part and start time', () => {
  assert.deepEqual(parseBilibili(' https://www.bilibili.com/video/BV1B7411m7LV/?p=2&t=45&spm_id_from=333 '), {
    id: 'BV1B7411m7LV',
    playerUrl: 'https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&p=2&t=45&autoplay=1'
  });
  assert.match(parseBilibili('AV170001'.toLowerCase()).playerUrl, /\?aid=170001&/);
  assert.match(parseBilibili('m.bilibili.com/bangumi/play/ep123').playerUrl, /\?episodeId=123&/);
  assert.match(parseBilibili('https://www.bilibili.com/bangumi/play/ss567').playerUrl, /\?seasonId=567&/);
});

test('Bilibili metadata keeps the current video parts and adds collection videos', () => {
  const id = 'BV1B7411m7LV';
  const other = 'BV1GJ411x7h7';
  const details = bilibiliDetails('av170001', { code: 0, data: {
    title: 'Collection', bvid: id, rights: { download: 1 },
    pages: [{ page: 1, part: 'Part 1' }, { page: 2, part: 'Part 2' }],
    ugc_season: { sections: [{ episodes: [{ bvid: id }, { bvid: other, title: 'Next' }] }] }
  } });
  assert.deepEqual(details.entries.map(item => [item.id, item.part, item.title]), [
    [id, 1, 'Part 1'], [id, 2, 'Part 2'], [other, 1, 'Next']
  ]);
  assert.equal(details.currentId, id);
  assert.equal(details.download, true);
  assert.match(playerUrl(details.entries[1].id, details.entries[1].part), /p=2/);
});

test('Bilibili season metadata selects the first episode and includes bonus sections', () => {
  const details = bilibiliDetails('ss123', { code: 0, result: {
    episodes: [{ id: 10, title: '1', long_title: 'Episode' }],
    section: [{ episodes: [{ id: 11, title: 'Bonus' }] }]
  } });
  assert.equal(details.currentId, 'ep10');
  assert.deepEqual(details.entries.map(item => item.title), ['1 Episode', 'Bonus']);
  assert.equal(details.download, false);
});

test('Bilibili short links distinguish direct IDs from codes that need resolving', () => {
  assert.deepEqual(parseBilibili('b23.tv/5x4wy5f?share_source=copy'), { shortCode: '5x4wy5f' });
  assert.equal(parseBilibili('https://b23.tv/BV1B7411m7LV').id, 'BV1B7411m7LV');
});

test('Bilibili rejects other providers and disallows unrelated page routes', () => {
  for (const input of [
    'https://www.bilibili.com.example.org/video/BV1B7411m7LV',
    'https://www.bilibili.com@other.example/video/BV1B7411m7LV',
    'https://b23.tv:443@other.example/abc',
    'https://www.bilibili.com:8443/video/BV1B7411m7LV',
    'https://b23.tv/abc/extra',
    'https://live.bilibili.com/123'
  ]) assert.throws(() => parseBilibili(input));
});
