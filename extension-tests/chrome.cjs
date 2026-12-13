// SPDX-License-Identifier: GPL-3.0-only
// Browser smoke test with an isolated Chrome for Testing profile. No account, no live board.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const extension = path.resolve(process.argv[2] || 'Moodrop-Chrome');
const out = path.resolve('build/extension-test');
fs.mkdirSync(out, {recursive:true});

async function test() {
  const context = await chromium.launchPersistentContext('', {
    headless: true, channel:'chromium', viewport: null, acceptDownloads:true,
    args: ['--window-size=1380,900', '--disable-extensions-except=' + extension, '--load-extension=' + extension]
  });
  try {
    context.setDefaultTimeout(8000);
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const id = new URL(worker.url()).host;
    const page = context.pages()[0];
    const cd = await context.newCDPSession(page);
    const {targetInfo} = await cd.send('Target.getTargetInfo');
    const browser = await context.browser().newBrowserCDPSession();
    const targets = () => browser.send('Target.getTargets', {filter:[{}]}).then(result => result.targetInfos);
    const tabId = (await targets()).find(t => t.type === 'tab' && t.browserContextId === targetInfo.browserContextId).targetId;
    const errors = [];
    let testingCancel = false;
    context.on('weberror', e => errors.push(e.error().message));
    context.on('console', m => { if (m.type() === 'error') console.log('Console:',m.text().slice(0,200)); });
    // Generate eight distinct, reproducible PNGs before opening the mock board.
    const images = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 320;
      const ctx = canvas.getContext('2d');
      const colors = ['#bd4935','#f5b34a','#2a7494','#506b58','#dd8c67','#568d8f','#884843','#ebc68b'];
      return colors.map((color,i) => {
        ctx.fillStyle = color;
        ctx.fillRect(0,0,320,320);
        ctx.fillStyle = '#fff4d9';
        ctx.beginPath();
        ctx.arc(62 + 28 * i,100,42,0,2*Math.PI);
        ctx.fill();
        ctx.fillStyle = colors[(i + 3) % colors.length];
        ctx.fillRect(0,170 + 12 * (i % 4),320,150);
        return canvas.toDataURL('image/png').split(',')[1];
      });
    });
    const cards = Array.from({length:8}, (_,i) => '<a href="/pin/'+(100+i)+'/"><img src="https://i.pinimg.com/736x/'+i+'.png" alt="리비에라 '+(i+1)+'"></a>');
    const html = '<!doctype html><meta charset="utf-8"><style>main {max-width:820px} [data-test-id="board-feed"]{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}img{width:100%;display:block}</style><main><h1>Riviera 여름 기록</h1><span data-test-id="pin-count">8 Pins</span><div data-test-id="board-feed">'+ cards.join('') +'</div></main>';
    await context.route('https://www.pinterest.com/**', r=>r.fulfill({contentType:'text/html',body:html}));
    await context.route('https://i.pinimg.com/**', r=>{
      const i=Number(path.basename(r.request().url(),'.png'));
      return r.fulfill({contentType:'image/png',body:Buffer.from(images[i],'base64'),headers:{'Access-Control-Allow-Origin':'*'}});
    });
    const downloads = fs.mkdtempSync(path.join(out,'downloads-'));
    await browser.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads, eventsEnabled:true});
    await page.goto('https://www.pinterest.com/moodrop/river/');
    await page.bringToFront();
    await browser.send('Extensions.triggerAction',{id, targetId: tabId});
    async function until(condition, max = 12000) {
      const start = Date.now();
      while (Date.now()-start < max) {
        const result = await condition();
        if (result) return result;
        await page.waitForTimeout(100);
      }
      throw Error('Timed out: '+condition.toString());
    }
    // Chrome's side panel is a separate target, not a normal browser tab.
    const surface = await until(async()=> (await targets()).find(t=>t.type==='page' && t.url==='chrome-extension://'+id+'/panel.html'));
    const {sessionId} = await browser.send('Target.attachToTarget',{targetId:surface.targetId, flatten:false});
    let seq = 0;
    const pending = new Map();
    function send(method, params={}) {
      const id = ++seq;
      const response = new Promise((resolve,reject)=>pending.set(id,{resolve,reject}));
      browser.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})}).catch(e=>pending.get(id).reject(e));
      return response;
    }
    browser.on('Target.receivedMessageFromTarget', event=>{
      if(event.sessionId!==sessionId) return;
      const {id,method,params,result,error}=JSON.parse(event.message);
      if(id) {
        if (error) pending.get(id).reject(Error(error.message));
        else pending.get(id).resolve(result);
        pending.delete(id);
      } else if(method==='Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description);
      else if(method==='Fetch.requestPaused'){
        const i=Number(path.basename(params.request.url,'.png'));
        send('Fetch.fulfillRequest',{requestId:params.requestId,responseCode:200,body:images[i],
          responseHeaders:[{name:'Content-Type',value:'image/png'}]}).catch(error=>{
            // A cancelled download can disappear between interception and fulfillment.
            if (!testingCancel || !error.message.includes('Invalid InterceptionId')) errors.push(error.message);
          });
      }
    });
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description);
      return r.result.value;
    };
    const click = selector => evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
    const shot = async name => {
      const {data} = await send('Page.captureScreenshot',{format:'png'});
      fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(data,'base64'));
    };
    await send('Runtime.enable');
    await send('Fetch.enable',{patterns:[{urlPattern:'https://i.pinimg.com/*'}]});
    await page.waitForTimeout(1650);
    console.log('Panel',await evaluate('document.body.innerText'),errors);
    await until(()=>evaluate('document.querySelector("#images:enabled") !== null'));
    await shot('pins');
    assert.equal(await evaluate('document.querySelectorAll(".tile").length'),8);
    assert.equal(await evaluate('document.querySelector(".tile img").naturalWidth>0'),true);
    async function save(action, suffix) {
      await click(action);
      await page.waitForTimeout(1400);
      console.log(await evaluate('document.querySelector("#status").textContent'),errors);
      const file = await until(()=>fs.readdirSync(downloads).find(n=>n.endsWith(suffix)));
      console.log('Downloaded',file,fs.statSync(path.join(downloads,file)).size);
      return path.join(downloads,file);
    }
    const zip = await save('#images','.zip');
    execFileSync('unzip',['-tq',zip]);
    assert.equal(execFileSync('unzip',['-Z1',zip]).toString().trim().split('\n').length,8);
    await click('#showBoard');
    await evaluate(`for (const [id,v] of [['background','#f5f1e8'],['columns','3']]) {
      const select=document.getElementById(id); select.value=v; select.dispatchEvent(new Event('change',{bubbles:true}));
    }`);
    await page.waitForTimeout(300);
    await shot('board');
    const jpg = await save('#board','.jpg');
    const size = await page.evaluate(async data=>{
      const bytes = Uint8Array.from(atob(data), c=>c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
      return [image.width,image.height];
    }, fs.readFileSync(jpg).toString('base64'));
    console.log('JPG size',size);
    assert.equal(size[0],3200);
    assert(size[1]>800);
    await click('#showPins');
    await click('#all');
    assert.equal(await evaluate('document.querySelector("#images").disabled'),true);
    await click('.tile:nth-child(3)');
    const png = await save('#images','.png');
    assert.deepEqual(fs.readFileSync(png),Buffer.from(images[2],'base64'));
    await click('#all');
    testingCancel = true;
    await evaluate('document.getElementById("images").click();document.getElementById("stop").click()');
    await until(()=>evaluate('document.querySelector("#status").textContent.includes("취소")'));
    assert.equal(fs.readdirSync(downloads).length,3);
    await page.waitForTimeout(200);
    testingCancel = false;
    await page.goto('https://www.pinterest.com/login/');
    await browser.send('Extensions.triggerAction',{id, targetId:tabId});
    await until(()=>evaluate('!document.querySelector("#empty").hidden'));
    assert.match(await evaluate('document.querySelector("#error").textContent'),/로그인/);
    assert.deepEqual(errors,[]);
    console.log('PASS real Chrome action, side panel, selection, ZIP, JPEG, original bytes');
  } finally {
    await context.close();
  }
}
test().catch(e=>{console.error(e);process.exitCode=1});
