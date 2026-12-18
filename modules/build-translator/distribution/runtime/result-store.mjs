// SPDX-License-Identifier: MPL-2.0
// Only the outer page owns this store. It outlives the GPU frame.
// No original text, user identifier, URL or build identifier is persisted.
import {acceptedText} from './result-policy.mjs';

const bytes = new TextEncoder();
async function digest(value) {
    const hash = await crypto.subtle.digest('SHA-256',bytes.encode(JSON.stringify(value)));
    return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}

// Hash the effective request. Include the inference and restoration revisions,
// not the stage URL, the worker's current KV contents or storage preferences.
export function resultKey({edition,model,target,inference,policy,restore},request) {
    if (edition!=='build-translator' || !/^[0-9a-f]{64}$/.test(model) ||
        ![target,policy,restore].every(v=>typeof v==='string' && v.trim()) ||
        !inference || !request?.messages?.length ||
        !request.messages.every(m=>typeof m?.content==='string' && m.content.trim())) {
        throw Error('Incomplete translation identity');
    }
    return digest(['full-v1',edition,model,target,inference,policy,restore,request]);
}

function openDatabase(name) {
    return new Promise((resolve,reject)=>{
        const op=indexedDB.open(name,1);
        op.onupgradeneeded=()=>{
            op.result.createObjectStore('metadata').put(crypto.randomUUID(),'epoch');
            op.result.createObjectStore('results');
        };
        op.onblocked=op.onerror=()=>reject(Error('Storage unavailable'));
        op.onsuccess=()=>{
            op.result.onversionchange=()=>op.result.close();
            resolve(op.result);
        };
    });
}

// Read the clear barrier in the SAME transaction as the results. Avoid an
// await between the epoch check and the write, even for multiple windows.
function transact(db,mode,run,signal) {
    return new Promise((resolve,reject)=>{
        const tx=db.transaction(['metadata','results'],mode);
        const meta=tx.objectStore('metadata'), results=tx.objectStore('results');
        let value;
        const abort=()=>{ try { tx.abort(); } catch { /* Already settled. */ } };
        const detach=()=>signal?.removeEventListener('abort',abort);
        tx.oncomplete=()=>{ detach(); resolve(value); };
        tx.onabort=()=>{ detach(); reject(Error('Translation storage transaction aborted')); };
        if(signal?.aborted)return abort();
        signal?.addEventListener('abort',abort,{once:true});
        const query=meta.get('epoch');
        query.onsuccess=()=>{
            if(typeof query.result!=='string'){ tx.abort(); return; }
            run(query.result,results,meta,v=>{value=v;});
        };
    });
}

// Shared only by translated-text stores on the current owner page. Result
// keys already include the model, language and exact request. Never save the
// original text, a build identifier or a separate player history.
export function createAccessHistory() {
    return {recent:new Map(), equipped:new Map(), touched:new Map(), deferred:new Map()};
}

function remember(map,key,value,max) {
    map.delete(key);
    map.set(key,value);
    if(map.size>max)map.delete(map.keys().next().value);
}

export function createResultStore(identity,{invalidate=()=>{},limit=4096,history=createAccessHistory()}={}) {
    if(!Number.isSafeInteger(limit)||limit<1)throw Error('Expected a positive capacity');
    const scope=structuredClone(identity);
    if(scope.edition!=='build-translator')throw Error('Unknown edition');
    const name='bt-results-v1-'+scope.edition;
    const channel=new BroadcastChannel(name);
    let revision=0, closed=false, db;
    const grants=new WeakMap();
    const connection=()=>db??=openDatabase(name);
    const current=id=>!closed&&revision===id;
    // A retained older VPK can still reset this same database.
    channel.onmessage=({data})=>{
        if(data!=='cleared'||closed)return;
        revision++;
        for(const map of Object.values(history))map.clear();
        invalidate();
    };
    function touch(key,equipped,read) {
        const slots=Math.min(384,Math.floor(limit/4));
        remember(history.recent,key,true,slots);
        if(equipped)remember(history.equipped,key,true,slots);
        if(read)remember(history.touched,key,Date.now(),slots);
    }
    async function lookup(request,equipped=false,accept=()=>true) {
        const id=revision;
        if(!current(id))return null;
        try {
            const key=await resultKey(scope,request);
            if(!current(id))return null;
            const result=await transact(await connection(),'readonly',(epoch,store,meta,done)=>{
                const op=store.get(key);
                op.onsuccess=()=>done({epoch,row:op.result});
            });
            if(!current(id))return null;
            const {row,epoch}=result;
            let text=null;
            if(row && row.model===scope.model && row.text===acceptedText(row.text,row.finish) &&
               typeof row.text==='string' && row.proof===await digest([epoch,key,row.text]) && accept(row.text)) {
                text=row.text;
            }
            if(!current(id))return null;
            const ticket=Object.freeze({text,key});
            grants.set(ticket,{id,epoch,key,equipped,proof:row?.proof});
            if(text)touch(key,equipped,true);
            return ticket;
        }catch { return null; } // Private browsing or full disk must not break L1.
    }
    async function commit(ticket,answer,{replaceRejected=false}={}) {
        const grant=grants.get(ticket);
        if(!grant)return false;
        grants.delete(ticket);
        const {id,epoch,key,equipped}=grant;
        const text=acceptedText(answer?.text,answer?.finish);
        if(!text||ticket.text&&!replaceRejected||!current(id))return false;
        try {
            const proof=await digest([epoch,key,text]);
            if(!current(id))return false;
            const row={text,finish:'stop',model:scope.model,proof,at:Date.now()};
            const stored=await transact(await connection(),'readwrite',(live,store,meta,done)=>{
                if(live!==epoch||!current(id))return;
                if(replaceRejected && grant.proof) {
                    // No new slot or deferred write. Never replace a row
                    // another context repaired after our original lookup.
                    const check=store.get(key);
                    check.onsuccess=()=>{
                        if(!current(id)||check.result?.proof!==grant.proof)return;
                        store.put(row,key);
                        done(true);
                    };
                    return;
                }
                const count=store.count();
                count.onsuccess=()=>{
                    if(!current(id))return;
                    if(count.result>=limit)return done(false);
                    store.put(row,key);
                    done(true);
                };
            });
            if(!current(id)||stored===undefined)return false;
            touch(key,equipped,false);
            // A long shop visit can fill even the headroom. Retry a bounded
            // tail of validated writes at the next grant, never during play.
            if(!stored)remember(history.deferred,key,{epoch,row},64);
            else history.deferred.delete(key);
            return stored;
        }catch { return false; }
    }

    // Check the count first. Only at 3,840 of 4,096 rows do we scan, aiming
    // for 3,584 before deferred writes. Limit each value batch to 128 rows.
    // The entire pass, including recency updates, can be rolled back.
    async function maintain({idle,signal}={}) {
        const id=revision;
        const allowed=()=>current(id)&&!signal?.aborted&&idle?.()===true;
        if(!allowed())return false;
        const touched=new Map(history.touched), deferred=new Map(history.deferred);
        const high=Math.ceil(limit*15/16), low=Math.floor(limit*7/8);
        try {
            const ok=await transact(await connection(),'readwrite',(epoch,store,meta,done)=>{
                const tx=store.transaction;
                const check=()=>{
                    if(allowed())return true;
                    try { tx.abort(); } catch { /* The grant can revoke itself inside idle(). */ }
                    return false;
                };
                if(!check())return;
                const candidates=[];
                const count=store.count();
                count.onsuccess=()=>{
                    if(!check())return;
                    if(count.result>=high)scan();
                    else write();
                };
                function scan(range) {
                    const keys=store.getAllKeys(range,128);
                    const rows=store.getAll(range,128);
                    rows.onsuccess=()=>{
                        if(!check())return;
                        for(let i=0;i<rows.result.length;i++){
                            const key=keys.result[i],row=rows.result[i];
                            if(history.recent.has(key)||history.equipped.has(key)||deferred.has(key))continue;
                            candidates.push({key,old:row?.model!==scope.model,at:Math.max(touched.get(key)||0,row?.at||0)});
                        }
                        if(keys.result.length===128)scan(IDBKeyRange.lowerBound(keys.result.at(-1),true));
                        else write();
                    };
                }
                function write() {
                    candidates.sort((a,b)=>Number(b.old)-Number(a.old)||a.at-b.at);
                    const victims=candidates.slice(0,Math.max(0,count.result-low));
                    for(const {key} of victims)store.delete(key);
                    let room=limit-count.result+victims.length;
                    for(const [key,item] of deferred){
                        if(item.epoch===epoch && room>0){
                            store.put(item.row,key);
                            room--;
                        }
                    }
                    let remaining=touched.size;
                    if(!remaining)finish();
                    for(const [key,at] of touched) {
                        const query=store.get(key);
                        query.onsuccess=()=>{
                            if(query.result && at>query.result.at)store.put({...query.result,at},key);
                            if(--remaining===0)finish();
                        };
                    }
                }
                function finish() {
                    // A final request behind all touch writes checks the grant
                    // before commit. The abort listener also covers queued work.
                    const barrier=store.count();
                    barrier.onsuccess=()=>{
                        if(!check())return;
                        if(barrier.result>limit)tx.abort();
                        else done(true);
                    };
                }
            },signal);
            if(!ok||!current(id))return false;
            for(const [key,at] of touched)if(history.touched.get(key)===at)history.touched.delete(key);
            for(const [key,item] of deferred)if(history.deferred.get(key)===item)history.deferred.delete(key);
            return true;
        }catch { return false; } // A later safe interval can retry.
    }
    function close(){
        closed=true;
        revision++;
        channel.close();
        db?.then(c=>c.close()).catch(()=>{});
    }
    return {lookup,commit,maintain,close,valid:ticket=>current(grants.get(ticket)?.id)};
}
