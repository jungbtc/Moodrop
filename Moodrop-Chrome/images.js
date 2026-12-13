// SPDX-License-Identifier: GPL-3.0-only
// Only fetch the Pinterest image CDN, even if the board contains third-party URLs.
const BYTE_LIMIT = 64 * 1024 * 1024;
const SIZE_PATH = /^\/[0-9]{2,5}x(?:[0-9]{2,5})?(?:_[a-z]+)?\/((?:[a-f0-9]{2}\/){3}[a-f0-9]{20,64}\.(?:jpe?g|webp|gif|png|avif))$/i;
let retryAfter = 0;

function sources(pin) {
  const urls = new Set();
  if (!Array.isArray(pin?.images)) return [];
  for (const raw of pin.images.slice(0, 32)) {
    if (typeof raw !== 'string' || raw.length > 8192) continue;
    let url;
    try { url = new URL(raw); } catch { continue; }
    if (url.protocol !== 'https:' || url.hostname !== 'i.pinimg.com' ||
        url.port || url.username || url.password) continue;
    url.hash = '';
    urls.add(url.href);
  }
  return [...urls];
}

export function thumbnailURL(pin) {
  // Collector lists renditions from largest to smallest.
  return sources(pin).at(-1) || '';
}

function candidates(pin) {
  const urls = sources(pin);
  if (!urls.length) return [];
  const original = urls.findIndex(url => url.startsWith('https://i.pinimg.com/originals/'));
  if (original !== -1) {
    urls.unshift(...urls.splice(original, 1));
  } else {
    // Only derive the original for a standard, unsigned Pinterest image path.
    const first = new URL(urls[0]);
    const match = !first.search && SIZE_PATH.exec(first.pathname);
    if (match) urls.unshift(first.origin + '/originals/' + match[1]);
  }
  return urls.slice(0, 6);
}

const invalid = () => new Error('손상되었거나 지원하지 않는 이미지예요.');
const tooLarge = () => new Error('이미지 한 장은 64MB까지 받을 수 있어요.');
const limited = () => Object.assign(new Error('Pinterest에서 요청을 제한했어요. 잠시 후 다시 시도해 주세요.'), {status: 429});

// Preserve the original bytes. Derive the file type from the content, not the URL.
async function identify(data) {
  const bytes = new Uint8Array(await data.slice(0, 16).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  if (header.startsWith('\xff\xd8\xff')) return ['jpg', 'image/jpeg'];
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return ['png', 'image/png'];
  if (/^GIF8[79]a/.test(header)) return ['gif', 'image/gif'];
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return ['webp', 'image/webp'];
  if (/^ftypavi[fs]/.test(header.slice(4))) return ['avif', 'image/avif'];
  if (header.startsWith('BM')) return ['bmp', 'image/bmp'];
  throw invalid();
}

async function readImage(response, signal) {
  if (!response.body) throw invalid();
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    if (Number(response.headers.get('content-length')) > BYTE_LIMIT) throw tooLarge();
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      signal.throwIfAborted();
      total += value.byteLength;
      if (total > BYTE_LIMIT) throw tooLarge();
      chunks.push(value);
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  const data = new Blob(chunks);
  const [ext, mime] = await identify(data);
  const blob = data.slice(0, data.size, mime);
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(blob).catch(() => { throw invalid(); });
  try {
    signal.throwIfAborted();
    const {width, height} = bitmap;
    if (!width || !height) throw invalid();
    if (width > 32768 || height > 32768 || width * height > 100_000_000) {
      throw new Error('이미지 크기가 1억 화소 또는 한 변 32,768픽셀을 초과해요.');
    }
    return {blob, ext, width, height};
  } finally {
    bitmap.close();
  }
}

export async function fetchImage(pin, signal) {
  signal?.throwIfAborted();
  let failure = new Error('이 핀에서 이미지 주소를 찾을 수 없어요.');
  for (const url of candidates(pin)) {
    if (Date.now() < retryAfter) throw limited();
    const timeout = AbortSignal.timeout(20000);
    const request = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const response = await fetch(url, {
        credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: request
      });
      if (response.status !== 200 || response.redirected) {
        response.body?.cancel().catch(() => {});
        if (response.status === 429) {
          const value = response.headers.get('retry-after') || '';
          const now = Date.now();
          const until = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value);
          retryAfter = Math.max(retryAfter, Number.isFinite(until) && until > now ? until : now + 60000);
          throw limited();
        }
        throw new Error('이미지를 받을 수 없어요. (HTTP ' + response.status + ')');
      }
      return await readImage(response, request);
    } catch (error) {
      signal?.throwIfAborted();
      if (error.status === 429) throw error;
      if (timeout.aborted) failure = new Error('이미지 서버 응답이 늦어졌어요.');
      else if (error instanceof TypeError) failure = new Error('이미지 서버에 연결할 수 없어요.');
      else failure = error;
    }
  }
  throw failure;
}
