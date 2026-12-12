// SPDX-License-Identifier: MPL-2.0
// One-shot Hideout experiment. All source and result data stay in this panel.
import { settings } from './settings.js';

const prefix = 'build-translator:v1:';
const wasControlled = Boolean(navigator.serviceWorker?.controller);
const base = new URL('./', location.href);
let current, setup, stage = 'boot', seq = 0, modelBytes = 0;
const profile = { controlled: wasControlled };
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
    phase('preflight');
    const result = await checkWorker();
    Object.assign(profile, result.info);
    if (result.stage !== 'ok') {
        stage = result.stage;
        throw Error('Worker capability');
    }
    profile.engine = profile.jspi && profile.relaxed ? 'jspi' : 'compat';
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
        if (memory) profile.bufferMiB = Number(memory[1]);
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
    try {
        await w.loadModel([file], { n_ctx:512, n_threads:1, rpc_workers:0, n_gpu_layers:99, log_level:2, seed:1 });
    } catch (error) {
        // Keep only a known failing API or error category. Never forward
        // arbitrary exception messages, URLs or the input to the game log.
        const cause = String(error.message).match(/subgroupMinSize|fillAdapterInfoStruct|requestAdapter|requestDevice|GPUAdapter|GPUDevice|GPUBuffer|GPUShaderModule|WGSL|createComputePipeline|bufferSize|WebAssembly\.\w+|out of bounds|unreachable|out of memory|shader|validation|not a function|CompileError|LinkError|aborted|TypeError|ReferenceError/i);
        if (cause) profile.error = cause[0].replaceAll(' ', '-');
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
    return { w, snapshot };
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

async function receive() {
    const hash = location.hash.slice(1);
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
    modelBytes = 0;
    try {
        const text = decodeURIComponent(request[2]);
        if (!text.trim() || text.length > 1200 || /<\|/.test(text)) throw Error('Input');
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
