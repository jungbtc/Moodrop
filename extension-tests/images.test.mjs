// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchImage, thumbnailURL} from '../Moodrop-Chrome/images.js';

const cdn = 'https://i.pinimg.com/';
const path = 'ab/cd/ef/abcdef1234567890abcdef1234567890.jpg';
const large = cdn + '736x/' + path;
const thumb = cdn + '236x/' + path;
const original = cdn + 'originals/' + path;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

function mock(t, handler, decode) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({url, options});
    return handler(url, options);
  });
  let closed = 0;
  globalThis.createImageBitmap = decode || (async () => ({width: 1, height: 1, close() { closed++; }}));
  t.after(() => { delete globalThis.createImageBitmap; });
  return {calls, closed: () => closed};
}

test('rejects non-CDN URLs in both previews and downloads', async t => {
  const {calls} = mock(t, () => new Response(png));
  for (const value of ['http://i.pinimg.com/a', 'https://i.pinimg.com@other.com/a',
    'https://a:b@i.pinimg.com/x', 'https://i.pinimg.com.example.org/', 'https://i.pinimg.com:1234/',
    'https://s.pinimg.com/', 'blob:https://i.pinimg.com/file', 'data:image/png;base64,t', 'invalid',
    cdn + 'x'.repeat(8200), null]) {
    const pin = {images: [value]};
    assert.equal(thumbnailURL(pin), '');
    await assert.rejects(fetchImage(pin), /주소/);
  }
  assert.equal(calls.length, 0);
});

test('tries an unsigned original then listed renditions, preserves content type, bytes and dimensions', async t => {
  const {calls, closed} = mock(t, url => url === original ? new Response(null, {status: 404}) :
    new Response(png, {headers: {'content-type': 'image/jpeg'}}));
  const pin = {images: [large + '#fragment', large, thumb, 'https://evil.test/fake']};
  assert.equal(thumbnailURL(pin), thumb);
  const {blob, ext, width, height} = await fetchImage(pin, new AbortController().signal);
  assert.deepEqual(calls.map(c => c.url), [original, large]);
  for (const {options} of calls) {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.ok(options.signal instanceof AbortSignal);
  }
  assert.deepEqual([ext, blob.type, width, height], ['png', 'image/png', 1, 1]);
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), png);
  assert.equal(closed(), 1);
});

test('signed URLs are used as supplied and explicit originals take priority', async t => {
  const {calls} = mock(t, () => new Response(png));
  await fetchImage({images: [large + '?token=x']});
  await fetchImage({images: [large, original + '?token=y']});
  assert.deepEqual(calls.map(c => c.url), [large + '?token=x', original + '?token=y']);
});

test('skips non-images, failed decoding, and oversized image dimensions, closing every bitmap', async t => {
  let decodes = 0, closed = 0;
  const {calls} = mock(t, url => new Response(url.endsWith('0') ? '<html>error</html>' : png), async () => {
    decodes++;
    if (decodes === 1) throw new Error('decoder failed');
    return {width: decodes === 2 ? 10001 : 1, height: 10000, close() { closed++; }};
  });
  const {width} = await fetchImage({images: Array.from({length: 4}, (_, i) => cdn + i)});
  assert.deepEqual([width, calls.length, decodes, closed], [1, 4, 3, 2]);
});

test('limits both reported and streamed byte lengths and limits URL attempts', async t => {
  const chunk = new Uint8Array(1024 * 1024);
  const {calls} = mock(t, url => {
    if (url === cdn + 'stream') return new Response(new ReadableStream({pull(controller) { controller.enqueue(chunk); }}));
    return new Response(png, {headers: {'content-length': 64 * 1024 * 1024 + 1}});
  });
  await assert.rejects(fetchImage({images: [cdn + 'stream']}), /64MB/);
  await assert.rejects(fetchImage({images: Array.from({length: 12}, (_, i) => cdn + i)}), /64MB/);
  assert.equal(calls.length, 7);
});

test('pre-cancelled and in-flight aborts never fetch additional candidates', async t => {
  const controller = new AbortController();
  const {calls} = mock(t, async (_, {signal}) => {
    controller.abort();
    signal.throwIfAborted();
  });
  await assert.rejects(fetchImage({images: [large]}, AbortSignal.abort()), {name: 'AbortError'});
  await assert.rejects(fetchImage({images: [large]}, controller.signal), {name: 'AbortError'});
  assert.equal(calls.length, 1);
});

test('429 pauses subsequent requests for Retry-After and skips fallbacks', async t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.now()});
  const {calls} = mock(t, () => new Response(null, {status: 429, headers: {'retry-after': '2'}}));
  const pin = {images: [large, thumb]};
  await assert.rejects(fetchImage(pin), {status: 429});
  await assert.rejects(fetchImage(pin), {status: 429});
  assert.equal(calls.length, 1);
  t.mock.timers.tick(2001);
  await assert.rejects(fetchImage(pin), {status: 429});
  assert.equal(calls.length, 2);
});
