// Test the dual-panel path with a local binary, then repeat with the server down.
import { chromium } from 'playwright-core';
import { serve } from './server.mjs';
import { mkdtempSync,rmSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname,join,resolve,basename } from 'node:path';
import assert from 'node:assert/strict';

const [site,model] = process.argv.slice(2);
const config = JSON.parse(readFileSync(join(site,'settings.js'),'utf8').split(' = ')[1].split(';')[0]);
assert.equal(config.model,'./model.gguf');
assert.ok(config.request);
const srv=serve(site,'/lab/',model);
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+srv.address().port+'/lab/';
const root=resolve(tmpdir()), profile=mkdtempSync(join(root,'plamo-embedded-'));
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
    console.log('owner loss leaves original');
}
try {
    for(const [i,text] of ["Buy this if your team needs more fire rate.", "Only buy this when you can keep 800 souls."].entries()) {
        await open(i>0);
        const menu=browser.pages()[0];
        menu.on('pageerror',e=>console.log(e.message.slice(0,120)));
        await menu.goto(url+'#prepare-'+config.lock);
        const ready=await wait(menu,'stage','prepared');
        console.log('prepared',JSON.stringify(ready));
        assert.equal(ready.profile.engine,'compat');
        assert.equal(ready.downloaded,i?0:config.file.bytes);
        if(i)assert.equal(ready.profile.controlled,true);
        const page=await browser.newPage();
        await page.goto(url);
        await wait(page,'id','boot');
        await page.evaluate(t=>{location.hash='42-1:'+encodeURIComponent(t);},text);
        const result=await wait(page,'id','42-1');
        console.log('result',JSON.stringify(result));
        assert.ok(result.route==='menu' && result.submit>0 && result.dispatch>0 && result.downloaded===0);
        assert.match(result.text,/[ぁ-んァ-ヶ一-龥]/);
        await menu.evaluate(lock=>{location.hash='release-'+lock;},config.lock);
        await wait(menu,'stage','released');
        await page.evaluate(()=>{location.hash='42-2:'+encodeURIComponent('Buy this only after boots.');});
        const rerun=await wait(page,'id','42-2');
        assert.ok(rerun.profile.cache==='retained' && rerun.downloaded===0 && rerun.dispatch>0);
        assert.equal(rerun.profile.device,'WebGPU');
        assert.ok(ready.profile.buffers > 0);
        assert.equal(rerun.profile.buffers,ready.profile.buffers);
        assert.equal(rerun.profile.bufferMiB,ready.profile.bufferMiB);
        console.log('reload',rerun.ms,rerun.profile.readyMs);
        if(i) {
            await comparePreparation(menu,page);
            await checkRouting(menu,page);
        }
        await browser.close();
        if (!i) await new Promise(r=>srv.close(r));
    }
    await open(true);
    const p=browser.pages()[0];
    await p.goto(url+'#retire-'+config.lock);
    await wait(p,'stage','retired');
    console.log('retired');
} finally {
    if(srv.listening)srv.close();
    await browser?.close();
    if(dirname(profile)===root && basename(profile).startsWith('plamo-embedded-'))rmSync(profile,{recursive:true,force:true,maxRetries:3});
}
