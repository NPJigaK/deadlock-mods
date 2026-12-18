// SPDX-License-Identifier: MPL-2.0
// Exercise the staged local assets in an isolated browser. No model or GPU work.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {chromium} from '../../evaluation/webgpu/node_modules/playwright-core/index.mjs';
import {verifyMaintenance} from './verify-maintenance.mjs';

const stage = resolve(process.argv[2]);
const lock = JSON.parse(readFileSync(join(stage,'settings.js'),'utf8').split(' = ')[1].trim().slice(0,-1)).lock;
assert.match(lock,/^[a-f0-9]{64}$/);
const scope = '/build-translator/' + lock + '/';
const types = {html:'text/html',js:'text/javascript',mjs:'text/javascript',wasm:'application/wasm',txt:'text/plain'};
const requests = [];
const server = createServer((req,res) => {
    const path = new URL(req.url,'http://localhost').pathname;
    const name = path.startsWith(scope) ? (path.slice(scope.length) || 'index.html') : '';
    if (!/^[\w.-]+\.(html|js|mjs|wasm|txt)$/.test(name)) { res.writeHead(404); res.end(); return; }
    requests.push(name);
    try {
        const content = readFileSync(join(stage,name));
        res.writeHead(200,{'content-type':types[name.split('.').at(-1)]}); res.end(content);
    } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const url = origin + scope;
const browser = await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu','--disable-background-networking']});
try {
    const context = await browser.newContext();
    const errors = [];
    await context.route('**/*',route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    const owner = await context.newPage();
    owner.on('pageerror',error => errors.push(error.message));
    await owner.goto(url+'#dq-123-0-cached~ja');
    await owner.waitForFunction(() => document.title.startsWith('bt-dq:') && JSON.parse(document.title.slice(6)).event === 'gate');
    assert.equal(owner.frames().length,1);
    assert.equal(requests.includes('preflight.js'),false);
    const waitForTitle = async (page, event, id) => {
        const receipt = await page.waitForFunction(([event,id]) => {
            if (!document.title.startsWith('bt-dq:')) return;
            const data=JSON.parse(document.title.slice(6));
            if (data.event===event && data.id===id) return data;
        },[event,id],{timeout:5000});
        return receipt.jsonValue();
    };
    const dispatch = hash => owner.evaluate(fragment => { location.hash=fragment; },hash);
    await dispatch('#dq-123-1-target~ru');
    const choice = await waitForTitle(owner,'target',1);
    assert.equal(choice.target,'ru');
    assert.equal(choice.persisted,true);
    await dispatch('#dq-123-2-lookup~Sample%20phrase');
    assert.deepEqual((await waitForTitle(owner,'lookup',2)).texts,[null]);
    assert.equal(requests.some(name => name.includes('Sample')),false);
    const ordinary = await context.newPage();
    await ordinary.goto(url);
    assert.equal(await ordinary.title(),'Build Translator');
    assert.equal(await ordinary.getByText('Licenses').isVisible(),true);
    // Intercept exactly the approved request. A staged CSP or URL mistake
    // must fail here, without sending anything to an external service.
    const dictionaryURL = 'https://raw.githubusercontent.com/NPJigaK/deadlock-mods/main/modules/build-translator/distribution/dictionary-v1.json';
    const dictionaryRequests = [];
    await context.route(dictionaryURL, route => {
        const req = route.request();
        dictionaryRequests.push([req.method(),req.headers().referer,req.headers().cookie,req.postData()]);
        return route.fulfill({status:200,contentType:'text/plain; charset=utf-8',
            headers:{'access-control-allow-origin':'*'},
            body:JSON.stringify({schema:1,revision:2,aliases:[],terms:[],slang:[
                {source:'fun pick',target:'ja',translation:'楽しさ重視の候補',example:'This is a fun pick.'}
            ]})});
    });
    assert.deepEqual(await ordinary.evaluate(async () => {
        const {createDictionaryFeed}=await import('./dictionary.mjs');
        const feed=createDictionaryFeed();
        const data=await feed.check({idle:()=>true,signal:new AbortController().signal});
        return [data?.revision,feed.saved(),feed.accept(data)];
    }),[2,null,true]);
    assert.deepEqual(dictionaryRequests,[['GET',undefined,undefined,null]]);
    // Persist one synthetic translation with the shipping result store, then
    // check it through the actual HUD protocol with the model still unloaded.
    await ordinary.evaluate(async () => {
        const {createResultStore}=await import('./result-store.mjs');
        const {settings}=await import('./settings.js');
        const {request}=await import('./overview.mjs');
        const store=createResultStore({edition:'build-translator',model:settings.file.sha256,target:'Russian',
            inference:settings.inference,policy:'whole-v2-bounded-context',restore:'literal-v1'});
        const ticket=await store.lookup(request('Sample phrase','Russian'));
        if (!await store.commit(ticket,{text:'Пример текста',finish:'stop'})) throw Error('Fixture write');
        store.close();
    });
    await dispatch('#dq-123-3-lookup~Sample%20phrase');
    assert.deepEqual((await waitForTitle(owner,'lookup',3)).texts,['Пример текста']);
    await dispatch('#dq-123-4-target~zh-TR');
    assert.equal((await waitForTitle(owner,'target',4)).target,'zh-TR');
    await dispatch('#dq-123-5-lookup~Sample%20phrase');
    assert.deepEqual((await waitForTitle(owner,'lookup',5)).texts,[null]);
    await dispatch('#dq-123-6-target~ru');
    await waitForTitle(owner,'target',6);
    await owner.close();
    const scratch = await browser.newContext();
    await scratch.route('**/*',route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    const isolated = await scratch.newPage();
    isolated.on('pageerror',error => errors.push(error.message));
    await isolated.goto(url);
    await verifyMaintenance(isolated);
    const repair = await isolated.evaluate(async()=>{
        const {createResultService}=await import('./result-service.mjs');
        const {settings}=await import('./settings.js');
        const field='発射速度 early, 発射速度 late.';
        const service=createResultService(settings,()=>{});
        service.select('ja');
        const saved=[];
        for(const [id,text] of [[1,'序盤も終盤も発射速度を重視。'],[2,'序盤は発射速度、終盤も発射速度。']]){
            saved.push(await service.read(field,false));
            if (!service.offer(id,field,{text,finish:'stop'})) throw Error('Rejected test input');
            service.approve(id);
            // Wait for the approved write without granting any actual cleanup.
            await service.maintain({idle:()=>false});
        }
        service.close();
        const reopened=createResultService(settings,()=>{});
        reopened.select('ja');
        saved.push(await reopened.read(field,false));
        reopened.close();
        return saved;
    });
    assert.deepEqual(repair,[null,'序盤も終盤も発射速度を重視。','序盤は発射速度、終盤も発射速度。']);
    await scratch.close();
    // In the smoke test alone, preload the service worker without starting the
    // guarded model engine. This allows an offline shell check without GPU work.
    await ordinary.evaluate(async () => {
        const sw = navigator.serviceWorker;
        await sw.register('./sw.js',{scope:'./'});
        await sw.ready;
        if (!sw.controller) await new Promise(resolve => sw.addEventListener('controllerchange',resolve,{once:true}));
    });
    const result = await ordinary.evaluate(async () => {
        const {openModelStorage,verifiedModel,modelBucket} = await import('./model-storage.js');
        const data = new TextEncoder().encode('Authored model storage bytes.');
        const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n => n.toString(16).padStart(2,'0')).join('');
        const signal = new AbortController().signal;
        const opts = {signal,permitted(){},phase(){},fetchModel:async () => new Response(data)};
        const storage = await openModelStorage();
        const spec = {bytes:data.length,sha256};
        const first = await verifiedModel(storage,spec,'https://example.invalid/model.gguf',opts);
        const reopened = await openModelStorage();
        const second = await verifiedModel(reopened,spec,'https://example.invalid/model.gguf',{
            ...opts, retainedOnly:true, fetchModel() {throw Error('Unexpected transfer');},
        });
        const names = [];
        for await (const name of reopened.root.keys()) names.push(name);
        return {oneBucket:(await navigator.storageBuckets.keys()).join(',')===modelBucket,
            same:first.lastModified===second.lastModified, files:names.length, size:second.size};
    });
    assert.deepEqual(result,{oneBucket:true,same:true,files:2,size:29});
    await context.setOffline(true);
    const restart = await context.newPage();
    await restart.addInitScript(() => {
        window.receipts=[];
        new MutationObserver(()=>{
            if(document.title.startsWith('bt-dq:'))window.receipts.push(JSON.parse(document.title.slice(6)));
        }).observe(document,{childList:true,subtree:true});
    });
    await restart.goto(url+'#dq-987-0-cached~ja');
    await waitForTitle(restart,'gate',0);
    const savedDictionary = await restart.evaluate(()=>window.receipts.filter(m=>m.event==='dictionary').map(m=>m.chunk));
    assert.equal(JSON.parse(savedDictionary[0]).slang[0].translation,'楽しさ重視の候補');
    assert.equal(dictionaryRequests.length,1);
    await restart.evaluate(() => { location.hash='#dq-987-1-lookup~Sample%20phrase'; });
    assert.deepEqual((await waitForTitle(restart,'lookup',1)).texts,['Пример текста']);
    assert.equal(restart.frames().length,1);
    assert.ok(requests.every(name => !name.includes('Sample')));
    await ordinary.reload();
    assert.equal(await ordinary.title(),'Build Translator');
    assert.equal(await ordinary.getByText('Licenses').isVisible(),true);
    assert.deepEqual(errors,[]);
    console.log('Passed guarded boot, a mock GitHub dictionary request, offline dictionary and language restore, per-language results, verified shell and one expiring model storage identity.');
} finally {
    await browser.close();
    server.close();
}
