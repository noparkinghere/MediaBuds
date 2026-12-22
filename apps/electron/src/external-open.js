const fs = require('node:fs');
const path = require('node:path');
const { mediaKind } = require('@mediabuds/core');

function mediaPathsFromArgs(args) {
  const paths = [];
  for (const arg of args) {
    if (typeof arg !== 'string' || !path.isAbsolute(arg) || !mediaKind(arg)) continue;
    try {
      if (fs.statSync(arg).isFile() && !paths.includes(arg)) paths.push(arg);
    } catch (_) { /* The file may have been moved or deleted. */ }
  }
  return paths;
}

// A bulk selection should never start hundreds of Chromium renderers. The last
// window keeps overflow items together for browsing in request order.
function planMediaWindows(items, ids, listId, kind) {
  if (kind !== 'video' && kind !== 'image') throw new Error('无效的媒体选择');
  if (!Array.isArray(ids) || !ids.length || typeof listId !== 'string' || listId.length > 80)
    throw new Error('无效的媒体选择');
  const available = new Set(items.filter(item => item.kind === kind).map(item => item.id));
  const selection = [...new Set(ids)];
  if (selection.some(id => !available.has(id))) throw new Error(kind === 'video' ? '视频不在媒体库中' : '图片不在媒体库中');
  const limit = 8;
  return selection.slice(0, limit).map((id, i) => ({
    id, listId, group: i === limit - 1 && selection.length > limit ? selection.slice(i) : null
  }));
}

function windowPosition(area, target, offset, occupied = []) {
  const place = (origin, length, start, size, cascade) => {
    const space = Math.max(0, length - size);
    const step = Math.min(32, Math.ceil(space / 9));
    const base = Math.min(space, Math.max(0, Math.round(start - origin)));
    return origin + (base + cascade * step) % (space + 1);
  };
  // Closing an earlier window can leave a gap. Prefer an unoccupied position
  // so that opening the next file does not completely cover another window.
  let result;
  for (let i = 0; i < 9; i++) {
    const cascade = (offset + i - 1) % 9 + 1;
    const x = place(area.x, area.width, target.x, target.width, cascade);
    const y = place(area.y, area.height, target.y, target.height, cascade);
    result = { x, y };
    if (!occupied.some(other => Math.abs(other.x - x) < 8 && Math.abs(other.y - y) < 8)) break;
  }
  return result;
}

module.exports = { mediaPathsFromArgs, planMediaWindows, windowPosition };
