// SPDX-License-Identifier: GPL-3.0-only
// Keep the backing bitmap below 192 MB and leave room for JPEG encoding.
const MAX_SIDE = 16384;
const MAX_PIXELS = 48_000_000;
const TOO_LONG = '무드보드가 너무 길어요. 핀을 나눠서 저장하거나 열 수를 늘려 주세요.';
const BAD_SETTINGS = '무드보드의 너비, 열 수, 여백을 확인해 주세요.';

function pinColumns(items) {
  const starts = [];
  const positions = new Map();
  for (const item of [...items].sort((a, b) => a.x - b.x)) {
    // A column can move a few CSS pixels as Pinterest loads more cards.
    if (!starts.length || item.x - starts.at(-1) >= 10) starts.push(item.x);
    if (starts.length > 16) return null;
    positions.set(item, starts.length - 1);
  }
  return { positions, count: starts.length };
}

function layout(items, positions, columns, width, gap) {
  const step = (width - gap) / columns;
  const bottom = Array(columns).fill(gap);
  const tiles = items.map(item => {
    const col = positions ? positions.get(item) : bottom.indexOf(Math.min(...bottom));
    // Round shared pixel boundaries, so that zero spacing has no visible seams.
    const x = Math.round(col * step) + gap;
    const y = bottom[col];
    const w = Math.round((col + 1) * step) - x;
    const h = Math.max(1, Math.round(w * item.height / item.width));
    bottom[col] += h + gap;
    return { item, x, y, width: w, height: h };
  });
  return { width, height: Math.max(...bottom), tiles, columns };
}

export function planBoard(items, { width = 3200, gap = 16, columns = 0, background = '#ffffff' } = {}) {
  if (!items?.length) throw new Error('무드보드에 넣을 이미지를 선택해 주세요.');
  if (![width, gap, columns].every(Number.isSafeInteger) || width < 1 || gap < 0 || columns < 0 || columns > 16) {
    throw new Error(BAD_SETTINGS);
  }
  if (items.some(item => !Number.isFinite(item.width) || !Number.isFinite(item.height) ||
      item.width <= 0 || item.height <= 0)) throw new Error('이미지 크기를 확인할 수 없어요.');

  const positioned = items.every(item => Number.isFinite(item.x) && Number.isFinite(item.y));
  const ordered = positioned ? [...items].sort((a, b) => a.y - b.y || a.x - b.x) : items;
  const pinned = !columns && positioned ? pinColumns(ordered) : null;
  const count = Math.min(items.length, columns || pinned?.count || Math.min(4, Math.ceil(Math.sqrt(items.length))));
  if (width < count + (count + 1) * gap) throw new Error(BAD_SETTINGS);

  // Recalculate actual integer rectangles after scaling. Rounding a long stack
  // of fractional heights independently can otherwise exceed the canvas limit.
  let w = Math.min(width, MAX_SIDE);
  for (;;) {
    const spacing = Math.round(gap * w / width);
    if (w < width && (w - (count + 1) * spacing) / count < 24) throw new Error(TOO_LONG);
    const plan = layout(ordered, pinned?.positions, count, w, spacing);
    if (plan.height <= MAX_SIDE && w * plan.height <= MAX_PIXELS) return { ...plan, background };
    const scale = Math.min(MAX_SIDE / plan.height, Math.sqrt(MAX_PIXELS / (w * plan.height)));
    w = Math.min(w - 1, Math.floor(w * scale));
  }
}

export async function renderBoard(plan, { background = plan.background ?? '#ffffff', signal, onProgress } = {}) {
  signal?.throwIfAborted();
  const { width, height, tiles } = plan;
  const canvas = new OffscreenCanvas(width, height);
  try {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('무드보드를 그릴 메모리가 부족해요. 너비를 줄여 주세요.');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    for (const [i, tile] of tiles.entries()) {
      signal?.throwIfAborted();
      const options = tile.width < tile.item.width ? { resizeWidth: tile.width, resizeQuality: 'high' } : {};
      const bitmap = await createImageBitmap(tile.item.blob, options);
      try {
        signal?.throwIfAborted();
        ctx.drawImage(bitmap, tile.x, tile.y, tile.width, tile.height);
      } finally {
        bitmap.close();
      }
      onProgress?.(i + 1, tiles.length);
    }
    signal?.throwIfAborted();
    if (ctx.isContextLost()) throw new Error('무드보드를 그리지 못했어요. 너비를 줄여 다시 시도해 주세요.');
    const jpg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
    signal?.throwIfAborted();
    return jpg;
  } finally {
    canvas.width = canvas.height = 0;
  }
}
