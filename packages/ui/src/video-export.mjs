import {
  AudioSample, AudioSampleSink, AudioSampleSource, EncodedAudioPacketSource, EncodedPacketSink,
  EncodedVideoPacketSource, MkvOutputFormat, MovOutputFormat, Mp4OutputFormat, Output,
  QUALITY_HIGH, StreamTarget, VideoSampleSink, VideoSampleSource, WebMOutputFormat,
  canEncodeAudio, canEncodeVideo
} from 'mediabunny';
import { Stretch } from '@soundtouchjs/core';

const containers = { mp4: Mp4OutputFormat, mov: MovOutputFormat, mkv: MkvOutputFormat, webm: WebMOutputFormat };
const stereo = { sampleRate: 48000, numberOfChannels: 2 };

// The range reader, decoders and encoders are probed only when Save video opens.
// Passing compatible packets through preserves the original quality, even at a
// different speed: video timing belongs to the container, not the wall clock.
export async function prepare(input, rate, signal) {
  const video = await input.getPrimaryVideoTrack();
  if (!video) throw new Error('Missing video track');
  const audio = await input.getPrimaryAudioTrack();
  const [videoCodec, audioCodec, width, height, rotation, flip, aspect, first] = await Promise.all([
    video.getCodec(), audio?.getCodec(), video.getDisplayWidth(), video.getDisplayHeight(),
    video.getRotation(), video.getFlip(), video.getPixelAspectRatio(), input.getFirstTimestamp()
  ]);
  const size = { width: Math.ceil(width / 2) * 2, height: Math.ceil(height / 2) * 2 };
  const transform = rotation || flip || aspect.num !== aspect.den || width !== size.width || height !== size.height;
  const plans = new Map();
  const probes = new Map();
  function supports(codec, test) {
    if (!probes.has(codec)) probes.set(codec, test().catch(() => false));
    return probes.get(codec);
  }

  for (const [extension, Container] of Object.entries(containers)) {
    signal.throwIfAborted();
    const format = new Container();
    const mp4OrMov = extension === 'mov' || extension === 'mp4';
    const copyVideo = (mp4OrMov ? videoCodec === 'avc' : format.getSupportedVideoCodecs().includes(videoCodec)) &&
      (!transform || format.supportsVideoTransformationMetadata);
    const copyAudio = audio && rate === 1 && (mp4OrMov ? audioCodec === 'aac' : format.getSupportedAudioCodecs().includes(audioCodec));
    let picture = copyVideo ? videoCodec : null;
    if (!picture && await supports('decodeVideo', () => video.canDecode())) {
      for (const codec of mp4OrMov ? ['avc'] : ['vp9', 'vp8']) {
        if (await supports(codec, () => canEncodeVideo(codec, size))) { picture = codec; break; }
      }
    }
    if (!picture) continue;
    const sound = audio && (copyAudio ? audioCodec : mp4OrMov ? 'aac' : 'opus');
    if (audio && !copyAudio && (!await supports('decodeAudio', () => audio.canDecode()) ||
        !await supports(sound, () => canEncodeAudio(sound, stereo)))) continue;
    plans.set(extension, { format, copyVideo, copyAudio, picture, sound });
  }
  return {
    formats: [...plans.keys()],
    async convert(extension, write, progress) {
      const plan = plans.get(extension);
      if (!plan) throw new Error('Unsupported format');
      const target = new StreamTarget(new WritableStream({
        write({ data, position }) {
          signal.throwIfAborted();
          return write(data.byteLength === data.buffer.byteLength ? data.buffer : data.slice().buffer, position);
        }
      }), { chunked: true, chunkSize: 512 * 1024 });
      const output = new Output({ format: plan.format, target });
      const tracks = [];
      const picture = plan.copyVideo ? new EncodedVideoPacketSource(plan.picture)
        : new VideoSampleSource({ codec: plan.picture, quality: QUALITY_HIGH,
          transform: transform ? { ...size, fit: 'contain' } : undefined });
      output.addVideoTrack(picture, plan.copyVideo && (rotation || flip) ? { rotation, flip } : {});
      tracks.push(plan.copyVideo ? copyPackets(video, picture, first, rate) : encodeVideo(video, picture, first, rate, signal));
      if (audio) {
        const sound = plan.copyAudio ? new EncodedAudioPacketSource(plan.sound)
          : new AudioSampleSource({ codec: plan.sound, bitrate: 160000, transform: stereo });
        output.addAudioTrack(sound);
        tracks.push(plan.copyAudio ? copyPackets(audio, sound, first, 1) : encodeAudio(audio, sound, first, rate));
      }
      await mux(output, tracks, progress, signal);
    }
  };
}

// Each generator yields the next input timestamp before writing. Interleaving
// keeps the audio and video queues bounded even for full-length recordings.
async function mux(output, tracks, progress, signal) {
  const abort = () => output.cancel().catch(() => {});
  try {
    signal.throwIfAborted();
    await output.start();
    signal.addEventListener('abort', abort, { once: true });
    const heads = [];
    for (const track of tracks) heads.push(await track.next());
    if (heads.some(head => head.done)) throw new Error('Empty media track');
    while (heads.some(head => !head.done)) {
      signal.throwIfAborted();
      const [video, audio] = heads;
      const index = video.done || (audio && !audio.done && audio.value < video.value) ? 1 : 0;
      progress(heads[index].value);
      heads[index] = await tracks[index].next();
    }
    signal.throwIfAborted();
    await output.finalize();
  } catch (error) {
    await abort();
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    for (const track of tracks) await track.return();
  }
}

async function* copyPackets(track, source, first, rate) {
  let metadata = { decoderConfig: await track.getDecoderConfig() };
  for await (const packet of new EncodedPacketSink(track).packets()) {
    const time = packet.timestamp - first;
    yield time;
    await source.add(packet.clone({ timestamp: time / rate, duration: packet.duration / rate }), metadata);
    metadata = undefined;
  }
  source.close();
}

async function* videoSamples(track, signal) {
  // Some WebViews accept the configuration before discovering that the
  // device cannot allocate a second hardware decoder alongside playback.
  let started = false;
  try {
    for await (const sample of new VideoSampleSink(track).samples()) {
      started = true;
      yield sample;
    }
  } catch (error) {
    if (signal.aborted || started) throw error;
    yield* new VideoSampleSink(track, { hardwareAcceleration: 'prefer-software' }).samples();
  }
}

async function* encodeVideo(track, source, first, rate, signal) {
  for await (const sample of videoSamples(track, signal)) {
    try {
      const time = sample.timestamp - first;
      yield time;
      sample.setTimestamp(time / rate);
      sample.setDuration(sample.duration / rate);
      await source.add(sample);
    } finally { sample.close(); }
  }
  source.close();
}

// Stretch works on interleaved stereo PCM. Keep a single processing window
// across decoder blocks and flush its tail to the exact requested frame count.
export function createTempo(sampleRate, rate, start) {
  const stretch = new Stretch({ sampleRate, createBuffers: true });
  stretch.tempo = rate;
  let read = 0, written = 0;
  return (pcm) => {
    if (pcm) read += pcm.length / 2;
    const remaining = Math.round(read / rate) - written;
    if (pcm) stretch.inputBuffer.putSamples(pcm);
    else stretch.inputBuffer.putSamples(new Float32Array(stretch.inputChunkSize * 4));
    stretch.process();
    const frames = Math.min(remaining, stretch.outputBuffer.frameCount);
    if (frames <= 0) return null;
    const data = new Float32Array(frames * 2);
    stretch.outputBuffer.receiveSamples(data, frames);
    const timestamp = start + written / sampleRate;
    written += frames;
    return new AudioSample({ data, format: 'f32', numberOfChannels: 2, sampleRate, timestamp });
  };
}

function stereoPcm(sample) {
  const data = new Float32Array(sample.numberOfFrames * 2);
  if (sample.numberOfChannels === 2) {
    sample.copyTo(data, { format: 'f32', planeIndex: 0 });
  } else {
    const plane = new Float32Array(sample.numberOfFrames);
    for (let channel = 0; channel < sample.numberOfChannels; channel++) {
      sample.copyTo(plane, { format: 'f32-planar', planeIndex: channel });
      for (let i = 0; i < plane.length; i++) {
        if (sample.numberOfChannels === 1) data[2 * i] = data[2 * i + 1] = plane[i];
        else data[2 * i + channel % 2] += plane[i] / Math.ceil(sample.numberOfChannels / 2);
      }
    }
  }
  return data;
}

async function* encodeAudio(track, source, first, rate) {
  let tempo, nextTime;
  async function add(sample) {
    if (!sample) return;
    try { await source.add(sample); }
    finally { sample.close(); }
  }
  for await (const sample of new AudioSampleSink(track).samples()) {
    try {
      const time = sample.timestamp - first;
      yield time;
      if (rate === 1) {
        sample.setTimestamp(time);
        await source.add(sample);
      } else {
        // Restart after a real discontinuity so gaps stay aligned with video.
        if (!tempo || Math.abs(time - nextTime) > .02) {
          if (tempo) await add(tempo());
          tempo = createTempo(sample.sampleRate, rate, time / rate);
        }
        await add(tempo(stereoPcm(sample)));
        nextTime = time + sample.duration;
      }
    } finally { sample.close(); }
  }
  if (tempo) await add(tempo());
  source.close();
}
