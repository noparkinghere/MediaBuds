const assert = require('node:assert/strict');
const test = require('node:test');
const { parseBilibili } = require('../../ui/src/bilibili');

test('Bilibili URLs map to the official player and preserve part and start time', () => {
  assert.deepEqual(parseBilibili(' https://www.bilibili.com/video/BV1B7411m7LV/?p=2&t=45&spm_id_from=333 '), {
    id: 'BV1B7411m7LV',
    playerUrl: 'https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&p=2&t=45&autoplay=1'
  });
  assert.match(parseBilibili('AV170001'.toLowerCase()).playerUrl, /\?aid=170001&/);
  assert.match(parseBilibili('m.bilibili.com/bangumi/play/ep123').playerUrl, /\?episodeId=123&/);
  assert.match(parseBilibili('https://www.bilibili.com/bangumi/play/ss567').playerUrl, /\?seasonId=567&/);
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
