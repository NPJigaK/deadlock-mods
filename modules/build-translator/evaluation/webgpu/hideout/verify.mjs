// SPDX-License-Identifier: MPL-2.0
import { chromium } from 'playwright-core';
import { serve } from './server.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname,join,resolve,basename } from 'node:path';

const [site, model] = process.argv.slice(2);
const srv = serve(site,'/test/',model);
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const url = 'http://127.0.0.1:' + srv.address().port + '/test/';
const root = resolve(tmpdir()), profile = mkdtempSync(join(root,'q8-restart-'));
let browser;
try {
    for(const [i,note] of ["Only buy this if you're ahead.", "Do not rush this. Buy boots first."].entries()) {
        browser = await chromium.launchPersistentContext(profile,{headless:true,channel:'chrome',args:['--enable-gpu']});
        const p = browser.pages()[0];
        p.on('console', msg => console.log(msg.type(),msg.text().slice(0,200)));
        p.on('pageerror',e=>console.log(e.message.substring(0,240)));
        if(i) await browser.setOffline(true);
        await p.goto(url);
        const result = await p.evaluate(async({note,i})=>{
            const read=()=>{try{return JSON.parse(document.title.replace('build-translator:v1:',''))}catch{return {}}};
            const wait=delay=>new Promise(r=>setTimeout(r,delay));
            const start=performance.now();
            while(read().id!=='boot' && performance.now()-start<12000) await wait(20);
            if(!read().lock)throw Error('Missing handshake');
            new MutationObserver(()=>console.log(document.title.slice(0,400))).observe(document.querySelector('title'),{childList:true});
            const id=Date.now()+'-'+i;
            location.hash='#'+id+':'+encodeURIComponent(note);
            while(read().id!==id && performance.now()-start<150000) await wait(30);
            return {...read(),elapsed:Math.round(performance.now()-start)};
        },{note,i});
        console.log('result',JSON.stringify(result));
        if(!result.text || !result.dispatch || !result.submit || result.downloaded !== (i?0:1908528448) || (i&&!result.profile.controlled)) throw Error('Verification failed');
        await browser.close();
        if (!i) await new Promise(r=>srv.close(r));
    }
    browser = await chromium.launchPersistentContext(profile,{headless:true,channel:'chrome'});
    await browser.setOffline(true);
    const p = browser.pages()[0];
    await p.goto(url);
    await p.waitForFunction(() => document.title.includes('"id":"boot"'));
    await p.evaluate(() => {
        const lock = JSON.parse(document.title.slice('build-translator:v1:'.length)).lock;
        location.hash = 'retire-' + lock;
    });
    await p.waitForFunction(() => document.title.includes('"stage":"retired"'), null, {timeout:10000});
    console.log('retired');
} finally {
    if(srv.listening)srv.close();
    await browser?.close();
    if(dirname(profile)===root && basename(profile).startsWith('q8-restart-')) rmSync(profile,{recursive:true,force:true,maxRetries:3});
}
