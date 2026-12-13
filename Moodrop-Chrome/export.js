// SPDX-License-Identifier: GPL-3.0-only
import { fetchImage } from './images.js';
import { planBoard, renderBoard } from './board.js';
import { Zip } from './zip.js';

// Keep a bounded set of compressed blobs in the panel. Pixel buffers are
// released as each image is checked or rendered.
const LIMIT = 768 * 1024 ** 2;
export function filename(value, fallback = 'Moodrop') {
  const clean = String(value ?? '').normalize('NFC')
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/g, ' ')
    .replace(/^[.\s]+/, '').replace(/\s+/g, ' ').trim();
  const name = Array.from(clean).slice(0, 48).join('').replace(/[. ]+$/, '');
  if (!name) return fallback;
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? '_' + name : name;
}

export async function makeExport({ pins, title, mode, settings, signal, progress }) {
  if (!pins.length) throw new Error('저장할 핀을 선택해 주세요.');
  const controller = new AbortController();
  const stop = AbortSignal.any([controller.signal, signal]);
  const results = new Array(pins.length);
  const failed = [];
  let index = 0, done = 0, bytes = 0;
  const notify = (step, current, total) => progress?.(step, current, total);
  async function worker() {
    while (index < pins.length) {
      stop.throwIfAborted();
      const i = index++;
      const pin = pins[i];
      let image;
      try {
        image = await fetchImage(pin, stop);
      } catch (error) {
        stop.throwIfAborted();
        if (error.status === 429) throw error;
        failed.push({pin, reason: error.message});
      }
      if (image) {
        bytes += image.blob.size;
        if (bytes > LIMIT) throw new Error('선택한 이미지가 768MB를 넘어요. 핀을 나눠서 저장해 주세요.');
        results[i] = { ...pin, ...image };
      }
      notify('이미지 받는 중', ++done, pins.length);
    }
  }

  notify('이미지 받는 중', 0, pins.length);
  try {
    await Promise.all(Array.from({length: Math.min(3, pins.length)}, worker));
  } finally {
    controller.abort();
  }
  signal.throwIfAborted();
  const items = results.filter(Boolean);
  if (!items.length) throw new Error(failed[0]?.reason || '이미지를 받지 못했어요.');
  const base = filename(title);
  let blob, name, dimensions;
  if (mode === 'board') {
    const plan = planBoard(items, settings);
    dimensions = [plan.width, plan.height];
    notify('무드보드 만드는 중', 0, items.length);
    blob = await renderBoard(plan, {signal, onProgress: (n, total) => notify('무드보드 만드는 중', n, total)});
    name = base + ' - 무드보드.jpg';
  } else if (pins.length === 1) {
    const [item] = items;
    blob = item.blob;
    name = filename(item.title, base) + '.' + item.ext;
  } else {
    const zip = new Zip();
    for (const [i, item] of items.entries()) {
      const num = String(i + 1).padStart(Math.max(3, String(items.length).length), '0');
      await zip.add(num + ' ' + filename(item.title, 'Pin') + '.' + item.ext, item.blob, signal);
      notify('ZIP 만드는 중', i + 1, items.length);
    }
    blob = zip.finish();
    name = base + ' - 이미지.zip';
  }
  signal.throwIfAborted();
  return {blob, name, dimensions, count: items.length, failed};
}
