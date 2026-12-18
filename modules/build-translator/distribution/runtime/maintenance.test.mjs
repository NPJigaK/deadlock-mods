// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startDemandPage} from './demand-page.js';

test('idle work needs a fresh grant and drained inference, and loses permission on navigation',async()=>{
    globalThis.window=new EventTarget();
    window.parent=window;
    globalThis.location={hash:'#dq-123-0-cached~ja'};
    globalThis.document={title:''};
    globalThis.history={replaceState(){}};
    let update,cover,gate,allow=true,drained,serial=0;
    const grants=[],resolvers=[];
    const flush=()=>new Promise(resolve=>setImmediate(resolve));
    const engine={
        safety:{connect(g,c){gate=g;cover=c;},command(){},usable:()=>true,canTranslate:()=>allow},
        connect(fn){update=fn;},
        whenDrained(){return new Promise(resolve=>{drained=resolve;});}
    };
    startDemandPage(engine,()=>({
        select(){},discard(){},
        maintain(grant){grants.push(grant);return new Promise(resolve=>resolvers.push(resolve));}
    }),()=>({saved:()=>null,check:async()=>null}));
    function send(command) {
        location.hash='#dq-123-'+(++serial)+'-'+command;
        window.dispatchEvent(Object.assign(new Event('hashchange'),{newURL:'https://example.test/'+location.hash}));
    }
    const idle=(generation=1,view=0,now=Date.now())=>send('idle~'+[generation,view,now].join(':'));
    send('resume~ticket');
    idle();
    update({phase:'ready'});
    idle(1,0,Date.now()-3000);
    idle(1,1);
    idle(3);
    allow=false;
    idle();
    assert.equal(drained,undefined);
    allow=true;
    idle();
    send('wake');
    drained(true);
    await flush();
    assert.equal(grants.length,0);
    idle();
    drained(false);
    await flush();
    assert.equal(grants.length,0);
    for(const [view,stop] of [[0,()=>send('wake')],[0,()=>cover(true)],[1,()=>gate({blocked:true})]]){
        idle(1,view);
        drained(true);
        await flush();
        const grant=grants.at(-1);
        assert.ok(grant.idle());
        stop();
        assert.ok(grant.signal.aborted);
        assert.equal(grant.idle(),false);
        resolvers.pop()(false);
    }
    assert.equal(grants.length,3);
    idle();
    await flush();
    assert.equal(grants.length,3);
});
