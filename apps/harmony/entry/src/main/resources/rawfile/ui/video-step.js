(() => {
  const second = 1_000_000;
  // VideoFrame timestamps are in microseconds. Cross a boundary by a few
  // microseconds to allow for the media timeline's rounding to a different scale.
  const inset = 3;

  async function adjacentFrame(current, direction, end, readAt) {
    const start = current.timestamp;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) throw new Error('Invalid frame time');
    if (direction < 0) {
      if (start <= 0) return null;
      const previous = await readAt(Math.max(0, start - inset));
      return previous.timestamp < start ? previous : null;
    }
    // A packet's duration is a search hint. It may differ from the interval
    // between displayed frames, especially for reordered or variable-rate video.
    let gap = Number.isSafeInteger(current.duration) && current.duration > 0 ? current.duration : 40_000;
    let lower = start;
    let next;
    while (lower < end) {
      const position = Math.min(end, start + gap + inset);
      const sample = await readAt(position);
      if (sample.timestamp > start) {
        next = sample;
        break;
      }
      lower = position;
      gap *= 2;
    }
    if (!next) return null;
    // Confirm that the frame immediately before the candidate is the original.
    // If an estimate crossed several frames, narrow the range and try again.
    while (next.timestamp - lower > inset) {
      const previous = await readAt(next.timestamp - inset);
      if (previous.timestamp <= start) return next;
      if (previous.timestamp >= next.timestamp) throw new Error('Frame boundary did not advance');
      next = previous;
      const mid = Math.floor((lower + next.timestamp) / 2);
      if (mid <= lower) break;
      const sample = await readAt(mid);
      if (sample.timestamp > start) next = sample;
      else lower = mid;
    }
    return next;
  }

  function snapshot(media) {
    if (typeof VideoFrame !== 'function') return null;
    let frame;
    try {
      frame = new VideoFrame(media);
      return { timestamp: frame.timestamp, duration: frame.duration };
    } catch {
      // Some WebViews expose VideoFrame but cannot wrap video elements.
      // Indexed media can still use the playback position and packet times.
      return null;
    } finally {
      frame?.close();
    }
  }

  function waitFor(media, event, signal) {
    return new Promise((resolve, reject) => {
      const finish = result => {
        clearTimeout(timer);
        media.removeEventListener(event, finish);
        media.removeEventListener('error', finish);
        signal.removeEventListener('abort', finish);
        if (result?.type === event) resolve();
        else reject(new Error('Frame seek interrupted'));
      };
      const timer = setTimeout(finish, 8000);
      media.addEventListener(event, finish);
      media.addEventListener('error', finish);
      signal.addEventListener('abort', finish);
      if (signal.aborted || media.error) finish();
    });
  }

  let loading;
  function loadIndex() {
    if (window.videoIndex) return window.videoIndex;
    if (!loading) loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'video-index.js';
      script.onload = () => resolve(window.videoIndex);
      script.onerror = () => { loading = null; reject(new Error('Missing frame index')); };
      document.head.append(script);
    });
    return loading;
  }

  function create(video, { notify, currentItem }) {
    let probe, pending, releaseTimer, controller, reader, still;
    const links = new Map();

    function release() {
      clearTimeout(releaseTimer);
      controller?.abort();
      controller = reader = null;
      if (probe) {
        probe.removeAttribute('src');
        probe.load();
        probe = null;
      }
    }
    function hideStill() {
      if (!still) return;
      still.canvas.remove();
      still.canvas.width = still.canvas.height = 0;
      still = null;
    }
    function cancel() {
      pending = null;
      video.removeAttribute('aria-busy');
      links.clear();
      hideStill();
      release();
    }
    for (const type of ['play', 'emptied', 'error']) video.addEventListener(type, cancel);
    video.addEventListener('seeking', () => {
      // Timeline input, a normal seek or a file change takes priority.
      if (!pending || Math.abs(video.currentTime - pending.position) > 0.0001) cancel();
    });

    async function index(task) {
      if (reader != null) return reader;
      try {
        const library = await loadIndex();
        task.signal.throwIfAborted();
        const opened = await library.open(task.source, currentItem().size, task.signal, mediaTags.readRange);
        task.signal.throwIfAborted();
        reader = opened;
      } catch (error) {
        if (task.signal.aborted) throw error;
        // Some playable formats have no supported index. Use the player's own
        // decoder to measure their frame boundaries instead.
        reader = false;
      }
      return reader;
    }

    async function sample(position, task) {
      const { signal } = task;
      signal.throwIfAborted();
      if (!probe) {
        probe = document.createElement('video');
        probe.muted = probe.playsInline = true;
        probe.preload = 'metadata';
        probe.crossOrigin = video.crossOrigin;
        probe.src = task.source;
        await waitFor(probe, 'loadedmetadata', signal);
      }
      signal.throwIfAborted();
      probe.currentTime = position / second;
      await waitFor(probe, 'seeked', signal);
      signal.throwIfAborted();
      const frame = snapshot(probe);
      if (!frame) throw new Error('No decoded frame timing');
      return frame;
    }

    async function present(target, task, table) {
      const { signal } = task;
      task.position = target.timestamp <= 0 ? 0 :
        Math.min(Math.floor(video.duration * second) - inset, target.timestamp + inset) / second;
      video.currentTime = task.position;
      await waitFor(video, 'seeked', signal);
      signal.throwIfAborted();
      const shown = snapshot(video);
      if (!shown || Math.abs(shown.timestamp - target.timestamp) <= inset) {
        hideStill();
        return;
      }
      // A native seek can land on the wrong B-frame for variable-rate MP4.
      // Decode that one frame in presentation order, including for copy/save.
      if (!table) throw new Error('Unexpected frame');
      const canvas = window.mediaTools.canvas(video.videoWidth, video.videoHeight);
      await table.draw(target.timestamp + inset, canvas);
      signal.throwIfAborted();
      hideStill();
      canvas.className = 'video-step-frame';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.transform = video.style.transform;
      video.after(canvas);
      still = { canvas, target };
    }

    async function run(task) {
      const { signal } = task;
      if (video.seeking) await waitFor(video, 'seeked', signal);
      const table = await index(task);
      while (task.queue.length) {
        signal.throwIfAborted();
        const direction = task.queue.shift();
        const visible = still?.target ?? snapshot(video);
        const position = visible?.timestamp ?? Math.round(video.currentTime * second);
        const entry = table && await table.at(Math.max(0, position + inset));
        const indexed = entry && (!visible || Math.abs(entry.timestamp - position) <= inset);
        const current = indexed ? entry : visible;
        if (!current) throw new Error('No timing information');
        // Some containers report the presentation time of the final frame
        // as the duration. Include that packet, but keep native seeks below EOF.
        const end = Math.round(video.duration * second) + (indexed ? inset : -inset);
        const key = current.timestamp + ':' + direction;
        const target = links.get(key) ?? await adjacentFrame(current, direction, end,
          time => indexed ? table.at(time) : sample(time, task));
        if (signal.aborted || !video.paused || video.currentSrc !== task.source ||
            Math.abs(video.currentTime - task.position) > 0.0001) return;
        if (!target) {
          notify(direction < 0 ? '已到第一帧' : '已到最后一帧');
          continue;
        }
        await present(target, task, indexed && table);
        if (links.size >= 256) links.clear();
        links.set(key, target);
        links.set(target.timestamp + ':' + -direction, current);
      }
    }

    function step(direction) {
      if (pending) { pending.queue.push(direction); return; }
      if (!video.currentSrc || (video.readyState < 2 && !video.seeking) ||
          !Number.isFinite(video.duration) || video.duration <= 0) {
        notify('当前视频暂时无法逐帧定位');
        return;
      }
      video.pause();
      video.setAttribute('aria-busy', 'true');
      clearTimeout(releaseTimer);
      controller ??= new AbortController();
      const task = { signal: controller.signal, source: video.currentSrc,
        position: video.currentTime, queue: [direction] };
      pending = task;
      run(task).catch(() => {
        if (task.signal.aborted) return;
        release();
        notify('当前视频暂时无法逐帧定位');
      }).finally(() => {
        if (pending !== task) return;
        pending = null;
        video.removeAttribute('aria-busy');
        releaseTimer = setTimeout(release, 2500);
      });
    }
    return { step, cancel, image: () => still?.canvas ?? video };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { adjacentFrame };
  else { window.createVideoStepper = create; window.loadVideoIndex = loadIndex; }
})();
