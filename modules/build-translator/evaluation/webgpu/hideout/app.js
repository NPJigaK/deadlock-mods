// SPDX-License-Identifier: MPL-2.0
// Hideout experiment. Note text and results stay on this test origin.
import { settings } from './settings.js';
import { decodeNote, entryFor, nameCounts, noteStore, requestFor } from './translations.js';

const prefix = 'build-translator:v1:';
const wasControlled = Boolean(navigator.serviceWorker?.controller);
const base = new URL('./', location.href);
let current, setup, stage = 'boot', seq = 0, modelBytes = 0;
let profile, runtime, forward;
const cancel = new AbortController();
const modelURL = new URL(settings.model,base).href;
function report(message) {
    document.title = prefix + JSON.stringify(message);
}
function phase(name, detail = {}) {
    stage = name;
    if (forward) return forward(name,detail);
    report({ id: 'status', seq: ++seq, stage, phaseAt:Date.now(), ...detail });
}
function checkWorker() {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('preflight.js', base), {type:'module'});
        const abort = () => { worker.terminate(); reject(Error('Probe')); };
        const deadline = setTimeout(abort, 15000);
        worker.onmessage = e => {
            clearTimeout(deadline);
            worker.terminate();
            resolve(e.data);
        };
        worker.onerror = abort;
        worker.postMessage(1);
    });
}
async function control() {
    if (wasControlled) return;
    const sw = navigator.serviceWorker;
    await sw.register('./sw.js', { updateViaCache: 'none' });
    await sw.ready;
    if (!sw.controller) await new Promise(resolve => sw.addEventListener('controllerchange', resolve, {once:true}));
}
async function verifiedFile(cache) {
    const spec = settings.file;
    const key = await cache.getNameFromURL(modelURL);
    const marker = 'verified:' + spec.sha256;
    const existing = await cache.open(key);
    if (existing?.size === spec.bytes && existing.lastModified &&
            localStorage.getItem(marker) === String(existing.lastModified)) {
        profile.cache = 'retained';
        return existing;
    }
    if (!existing || existing.size !== spec.bytes) {
        if ((wasControlled && !settings.request) || profile.freeMiB * 1048576 < spec.bytes) throw Error('Missing space or model');
        phase('download', { total: spec.bytes });
        const response = await fetch(modelURL, { signal:cancel.signal, cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer' });
        if (!response.ok || !response.body) throw Error('Download');
        let last = 0;
        const counted = response.body.pipeThrough(new TransformStream({
            transform(block, controller) {
                modelBytes += block.byteLength;
                if (modelBytes > spec.bytes) throw Error('Oversize');
                if (modelBytes - last >= 128 * 1048576) {
                    last = modelBytes;
                    phase('download', { done: last, total: spec.bytes });
                }
                controller.enqueue(block);
            },
        }));
        // Stream to the normal wllama OPFS backend. No model-sized ArrayBuffer.
        await cache.write(key, counted, { originalSize: spec.bytes, originalURL: modelURL, etag: '' });
    }
    phase('verify', { done: modelBytes });
    const file = await cache.open(key);
    if (file?.size !== spec.bytes) throw Error('Size');
    const sha = await globalThis.hashwasm.createSHA256();
    sha.init();
    const reader = file.stream().getReader();
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sha.update(value);
    }
    if (sha.digest() !== spec.sha256) {
        await cache.delete(key);
        throw Error('Digest');
    }
    localStorage.setItem(marker, String(file.lastModified));
    profile.cache = modelBytes ? 'sha-write' : 'sha-read';
    return file;
}

async function start(verifyOnly = false) {
    const entered = performance.now();
    // Every load must prove GPU use independently, including after release.
    profile = { controlled: wasControlled };
    phase('preflight');
    const result = await checkWorker();
    Object.assign(profile, result.info);
    if (result.stage !== 'ok') {
        stage = result.stage;
        throw Error('Worker capability');
    }
    profile.engine = WebAssembly.Suspending && profile.jspi && profile.relaxed ? 'jspi' : 'compat';
    phase('shell', { profile });
    await control();
    profile.sw = Boolean(navigator.serviceWorker.controller);
    phase('runtime', { profile });
    const { Wllama } = await import('./wllama.js');
    const logger = (...args) => {
        const line = args.join(' ');
        if (/using device WebGPU/.test(line)) profile.device = 'WebGPU';
        const match = line.match(/offloaded (\d+)\/(\d+) layers to GPU/);
        if (match) profile.layers = match[1] + '/' + match[2];
        const memory = line.match(/WebGPU model buffer size = +([\d.]+) MiB/);
        if (memory) {
            profile.bufferMiB = Math.round(((profile.bufferMiB || 0) + Number(memory[1])) * 100) / 100;
            profile.buffers = (profile.buffers || 0) + 1;
        }
        if (/assigned to device CPU/.test(line)) profile.cpu = true;
        if (/adapter_info:/.test(line)) profile.workerVendor = line.match(/vendor: ([a-z0-9_-]+)/i)?.[1];
    };
    const url = file => new URL(file, base).href;
    const w = runtime = new Wllama({default: url('wllama.wasm')}, {
        logger: { debug:logger, log:logger, warn:logger, error:logger },
    });
    w.setCompat({wasm:url('compat.wasm')});
    phase('storage', { profile });
    const file = await verifiedFile(w.cacheManager);
    if (verifyOnly) return;
    profile.loadAt = Date.now();
    phase('load', {profile});
    const loading = performance.now();
    try {
        const options = settings.inference ?? {n_ctx:512,n_threads:1,rpc_workers:0,n_gpu_layers:99,seed:1};
        await w.loadModel([file], {...options,log_level:2});
    } catch (error) {
        // Keep only a known failing API or error category. Never forward
        // arbitrary exception messages, URLs or the input to the game log.
        const cause = String(error.message).match(/subgroupMinSize|fillAdapterInfoStruct|requestAdapter|requestDevice|GPUAdapter|GPUDevice|GPUBuffer|GPUShaderModule|WGSL|createComputePipeline|bufferSize|WebAssembly\.\w+|out of bounds|unreachable|out of memory|shader|validation|not a function|CompileError|LinkError|aborted|TypeError|ReferenceError/i);
        if (cause) profile.error = cause[0].replaceAll(' ', '-');
        await w.exit().catch(() => {});
        throw error;
    }
    if (profile.device !== 'WebGPU' || !(parseInt(profile.layers) > 0)) {
        await w.exit();
        throw Error('No GPU layers');
    }
    const channel = new BroadcastChannel('worker-counts');
    let n = 0;
    const snapshot = () => new Promise(resolve => {
        const id = ++n;
        const timeout = setTimeout(() => resolve(null), 350);
        channel.onmessage = e => {
            if (e.data.id === id) { clearTimeout(timeout); resolve(e.data); }
        };
        channel.postMessage(id);
    });
    profile.loadMs = Math.round(performance.now() - loading);
    profile.loadedAt = Date.now();
    profile.readyMs = Math.round(performance.now() - entered);
    return { w, snapshot, close: async () => { channel.close(); await w.exit(); } };
}

// Only the explicit retirement VPK sends this request on a fresh page.
// The test origin is temporary. Never clear unrelated site or Steam data.
async function retire() {
    if (setup || !wasControlled) throw Error('Expected a fresh cached page');
    const registration = await navigator.serviceWorker.getRegistration(base.href);
    if (registration?.scope !== base.href) throw Error('Unexpected scope');
    const { CacheManager } = await import('./wllama.js');
    const cache = new CacheManager();
    const key = await cache.getNameFromURL(modelURL);
    await cache.delete(key);
    if (await cache.open(key)) throw Error('File retained');
    localStorage.removeItem('verified:' + settings.file.sha256);
    if (settings.request) {
        await caches.delete(noteStore(settings));
        if (await caches.has(noteStore(settings))) throw Error('Translations retained');
    }
    const name = 'q8-' + settings.lock;
    await caches.delete(name);
    if (await caches.has(name) || !(await registration.unregister())) throw Error('Shell retained');
}

// A dedicated frame owns setup, nested workers and inference. Discarding it
// also stops a load that has not yet reached wllama's worker creation step.
const inEngine = window.parent !== window && location.hash === '#engine';
const bus = settings.request && !inEngine && new BroadcastChannel('shop-' + settings.lock);
const modelLock = 'model-' + settings.lock;
let ownsModel = false, session, retryOnResume = false;
function elect() {
    if (ownsModel) return true;
    return new Promise((resolve, reject) => {
        navigator.locks.request(modelLock, {ifAvailable:true}, lock => {
            ownsModel = Boolean(lock);
            resolve(ownsModel);
            if (lock) return new Promise(() => {}); // held across cache-only intervals
        }).catch(reject);
    });
}
async function generate(request) {
    const {w,snapshot} = await setup;
    const before = await snapshot();
    const inferenceAt = Date.now();
    const t = performance.now();
    const answer = await w.createChatCompletion(request);
    const ms = Math.round(performance.now()-t);
    const finishedAt = Date.now();
    const after = await snapshot();
    const choice = answer.choices[0];
    if (!choice?.message?.content?.trim() || choice.finish_reason !== 'stop') throw Error('Incomplete');
    return {stage:'complete',text:choice.message.content,ms,route:'menu',inferenceAt,finishedAt,
        profile:{...profile},downloaded:0,
        dispatch:before && after ? after.dispatch-before.dispatch : null,
        submit:before && after ? after.submit-before.submit : null};
}
function prepare() {
    if (session) return;
    const frame = document.createElement('iframe');
    frame.hidden = true;
    const run = session = {frame, pending:new Set(), queue:Promise.resolve()};
    run.ready = new Promise((resolve,reject) => {
        frame.onload = () => {
            if (session !== run) return;
            try {
                resolve(frame.contentWindow.engine.start((name,detail) => {
                    if (session === run) phase(name,detail);
                }));
            } catch (error) { reject(error); }
        };
        frame.onerror = () => reject(Error('Engine frame'));
        frame.src = new URL('./#engine',base).href;
        document.body.append(frame);
    });
    run.ready.then(details => {
        if (session === run) phase('prepared',details);
    }, error => {
        if (session !== run) return;
        const details = frame.contentWindow.engine?.diagnostics();
        stop('unavailable');
        phase('setup-failed',{...details,error:error.name});
    });
    bus.postMessage({type:'resuming'});
}
function stop(reason = 'paused') {
    const run = session;
    session = null;
    if (!run) return;
    for (const reply of run.pending) reply({stage:reason,text:null});
    run.frame.contentWindow.engine?.cancel();
    run.frame.remove();
}
function cached(id,text) {
    return {id,stage:'complete',route:'cache',text,downloaded:0,dispatch:0,submit:0};
}
if (bus) bus.onmessage = ({data}) => {
    if (!ownsModel && data.type === 'resuming') {
        if (retryOnResume) phase('resuming');
        return;
    }
    if (ownsModel && data.type === 'displayed' && session) return phase('displayed');
    if (!ownsModel || data.type !== 'translate' || !/^\d+-\d+$/.test(data.id)) return;
    const run = session;
    const reply = result => {
        run?.pending.delete(reply);
        bus.postMessage({type:'answer',token:data.token,answer:{id:data.id,...result}});
    };
    if (!run) {
        if (stage === 'setup-failed') return reply({stage:'unavailable',text:null});
        reply({stage:'paused',text:null});
        return phase('paused-miss');
    }
    run.pending.add(reply);
    run.queue = run.queue.then(async () => {
        if (run !== session) return;
        const request = requestFor(settings,data.text,data.names);
        const entry = await entryFor(settings,request).catch(() => null);
        // Another panel could have completed the same request while we queued.
        const hit = await entry?.read().catch(() => null);
        if (run !== session) return;
        if (hit) return reply(cached(data.id,hit));
        await run.ready;
        if (run !== session) return;
        phase('inference');
        const result = await run.frame.contentWindow.engine.generate(request);
        if (run !== session) return;
        try {
            await entry?.write(result.text);
            result.stored = Boolean(entry);
        } catch { result.stored = false; }
        if (run !== session) return;
        reply(result);
        // The pointer may have left before the reply reached the label.
        phase('served',{ms:result.ms,stored:result.stored,
            inferenceAt:result.inferenceAt,finishedAt:result.finishedAt});
    }).catch(error => {
        if (run === session) reply({stage:'inference',error:error.name,text:null});
    });
};
async function translateFromTooltip(id,text,names) {
    // Hits never wait for model ownership, download, preparation or a busy queue.
    try {
        const entry = await entryFor(settings,requestFor(settings,text,names));
        const hit = await entry.read();
        if (hit) return cached(id,hit);
    } catch { /* A storage failure still allows live translation in the menu. */ }
    // Only the menu may start the engine. A late tooltip cannot undo a pause.
    // Different tooltip documents can assign the same local hover ID.
    const token = crypto.randomUUID();
    return new Promise(resolve => {
        const guard = new AbortController();
        const {signal} = guard;
        const finish = answer => {
            clearTimeout(deadline);
            guard.abort();
            resolve(answer);
        };
        const fail = error => finish({id,text:null,stage:'menu-unavailable',error});
        // Match the test VPK's transport limit, independent of the four-second goal.
        const deadline = setTimeout(() => fail('TimeoutError'), 600000);
        bus.addEventListener('message', ({data}) => {
            if (data.type === 'answer' && data.token === token && data.answer?.id === id) finish(data.answer);
        }, {signal});
        // The menu holds this lock for its lifetime. If it closes, keep the
        // original note visible instead of silently starting a second model.
        navigator.locks.request(modelLock, {signal}, () => fail('OwnerClosed'))
            .catch(error => { if (!signal.aborted) fail(error.name); });
        bus.postMessage({type:'translate',id,token,text,names});
    });
}

async function receive() {
    const hash = location.hash.slice(1);
    // Only the active tooltip acknowledges a stored generation after applying it.
    if (bus && current && hash === 'displayed-' + current) {
        bus.postMessage({type:'displayed'});
        return;
    }
    // Prestage a measured run without loading model weights or translating.
    if (bus && hash === 'seed-' + settings.lock) {
        try {
            await start(true);
            phase('seeded',{profile,downloaded:modelBytes});
        } catch (error) {
            phase('seed-failed',{error:error.name,profile,downloaded:modelBytes});
        }
        return;
    }
    const simulation = bus && hash === 'simulate-' + settings.lock;
    if (bus && (hash === 'prepare-' + settings.lock || (simulation && !wasControlled))) {
        try {
            if (!(await elect())) return phase('other-owner');
            prepare();
        } catch (error) {
            phase('setup-failed',{error:error.name});
        }
        return;
    }
    if (bus && (simulation || hash === 'release-' + settings.lock || hash === 'match-' + settings.lock)) {
        if (!(await elect())) return phase('other-owner');
        const t = performance.now();
        stop();
        // Worker teardown and GPU memory reclamation can continue afterwards.
        phase('released',{detachMs:Math.round(performance.now()-t)});
        return;
    }
    if (hash === 'retire-' + settings.lock) {
        try {
            await retire();
            report({id:'status', stage:'retired'});
        } catch (error) {
            report({id:'status', stage:'retirement-failed', error:error.name});
        }
        return;
    }
    if (!hash || /^boot-\d+-\d+$/.test(hash)) {
        report({ id:'boot', lock:settings.lock, challenge:hash });
        return;
    }
    const request = hash.match(/^(\d+-\d+):(.+)$/);
    if (!request || request[1] === current) return;
    const id = current = request[1];
    history.replaceState(null, '', location.pathname);
    try {
        const {text,names} = decodeNote(request[2],settings.nameHints);
        if (!text.trim() || text.length > 1200 || /<\|/.test(text)) throw Error('Input');
        if (bus) {
            retryOnResume = false;
            // Match source inputs across both paths of one temporary host.
            // Never send a note, its digest, or a translation to that host.
            const [answer, fingerprint] = await Promise.all([
                translateFromTooltip(id,text,names),
                crypto.subtle.digest('SHA-256',new TextEncoder().encode(location.origin + '\0' + text)),
            ]);
            answer.sample = Array.from(new Uint8Array(fingerprint,0,10),
                b => b.toString(16).padStart(2,'0')).join('');
            if (id === current) {
                if (answer.stage === 'complete' && typeof answer.text === 'string')
                    Object.assign(answer,nameCounts(names,answer.text));
                report(answer);
                retryOnResume = answer.stage === 'paused' || answer.error === 'OwnerClosed';
            }
            return;
        }
        modelBytes = 0;
        setup ??= start();
        const {w, snapshot} = await setup;
        phase('inference', {profile});
        const before = await snapshot();
        const time = performance.now();
        const prompt = '[Background Information]\nThese are item purchase tips in a competitive team video game.' +
            '\n\nPlease translate the following text into Japanese, taking the provided background information into consideration.\n\n[Source Text]\n' + text;
        const out = await w.createChatCompletion({
            messages:[{role:'user', content:prompt}], temperature:0, max_tokens:96,
        });
        const ms = Math.round(performance.now() - time);
        const after = await snapshot();
        const reply = out.choices[0];
        if (!reply?.message?.content?.trim() || reply.finish_reason === 'length') throw Error('No complete response');
        if (id === current) report({
            id, stage:'complete', text:reply.message.content, profile, downloaded:modelBytes, ms,
            dispatch:before && after ? after.dispatch - before.dispatch : null,
            submit:before && after ? after.submit - before.submit : null,
        });
    } catch (error) {
        if (id === current) report({id, text:null, stage, profile, downloaded:modelBytes, error:error.name});
    }
}
if (inEngine) {
    const diagnostics = () => ({profile,downloaded:modelBytes});
    window.engine = {
        async start(onPhase) {
            forward = onPhase;
            setup = start();
            await setup;
            return diagnostics();
        },
        generate, diagnostics,
        cancel() {
            cancel.abort();
            runtime?.exit().catch(() => {});
        },
    };
} else {
    window.addEventListener('hashchange', receive);
    receive();
}
