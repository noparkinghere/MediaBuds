(() => {
  // LRC offsets move the text earlier for positive values. Multiple stamps can share a verse.
  function parseLyrics(text) {
    const offset = Number(text.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1] || 0) / 1000;
    const lines = [];
    let remaining = 1024 * 1024;
    const stamp = /\[(\d{1,4}):([0-5]?\d)(?:[.:](\d{1,3}))?\]/g;
    for (const row of text.split(/\r?\n/)) {
      const content = row.replace(stamp, '').replace(/\[(?:ar|ti|al|by|offset|length|re|ve):[^\]]*\]/gi, '').trim();
      if (!content) continue;
      for (const match of row.matchAll(stamp)) {
        const time = Number(match[1]) * 60 + Number(match[2]) + Number('0.' + (match[3] || '0')) - offset;
        remaining -= content.length;
        if (remaining < 0) break;
        if (Number.isFinite(time)) lines.push({ time, content });
        if (lines.length >= 10000) break;
      }
      if (remaining < 0 || lines.length >= 10000) break;
    }
    lines.sort((a, b) => a.time - b.time);
    const merged = [];
    for (const line of lines) {
      const last = merged[merged.length - 1];
      if (last?.time === line.time) last.content += '\n' + line.content;
      else merged.push(line);
    }
    return merged;
  }
  function activeLine(lines, time) {
    let low = 0, high = lines.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (lines[mid].time <= time) low = mid + 1;
      else high = mid;
    }
    return low - 1;
  }

  class PlayOrder {
    constructor(random = Math.random) {
      this.random = random;
      this.reset();
    }
    reset() {
      this.ids = [];
      this.current = null;
      this.mode = 'sequence';
      this.priority = [];
      this.history = [];
      this.deck = [];
    }
    sync(ids, current, mode) {
      const changed = mode !== this.mode || ids.length !== this.ids.length || ids.some((id, i) => id !== this.ids[i]);
      this.mode = mode;
      this.current = current;
      this.ids = ids;
      this.priority = this.priority.filter(id => id !== current && ids.includes(id));
      if (changed) {
        this.history = [];
        this.deck = [];
      } else if (mode === 'shuffle') this.deck = this.deck.filter(id => id !== current);
      if (mode === 'shuffle' && !this.deck.length) {
        this.deck = ids.filter(id => id !== current);
        for (let i = this.deck.length - 1; i > 0; i--) {
          const j = Math.floor(this.random() * (i + 1));
          [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]];
        }
      }
    }
    enqueue(id, first = false) {
      if (!this.ids.includes(id) || this.current === id) return;
      this.remove(id);
      if (first) this.priority.unshift(id);
      else this.priority.push(id);
    }
    remove(id) { this.priority = this.priority.filter(entry => entry !== id); }
    peek(step = 1, ended = true) {
      const index = this.ids.indexOf(this.current);
      if (index < 0) return;
      if (step > 0 && this.priority.length) return this.priority[0];
      if (ended && this.mode === 'one') return this.current;
      if (step < 0 && this.history.length) return this.history[this.history.length - 1];
      if (this.mode === 'shuffle' && step > 0) return this.deck[0] || this.current;
      if (ended && this.mode === 'sequence' && index === this.ids.length - 1) return;
      return this.ids[(index + step + this.ids.length) % this.ids.length];
    }
    take(step, ended) {
      const id = this.peek(step, ended);
      if (!id || id === this.current) return id;
      if (step < 0 && this.history.length) {
        this.history.pop();
        if (this.mode === 'shuffle') this.deck.unshift(this.current);
        else this.priority.unshift(this.current);
      } else if (step > 0 && (this.mode === 'shuffle' || this.priority.length)) {
        this.history.push(this.current);
        if (this.history.length > 500) this.history.shift();
      } else this.history = [];
      this.remove(id);
      return id;
    }
  }
  const tools = { parseLyrics, activeLine, PlayOrder };
  if (typeof module !== 'undefined') module.exports = tools;
  else window.musicTools = tools;
})();

if (typeof window !== "undefined") (() => {
  const t = window.i18n.text;
  const { element, button, openTool } = window.mediaTools;
  const modes = { sequence: '顺序播放', repeat: '列表循环', one: '单曲循环', shuffle: '随机播放' };
  const presets = [
    ['原声', [0, 0, 0, 0, 0]], ['低音增强', [6, 3, 0, 0, 0]],
    ['人声', [-3, -1, 3, 4, 1]], ['摇滚', [4, 1, -2, 2, 4]],
    ['古典', [2, 0, -1, 1, 3]], ['夜间', [-4, -1, 2, 0, -3]]
  ];
  window.createMusicSound = (audio, notify, onChange) => {
    const selectors = [document.getElementById('music-mode'), document.getElementById('listen-mode')];
    const equalizers = new Set();
    let context, filters, preamp;
    function apply() {
      const { bands } = musicPreferences.get();
      // Leave the normal HTML playback path untouched until a sound adjustment is requested.
      if (!context && (!bands.some(Boolean) || audio.paused)) return;
      try {
        if (!context) {
          const graph = new AudioContext();
          const nodes = [60, 250, 1000, 4000, 14000].map((frequency, index) => {
            const node = graph.createBiquadFilter();
            node.type = index === 0 ? 'lowshelf' : index === 4 ? 'highshelf' : 'peaking';
            node.frequency.value = Math.min(frequency, graph.sampleRate * 0.45);
            node.Q.value = 1;
            return node;
          });
          const gain = graph.createGain();
          nodes.reduce((last, next) => last.connect(next), gain).connect(graph.destination);
          graph.createMediaElementSource(audio).connect(gain);
          context = graph;
          filters = nodes;
          preamp = gain;
        }
        if (!audio.paused && context.state === 'suspended') context.resume().catch(() => notify(t('当前设备无法启用均衡器')));
        preamp.gain.setTargetAtTime(10 ** (-Math.max(0, ...bands) / 20), context.currentTime, 0.015);
        filters.forEach((node, i) => node.gain.setTargetAtTime(bands[i], context.currentTime, 0.015));
      } catch { notify(t('当前设备无法启用均衡器')); }
    }
    function populate() {
      for (const select of selectors) {
        select.replaceChildren(...portable.musicModes.map(mode => new Option(t(modes[mode]), mode)));
        select.value = musicPreferences.get().mode;
      }
    }
    for (const select of selectors) select.addEventListener('change', () => setMode(select.value));
    function setMode(mode) { musicPreferences.set({ ...musicPreferences.get(), mode }); }
    function mount(parent) {
      const select = element('select');
      const group = element('div', 'equalizer-bands');
      select.setAttribute('aria-label', t('均衡器预设'));
      parent.replaceChildren(select, group);
      const sliders = ['60 Hz', '250 Hz', '1 kHz', '4 kHz', '14 kHz'].map((label, index) => {
        const row = element('label', 'tone-slider', label);
        const slider = element('input');
        Object.assign(slider, { type: 'range', min: -12, max: 12, step: 1 });
        const output = element('output');
        slider.addEventListener('input', () => {
          const pref = musicPreferences.get();
          pref.bands[index] = Number(slider.value);
          musicPreferences.set(pref);
        });
        row.append(slider, output);
        group.append(row);
        return { slider, output };
      });
      select.onchange = () => {
        const preset = presets[select.selectedIndex];
        if (preset) musicPreferences.set({ ...musicPreferences.get(), bands: preset[1] });
      };
      function refresh() {
        const { bands } = musicPreferences.get();
        const current = presets.findIndex(([, levels]) => levels.every((gain, i) => gain === bands[i]));
        if (select.lang !== document.documentElement.lang) {
          select.lang = document.documentElement.lang;
          select.replaceChildren(...presets.map(([label]) => new Option(t(label))));
          const custom = new Option(t('自定义'));
          custom.disabled = true;
          select.add(custom);
        }
        select.selectedIndex = current < 0 ? presets.length : current;
        sliders.forEach(({ slider, output }, i) => {
          slider.value = bands[i];
          output.textContent = (bands[i] > 0 ? '+' : '') + bands[i] + ' dB';
        });
      }
      refresh();
      equalizers.add(refresh);
      return () => equalizers.delete(refresh);
    }
    audio.addEventListener('play', apply);
    document.addEventListener('musicpreferenceschange', () => {
      const mode = musicPreferences.get().mode;
      selectors.forEach(select => { select.value = mode; });
      equalizers.forEach(refresh => refresh());
      apply();
      onChange(mode);
    });
    document.addEventListener('languagechange', () => {
      populate();
      equalizers.forEach(refresh => refresh());
    });
    populate();
    mount(document.getElementById('music-equalizer'));
    return {
      modes, setMode,
      show() {
        const { body, dialog, footer } = openTool('均衡器', 'music-equalizer');
        const dispose = mount(body);
        dialog.addEventListener('close', dispose, { once: true });
        footer.append(button('恢复原声', () => musicPreferences.set({ ...musicPreferences.get(), bands: [0, 0, 0, 0, 0] })));
      }
    };
  };
})();
