// Test the dual-panel path with a local binary, then repeat with the server down.
import { chromium } from 'playwright-core';
import { serve } from './server.mjs';
import { mkdtempSync,rmSync,readFileSync,statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname,join,resolve,basename } from 'node:path';
import assert from 'node:assert/strict';

const [site,model] = process.argv.slice(2);
const config = JSON.parse(readFileSync(join(site,'settings.js'),'utf8').split(' = ')[1].split(';')[0]);
assert.equal(config.model,'./model.gguf');
assert.ok(config.request);
assert.equal(statSync(model).size,config.file.bytes,'Expected the staged model file');
console.log('menu model',config.file.path);
const srv=serve(site,'/lab/',model);
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+srv.address().port+'/lab/';
const profilePrefix='build-translator-menu-';
const root=resolve(tmpdir()), profile=mkdtempSync(join(root,profilePrefix));
let browser;
async function open(offline) {
    browser=await chromium.launchPersistentContext(profile, {headless:true,channel:'chrome',args:['--enable-gpu']});
    if (offline) await browser.setOffline(true);
    // Exercise wllama's fallback selection on a JSPI-capable desktop.
    await browser.addInitScript(() => { Object.defineProperty(WebAssembly,'Suspending',{value:undefined}); });
}
async function wait(p,property,target,expectedError) {
    await p.waitForFunction(([key,value])=>{
        try {
            const v=JSON.parse(document.title.slice('build-translator:v1:'.length));
            // The owner-loss check deliberately leaves an error in the old
            // title until a replacement announces itself.
            if (key==='stage' && value==='resuming' && v.error==='OwnerClosed') return false;
            return v[key]===value || v.error;
        } catch { return false; }
    },[property,target],{timeout:270000});
    const msg=JSON.parse((await p.title()).slice('build-translator:v1:'.length));
    assert.equal(msg.error,expectedError,JSON.stringify(msg));
    return msg;
}
async function send(page,id,text) {
    await page.evaluate(([id,text])=>{location.hash=id+':'+encodeURIComponent(text);},[id,text]);
}
async function comparePreparation(menu,page) {
    // Same offline profile and authored input. This times the browser bridge,
    // including polling, not pointer motion or the game's label update.
    const text='Only buy this when you can keep 800 souls.';
    for (const [index,offset] of [0,5000,'ready'].entries()) {
        // These are deliberately uncached controls in a disposable test profile.
        await page.evaluate(async () => {
            const {settings} = await import('./settings.js');
            const {noteStore} = await import('./translations.js');
            await caches.delete(noteStore(settings));
        });
        await menu.evaluate(lock => {
            history.replaceState(null,'',location.pathname);
            location.hash='release-'+lock;
        },config.lock);
        await wait(menu,'stage','released');
        await menu.evaluate(lock=>{location.hash='prepare-'+lock;},config.lock);
        await menu.waitForFunction(()=> {
            const msg=JSON.parse(document.title.slice('build-translator:v1:'.length));
            return msg.stage==='load' || msg.stage==='prepared' || msg.error;
        });
        const observed=performance.now();
        if (offset==='ready') await wait(menu,'stage','prepared');
        else if (offset) await new Promise(resolve=>setTimeout(resolve,offset));
        const state=JSON.parse((await menu.title()).slice('build-translator:v1:'.length));
        assert.ok(['load','prepared'].includes(state.stage) && !state.error);
        const id='73-'+index;
        const start=performance.now();
        await send(page,id,text);
        const result=await wait(page,'id',id);
        const elapsedMs=Math.round(performance.now()-start);
        assert.ok(result.route==='menu' && result.dispatch>0 && result.submit>0);
        assert.equal(result.downloaded,0);
        assert.equal(result.profile.cache,'retained');
        assert.match(result.text,/800/);
        console.log('preparation',JSON.stringify({offset,stage:state.stage,
            fromObservationMs:Math.round(start-observed),loadMs:result.profile.loadMs,
            readyMs:result.profile.readyMs,inferenceMs:result.ms,elapsedMs}));
    }
}
async function checkRouting(menu,page) {
    const other=await browser.newPage();
    await other.goto(url);
    await wait(other,'id','boot');
    const id='99-1';
    await Promise.all([
        send(page,id,'Buy this after saving 315 souls.'),
        send(other,id,'Do not buy this until you have 862 souls.'),
    ]);
    const [a,b]=await Promise.all([wait(page,'id',id),wait(other,'id',id)]);
    assert.match(a.text,/315/);
    assert.match(b.text,/862/);
    console.log('independent tooltip replies');

    // Hold the lock without replying, then close its document during a request.
    await menu.close();
    await other.evaluate(lock => new Promise(resolve => {
        const bus = new BroadcastChannel('shop-' + lock);
        window.received = new Promise(seen => {
            bus.onmessage = e => { if (e.data.type==='translate') seen(true); };
        });
        navigator.locks.request('model-'+lock, () => {
            resolve();
            return new Promise(() => {});
        });
    }),config.lock);
    await send(page,'99-2','Wait for your team.');
    await other.waitForFunction(()=>window.received);
    await other.close();
    const failed=await wait(page,'id','99-2','OwnerClosed');
    assert.equal(failed.text,null);
    // The owner can also start after the first hover. Wait for an explicit
    // resume before trying again. Panorama checks that the note is still open.
    const replacement=await browser.newPage();
    await replacement.goto(url+'#prepare-'+config.lock);
    await wait(page,'stage','resuming');
    await mode(replacement,'match');
    await wait(replacement,'stage','released');
    console.log('owner loss leaves original, replacement announces resume');
}
async function note(page,id,text,expected) {
    const start=performance.now();
    await send(page,id,text);
    const result=await wait(page,'id',id);
    const ms=Math.round(performance.now()-start);
    console.log(id,expected,ms,'ms',result.route,result.stage,result.ms,result.dispatch,result.submit);
    if(expected==='paused') {
        assert.equal(result.stage,'paused');
        assert.equal(result.text,null);
    } else {
        assert.equal(result.route,expected);
        assert.match(result.text,/[ぁ-んァ-ヶ一-龥]/);
        assert.equal(result.downloaded,0);
        if(expected==='menu') assert.ok(result.stored && result.dispatch>0 && result.submit>0);
        else assert.deepEqual([result.dispatch,result.submit],[0,0]);
    }
    return result;
}
async function mode(menu,action) {
    await menu.evaluate(hash=>{location.hash=hash;},action+'-'+config.lock);
}
const first='Buy this if your team needs more fire rate.';
const edited='Do not buy this if your team needs more fire rate.';
const control='Buy this only after boots.';
try {
    await open(false);
    let menu=browser.pages()[0];
    await menu.goto(url+'#simulate-'+config.lock);
    // Interrupt a real transfer after streaming has begun. The single
    // unverified file must be fetched afresh on the next preparation.
    await menu.waitForFunction(()=>{
        if (!document.title.startsWith('build-translator:v1:')) return false;
        const msg=JSON.parse(document.title.slice('build-translator:v1:'.length));
        if (msg.error) throw Error(msg.error);
        return msg.stage==='download' && msg.done>0 && msg.done<msg.total;
    });
    await mode(menu,'match');
    const stopped=await wait(menu,'stage','released');
    assert.ok(Number.isFinite(stopped.detachMs));
    assert.equal(menu.frames().length,1);
    console.log('interrupted download');
    await mode(menu,'prepare');
    const ready=await wait(menu,'stage','prepared');
    console.log('prepared',JSON.stringify(ready));
    assert.equal(ready.profile.engine,'compat');
    assert.equal(ready.downloaded,config.file.bytes);
    let page=await browser.newPage();
    await page.goto(url);
    await wait(page,'id','boot');
    const original=await note(page,'42-1',first,'menu');
    await page.evaluate(()=>{location.hash='displayed-42-1';});
    await wait(menu,'stage','displayed');
    await note(page,'42-2',control,'menu');
    await note(page,'42-3',first,'cache');
    await mode(menu,'match');
    await wait(menu,'stage','released');
    await note(page,'42-4',first,'cache');
    await note(page,'42-5',edited,'paused');
    await browser.close();
    await new Promise(r=>srv.close(r));

    // Start in cache-only mode. Even a newly created panel may not load a model.
    await open(true);
    menu=browser.pages()[0];
    await menu.goto(url+'#simulate-'+config.lock);
    await wait(menu,'stage','released');
    page=await browser.newPage();
    await page.goto(url);
    await wait(page,'id','boot');
    const restored=await note(page,'43-1',first,'cache');
    assert.equal(restored.text,original.text);
    assert.match(restored.sample,/^[0-9a-f]{20}$/);
    assert.equal(restored.sample,original.sample);
    await note(page,'43-2',edited,'paused');
    await note(page,'43-3',control,'cache');

    await mode(menu,'prepare');
    await wait(menu,'stage','load');
    const miss=note(page,'43-4',edited,'menu');
    const other=await browser.newPage();
    await other.goto(url);
    await wait(other,'id','boot');
    await note(other,'44-1',control,'cache');
    const rerun=await miss;
    assert.ok(rerun.profile.controlled && rerun.profile.cache==='retained');
    assert.equal(rerun.profile.device,'WebGPU');
    assert.ok(ready.profile.buffers>0);
    assert.equal(rerun.profile.buffers,ready.profile.buffers);
    assert.equal(rerun.profile.bufferMiB,ready.profile.bufferMiB);
    await note(page,'43-5',edited,'cache');
    await note(page,'43-6',first,'cache');
    await note(page,'43-7',control,'cache');
    const interrupted='Keep your boots until the next upgrade. Never sell them to buy this before you can pay for both.';
    // Hold the completion until frame disposal even if a fast model finishes
    // before the driver can issue the match action.
    await menu.evaluate(() => {
        const {engine} = document.querySelector('iframe').contentWindow;
        const generate = engine.generate;
        engine.generate = async request => {
            await generate(request);
            return new Promise(() => {});
        };
    });
    await send(page,'43-8',interrupted);
    await wait(menu,'stage','inference');
    await send(other,'44-2','Save 2100 souls before upgrading.');
    await mode(menu,'match');
    assert.equal((await wait(page,'id','43-8')).stage,'paused');
    assert.equal((await wait(other,'id','44-2')).stage,'paused');
    await note(page,'43-9',interrupted,'paused');
    await note(page,'43-10',first,'cache');
    await mode(menu,'prepare');
    await wait(menu,'stage','load');
    await mode(menu,'match');
    await wait(menu,'stage','released');
    assert.equal(menu.frames().length,1);
    await note(page,'43-11',edited,'cache');
    await note(page,'43-12',interrupted,'paused');
    console.log('cancelled generation, queued work and loading');
    await other.close();

    await comparePreparation(menu,page);
    await checkRouting(menu,page);
    await browser.close();
    await open(true);
    const p=browser.pages()[0];
    await p.goto(url+'#retire-'+config.lock);
    await wait(p,'stage','retired');
    assert.ok(await p.evaluate(async()=>!(await caches.keys()).some(k=>k.startsWith('build-translator-notes-'))));
    console.log('retired');
} finally {
    if(srv.listening)srv.close();
    await browser?.close();
    if(dirname(profile)===root && basename(profile).startsWith(profilePrefix))rmSync(profile,{recursive:true,force:true,maxRetries:3});
}
