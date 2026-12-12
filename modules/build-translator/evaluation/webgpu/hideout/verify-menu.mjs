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
async function wait(p,property,target) {
    await p.waitForFunction(([key,value])=>{
        try {
            const v=JSON.parse(document.title.slice('build-translator:v1:'.length));
            return v[key]===value || v.error;
        } catch { return false; }
    },[property,target],{timeout:270000});
    const msg=JSON.parse((await p.title()).slice('build-translator:v1:'.length));
    if(msg.error)throw Error(JSON.stringify(msg));
    return msg;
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
        console.log('reload',rerun.ms,rerun.profile.readyMs);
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
