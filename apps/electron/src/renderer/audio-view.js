(() => {
  window.createAudioView = (root, actions) => {
    const audio = root.querySelector('audio');
    const transport = window.createMediaTransport(audio, root.querySelector('[data-controls]'), actions);
    const title = root.querySelector('.audio-title');
    const queue = root.querySelector('.audio-queue');
    const label = root.querySelector('.audio-label');
    audio.addEventListener('play', () => { label.textContent = '正在播放'; });
    audio.addEventListener('pause', () => { label.textContent = '已暂停'; });
    audio.addEventListener('ended', () => { label.textContent = '播放结束'; });

    return {
      ...transport,
      setTitle(name) { title.textContent = name; },
      clear() {
        transport.clear();
        label.textContent = '音频';
      },
      updateQueue(index, count, nextTitle) {
        transport.updateQueue(index, count);
        queue.textContent = count > 1 && index >= 0
          ? `第 ${index + 1} / ${count} 首${nextTitle ? ` · 下一首：${nextTitle}` : ''}`
          : '';
      }
    };
  };
})();
