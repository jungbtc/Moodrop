// SPDX-License-Identifier: GPL-3.0-only
// Keep the tab grant narrow. Only run the existing collector on an HTTPS Pinterest page.
const pinterest = /(^|\.)pinterest\.(?:com|ca|cl|at|ch|de|es|fr|ie|it|jp|pt|se|dk|nz|ru|ph|pl|hu|no|fi|in|id|be|nl|cz|sk|ro|gr|kr|tw|co\.(?:uk|kr|nz|in|za|id|jp)|com\.(?:au|br|mx|pt|tr|tw|ph|co|ar|vn))$/i;
const openBoard = 'Pinterest에서 보드나 섹션, 개별 핀을 열고 Moodrop 아이콘을 눌러 주세요.';
const changedPage = '페이지가 바뀌었어요. 원하는 보드에서 다시 시작해 주세요.';
const limit = 4000;

function boardRoute(tab) {
  if (!Number.isInteger(tab?.id) || tab.id < 0) throw new Error(openBoard);
  let url;
  try { url = new URL(tab.url); } catch { throw new Error(openBoard); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !pinterest.test(url.hostname)) {
    throw new Error(openBoard);
  }
  if (/^\/(?:login|auth|oauth2?|join|signup)(?:\/|$)/i.test(url.pathname)) {
    throw new Error('Pinterest에 로그인한 뒤 저장하려는 보드를 열어 주세요.');
  }
  return url.origin + url.pathname;
}

// Chrome serializes this function into the extension's isolated world.
// A late cleanup from an old scan must not reset a newer scan's scroll position.
function readPage(command, route, session) {
  const key = Symbol.for('moodrop.scan');
  const read = globalThis.MoodropCollector;
  if (location.origin + location.pathname !== route || typeof read !== 'function') return null;
  if (command === 'start') {
    if (globalThis[key]) read('restore');
    globalThis[key] = session;
  } else if (globalThis[key] !== session) return null;
  if (command === 'restore') delete globalThis[key];
  return read(command);
}

function waitForGrid(signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    }, 700);
    signal?.addEventListener('abort', cancel, {once: true});
  });
}

export async function scanTab(tab, {signal, onUpdate, finishEarly} = {}) {
  signal?.throwIfAborted();
  const route = boardRoute(tab);
  const session = crypto.randomUUID();
  const tabId = tab.id;
  let frame;
  try {
    [frame] = await chrome.scripting.executeScript({target: {tabId}, files: ['collector.js']});
  } catch {
    signal?.throwIfAborted();
    throw new Error('보드에 접근할 수 없어요. Pinterest 탭에서 Moodrop 아이콘을 다시 눌러 주세요.');
  }
  signal?.throwIfAborted();
  if (!frame?.documentId) throw new Error(changedPage);
  // documentIds guards full navigations. readPage also checks SPA path changes.
  const target = {tabId, documentIds: [frame.documentId]};
  async function read(command) {
    let response;
    try {
      [response] = await chrome.scripting.executeScript({target, func: readPage, args: [command, route, session]});
    } catch {
      signal?.throwIfAborted();
      throw new Error('보드 탭이 닫혔거나 페이지가 바뀌었어요. 탭을 열고 다시 시도해 주세요.');
    }
    signal?.throwIfAborted();
    const page = response?.result;
    if (page?.url !== route) throw new Error(changedPage);
    if (page.blocked) throw new Error(page.reason || openBoard);
    return page;
  }

  const pins = new Map();
  let title = '', expected = 0, notice = '', idle = 0;
  const snapshot = () => ({
    title, expected,
    items: [...pins.values()].sort((a, b) => a.y - b.y || a.x - b.x)
  });
  try {
    for (let step = 0; ; step++) {
      if (step > 0) {
        await waitForGrid(signal);
        signal?.throwIfAborted();
        if (pins.size && finishEarly?.()) {
          notice = '지금까지 읽은 핀만 담았어요.';
          break;
        }
      }
      const page = await read(step ? 'next' : 'start');
      const before = pins.size;
      let changed = (page.title && page.title !== title) || page.expected > expected;
      title = page.title || title;
      expected = Math.max(expected, page.expected || 0);
      for (const item of page.items) {
        if (!item.images?.length) continue;
        const previous = pins.get(item.id);
        if (previous && previous.images.length >= item.images.length) continue;
        // Keep the first coordinates even if the virtual grid repositions a card.
        pins.set(item.id, previous ? {...item, x: previous.x, y: previous.y} : item);
        changed = true;
        if (pins.size >= limit) break;
      }
      if (changed) onUpdate?.(snapshot());
      signal?.throwIfAborted();
      idle = pins.size === before ? idle + 1 : 0;
      if (pins.size >= limit || step >= 1500 || idle >= 18) {
        notice = '여기까지 읽었어요. 빠진 핀은 보드의 섹션을 따로 열어 저장해 주세요.';
        break;
      }
      if (page.atEnd && (idle >= 6 || (expected > 0 && pins.size >= expected))) break;
    }
  } finally {
    await read('restore').catch(() => {}); // A closed tab has nothing left to restore.
  }
  signal?.throwIfAborted();
  if (!pins.size) throw new Error('이미지가 있는 핀을 찾지 못했어요. 보드 안에 섹션이 있다면 섹션을 열어 주세요.');
  if (!notice && expected > pins.size) {
    notice = '표시된 핀 ' + expected + '개 중 ' + pins.size + '개를 읽었어요. 빠진 섹션을 따로 열어 주세요.';
  }
  return {...snapshot(), notice};
}
