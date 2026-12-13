// SPDX-License-Identifier: GPL-3.0-only
import { scanTab } from './scan.js';
import { thumbnailURL } from './images.js';
import { planBoard } from './board.js';
import { makeExport } from './export.js';

const $ = id => document.getElementById(id);
const excluded = new Set();
const tiles = new Map();
let pins = [], failed = new Set(), title = '', sourceTab, scanner, saving, early = false;
const selected = () => pins.filter(pin => !excluded.has(pin.id));
const settings = () => ({
  width: Number($('width').value), columns: Number($('columns').value),
  gap: Number($('gap').value), background: $('background').value
});

function feedback(text = '', error = false, progress) {
  $('feedback').hidden = !text;
  $('feedback').toggleAttribute('data-error', error);
  $('status').textContent = text;
  $('progress').hidden = progress === undefined;
  if (progress == null) $('progress').removeAttribute('value');
  else $('progress').value = progress;
  $('stop').hidden = !scanner && !saving;
  $('stop').disabled = early;
  $('stop').textContent = scanner && pins.length ? '여기까지' : '취소';
  $('retry').hidden = !failed.size || !!saving || !!scanner;
}

function updateControls() {
  const n = pins.length - excluded.size;
  const busy = !!(scanner || saving);
  $('refresh').disabled = busy;
  $('count').textContent = n.toLocaleString('ko') + '장 선택';
  $('all').checked = !!n && n === pins.length;
  $('all').indeterminate = n > 0 && n !== pins.length;
  $('all').disabled = !pins.length || busy;
  $('showPins').disabled = $('showBoard').disabled = busy;
  $('images').disabled = $('board').disabled = busy || !n;
  $('imageLabel').textContent = n === 1 ? '이미지 저장' : '이미지 ZIP 저장';
  $('pins').inert = busy;
  $('boardTools').inert = busy;
}

function thumbnail(pin) {
  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.crossOrigin = 'anonymous';
  img.addEventListener('error', () => { img.hidden = true; }, {once: true});
  const src = thumbnailURL(pin);
  if (src) img.src = src;
  else img.hidden = true;
  return img;
}

function renderPins() {
  // Reuse existing thumbnails as more rows of the virtual grid appear.
  let cursor = $('pins').firstChild;
  for (const [i, pin] of pins.entries()) {
    let tile = tiles.get(pin.id);
    if (!tile) {
      tile = document.createElement('button');
      tile.className = 'tile';
      tile.dataset.pin = pin.id;
      tile.title = pin.title || '핀 ' + (i + 1);
      tile.setAttribute('aria-label', tile.title);
      const fallback = document.createElement('span');
      fallback.textContent = tile.title;
      tile.append(fallback, thumbnail(pin));
      tiles.set(pin.id, tile);
    }
    tile.setAttribute('aria-pressed', String(!excluded.has(pin.id)));
    tile.toggleAttribute('data-failed', failed.has(pin.id));
    if (tile !== cursor) $('pins').insertBefore(tile, cursor);
    cursor = tile.nextSibling;
  }
  $('placeholder').hidden = pins.length > 0;
}

function showPlan() {
  const preview = $('preview');
  preview.replaceChildren();
  const items = selected();
  $('placeholder').hidden = false;
  $('placeholder').textContent = '무드보드에 넣을 핀을 선택해 주세요.';
  preview.hidden = true;
  $('dimensions').textContent = '';
  if (!items.length) return;
  try {
    const plan = planBoard(items, settings());
    $('dimensions').textContent = items.length + '장 · ' + plan.columns + '열 · 약 ' +
      plan.width.toLocaleString('ko') + ' × ' + plan.height.toLocaleString('ko') + ' px';
    preview.style.aspectRatio = plan.width + ' / ' + plan.height;
    preview.style.backgroundColor = plan.background;
    for (const tile of plan.tiles) {
      const img = thumbnail(tile.item);
      img.style.left = tile.x / plan.width * 100 + '%';
      img.style.top = tile.y / plan.height * 100 + '%';
      img.style.width = tile.width / plan.width * 100 + '%';
      img.style.height = tile.height / plan.height * 100 + '%';
      preview.append(img);
    }
    preview.hidden = false;
    $('placeholder').hidden = true;
    $('board').disabled = !!saving;
  } catch (error) {
    $('placeholder').textContent = error.message;
    $('board').disabled = true;
  }
}

function changeView(board) {
  $('showPins').setAttribute('aria-pressed', String(!board));
  $('showBoard').setAttribute('aria-pressed', String(board));
  $('pins').hidden = $('pinTools').hidden = board;
  $('boardTools').hidden = $('preview').hidden = !board;
  $('images').classList.toggle('primary', !board);
  $('board').classList.toggle('primary', board);
  $('scroller').scrollTop = 0;
  updateControls();
  if (board) showPlan();
  else renderPins();
}

function applyScan(snapshot) {
  pins = snapshot.items;
  title = snapshot.title || 'Pinterest';
  $('title').textContent = $('title').title = title;
  $('total').textContent = '핀 ' + pins.length.toLocaleString('ko') + '개';
  renderPins();
  updateControls();
  const expected = snapshot.expected;
  const count = expected ? ' · ' + pins.length + ' / ' + expected : '';
  feedback('보드 읽는 중' + count, false, expected ? Math.min(pins.length / expected, 1) : null);
}

async function refresh(tab) {
  if (saving || scanner) return;
  scanner = new AbortController();
  early = false;
  pins = [];
  excluded.clear();
  failed.clear();
  tiles.clear();
  $('pins').replaceChildren();
  $('preview').replaceChildren();
  $('empty').hidden = true;
  $('workspace').hidden = false;
  $('title').textContent = '보드 확인 중';
  $('total').textContent = '';
  $('placeholder').textContent = '핀을 찾고 있어요…';
  changeView(false);
  feedback('보드 읽는 중', false, null);
  let notice = '';
  try {
    sourceTab = tab;
    const result = await scanTab(tab, {
      signal: scanner.signal,
      onUpdate: applyScan,
      finishEarly: () => early
    });
    applyScan(result);
    notice = result.notice;
  } catch (error) {
    $('workspace').hidden = true;
    $('empty').hidden = false;
    $('error').textContent = scanner.signal.aborted ? '읽기를 취소했어요. 다시 읽기로 시작할 수 있어요.' : error.message;
  } finally {
    scanner = null;
    early = false;
    feedback(notice);
    updateControls();
  }
}

function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Chrome takes ownership asynchronously. No download-history permission needed.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

async function save(mode) {
  if (saving || scanner) return;
  saving = new AbortController();
  failed.clear();
  for (const tile of tiles.values()) tile.removeAttribute('data-failed');
  updateControls();
  let status = '', error = false;
  try {
    const file = await makeExport({
      mode, title, pins: selected(), settings: settings(), signal: saving.signal,
      progress: (label, done, total) => feedback(label + ' · ' + done + ' / ' + total, false, done / total)
    });
    saving.signal.throwIfAborted();
    download(file.blob, file.name);
    const info = file.dimensions ? 'JPG · ' + file.dimensions.join(' × ') + ' px' :
      (file.name.endsWith('.zip') ? 'ZIP · 이미지 ' + file.count + '장' : '이미지 1장');
    status = '다운로드 시작 · ' + info;
    if (file.failed.length) {
      error = true;
      failed = new Set(file.failed.map(({pin}) => pin.id));
      status += ' · ' + failed.size + '장 실패';
      for (const id of failed) tiles.get(id)?.setAttribute('data-failed', '');
    }
  } catch (reason) {
    error = !saving.signal.aborted;
    status = error ? reason.message : '저장을 취소했어요.';
  } finally {
    saving = null;
    feedback(status, error);
    updateControls();
  }
}

$('pins').addEventListener('click', event => {
  const tile = event.target.closest('.tile');
  if (!tile || saving || scanner) return;
  const id = tile.dataset.pin;
  if (!excluded.delete(id)) excluded.add(id);
  tile.setAttribute('aria-pressed', String(!excluded.has(id)));
  feedback();
  updateControls();
});
$('all').onchange = () => {
  excluded.clear();
  if (!$('all').checked) for (const pin of pins) excluded.add(pin.id);
  renderPins();
  updateControls();
  feedback();
};
$('retry').onclick = () => {
  excluded.clear();
  for (const pin of pins) if (!failed.has(pin.id)) excluded.add(pin.id);
  changeView(false);
  feedback('받지 못한 핀을 선택했어요. 다시 저장해 주세요.');
  $('pins').querySelector('[data-failed]')?.scrollIntoView({block: 'center'});
};
$('showPins').onclick = () => changeView(false);
$('showBoard').onclick = () => changeView(true);
$('boardTools').onchange = () => { feedback(); showPlan(); };
$('images').onclick = () => save('images');
$('board').onclick = () => save('board');
$('stop').onclick = () => {
  if (scanner && pins.length) {
    early = true;
    $('stop').disabled = true;
  } else (scanner || saving)?.abort();
};
$('help').onclick = () => $('guide').showModal();
window.addEventListener('pagehide', () => { scanner?.abort(); saving?.abort(); });

async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}
$('refresh').onclick = async () => refresh(await currentTab());
chrome.runtime.onMessage.addListener(async message => {
  if (message.type !== 'open-board') return;
  const tab = await currentTab();
  if (tab?.id !== message.tabId || tab.windowId !== message.windowId) return;
  if ($('empty').hidden && sourceTab?.id === tab.id && sourceTab.url === tab.url) return;
  await refresh(tab);
});
refresh(await currentTab());
