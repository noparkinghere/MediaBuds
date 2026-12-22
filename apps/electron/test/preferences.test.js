const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { gunzipSync, gzipSync } = require('node:zlib');
const version = require('../package.json').version;
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/portable.js'), 'utf8');
const portable = vm.runInNewContext(source + '\nportable', {
  crypto: crypto.webcrypto, TextEncoder, TextDecoder, atob, btoa, setTimeout, Uint8Array
});
const hasTheme = theme => theme === 'sky';
const settings = {
  theme: 'sky', language: 'en',
  features: { video: { rate: 1.5, remember: true, multiWindow: false }, defaultApps: ['mp4', 'flac'], music: { mode: 'shuffle', bands: [4, 1, 0, -2, 3] } }
};
const from64 = value => Buffer.from(value, 'base64url');

for (const method of ['password', 'key']) {
  test('Portable preferences use the file envelope and KDF for ' + method, async () => {
    const secret = method === 'key' ? portable.generateKey() : 'example-test-password';
    const file = await portable.seal(settings, method, secret, hasTheme);
    assert.equal(file.format, 'mediabuds.encrypted-preferences');
    assert.equal(file.version, 1);
    const salt = from64(file.salt);
    const key = method === 'key'
      ? crypto.hkdfSync('sha256', from64(secret), salt, file.format, 32)
      : crypto.scryptSync(secret, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 });
    const aad = Buffer.from(JSON.stringify([file.format, 1, 'file', method]));
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, from64(file.nonce));
    decipher.setAAD(aad);
    decipher.setAuthTag(from64(file.tag));
    const plaintext = gunzipSync(Buffer.concat([decipher.update(from64(file.ciphertext)), decipher.final()]));
    const document = JSON.parse(plaintext);
    assert.equal(document.appId, 'cn.allarge.mediabuds');
    assert.equal(document.schemaVersion, 3);
    assert.deepEqual(document.supportedSchemaVersions, [1, 2, 3]);
    assert.deepEqual(document.config, { exportedWith: version, ...settings });
    const restored = await portable.restore(file, method, secret, hasTheme);
    assert.deepEqual(JSON.parse(JSON.stringify(restored)), document.config);
    if (method !== 'key') return;
    const restore = data => portable.restore(data, method, secret, hasTheme);
    await assert.rejects(portable.restore(file, method, portable.generateKey(), hasTheme));
    await assert.rejects(restore({ ...file, tag: Buffer.alloc(16).toString('base64url') }));
    await assert.rejects(restore({ ...file, unknown: true }));
    await assert.rejects(restore({ ...file, version: 2 }));
    for (const schemaVersion of [1, 2]) {
      const legacy = JSON.parse(JSON.stringify(document));
      legacy.schemaVersion = schemaVersion;
      legacy.supportedSchemaVersions.length = schemaVersion;
      delete legacy.config.features.video.multiWindow;
      delete legacy.descriptions['features.video.multiWindow'];
      if (schemaVersion === 1) {
        delete legacy.config.features.music;
        delete legacy.descriptions['features.music.mode'];
        delete legacy.descriptions['features.music.bands'];
      }
      const legacyNonce = crypto.randomBytes(12);
      const writer = crypto.createCipheriv('aes-256-gcm', key, legacyNonce);
      writer.setAAD(aad);
      const encoded = Buffer.concat([writer.update(gzipSync(JSON.stringify(legacy))), writer.final()]);
      const old = await restore({ ...file, nonce: legacyNonce.toString('base64url'),
        tag: writer.getAuthTag().toString('base64url'), ciphertext: encoded.toString('base64url') });
      assert.deepEqual(JSON.parse(JSON.stringify(old)), legacy.config);
    }
    for (const invalid of [
      ...[{ mode: 'future', bands: [0, 0, 0, 0, 0] }, { mode: 'one', bands: [1, 2, 3, 4, 13] },
        { mode: 'one', bands: [] }, null].map(music =>
        ({ ...document, config: { ...document.config, features: { ...settings.features, music } } })),
      { ...document, appId: 'cn.allarge.gibuds' }, { ...document, schemaVersion: 99 },
      { ...document, config: { ...document.config, theme: 'system' } },
      { ...document, config: { ...document.config, password: 'no' } },
      { ...document, config: { ...document.config, features: { ...settings.features, defaultApps: ['exe'] } } },
      { ...document, config: { ...document.config, features: { ...settings.features, video: { ...settings.features.video, rate: 99 } } } },
      { ...document, config: { ...document.config, features: { ...settings.features, video: { rate: 1, remember: true } } } },
      { ...document, config: { ...document.config, features: { ...settings.features,
        video: { ...settings.features.video, multiWindow: 'false' } } } },
      { ...document, padding: 'x'.repeat(70000) }
    ]) {
      const nonce = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
      cipher.setAAD(aad);
      const bytes = Buffer.concat([cipher.update(gzipSync(JSON.stringify(invalid))), cipher.final()]);
      await assert.rejects(restore({ ...file, nonce: nonce.toString('base64url'),
        tag: cipher.getAuthTag().toString('base64url'), ciphertext: bytes.toString('base64url') }));
    }
  });
}
