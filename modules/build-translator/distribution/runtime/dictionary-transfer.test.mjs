// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {startDemandPage} from './demand-page.js';
import {createDictionaryFeed,DICTIONARY_URL} from './dictionary.mjs';

function open(storage, fetcher) {
    globalThis.window = new EventTarget();
    window.parent = window;
    globalThis.history = {replaceState(){}};
    globalThis.location = {hash:'#dq-123-0-cached~ja'};
    const log = [], client = window;
    let update, gate, serial=0;
    globalThis.document = {set title(value) {
        assert.ok(value.length < 4096);
        log.push(JSON.parse(value.slice(6)));
    }};
    const feed=createDictionaryFeed({storage,fetcher});
    const engine = {
        connect(fn){update=fn;},
        safety:{connect(g) {gate=g;},command(){},usable:()=>true,canTranslate:()=>true},
        whenDrained:async()=>true
    };
    startDemandPage(engine,()=>({
        select(){},discard(){},close(){},maintain:async()=>true
    }),()=>feed);
    function send(action) {
        location.hash='#dq-123-'+(++serial)+'-'+action;
        client.dispatchEvent(Object.assign(new Event('hashchange'),{newURL:'https://example.test/'+location.hash}));
    }
    return {log,feed,send,
        ready(){send('resume~ticket');update({phase:'ready'});},
        idle(){send('idle~1:0:'+Date.now());},
        match(){gate({blocked:true});}
    };
}
async function until(condition) {
    for(let n=0;n<150;n++) {
        if(condition())return;
        await delay(10);
    }
    assert.fail('Timed out waiting for a simulated title event');
}
test('a title transfer is interruptible and only the HUD receipt enables offline replay before hello',async()=>{
    let record=null,requests=0;
    const storage={getItem:()=>record,setItem(k,v){record=v;}};
    const data={schema:1,revision:2,aliases:[],terms:[],slang:[]};
    for(const w of 'abcdefghijklmnopqrst')
        data.slang.push({source:'example '+w,target:'ja',translation:'例',example:'An example '+w+' in a comment.'});
    function fetcher(url) {
        requests++;
        assert.equal(url,DICTIONARY_URL);
        const response=new Response(JSON.stringify(data),{headers:{'Content-Type':'text/plain'}});
        Object.defineProperty(response,'url',{value:url});
        return response;
    }
    const page=open(storage,fetcher);
    page.ready();
    await until(()=>page.log.some(m=>m.phase==='ready'));
    assert.equal(requests,0);
    page.idle();
    await until(()=>page.log.some(m=>m.event==='dictionary'));
    page.send('wake');
    await delay(80);
    assert.equal(record,null);
    const interrupted = page.log.filter(m=>m.event==='dictionary');
    assert.equal(interrupted.length,1);
    assert.ok(interrupted[0].parts>1);
    page.idle();
    const packets=()=>page.log.filter(m=>m.id===4 && m.event==='dictionary');
    await until(()=>packets().length===interrupted[0].parts);
    assert.deepEqual(JSON.parse(packets().map(m=>m.chunk).join('')),data);
    assert.equal(requests,1);
    assert.equal(record,null);
    page.send('accepted~2');
    assert.deepEqual(page.feed.saved(),data);
    await delay(50);
    const cold=open(storage,()=>{requests++;throw Error('offline');});
    await until(()=>cold.log.some(m=>m.event==='hello'));
    assert.equal(cold.log.at(-1).event,'hello');
    const saved=cold.log.slice(0,-1);
    assert.ok(saved.every(m=>m.event==='dictionary' && m.id===0));
    assert.deepEqual(JSON.parse(saved.map(m=>m.chunk).join('')),data);
    assert.equal(requests,1);
    // Simulate missed CEF boot fragments. The HUD advertises its old
    // revision, so the durable snapshot must be replayed without a fetch.
    cold.ready();
    cold.send('idle~1:0:'+Date.now()+':1');
    await until(()=>cold.log.filter(m=>m.id===2 && m.event==='dictionary').length===saved.length);
    assert.equal(requests,1);
    await delay(50);
});

test('a late receipt after a dashboard veto cannot persist the staged dictionary',async()=>{
    const data={schema:1,revision:2,aliases:[],terms:[],slang:[]};
    const p=open(null, async ()=>{
        const r=new Response(JSON.stringify(data));
        Object.defineProperty(r,'url',{value:DICTIONARY_URL});
        return r;
    });
    p.ready();
    p.idle();
    await until(()=>p.log.some(m=>m.event==='dictionary'));
    p.match();
    p.send('accepted~2');
    assert.equal(p.feed.saved(),null);
    await delay(90);
});

test('an old HUD rejecting a saved alias can still receive a later compatible correction',async()=>{
    const saved={schema:1,revision:2,terms:[],slang:[],
        aliases:[{kind:'item',alias:'C Parcel',official:'Clockwork Parcel'}]};
    const fixed={...saved,revision:3,aliases:[]};
    let record=JSON.stringify({data:saved,checkedAt:0}), calls=0;
    const p=open({getItem:()=>record,setItem(k,v){record=v;}},async()=>{
        calls++;
        const r=new Response(JSON.stringify(fixed));
        Object.defineProperty(r,'url',{value:DICTIONARY_URL});
        return r;
    });
    p.ready();
    p.idle();
    await until(()=>p.log.some(m=>m.id===2 && m.event==='dictionary'));
    assert.equal(calls,0);
    p.send('wake');
    p.idle();
    await until(()=>p.log.some(m=>m.id===4 && m.event==='dictionary'));
    assert.equal(calls,1);
    p.send('accepted~3');
    assert.deepEqual(JSON.parse(record).data,fixed);
    await delay(50);
});

test('match revocation aborts an in-flight dictionary request and leaves no update in the title queue',async()=>{
    let signal;
    const p=open(null, async (url,init)=>{
        signal=init.signal;
        return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('stopped'))));
    });
    p.ready();
    p.idle();
    await until(()=>!!signal);
    p.match();
    assert.equal(signal.aborted,true);
    await until(()=>p.log.some(m=>m.event==='gate'));
    assert.equal(p.feed.saved(),null);
    assert.equal(p.log.some(m=>m.event==='dictionary'),false);
});
