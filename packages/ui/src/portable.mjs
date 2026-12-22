import { scryptAsync } from '@noble/hashes/scrypt';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { gcm } from '@noble/ciphers/aes';
import { gzipSync, gunzipSync } from 'fflate';

const format = 'mediabuds.encrypted-preferences';
const appId = 'cn.allarge.mediabuds';
const key = 'desktop.preferences';
const utf8 = new TextEncoder();
const originalDescriptions = {
  exportedWith: 'MediaBuds version',
  theme: 'Main window palette',
  language: 'Interface language',
  'features.video.rate': 'Default local video playback speed',
  'features.video.remember': 'Remember speed changes made during playback',
  'features.defaultApps': 'Windows file extensions to review before applying, or null'
};
const musicDescriptions = {
  ...originalDescriptions,
  'features.music.mode': 'Playback order in the music queue',
  'features.music.bands': 'Five equalizer gains in dB, from low to high frequencies'
};
const descriptions = {
  ...musicDescriptions,
  'features.video.multiWindow': 'Play local videos in separate Windows player windows'
};
export const musicModes = ['sequence', 'repeat', 'one', 'shuffle'];
export function validMusic(music) {
  return music && typeof music === 'object' && Object.keys(music).length === 2 &&
    musicModes.includes(music.mode) && Array.isArray(music.bands) && music.bands.length === 5 &&
    music.bands.every(gain => Number.isInteger(gain) && gain >= -12 && gain <= 12);
}
export const rates = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

function check(valid) {
  if (!valid) throw new Error('Invalid MediaBuds preferences');
}
function fields(value, names) {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === names.length && names.every(k => Object.prototype.hasOwnProperty.call(value, k)));
}
export function validExtensions(value) {
  return Array.isArray(value) && value.length <= EXTENSIONS.length &&
    value.every(ext => EXTENSIONS.includes(ext)) && new Set(value).size === value.length;
}
function validate(data, hasTheme) {
  fields(data, ['appId', 'key', 'schemaVersion', 'config', 'supportedSchemaVersions', 'descriptions']);
  check(data.appId === appId && data.key === key && [1, 2, 3].includes(data.schemaVersion));
  const legacy = data.schemaVersion === 1;
  check(Array.isArray(data.supportedSchemaVersions) && data.supportedSchemaVersions.length === data.schemaVersion &&
    data.supportedSchemaVersions.every((version, index) => version === index + 1));
  const hasWindowPreference = data.schemaVersion >= 3;
  fields(data.descriptions, Object.keys(legacy ? originalDescriptions : hasWindowPreference ? descriptions : musicDescriptions));
  check(Object.values(data.descriptions).every(v => typeof v === 'string' && v.length <= 400));
  const c = data.config;
  fields(c, ['exportedWith', 'theme', 'language', 'features']);
  check(typeof c.exportedWith === 'string' && /^\d+\.\d+\.\d+([+-][a-z\d.-]+)?$/i.test(c.exportedWith) &&
    c.exportedWith.length <= 80 && hasTheme(c.theme) && ['en', 'zh-CN'].includes(c.language));
  fields(c.features, legacy ? ['video', 'defaultApps'] : ['video', 'music', 'defaultApps']);
  if (!legacy) check(validMusic(c.features.music));
  const { video, defaultApps } = c.features;
  fields(video, hasWindowPreference ? ['rate', 'remember', 'multiWindow'] : ['rate', 'remember']);
  if (hasWindowPreference) check(typeof video.multiWindow === 'boolean');
  check(typeof video.remember === 'boolean' && rates.includes(video.rate));
  check(defaultApps === null || validExtensions(defaultApps));
  return c;
}
function encode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function decode(value, size) {
  check(typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value) && value.length <= 88000);
  const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  check((!size || bytes.length === size) && encode(bytes) === value);
  return bytes;
}
const random = length => crypto.getRandomValues(new Uint8Array(length));
export const generateKey = () => encode(random(32));
export function validSecret(method, secret) {
  if (method === 'password') return secret.length >= 12 && secret.length <= 256 && !!secret.trim();
  return method === 'key' && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(secret);
}
async function derive(method, secret, salt) {
  check(validSecret(method, secret));
  if (method === 'password') {
    return scryptAsync(secret, salt, { N: 131072, r: 8, p: 1, dkLen: 32, maxmem: 160 * 1024 * 1024 });
  }
  const bytes = decode(secret, 32);
  try { return hkdf(sha256, bytes, salt, utf8.encode(format), 32); }
  finally { bytes.fill(0); }
}
const aad = method => utf8.encode(JSON.stringify([format, 1, 'file', method]));

export async function seal(settings, method, secret, hasTheme) {
  const data = { appId, key, schemaVersion: 3, supportedSchemaVersions: [1, 2, 3], descriptions,
    config: { exportedWith: APP_VERSION, ...settings } };
  validate(data, hasTheme);
  const raw = utf8.encode(JSON.stringify(data));
  check(raw.length <= 65536);
  const salt = random(16), nonce = random(12);
  const bytes = await derive(method, secret, salt);
  try {
    const encrypted = gcm(bytes, nonce, aad(method)).encrypt(gzipSync(raw));
    return { format, version: 1, method, salt: encode(salt), nonce: encode(nonce),
      tag: encode(encrypted.subarray(-16)), ciphertext: encode(encrypted.subarray(0, -16)) };
  } finally { bytes.fill(0); }
}

export async function restore(file, method, secret, hasTheme) {
  fields(file, ['format', 'version', 'method', 'salt', 'nonce', 'tag', 'ciphertext']);
  check(file.format === format && file.version === 1 && file.method === method);
  const nonce = decode(file.nonce, 12), tag = decode(file.tag, 16), ciphertext = decode(file.ciphertext);
  const bytes = await derive(method, secret, decode(file.salt, 16));
  try {
    const encrypted = new Uint8Array(ciphertext.length + tag.length);
    encrypted.set(ciphertext);
    encrypted.set(tag, ciphertext.length);
    const compressed = gcm(bytes, nonce, aad(method)).decrypt(encrypted);
    const raw = gunzipSync(compressed, { out: new Uint8Array(65537) });
    check(raw.length <= 65536 && new DataView(compressed.buffer, compressed.byteOffset, compressed.length)
      .getUint32(compressed.length - 4, true) === raw.length);
    return validate(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)), hasTheme);
  } finally { bytes.fill(0); }
}
