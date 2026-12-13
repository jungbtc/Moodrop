// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {crc32} from 'node:zlib';
import {Zip} from '../Moodrop-Chrome/zip.js';

async function verify(archive, items) {
  assert.equal(archive.type, 'application/zip');
  const b = Buffer.from(await archive.arrayBuffer());
  const end = b.length - 22;
  assert.equal(b.readUInt32LE(end), 0x06054b50);
  assert.equal(b.readUInt16LE(end + 10), items.length);
  let central = b.readUInt32LE(end + 16);
  assert.equal(central + b.readUInt32LE(end + 12), end);
  let local = 0;
  for (const [name, bytes] of items) {
    assert.equal(b.readUInt32LE(central), 0x02014b50);
    assert.equal(b.readUInt32LE(central + 42), local);
    assert.equal(b.readUInt32LE(local), 0x04034b50);
    assert.equal(b.readUInt16LE(local + 6), 0x0800);
    assert.equal(b.readUInt16LE(local + 8), 0);
    assert.equal(b.readUInt32LE(local + 14), crc32(bytes));
    assert.equal(b.readUInt32LE(local + 18), bytes.length);
    assert.equal(b.readUInt32LE(local + 22), bytes.length);
    assert.deepEqual(b.subarray(central + 6, central + 32), b.subarray(local + 4, local + 30));
    const nameLength = b.readUInt16LE(local + 26);
    assert.equal(b.toString('utf8', local + 30, local + 30 + nameLength), name);
    assert.equal(b.toString('utf8', central + 46, central + 46 + nameLength), name);
    local += 30 + nameLength;
    assert.deepEqual(b.subarray(local, local + bytes.length), bytes);
    local += bytes.length;
    central += 46 + nameLength;
  }
  assert.equal(central, end);
  assert.equal(local, b.readUInt32LE(end + 16));
}

test('creates standard ZIP records with UTF-8 names, chunked CRC-32, exact binary bytes', async () => {
  const files = [
    ['퍼즐 🧩/001.jpg', Buffer.from([0, 128, 238, 255])],
    ['빈 파일.png', Buffer.alloc(0)],
    ['003.webp', Buffer.alloc(1024 * 1024 + 31, 77)]
  ];
  const zip = new Zip();
  for (const [name, bytes] of files) await zip.add(name, new Blob([bytes]));
  await verify(zip.finish(), files);
});

test('rejects unsafe names and oversized files without committing partial records', async () => {
  const zip = new Zip();
  for (const name of ['../file.jpg', 'x/../y', 'x\\y', '/file', 'file\0', 'C:foo.jpg', '']) {
    await assert.rejects(zip.add(name, new Blob()), /이름/);
  }
  await assert.rejects(zip.add('x'.repeat(65536), new Blob()), RangeError);
  await assert.rejects(zip.add('x', {size: 0xffffffff}), RangeError);
  await verify(zip.finish(), []);
});

test('can abort during CRC calculation, leaving earlier files intact', async () => {
  const zip = new Zip();
  await zip.add('first.png', new Blob(['bytes']));
  const controller = new AbortController();
  const later = zip.add('cancelled.jpg', new Blob(['not saved']), controller.signal);
  controller.abort();
  await assert.rejects(later, {name: 'AbortError'});
  await verify(zip.finish(), [['first.png', Buffer.from('bytes')]]);
});
