// SPDX-License-Identifier: MPL-2.0
// Hideout experiment. Note text and results stay on this test origin.
import { settings } from './settings.js';

const prefix = 'build-translator:v1:';
const wasControlled = Boolean(navigator.serviceWorker?.controller);
const base = new URL('./', location.href);
let current, setup, stage = 'boot', seq = 0, modelBytes = 0;
let profile;
function report(message) {
    document.title = prefix + JSON.stringify(message);
}
function phase(name, detail = {}) {
    stage = name;
    report({ id: 'status', seq: ++seq, stage, ...detail });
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
    const key = await cache.getNameFromURL(settings.model);
    const marker = 'verified:' + spec.sha256;
    const existing = await cache.open(key);
    if (existing?.size === spec.bytes && existing.lastModified &&
            localStorage.getItem(marker) === String(existing.lastModified)) {
        profile.cache = 'retained';
        return existing;
    }
    if (wasControlled && !existing) throw Error('Cache absent after restart');
    if (!existing || existing.size !== spec.bytes) {
        if (wasControlled || profile.freeMiB * 1048576 < spec.bytes) throw Error('Missing space or model');
        phase('download', { total: spec.bytes });
        const response = await fetch(settings.model, { cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer' });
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
        await cache.write(key, counted, { originalSize: spec.bytes, originalURL: settings.model, etag: '' });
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

async function start() {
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
    const w = new Wllama({default: url('wllama.wasm')}, {
        logger: { debug:logger, log:logger, warn:logger, error:logger },
    });
    w.setCompat({wasm:url('compat.wasm')});
    phase('storage', { profile });
    const file = await verifiedFile(w.cacheManager);
    phase('load', {profile});
    const loading = performance.now();
    try {
        await w.loadModel([file], { n_ctx:512, n_threads:1, rpc_workers:0, n_gpu_layers:99, log_level:2, seed:1 });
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
    const key = await cache.getNameFromURL(settings.model);
    await cache.delete(key);
    if (await cache.open(key)) throw Error('File retained');
    localStorage.removeItem('verified:' + settings.file.sha256);
    const name = 'q8-' + settings.lock;
    await caches.delete(name);
    if (await caches.has(name) || !(await registration.unregister())) throw Error('Shell retained');
}

// The menu and tooltip are different documents on one dedicated test origin.
// Only the holder of this browser lock may own a model. No note leaves the origin.
const bus = settings.request && new BroadcastChannel('shop-' + settings.lock);
const modelLock = 'model-' + settings.lock;
let ownsModel = false, sequence = Promise.resolve(), idle;
function enqueue(work) {
    const next = sequence.then(work);
    sequence = next.catch(() => {});
    return next;
}
function elect() {
    if (ownsModel) return true;
    return new Promise((resolve, reject) => {
        navigator.locks.request(modelLock, {ifAvailable:true}, lock => {
            ownsModel = Boolean(lock);
            resolve(ownsModel);
            if (lock) return new Promise(() => {}); // held for the lifetime of the menu
        }).catch(reject);
    });
}
async function release() {
    clearTimeout(idle);
    if (!setup) return;
    const engine = await setup;
    phase('releasing');
    const t = performance.now();
    await engine.close();
    setup = null;
    phase('released', {ms:Math.round(performance.now()-t)});
}
function prepare() {
    if (!setup) {
        modelBytes = 0;
        setup = start();
    }
    return setup;
}
function requestFor(text) {
    const request = structuredClone(settings.request);
    request.messages[0].content = text;
    const glossary = [];
    for (const {source,target} of settings.terms) {
        const phrase = new RegExp('(?<![\\p{L}\\p{N}_])' + source + '(?![\\p{L}\\p{N}_])', 'iu');
        const match = phrase.exec(text);
        if (match) glossary.push({source:match[0],target});
    }
    if (glossary.length) request.chat_template_kwargs.glossary = glossary;
    return request;
}
async function runLocal(id, text, route) {
    clearTimeout(idle);
    try {
        const {w,snapshot} = await prepare();
        phase('inference', {profile});
        const before = await snapshot();
        const t = performance.now();
        const answer = await w.createChatCompletion(requestFor(text));
        const ms = Math.round(performance.now()-t);
        const after = await snapshot();
        const choice = answer.choices[0];
        if (!choice?.message?.content?.trim() || choice.finish_reason !== 'stop') throw Error('Incomplete');
        const result = {id,stage:'complete',text:choice.message.content,ms,route,
            profile:{...profile}, downloaded:modelBytes,
            dispatch: before && after ? after.dispatch-before.dispatch : null,
            submit: before && after ? after.submit-before.submit : null};
        modelBytes = 0;
        return result;
    } catch (error) {
        return {id,stage,profile,text:null,error:error.name,downloaded:modelBytes};
    } finally {
        // A repeatable surrogate for unloading at match entry, without joining a match.
        idle = setTimeout(() => enqueue(release), settings.idleMs);
    }
}
if (bus) bus.onmessage = ({data}) => {
    if (!ownsModel || data.type !== 'translate' || !/^\d+-\d+$/.test(data.id)) return;
    enqueue(async () => {
        const answer = await runLocal(data.id,data.text,'menu');
        bus.postMessage({type:'answer',token:data.token,answer});
        phase('served',{ms:answer.ms});
    });
};
async function translateFromTooltip(id,text) {
    if (await elect()) return enqueue(() => runLocal(id,text,'tooltip'));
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
        bus.postMessage({type:'translate',id,token,text});
    });
}

async function receive() {
    const hash = location.hash.slice(1);
    if (bus && hash === 'prepare-' + settings.lock) {
        try {
            if (!(await elect())) return phase('other-owner');
            await prepare();
            phase('prepared', {profile,downloaded:modelBytes});
            modelBytes = 0;
        } catch (error) {
            report({id:'status',stage,profile,downloaded:modelBytes,error:error.name});
        }
        return;
    }
    if (bus && ownsModel && hash === 'release-' + settings.lock) {
        await enqueue(release);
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
        const text = decodeURIComponent(request[2]);
        if (!text.trim() || text.length > 1200 || /<\|/.test(text)) throw Error('Input');
        if (bus) {
            const answer = await translateFromTooltip(id,text);
            if (id === current) report(answer);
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
window.addEventListener('hashchange', receive);
receive();
