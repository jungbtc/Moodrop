// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { planBoard, renderBoard } from '../Moodrop-Chrome/board.js';

const photo = (id, x, y, width = 100, height = 100) => ({ id, x, y, width, height });

test('Pinterest columns follow measured x and y, even when pins arrive out of order', () => {
  const items = [photo('c', 258, 300), photo('b', 256, 5, 50, 100), photo('a', 12, 5, 200, 100)];
  const plan = planBoard(items, { width: 212, gap: 4 });
  assert.equal(plan.columns, 2);
  assert.equal(plan.height, 312);
  assert.deepEqual(plan.tiles.map(t => [t.item.id, t.x, t.y, t.width, t.height]), [
    ['a', 4, 4, 100, 50], ['b', 108, 4, 100, 200], ['c', 108, 208, 100, 100],
  ]);
  assert.equal(items[0].id, 'c');
  const reflow = planBoard(items, { width: 212, gap: 4, columns: 2 });
  assert.equal(reflow.tiles[2].x, 4);
  assert.equal(reflow.tiles[2].y, 58);
});

test('missing positions fall back to masonry and zero-gap columns share integer edges', () => {
  const plan = planBoard([photo(1), photo(2), photo(3), photo(4)], { width: 201, gap: 0 });
  assert.equal(plan.columns, 2);
  const [a, b, c] = plan.tiles;
  assert.equal(a.x, 0);
  assert.equal(a.x + a.width, b.x);
  assert.equal(b.x + b.width, 201);
  assert.equal(c.x, b.x);
  assert.equal(c.y, b.y + b.height);
  const one = planBoard([photo(1)], { gap: 0, columns: 6 });
  assert.equal(one.columns, 1);
  assert.equal(one.width, 3200);
  assert.equal(one.height, 3200);
});

test('scaling preserves every pin, its aspect ratio, and canvas limits', () => {
  for (const n of [8, 40, 680]) {
    const items = Array.from({ length: n }, (_, i) => photo(i, (i % 4) * 200, i, 13, 17));
    const plan = planBoard(items, { width: 12000, gap: 13 });
    assert.equal(plan.tiles.length, n);
    assert.ok(plan.width < 12000 && plan.height <= 16384 && plan.width * plan.height <= 48_000_000);
    const edges = new Map();
    for (const t of plan.tiles) {
      assert.ok(t.width > 0 && t.height > 0 && t.x + t.width <= plan.width);
      assert.ok(t.y >= (edges.get(t.x) ?? 0) && t.y + t.height <= plan.height);
      assert.ok(Math.abs(t.height - t.width * 17 / 13) <= 0.5);
      edges.set(t.x, t.y + t.height);
    }
  }
});

test('rejects empty, invalid, or impractically long boards with guidance', () => {
  assert.throws(() => planBoard([]), /선택/);
  assert.throws(() => planBoard([photo(1)], { width: 40, gap: 20 }), /여백/);
  assert.throws(() => planBoard([photo(1, 0, 0, 0)]), /크기/);
  assert.throws(() => planBoard(Array.from({ length: 1000 }, (_, i) => photo(i, 0, i))), /나눠/);
});

test('renders a JPEG, advances progress, and closes each bitmap even on cancellation', async t => {
  const drawn = [], progress = [];
  let live = 0;
  let abortAfterDecode;
  const ctx = {
    fillRect() { assert.equal(this.fillStyle, '#333333'); },
    drawImage(bitmap, ...rect) { drawn.push([bitmap.id, ...rect]); },
    isContextLost() { return false; },
  };
  globalThis.OffscreenCanvas = class {
    getContext() { return ctx; }
    async convertToBlob({ type, quality }) {
      assert.ok(quality >= 0.9);
      return new Blob(['jpeg'], { type });
    }
  };
  globalThis.createImageBitmap = async blob => {
    assert.equal(++live, 1);
    abortAfterDecode?.abort();
    return { id: blob, close() { live--; } };
  };
  t.after(() => { delete globalThis.OffscreenCanvas; delete globalThis.createImageBitmap; });
  const items = [photo(1), photo(2)].map(item => ({ ...item, blob: item.id }));
  const plan = planBoard(items, { width: 100, gap: 0, background: '#333333' });
  const jpg = await renderBoard(plan, { onProgress: (...args) => progress.push(args) });
  assert.equal(jpg.type, 'image/jpeg');
  assert.deepEqual(progress, [[1, 2], [2, 2]]);
  assert.deepEqual(drawn, [[1, 0, 0, 50, 50], [2, 50, 0, 50, 50]]);
  assert.equal(live, 0);
  abortAfterDecode = new AbortController();
  await assert.rejects(renderBoard(plan, { signal: abortAfterDecode.signal }), { name: 'AbortError' });
  assert.equal(live, 0);
  assert.equal(drawn.length, 2);
});
