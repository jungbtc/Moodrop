// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {filename, makeExport} from '../Moodrop-Chrome/export.js';

test('keeps Korean titles and eliminates control characters, paths and reserved names', () => {
  assert.equal(filename('  ..// 여름 : 기록 *  '),'여름 기록');
  assert.equal(filename('...'), 'Moodrop');
  assert.equal(filename('CON.txt'), '_CON.txt');
  assert.equal(filename('folder/../bad\\a\u202ejpg'), 'folder .. bad a jpg');
  assert.equal([...filename('🍊'.repeat(500))].length,48);
});

test('partial failure reports the failed pin and keeps an ordered UTF-8 ZIP', async t => {
  const pins = [1,2,3].map(id=>({id, title:'장면 '+id, images:['https://i.pinimg.com/'+id+'.png']}));
  const signal = new AbortController().signal;
  t.mock.method(globalThis, 'fetch', async url=>{
    if (url.endsWith('2.png')) return new Response('', {status:404});
    if (url.endsWith('1.png')) await new Promise(resolve=>setTimeout(resolve,15));
    return new Response(Buffer.from('89504e470d0a1a0a0000','hex'));
  });
  globalThis.createImageBitmap = async () => ({width:20,height:20,close(){}});
  t.after(()=>delete globalThis.createImageBitmap);
  const result=await makeExport({pins, mode:'images', title:'휴가',signal});
  assert.equal(result.count,2);
  assert.equal(result.failed[0].pin.id,2);
  assert.equal(result.name,'휴가 - 이미지.zip');
  const text = await result.blob.text();
  assert(text.includes('001 장면 1.png') && text.includes('002 장면 3.png'));
  assert(!text.includes('장면 2'));
  await assert.rejects(makeExport({pins:[pins[1]],mode:'images',signal}),/404/);
});
