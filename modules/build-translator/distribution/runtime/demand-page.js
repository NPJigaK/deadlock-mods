// SPDX-License-Identifier: MPL-2.0
// One HUD selects the next request. This page has no backlog or priority policy.
import {targets,supports} from './targets.mjs';
import {createDictionaryFeed} from './dictionary.mjs';

const languageKey='build-translator.target.v1';

export function startDemandPage(engine, makeResults, makeFeed = createDictionaryFeed) {
    const boot = /^#dq-(\d{1,24})-0-cached~([a-z]{2,3}(?:-[A-Za-z]{2,4})?)$/.exec(location.hash);
    if (!boot || window.parent !== window || !engine?.safety || !makeResults) return;
    const client=boot[1], safety=engine.safety;
    let preferred;
    try { preferred=localStorage.getItem(languageKey); } catch {}
    let target=supports(preferred) ? preferred : supports(boot[2]) ? boot[2] : 'und';
    let latest = 0, generation = 0, phase = 'idle', operation, n = 0;
    let writing = false, view = 0;
    const out = [];
    let lookup = null, maintenance;
    const feed = makeFeed();
    let candidate = null, receipt = null, replayed = false;
    const results = makeResults(() => {
        lookup = null;
        abort();
        for (let i = out.length - 1; i >= 0; i--) if (out[i].event === 'lookup') out.splice(i, 1);
        send('reset', 0);
    });
    results.select(target);
    window.addEventListener('pagehide', () => { abort(); results.close(); }, {once:true});
    function choose(id,code) {
        if (!supports(code)) return;
        abort();
        lookup=null;
        for (let i=out.length-1;i>=0;i--) if(out[i].event==='lookup') out.splice(i,1);
        results.select(code);
        target=code;
        let persisted=false;
        try {
            localStorage.setItem(languageKey,code);
            persisted=localStorage.getItem(languageKey)===code;
        } catch {}
        send('target',id,{target,needsChoice:false,persisted});
    }
    function write() {
        const msg = out.shift();
        if (!msg) { writing = false; return; }
        writing = true;
        if (safety && (msg.event === 'started' || msg.event === 'finished' || msg.phase === 'ready') &&
                !safety.usable()) return write();
        document.title = 'bt-dq:' + JSON.stringify({...msg, client, n:++n});
        // CEF coalesces consecutive title events in the same frame.
        setTimeout(write, 40);
    }
    function send(event, id, data = {}) {
        const last = out.at(-1);
        if (event === 'phase' && last?.phase === 'loading' && data.phase === 'loading') out.pop();
        out.push({event, id, ...data});
        if (!writing) write();
    }
    function transfer(id, pack) {
        if (!pack) return;
        const body = JSON.stringify(pack);
        // Title envelopes must fit even after JSON-escaping the inner text.
        const parts = Math.ceil(body.length / 1500);
        for (let part = 0; part < parts; part++) {
            send('dictionary', id, {part,parts,chunk:body.slice(part*1500,(part+1)*1500)});
        }
    }
    async function refresh(id, grant) {
        try {
            // If the shop interrupted transfer, retry on the next grant
            // without another request. Only the game knows its name index.
            const saved = feed.saved();
            // CEF can coalesce a boot title. Replay locally on the first
            // idle grant if the HUD still has an older dictionary.
            const missing = saved && saved.revision > grant.revision;
            if (!candidate && missing && !replayed) {
                replayed = true;
                if (grant.idle()) transfer(id, saved);
                return;
            }
            // An older game index may reject a saved alias. Always give a
            // compatible later correction a chance on subsequent grants.
            candidate ??= await feed.check(grant);
            if (candidate && grant.idle()) {
                receipt = {id,valid:grant.valid};
                transfer(id, candidate);
            } else if (missing && grant.idle()) transfer(id, saved);
        } catch { /* Optional updates cannot prevent translation. */ }
    }
    function revokeIdle() {
        receipt = null;
        maintenance?.abort();
        maintenance = undefined;
        for (let i = out.length-1; i >= 0; i--)
            if (out[i].event === 'dictionary' && out[i].id) out.splice(i,1);
    }
    function abort() {
        revokeIdle();
        const old = operation;
        operation = null;
        results.discard();
        if (old) old.abort();
        for (let i = out.length - 1; i >= 0; i--) {
            if (!['phase','hello','gate','cover','lookup','reset','target','dictionary'].includes(out[i].event)) out.splice(i, 1);
        }
    }
    function update(state) {
        // A managed release is delivered with a new single-use ticket.
        if (safety && state.phase === 'released') return;
        if (phase === 'stopping' && !['released','failed','duplicate'].includes(state.phase)) return;
        if (state.phase === 'ready') safety?.prepared?.();
        if (['released','duplicate','failed'].includes(state.phase)) abort();
        phase = state.phase === 'duplicate' ? 'failed' : state.phase;
        send('phase', generation, {phase, reason:state.phase === 'duplicate' ? 'duplicate' : state.reason,
            progress:state.progress});
    }
    async function maintain(id, hash, encoded) {
        const stamp = /^(\d+):(\d+):(\d{1,16})(?::(\d{1,10}))?$/.exec(encoded);
        if (!stamp || !generation || operation || !supports(target)) return;
        const issued = Number(stamp[1]), surface = Number(stamp[2]), observed = Number(stamp[3]);
        const controller = maintenance = new AbortController();
        const {signal} = controller;
        const deadline = observed + 2500;
        function valid() {
            const now = Date.now();
            return !signal.aborted && generation === issued && view === surface &&
                now >= observed && now < deadline && phase === 'ready' && !operation && safety.canTranslate() &&
                !signal.aborted;
        }
        function idle() { return location.hash === hash && valid(); }
        let timer;
        try {
            if (!idle()) return;
            timer = setTimeout(() => controller.abort(), deadline - Date.now());
            if (await engine.whenDrained() && idle()) {
                const grant = {idle, signal, valid, revision:Number(stamp[4] || 1)};
                await Promise.allSettled([results.maintain(grant), refresh(id,grant)]);
            }
        } catch { /* A failed idle pass must never interrupt the engine. */ }
        finally {
            clearTimeout(timer);
            if (maintenance === controller) maintenance = undefined;
        }
    }
    async function accessResults(id, action, encoded) {
        // No model access or permission changes, even on a miss.
        if (action === 'store') {
            if (/^\d+$/.test(encoded) && safety.canTranslate()) results.approve(Number(encoded));
        } else {
            lookup = id;
            let texts;
            try {
                if (!encoded || encoded.length > 10800) throw Error();
                const fields = encoded.split(':');
                if (fields.length > 12) throw Error();
                const sources = fields.map(s=>decodeURIComponent(s));
                if (sources.some(s=>!s.trim() || s.length>1200 || s.includes('<|'))) throw Error();
                texts = await Promise.all(sources.map(source => results.read(source, action === 'equipped')));
                if (texts.includes(undefined)) return;
                // Preserve order and leave room for the title envelope.
                while (texts.length && JSON.stringify(texts).length > 3800) texts.pop();
            } catch { texts = []; }
            if (lookup === id) send('lookup', id, {texts});
        }
    }
    async function run(id, action, encoded) {
        if (safety && !safety.canTranslate()) return;
        // A command sent by the previous view may reach the browser after
        // Back. A literal colon never appears in an encoded source.
        if (safety && encoded !== undefined) {
            const split = encoded.indexOf(':');
            if ((split < 0 ? '0' : encoded.slice(0, split)) !== String(view)) return;
            encoded = encoded.slice(split + 1);
        }
        abort();
        if (phase !== 'ready' || !supports(target) || encoded === undefined) return send('failed', id);
        const controller = operation = new AbortController();
        const {signal} = controller;
        const started = () => { if (!signal.aborted) send('started', id); };
        try {
            if (encoded.length > 10800) throw Error();
            const source = decodeURIComponent(encoded);
            if (!source.trim() || source.length > 1200 || source.includes('<|')) throw Error();
            const answer = await engine.run(source, signal, started, targets[target]);
            if (signal.aborted || operation !== controller) return;
            const {text, submit} = answer;
            if (typeof text !== 'string' || !text.trim() || text.length > 1600 ||
                    /<\||[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text) ||
                    !Number.isSafeInteger(submit) || submit < 1) throw Error();
            if (!results.offer(id,source,answer)) throw Error('Result rejected');
            operation = null;
            send('finished', id, {text:text.trim(), submit});
        } catch {
            if (!signal.aborted) { operation = null; send('failed', id); }
        }
    }
    window.addEventListener('hashchange', event => {
        const hash = new URL(event.newURL).hash;
        // Only the immediate successor of this exact idle transfer may
        // acknowledge it. A dashboard veto can precede the HUD's stop.
        if (receipt && candidate && receipt.id === latest && location.hash === hash &&
                hash === '#dq-'+client+'-'+(latest+1)+'-accepted~'+candidate.revision && receipt.valid()) {
            feed.accept(candidate);
            candidate = null;
        }
        revokeIdle();
        const m = /^#dq-(\d{1,24})-(\d+)-(resume|pause|manual|automatic|cancel|overview|description|heading|note|lookup|equipped|store|idle|wake|target|accepted)(?:~(.*))?$/.exec(hash);
        if (!m || m[1] !== client) return;
        const id = Number(m[2]), action = m[3], encoded = m[4];
        if (!Number.isSafeInteger(id) || id <= latest) return;
        latest = id;
        if (action === 'wake' || action === 'accepted') return;
        if (action === 'idle') return void maintain(id, hash, encoded);
        if (['resume','pause','manual','automatic'].includes(action)) {
            if (action === 'resume' && !supports(target)) return;
            if (action === 'resume' || action === 'automatic') {
                if (location.hash !== hash) return;
            }
            generation = id;
            safety.command(action, encoded);
            return;
        }
        if (encoded !== undefined && location.hash === hash) history.replaceState(null, '', location.pathname);
        if (['lookup','equipped','store'].includes(action)) {
            if (supports(target)) void accessResults(id,action,encoded);
            return;
        }
        if (action === 'cancel') return abort();
        if (action === 'target') return choose(id,encoded);
        void run(id, action, encoded);
    });
    // No network on this path. Resolve the last accepted snapshot before
    // the first lookup, even on a cache-only launch or an offline restart.
    transfer(0,feed.saved());
    send('hello',0,{target,needsChoice:target==='und',persisted:supports(preferred)});
    engine.connect(update);
    safety.connect(state => {
        abort();
        view = 0;
        phase = 'released';
        for (let i = out.length - 1; i >= 0; i--) {
            if (['phase','gate','cover'].includes(out[i].event)) out.splice(i, 1);
        }
        send('gate', generation, state);
    }, covered => {
        abort();
        send('cover', generation, {covered, view:++view});
    });
}
