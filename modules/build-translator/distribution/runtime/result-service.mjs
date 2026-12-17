// SPDX-License-Identifier: MPL-2.0
import {createResultStore} from './result-store.mjs';
import {acceptedText, contradictoryAdvice} from './result-policy.mjs';
import {request} from './overview.mjs';
import {supports,targets} from './targets.mjs';

export function createResultService(settings,reset) {
    let active;
    function select(code) {
        if (active?.code === code) return;
        active?.service.close();
        active = supports(code) ? {code, service:forTarget(targets[code])} : null;
    }
    return {
        select, read:source=>active?.service.read(source), offer:(...args)=>active?.service.offer(...args),
        approve:id=>active?.service.approve(id), discard:()=>active?.service.discard(),
        close:()=>active?.service.close(), clear:()=>active?.service.clear() ?? false
    };
    function forTarget(target) {
        const tickets=new Map();
        let candidate=null, serial=0;
        const identity={edition:'build-translator',model:settings.file.sha256,target,
            inference:settings.inference,policy:'whole-v2-bounded-context',restore:'literal-v1'};
        const store=createResultStore(identity,{invalidate(){
            serial++;
            tickets.clear();
            candidate=null;
            reset();
        }});
        async function read(source) {
            const generation=serial;
            const ticket=await store.lookup(request(source,target));
            if(serial!==generation)return undefined;
            if(!ticket||!store.valid(ticket))return null;
            if(!ticket.text){
                tickets.delete(source);
                tickets.set(source,ticket);
                if(tickets.size>384)tickets.delete(tickets.keys().next().value);
            }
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
            void store.commit(ticket,{text,finish:'stop'});
        }
        return {read,offer,approve,clear:store.clear,close:store.close,
            discard(){candidate=null;}};
    }
}
