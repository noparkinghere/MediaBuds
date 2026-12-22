(() => {
  // Coordinates, widths and font sizes are stored in oriented source pixels. Only
  // the final transform depends on whether we are drawing the preview or a copy.
  function font(size) {
    return '600 ' + size + 'px "Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif';
  }

  function contrast(color) {
    const rgb = parseInt(color.slice(1), 16);
    return (rgb >>> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114 > 154000
      ? '#111827' : '#ffffff';
  }

  function bounds(m, ctx) {
    if (m.type === 'text') {
      const lines = m.text.split('\n');
      ctx.font = font(m.size);
      let width = m.size * 0.5;
      for (const line of lines) width = Math.max(width, ctx.measureText(line).width);
      return { x: m.x, y: m.y, w: width, h: m.size * 1.22 * lines.length };
    }
    if (m.type === 'number') {
      const radius = m.size * 0.78;
      return { x: m.x - radius, y: m.y - radius, w: radius * 2, h: radius * 2 };
    }
    let left = Math.min(m.x, m.x2), right = Math.max(m.x, m.x2);
    let top = Math.min(m.y, m.y2), bottom = Math.max(m.y, m.y2);
    for (const point of m.points || []) {
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      top = Math.min(top, point.y);
      bottom = Math.max(bottom, point.y);
    }
    const pad = m.width * (m.type === 'highlight' ? 2 : 0.5);
    return { x: left - pad, y: top - pad, w: right - left + pad * 2, h: bottom - top + pad * 2 };
  }

  function distance(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const along = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - along * dx, p.y - a.y - along * dy);
  }
  function hit(marks, point, tolerance, ctx) {
    return marks.findLastIndex(m => {
      const box = bounds(m, ctx);
      if (point.x < box.x - tolerance || point.x > box.x + box.w + tolerance ||
          point.y < box.y - tolerance || point.y > box.y + box.h + tolerance) return false;
      if (m.points) return m.points.some((p, i) => distance(point, m.points[i - 1] || m, p)
        <= tolerance + m.width * (m.type === 'highlight' ? 2 : 0.5));
      if (m.type === 'line' || m.type === 'arrow')
        return distance(point, m, { x: m.x2, y: m.y2 }) <= tolerance + m.width;
      return true;
    });
  }
  function move(m, dx, dy, area, ctx) {
    const box = bounds(m, ctx);
    const limit = (offset, start, size, length) =>
      Math.min(Math.max(0, length - start - size), Math.max(Math.min(0, -start), offset));
    dx = limit(dx, box.x, box.w, area.width);
    dy = limit(dy, box.y, box.h, area.height);
    if (dx === 0 && dy === 0) return m;
    const result = { ...m, x: m.x + dx, y: m.y + dy, x2: m.x2 + dx, y2: m.y2 + dy };
    if (m.points) result.points = m.points.map(p => ({ x: p.x + dx, y: p.y + dy }));
    return result;
  }
  function paintMark(ctx, m) {
    ctx.save();
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = ctx.fillStyle = m.color;
    ctx.lineWidth = m.width;
    ctx.beginPath();
    const dx = m.x2 - m.x, dy = m.y2 - m.y;
    if (m.type === 'text') {
      ctx.font = font(m.size);
      ctx.textBaseline = 'top';
      ctx.lineWidth = m.size * 0.095;
      ctx.strokeStyle = contrast(m.color);
      m.text.split('\n').forEach((line, i) => {
        const y = m.y + (0.06 + 1.22 * i) * m.size;
        if (m.outline) ctx.strokeText(line, m.x, y);
        ctx.fillText(line, m.x, y);
      });
    } else if (m.type === 'number') {
      ctx.arc(m.x, m.y, m.size * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = font(m.size);
      ctx.fillStyle = contrast(m.color);
      ctx.fillText(m.text, m.x, m.y + m.size * 0.04, m.size * 1.32);
    } else if (m.type === 'rect' || m.type === 'ellipse') {
      if (m.type === 'rect') ctx.rect(m.x, m.y, dx, dy);
      else ctx.ellipse(m.x + dx / 2, m.y + dy / 2, Math.abs(dx) / 2, Math.abs(dy) / 2, 0, 0, Math.PI * 2);
      if (m.filled) ctx.fill();
      else ctx.stroke();
    } else if (m.points) {
      if (m.type === 'highlight') {
        ctx.globalAlpha = 0.4;
        ctx.lineWidth *= 4;
      }
      if (m.points.length < 2) {
        ctx.arc(m.x, m.y, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.moveTo(m.x, m.y);
        for (const { x, y } of m.points) ctx.lineTo(x, y);
        ctx.stroke();
      }
    } else {
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(m.x2, m.y2);
      ctx.stroke();
      if (m.type === 'arrow') {
        const length = Math.min(m.width * 5, Math.hypot(dx, dy) * 0.44);
        ctx.translate(m.x2, m.y2);
        ctx.rotate(Math.atan2(dy, dx));
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-length, length * 0.5);
        ctx.lineTo(-length, -length * 0.5);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function paint(target, marks, crop, selected = -1) {
    const ctx = target.getContext('2d');
    ctx.save();
    ctx.scale(target.width / crop.w, target.height / crop.h);
    ctx.translate(-crop.x, -crop.y);
    for (const mark of marks) paintMark(ctx, mark);
    if (marks[selected]) {
      const box = bounds(marks[selected], ctx);
      const px = crop.w / target.width;
      ctx.lineWidth = 1.6 * px;
      ctx.strokeStyle = '#111827';
      const frame = () => ctx.strokeRect(box.x - 4 * px, box.y - 4 * px, box.w + 8 * px, box.h + 8 * px);
      frame();
      ctx.setLineDash([5 * px, 5 * px]);
      ctx.strokeStyle = '#fff';
      frame();
    }
    ctx.restore();
  }

  // Uncompressed 24-bit BMP, bottom-up BGR rows padded to a four-byte boundary.
  // Chromium has no BMP canvas encoder. The editor has already flattened alpha.
  function bitmap(canvas) {
    const { width, height } = canvas;
    const stride = (width * 3 + 3) & ~3;
    const size = 54 + stride * height;
    if (size > 64 * 1024 * 1024) throw new Error('图片内容无效或超过 64 MB');
    const bytes = new Uint8Array(size);
    const header = new DataView(bytes.buffer);
    header.setUint16(0, 0x4d42, true);
    header.setUint32(2, size, true);
    header.setUint32(10, 54, true);
    header.setUint32(14, 40, true);
    header.setInt32(18, width, true);
    header.setInt32(22, height, true);
    header.setUint16(26, 1, true);
    header.setUint16(28, 24, true);
    header.setUint32(34, size - 54, true);
    const ctx = canvas.getContext('2d');
    for (let start = 0; start < height; start += 256) {
      const count = Math.min(256, height - start);
      const { data } = ctx.getImageData(0, start, width, count);
      let pixel = 0;
      for (let y = start; y < start + count; y++) {
        let offset = 54 + (height - y - 1) * stride;
        for (let x = 0; x < width; x++, pixel += 4) {
          bytes[offset++] = data[pixel + 2];
          bytes[offset++] = data[pixel + 1];
          bytes[offset++] = data[pixel];
        }
      }
    }
    return bytes;
  }

  const api = { bounds, hit, move, paint, bitmap };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.photoGraphics = api;
})();
