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
function transact(db,mode,run) {
    return new Promise((resolve,reject)=>{
        const tx=db.transaction(['metadata','results'],mode);
        const meta=tx.objectStore('metadata'), results=tx.objectStore('results');
        let value;
        tx.oncomplete=()=>resolve(value);
        tx.onabort=()=>reject(Error('Translation storage transaction aborted'));
        const query=meta.get('epoch');
        query.onsuccess=()=>{
            if(typeof query.result!=='string'){ tx.abort(); return; }
            run(query.result,results,meta,v=>{value=v;});
        };
    });
}

export function createResultStore(identity,{invalidate=()=>{},limit=4096}={}) {
    if(!Number.isSafeInteger(limit)||limit<1)throw Error('Expected a positive capacity');
    const scope=structuredClone(identity);
    if(scope.edition!=='build-translator')throw Error('Unknown edition');
    const name='bt-results-v1-'+scope.edition;
    const channel=new BroadcastChannel(name);
    let revision=0, closed=false, blocked=false, clearing=null, db;
    const recent=new Map(), grants=new WeakMap();
    const connection=()=>db??=openDatabase(name);
    const current=id=>!closed&&!blocked&&revision===id;
    function expire() {
        revision++;
        recent.clear();
        invalidate();
    }
    channel.onmessage=({data})=>{ if(data==='cleared'&&!closed)expire(); };
    function touch(key) {
        recent.delete(key);
        recent.set(key,Date.now());
        if(recent.size>limit)recent.delete(recent.keys().next().value);
    }
    async function lookup(request) {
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
               typeof row.text==='string' && row.proof===await digest([epoch,key,row.text])) {
                text=row.text;
            }
            if(!current(id))return null;
            const ticket=Object.freeze({text,key});
            grants.set(ticket,{id,epoch,key});
            if(text)touch(key);
            return ticket;
        }catch { return null; } // Private browsing or full disk must not break L1.
    }
    async function commit(ticket,answer) {
        const grant=grants.get(ticket);
        if(!grant)return false;
        grants.delete(ticket);
        const {id,epoch,key}=grant;
        const text=acceptedText(answer?.text,answer?.finish);
        if(!text||ticket.text||!current(id))return false;
        try {
            const proof=await digest([epoch,key,text]);
            if(!current(id))return false;
            const stored=await transact(await connection(),'readwrite',(live,store,meta,done)=>{
                if(live!==epoch||!current(id))return done(false);
                const put=()=>store.put({text,finish:'stop',model:scope.model,proof,at:Date.now()},key);
                const count=store.count();
                count.onsuccess=()=>{
                    if(!current(id)||count.result>=limit)return done(false);
                    put();
                    done(true);
                };
            });
            if(stored&&current(id)){touch(key);return true;}
        }catch { /* Keep the validated in-memory result on storage failure. */ }
        return false;
    }
    // Explicit idle-menu maintenance only.
    // Recent accesses are batched. Protected entries may prevent reclaiming space.
    async function maintain({idle,keep=[],target=Math.floor(limit*0.9)}={}) {
        if(!Number.isSafeInteger(target)||target<0||target>limit||idle?.()!==true)return false;
        const id=revision, protectedKeys=new Set(keep), accesses=new Map(recent);
        if(!current(id))return false;
        try {
            return await transact(await connection(),'readwrite',(epoch,store,meta,done)=>{
                const items=[];
                const cursor=store.openCursor();
                cursor.onsuccess=()=>{
                    if(!current(id)||idle()!==true)return done(false);
                    const entry=cursor.result;
                    if(entry){
                        items.push([entry.key,entry.value]);
                        entry.continue();
                        return;
                    }
                    const age=([key,r])=>Math.max(accesses.get(key)||0,r?.at||0);
                    items.sort((a,b)=>Number(b[1]?.model!==scope.model)-Number(a[1]?.model!==scope.model)||age(a)-age(b));
                    let remaining=items.length;
                    for(const item of items){
                        const [key,r]=item;
                        if(remaining>target && !protectedKeys.has(key)){
                            store.delete(key);
                            remaining--;
                        }else if(accesses.get(key)>r?.at)store.put({...r,at:accesses.get(key)},key);
                    }
                    done(true);
                };
            });
        }catch { return false; }
    }
    function clear() {
        if(closed)return Promise.resolve(false);
        if(clearing)return clearing;
        blocked=true;
        expire();
        clearing=(async()=>{
            try {
                await transact(await connection(),'readwrite',(epoch,store,meta)=>{
                    store.clear();
                    meta.put(crypto.randomUUID(),'epoch');
                });
                if(!closed)channel.postMessage('cleared');
                blocked=false;
                return true;
            }catch { return false; } // A failed clear is never reported as complete.
            finally { clearing=null; }
        })();
        return clearing;
    }
    function close(){
        closed=true;
        revision++;
        channel.close();
        db?.then(c=>c.close()).catch(()=>{});
    }
    return {lookup,commit,clear,maintain,close,valid:ticket=>current(grants.get(ticket)?.id)};
}
