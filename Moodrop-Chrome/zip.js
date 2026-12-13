// SPDX-License-Identifier: GPL-3.0-only
// Photos are already compressed. ZIP method 0 stores each Blob unchanged.
const crcTable = Uint32Array.from({length: 256}, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});

async function crc32(blob, signal) {
  let crc = 0xffffffff;
  // Bound the ArrayBuffer allocation and give the page a chance to cancel.
  const step = 1024 * 1024;
  for (let offset = 0; offset < blob.size; offset += step) {
    const bytes = new Uint8Array(await blob.slice(offset, offset + step).arrayBuffer());
    signal?.throwIfAborted();
    for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const overflow = () => new RangeError('ZIP 용량이 너무 커요. 사진을 나눠서 저장해 주세요.');

export class Zip {
  #parts = [];
  #directory = [];
  #offset = 0;
  #directoryBytes = 0;

  async add(filename, blob, signal) {
    signal?.throwIfAborted();
    if (typeof filename !== 'string' || /[\0:\\]/.test(filename) ||
        filename.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error('ZIP 파일 이름이 올바르지 않아요.');
    }
    const name = new TextEncoder().encode(filename);
    if (name.length > 65535 || blob.size >= 0xffffffff) throw overflow();
    const crc = await crc32(blob, signal);
    signal?.throwIfAborted();
    const local = new Uint8Array(30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const length = this.#offset + local.length + blob.size;
    const directoryBytes = this.#directoryBytes + central.length;
    // Avoid ZIP64 sentinel values for offsets, lengths and file counts.
    if (length + directoryBytes + 22 >= 0xffffffff || this.#directory.length >= 65534) throw overflow();

    const now = new Date();
    const fields = new DataView(local.buffer);
    fields.setUint32(0, 0x04034b50, true);
    fields.setUint16(4, 20, true);
    fields.setUint16(6, 0x0800, true); // UTF-8 filenames
    fields.setUint16(10, now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, true);
    fields.setUint16(12, (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate(), true);
    fields.setUint32(14, crc, true);
    fields.setUint32(18, blob.size, true);
    fields.setUint32(22, blob.size, true);
    fields.setUint16(26, name.length, true);
    local.set(name, 30);

    const index = new DataView(central.buffer);
    index.setUint32(0, 0x02014b50, true);
    index.setUint16(4, 20, true);
    central.set(local.subarray(4, 30), 6); // Version through extra field length
    index.setUint32(42, this.#offset, true);
    central.set(name, 46);
    this.#parts.push(local, blob);
    this.#directory.push(central);
    this.#offset = length;
    this.#directoryBytes = directoryBytes;
  }

  finish() {
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, this.#directory.length, true);
    end.setUint16(10, this.#directory.length, true);
    end.setUint32(12, this.#directoryBytes, true);
    end.setUint32(16, this.#offset, true);
    return new Blob([...this.#parts, ...this.#directory, end], {type: 'application/zip'});
  }
}
