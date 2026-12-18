// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';

// Run only in a fresh, throwaway context against the staged modules.
export async function verifyMaintenance(page) {
    const report=await page.evaluate(async()=>{
        const {createResultStore,createAccessHistory}=await import('./result-store.mjs');
        const {settings}=await import('./settings.js');
        const {request}=await import('./overview.mjs');
        const model=settings.file.sha256;
        const identity={edition:'build-translator',model,target:'Japanese',
            inference:settings.inference,policy:'whole-v2-bounded-context',restore:'literal-v1'};
        const history=createAccessHistory();
        const store=createResultStore(identity,{history});
        const phrase=s=>request(s,'Japanese');
        const active=await store.lookup(phrase('Active build'),true);
        const recent=await store.lookup(phrase('Just read'));
        const answer={text:'テスト',finish:'stop'};
        if(!await store.commit(active,answer)||!await store.commit(recent,answer))throw Error('Fixture failed');
        const db=await new Promise((resolve,reject)=>{
            const open=indexedDB.open('bt-results-v1-build-translator');
            open.onsuccess=()=>resolve(open.result);
            open.onerror=()=>reject(open.error);
        });
        function transaction(fn) {
            return new Promise((resolve,reject)=>{
                const tx=db.transaction('results','readwrite');
                const op=fn(tx.objectStore('results'));
                tx.oncomplete=()=>resolve(op?.result);
                tx.onabort=()=>reject(tx.error);
            });
        }
        const size=()=>transaction(s=>s.count());
        const has=key=>transaction(s=>s.count(key));
        const fill=(first,end)=>transaction(s=>{
            for(let i=first;i<end;i++)s.put({at:i+10,model,text:'Sample'},'sample-'+i);
        });
        const permit={idle:()=>true};
        await fill(0,3837);
        for(const key of [active.key,recent.key])await transaction(s=>{
            const query=s.get(key);
            query.onsuccess=()=>s.put({...query.result,at:1},key);
        });
        // Separate protection for equipped items even after the recent list turns over.
        history.recent.clear();
        await store.lookup(phrase('Just read'));
        await store.maintain(permit);
        const below=await size();
        await transaction(s=>s.put({at:Date.now()+10000,model:'obsolete'},'old-model'));
        // Revoke during scan, then after all deletion requests. Both must roll back.
        const rollback=[];
        for(const at of [6,35]){
            const controller=new AbortController();
            let checks=0;
            const accepted=await store.maintain({signal:controller.signal,idle(){
                if(++checks===at)controller.abort();
                return !controller.signal.aborted;
            }});
            rollback.push([accepted,checks,await size(),await has('old-model')]);
        }
        if(!await store.maintain(permit))throw Error('Idle maintenance failed');
        const after=[await size(),await has('old-model'),await has('sample-0'),await has('sample-255'),
            await has(active.key),await has(recent.key)];
        await fill(4000,4512);
        const pending=await store.lookup(phrase('Newest note'));
        const before=[await store.commit(pending,answer),await size(),history.deferred.size,await has(pending.key)];
        await store.maintain(permit);
        store.close();
        const next=createResultStore(identity);
        const saved=[];
        for(const s of ['Active build','Just read','Newest note'])saved.push((await next.lookup(phrase(s))).text);
        const full=[await size(),history.deferred.size,...saved];
        next.close();
        db.close();
        return {below,rollback,after,before,full};
    });
    assert.deepEqual(report,{
        below:3839,rollback:[[false,6,3840,1],[false,35,3840,1]],
        after:[3584,0,0,1,1,1],before:[false,4096,1,0],full:[3585,0,'テスト','テスト','テスト']
    });
    console.log('Passed automatic result retention, rollback, full-store deferral and reopen.');
}
