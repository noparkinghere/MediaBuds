const path = require('node:path');

const AUDIO = new Set(['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus', 'wma', 'aiff']);
const VIDEO = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'wmv', 'flv', 'mpeg', 'mpg', '3gp']);

function mediaKind(name, mime = '') {
  const extension = path.extname(String(name)).slice(1).toLowerCase();
  if (AUDIO.has(extension) || (!extension && mime.startsWith('audio/'))) return 'audio';
  if (VIDEO.has(extension) || (!extension && mime.startsWith('video/'))) return 'video';
  return null;
}

function safeTitle(name) {
  return path.basename(String(name)).replace(/[\x00-\x1f]/g, '').slice(0, 240);
}

function rangeFor(header, size, maxChunk = 2 * 1024 * 1024) {
  if (!Number.isSafeInteger(size) || size < 0) throw new Error('Invalid media size');
  if (size === 0) return { start: 0, end: -1, partial: false };
  if (!header) return { start: 0, end: Math.min(size - 1, maxChunk - 1), partial: size > maxChunk };
  const match = /^bytes=(\d+)-(\d*)$/.exec(header);
  if (!match) return null;
  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd) || start >= size || requestedEnd < start) return null;
  return { start, end: Math.min(requestedEnd, size - 1, start + maxChunk - 1), partial: true };
}

module.exports = { mediaKind, safeTitle, rangeFor };
