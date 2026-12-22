// Windows rounds the two window edges separately when converting between
// physical pixels and Electron coordinates. Leave room for that rounding on
// displays with fractional scaling, including monitors left of the primary.
function windowArea({ workArea, scaleFactor }) {
  if (Number.isInteger(scaleFactor)) return workArea;
  const dx = workArea.width >= 324 ? 2 : 0;
  const dy = workArea.height >= 304 ? 2 : 0;
  return { x: workArea.x + dx, y: workArea.y + dy,
    width: workArea.width - 2 * dx, height: workArea.height - 2 * dy };
}

function centeredBounds(area, origin, size) {
  const width = Math.min(area.width, Math.round(size.width));
  const height = Math.min(area.height, Math.round(size.height));
  const x = Math.round(origin.x + (origin.width - width) / 2);
  const y = Math.round(origin.y + (origin.height - height) / 2);
  return {
    x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)),
    width, height
  };
}

// Use the video's actual display dimensions, including rotation. Match physical
// pixels where possible. If the minimum window cannot match the aspect ratio,
// the renderer centers the whole frame within the remaining space.
function fitVideoBounds(display, origin, video) {
  if (![video?.width, video?.height].every(n => Number.isSafeInteger(n) && n > 0 && n <= 0x7fffffff)) return null;
  const area = windowArea(display);
  const natural = 1 / display.scaleFactor;
  const minimum = Math.max(320 / video.width, 300 / video.height);
  const scale = Math.min(Math.max(natural, minimum), area.width / video.width, area.height / video.height);
  return centeredBounds(area, origin, {
    width: Math.max(320, video.width * scale),
    height: Math.max(300, video.height * scale)
  });
}

module.exports = { windowArea, centeredBounds, fitVideoBounds };
