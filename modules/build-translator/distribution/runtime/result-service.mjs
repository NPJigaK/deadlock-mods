// SPDX-License-Identifier: MPL-2.0
import {createResultStore, createAccessHistory} from './result-store.mjs';
import {acceptedText, contradictoryAdvice} from './result-policy.mjs';
import {request} from './overview.mjs';
import {supports,targets} from './targets.mjs';

export function createResultService(settings,reset) {
    let active;
    const history = createAccessHistory();
    const pending = new Set();
    function track(promise) {
        pending.add(promise);
        const done = () => pending.delete(promise);
        promise.then(done, done);
        return promise;
    }
    async function maintain(grant) {
        const current = active;
        if (!current) return false;
        await Promise.allSettled([...pending]);
        if (pending.size || current !== active || !grant.idle()) return false;
        return current.service.maintain(grant);
    }
    function select(code) {
        if (active?.code === code) return;
        active?.service.close();
        active = supports(code) ? {code, service:forTarget(targets[code])} : null;
    }
    return {
        select, maintain, read:(source,equipped)=>active && track(active.service.read(source,equipped)),
        offer:(...args)=>active?.service.offer(...args),
        approve:id=>active?.service.approve(id), discard:()=>active?.service.discard(),
        close:()=>active?.service.close()
    };
    function forTarget(target) {
        const tickets=new Map();
        let candidate=null, serial=0;
        const identity={edition:'build-translator',model:settings.file.sha256,target,
            inference:settings.inference,policy:'whole-v2-bounded-context',restore:'literal-v1'};
        const store=createResultStore(identity,{history,invalidate(){
            serial++;
            tickets.clear();
            candidate=null;
            reset();
        }});
        async function read(source,equipped) {
            const generation=serial;
            const ticket=await store.lookup(request(source,target),equipped,
                text => !contradictoryAdvice(source,target,text));
            if(serial!==generation)return undefined;
            if(!ticket||!store.valid(ticket))return null;
            // Only the HUD can validate local names and required phrases.
            // If it rejects a hit it may approve a new inference for this key.
            tickets.delete(source);
            tickets.set(source,ticket);
            if(tickets.size>384)tickets.delete(tickets.keys().next().value);
            return ticket.text;
        }
        function offer(id,source,answer) {
            let text=acceptedText(answer.text,answer.finish);
            if (text && contradictoryAdvice(source,target,text)) text=null;
            const ticket=tickets.get(source);
            candidate=text && ticket && store.valid(ticket) ? {id,ticket,text} : null;
            return text;
        }
        function approve(id) {
            if(!candidate || candidate.id!==id)return;
            const {ticket,text}=candidate;
            candidate=null;
            track(store.commit(ticket,{text,finish:'stop'},{replaceRejected:true}));
        }
        return {read,offer,approve,maintain:store.maintain,close:store.close,
            discard(){candidate=null;}};
    }
}
