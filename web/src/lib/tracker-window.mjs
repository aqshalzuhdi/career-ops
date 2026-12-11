export const TRACKER_ROW_PX = 57;
export const TRACKER_OVERSCAN = 6;

const PAGE_HEADER_OFFSET_PX = 220;
const DESKTOP_VIEWPORT_HEIGHT_PX = 900;

export function trackerWindow({ count, rowHeight, overscan, tableTop, viewportHeight }) {
  if (count <= 0) return { start: 0, end: 0 };
  const startPx = Math.max(0, -tableTop);
  const tableHeight = count * rowHeight;
  const endPx = Math.max(startPx, Math.min(tableHeight, viewportHeight - tableTop));
  const start = Math.max(0, Math.floor(startPx / rowHeight) - overscan);
  const end = Math.min(count, Math.ceil(endPx / rowHeight) + overscan);
  return { start, end: Math.max(start, end) };
}

export function initialTrackerWindow(count) {
  return trackerWindow({
    count,
    rowHeight: TRACKER_ROW_PX,
    overscan: TRACKER_OVERSCAN,
    tableTop: PAGE_HEADER_OFFSET_PX,
    viewportHeight: DESKTOP_VIEWPORT_HEIGHT_PX,
  });
}

export function clampTrackerWindow(span, count) {
  if (count <= 0) return { start: 0, end: 0 };
  const size = Math.max(0, span.end - span.start);
  const end = Math.min(count, span.end);
  const start = Math.max(0, Math.min(span.start, end - size));
  return { start, end: Math.max(start, end) };
}
