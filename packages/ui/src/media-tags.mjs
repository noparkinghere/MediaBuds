import { parseBlob } from 'music-metadata';
import exifr from 'exifr/dist/lite.esm.mjs';

// Reading tags must not download an entire song or keep it alive after a track switch.
const page = 128 * 1024;
const budget = 8 * 1024 * 1024;
export async function readRange(url, start, end, signal) {
  // WebView may apply a Range header a second time after our native interceptor.
  // A separate bounded metadata request avoids touching the playback stream.
  const mobile = url.startsWith('https://mediabuds.local/media/');
  const interval = start + '-' + (end - 1);
  const response = mobile ? await fetch(url + '?segment=' + interval, { signal })
    : await fetch(url, { headers: { Range: 'bytes=' + interval }, signal });
  if (!response.ok || (!mobile && start && response.status !== 206) ||
      Number(response.headers.get('Content-Length')) > end - start) {
    await response.body?.cancel();
    throw new Error('Range unavailable');
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > end - start) throw new Error('Unexpected response size');
  return new Uint8Array(bytes);
}

export async function photo(url, item, signal) {
  const bytes = await readRange(url, 0, Math.min(item.size || budget, 2 * 1024 * 1024), signal);
  return exifr.parse(bytes, {
    gps: false, translateValues: true, reviveValues: true,
    pick: ['Make', 'Model', 'LensModel', 'DateTimeOriginal', 'Software', 'ExposureTime',
      'FNumber', 'ISO', 'FocalLength', 'ColorSpace', 'ExposureBiasValue', 'Flash']
  });
}

// Some encoders leave timed lyrics in a custom ID3 text frame or Matroska track tag.
export function embeddedLyrics(common, native) {
  const timed = common.lyrics?.find(entry => entry.timeStampFormat === 2 && entry.syncText?.length);
  if (timed) return timed.syncText.map(line => {
    const ms = Math.max(0, Math.round(line.timestamp || 0));
    const stamp = Math.floor(ms / 60000) + ':' + ((ms % 60000) / 1000).toFixed(3).padStart(6, '0');
    return '[' + stamp + ']' + line.text.trim();
  }).join('\n');
  const plain = common.lyrics?.find(entry => entry.text?.trim())?.text;
  if (plain) return plain;
  for (const tags of Object.values(native || {})) {
    const tag = tags.find(({ id, value }) =>
      /^(?:TXXX|track|album|segment):(?:USLT|LYRICS|UNSYNCEDLYRICS|SYNCEDLYRICS)$/i.test(id) &&
      typeof value === 'string' && value.trim());
    if (tag) return tag.value;
  }
  return '';
}

export async function music(url, item, signal) {
  const size = Number(item.size);
  if (!Number.isSafeInteger(size) || size < 1) return {};
  const extension = item.name.split('.').pop().toLowerCase();
  const type = ({mp3: 'mpeg', m4a: 'mp4', opus: 'ogg', aif: 'aiff', wma: 'x-ms-wma', weba: 'webm'})[extension] || extension;
  const pages = new Map();
  const blob = {
    size, name: item.name, type: 'audio/' + type,
    slice(start, end) {
      return { async arrayBuffer() {
        if (start < 0 || end > size || end - start > budget) throw new Error('Invalid tag size');
        const bytes = new Uint8Array(end - start);
        for (let at = start; at < end;) {
          if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
          const offset = Math.floor(at / page) * page;
          if (!pages.has(offset)) {
            if (pages.size * page >= budget) throw new Error('Tag read limit');
            pages.set(offset, await readRange(url, offset, Math.min(offset + page, size), signal));
          }
          const part = pages.get(offset).subarray(at - offset, Math.min(page, end - offset));
          if (!part.length) throw new Error('Short media read');
          bytes.set(part, at - start);
          at += part.length;
        }
        return bytes.buffer;
      } };
    }
  };
  const { common, format, native } = await parseBlob(blob, {
    duration: false, skipPostHeaders: true, maxMemoryAllocation: budget, maxMetadataEntries: 10000, signal
  });
  const picture = common.picture?.find(picture => picture.type === 'Cover (front)') || common.picture?.[0];
  const cover = picture?.data?.length <= 6 * 1024 * 1024 && /^image\/(jpe?g|png|webp|gif)$/i.test(picture.format)
    ? new Blob([picture.data], { type: picture.format }) : null;
  return {
    title: common.title, artist: common.artist || common.albumartist, album: common.album,
    year: common.year, genre: common.genre?.join(' · '), track: common.track?.no,
    codec: format.codec || format.container, sampleRate: format.sampleRate, bits: format.bitsPerSample,
    channels: format.numberOfChannels, bitrate: format.bitrate, lossless: format.lossless,
    cover, lyrics: embeddedLyrics(common, native).slice(0, 1024 * 1024)
  };
}
