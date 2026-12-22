import { prepare } from './video-export.mjs';
import { CustomSource, EncodedPacketSink, Input, MATROSKA, MP4, QTFF, VideoSampleSink, WEBM } from 'mediabunny';

// Use the bundled same-origin worker for recordings with an alpha channel.
globalThis[Symbol.for('mediabunny:workerUrl')] = 'mediabunny.worker.js';

const seconds = 1_000_000;
const page = 512 * 1024;
const timing = { metadataOnly: true, skipLiveWait: true };

// The regular playback element and this range reader share the same local media
// URL. Frame stepping and saving open the index on demand. No file paths or video
// bytes are sent to an external service.
function openInput(url, size, signal, readRange) {
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error('Unknown video size');
  const source = new CustomSource({
    getSize: () => size,
    maxCacheSize: 4 * 1024 * 1024,
    prefetchProfile: 'fileSystem',
    async read(start, end) {
      signal.throwIfAborted();
      if (end - start <= page) return readRange(url, start, end, signal);
      // WebViews impose a per-response limit. Stream larger requests in chunks.
      return new ReadableStream({
        async pull(controller) {
          const next = Math.min(end, start + page);
          const bytes = await readRange(url, start, next, signal);
          if (bytes.length !== next - start) throw new Error('Short video read');
          controller.enqueue(bytes);
          start = next;
          if (start === end) controller.close();
        }
      });
    }
  });
  const input = new Input({ formats: [MP4, QTFF, WEBM, MATROSKA], source });
  signal.addEventListener('abort', () => input.dispose(), { once: true });
  return input;
}

export async function prepareExport(url, size, signal, readRange, rate) {
  const input = openInput(url, size, signal, readRange);
  try { return await prepare(input, rate, signal); }
  catch (error) { input.dispose(); throw error; }
}

export async function open(url, size, signal, readRange) {
  const input = openInput(url, size, signal, readRange);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('Missing video track');
    const packets = new EncodedPacketSink(track);
    const first = await packets.getFirstPacket(timing);
    if (!first) throw new Error('Empty video track');
    let samples;
    return {
      async at(time) {
        const packet = await packets.getPacket(time / seconds, timing) ?? first;
        return { timestamp: Math.round(packet.timestamp * seconds), duration: Math.round(packet.duration * seconds) };
      },
      async draw(time, canvas) {
        samples ??= new VideoSampleSink(track);
        const frame = await samples.getSample(time / seconds);
        if (!frame) throw new Error('Missing video sample');
        try {
          signal.throwIfAborted();
          if (Math.abs(frame.timestamp * seconds - time) > 5) throw new Error('Unexpected video sample');
          frame.draw(canvas.getContext('2d'), 0, 0, canvas.width, canvas.height);
        } finally { frame.close(); }
      }
    };
  } catch (error) {
    input.dispose();
    throw error;
  }
}
