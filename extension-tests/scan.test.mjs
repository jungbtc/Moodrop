// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {scanTab} from '../Moodrop-Chrome/scan.js';

const route = 'https://kr.pinterest.com/artist/favorites/';
const tab = {id: 31, url: route + '?source=share#top'};
const pin = (id, x = 0, y = 0) => ({id, x, y, images: ['https://i.pinimg.com/736x/' + id + '.jpg']});

function fixture(t, next) {
  const calls = [];
  const page = vm.createContext({
    location: new URL(tab.url),
    MoodropCollector(command) {
      calls.push(command);
      return {title: '여행', url: route, items: [], expected: 0, atEnd: false,
        ...(command === 'next' ? next() : {})};
    }
  });
  const scripting = {
    async executeScript({target, files, func, args}) {
      assert.equal(target.tabId, tab.id);
      if (files) {
        calls.push('inject');
        assert.deepEqual(files, ['collector.js']);
        return [{documentId: 'initial'}];
      }
      assert.deepEqual(target.documentIds, ['initial']);
      // Prove the injected function runs without any closure from the panel.
      const read = vm.runInContext('(' + func + ')', page);
      return [{result: read(...args)}];
    }
  };
  globalThis.chrome = {scripting};
  t.after(() => delete globalThis.chrome);
  t.mock.method(globalThis, 'setTimeout', fn => queueMicrotask(fn));
  return {calls, page, scripting};
}

test('rejects unrelated, inaccessible, or login pages before injection', async t => {
  const {calls} = fixture(t);
  for (const url of [undefined, 'chrome://newtab/', 'https://pinterest.com.evil.test/u/b/',
    'https://user@www.pinterest.com/u/b/', 'https://pinterest.com:8000/u/b/', 'http://pinterest.com/u/b/',
    'https://notpinterest.com/u/b/', 'https://accounts.google.com/']) {
    await assert.rejects(scanTab({...tab, url}), /Pinterest에서/);
  }
  for (const url of ['https://pinterest.co.kr/login/?next=board', 'https://pinterest.com/auth/google/']) {
    await assert.rejects(scanTab({...tab, url}), /로그인/);
  }
  await assert.rejects(scanTab({id: -1, url: route}), /Pinterest에서/);
  assert.deepEqual(calls, []);
});

test('aggregates unique virtualized pins by layout, upgrades sources, only reports changes', async t => {
  const rows = [
    {items: [pin('b', 200, 30), pin('a', 0, 30)], expected: 3},
    {items: [pin('b', 200, 30)]},
    {items: [pin('c', 0, 90), {...pin('a', 300, 100), images: ['large', 'small']}], atEnd: true}
  ];
  const {calls} = fixture(t, () => rows.shift());
  const updates = [];
  const result = await scanTab(tab, {onUpdate: state => updates.push(state.items.length)});
  assert.deepEqual(updates, [0, 2, 3]);
  assert.deepEqual(result.items.map(item => item.id), ['a', 'b', 'c']);
  assert.deepEqual(result.items[0].images, ['large', 'small']);
  assert.equal(result.title, '여행');
  assert.equal(result.expected, 3);
  assert.equal(result.notice, '');
  assert.deepEqual(calls, ['inject', 'start', 'next', 'next', 'next', 'restore']);
});

test('handles a partial board and restores the page', async t => {
  const {calls} = fixture(t, () => ({items: [pin('p')]}));
  let partial = false;
  const result = await scanTab(tab, {
    onUpdate: ({items}) => { partial = items.length > 0; },
    finishEarly: () => partial
  });
  assert.match(result.notice, /지금까지/);
  assert.equal(result.items.length, 1);
  assert.deepEqual(calls, ['inject', 'start', 'next', 'restore']);
});

test('cancel during scan restores scrolling and rejects with AbortError', async t => {
  const {calls} = fixture(t, () => ({items: [pin('p')]}));
  const controller = new AbortController();
  await assert.rejects(scanTab(tab, {
    signal: controller.signal,
    onUpdate: ({items}) => { if (items.length) controller.abort(); }
  }), {name: 'AbortError'});
  assert.deepEqual(calls, ['inject', 'start', 'next', 'restore']);
});

test('rejects SPA route changes before reading the next board', async t => {
  const {calls, page} = fixture(t, () => ({items: [pin('p')]}));
  await assert.rejects(scanTab(tab, {
    onUpdate: () => { page.location.pathname = '/artist/different/'; }
  }), /페이지가 바뀌/);
  assert.deepEqual(calls, ['inject', 'start']);
});

test('stops on login walls and restores scroll after collector errors', async t => {
  const {calls} = fixture(t, () => ({blocked: true, reason: '로그인이 필요해요.'}));
  await assert.rejects(scanTab(tab), /로그인/);
  assert.equal(calls.at(-1), 'restore');
});

test('ends on stale counts, reports omissions and resets the scroll', async t => {
  const {calls} = fixture(t, () => ({items: [pin('p')], expected: 8, atEnd: true}));
  const result = await scanTab(tab);
  assert.match(result.notice, /8개 중 1개/);
  assert.equal(calls.at(-1), 'restore');
});

test('limits a large set without adding an extra pin', async t => {
  fixture(t, () => ({items: Array.from({length: 4010}, (_, i) => pin(String(i)))}));
  const result = await scanTab(tab);
  assert.equal(result.items.length, 4000);
  assert.ok(result.notice);
});
