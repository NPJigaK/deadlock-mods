// SPDX-License-Identifier: MPL-2.0
// A guarded owner page supervises a disposable model frame. No work can
// begin before a fresh dashboard observation and native resume grant.
import { settings } from './settings.js';
import { createUiOwner, createUiInference } from './ui-engine.js';
import { openModelStorage, verifiedModel } from './model-storage.js';
import { createResultService } from './result-service.mjs';
import { createDemandSession, startDashboardPage } from './demand-session.js';
import { startDemandPage } from './demand-page.js';

const base = new URL('./',location.href);
const prefix = 'build-translator:v1:';
const modelLock = prefix + 'model';
const stopKey = prefix + 'stop';
const resumeKey = prefix + 'resume';
const manualKey = prefix + 'manual';
const dashboardKey = prefix + 'dashboard';
const inEngine = window.parent !== window && location.hash === '#engine';
const bus = !inEngine && new BroadcastChannel(prefix + 'owner');
let owner, ownsModel = false, election, session, storageFault = false, observedStop, confirmation;

function permission() {
    try {
        const epoch = localStorage.getItem(stopKey) ?? '';
        if (!epoch && observedStop) storageFault = true;
        observedStop = epoch;
        return {epoch,allowed:!storageFault && (!epoch || localStorage.getItem(resumeKey) === epoch)};
    } catch {
        storageFault = true;
        return {epoch:null,allowed:false};
    }
}

function elect() {
    if (ownsModel) return true;
    election ??= new Promise((resolve,reject) => {
        navigator.locks.request(modelLock,{ifAvailable:true},lock => {
            ownsModel = Boolean(lock);
            resolve(ownsModel);
            if (lock) return new Promise(() => {});
        }).catch(reject);
    }).finally(() => { election = undefined; });
    return election;
}

function stop(reason = 'paused', fault = false) {
    const run = session;
    session = null;
    if (!run) return false;
    let terminated = false;
    try { terminated = run.frame.contentWindow?.engine?.cancel(fault) === true; }
    catch { /* Even an unresponsive engine loses its parent frame. */ }
    run.frame.remove();
    for (const reply of run.pending) reply({stage:reason});
    return terminated && !run.frame.isConnected;
}

function reconcile() {
    const state = permission();
    if (!ownsModel || (state.allowed && (!session || session.epoch === state.epoch))) return state;
    stop();
    if (state.epoch && !storageFault && !state.allowed && confirmation !== state.epoch) {
        // Removal of the frame is confirmed here. The worker fence governs
        // reuse during generation, and a new grant is needed after release.
        confirmation = state.epoch;
        owner?.phase('released');
    } else if (storageFault) owner?.phase('stop-unconfirmed');
    return state;
}

function live(run) {
    if (run !== session || !owner?.api.safety.usable()) return false;
    reconcile();
    return run === session;
}

function revoke(reason) {
    localStorage.setItem(stopKey,reason + '.' + crypto.randomUUID());
    bus.postMessage({type:'stop'});
    reconcile();
}

function prepare(epoch,retainedOnly) {
    if (session) return;
    const frame = document.createElement('iframe');
    frame.hidden = true;
    const run = session = {frame,epoch,pending:new Set(),queue:Promise.resolve()};
    run.ready = new Promise((resolve,reject) => {
        frame.onload = () => {
            if (!live(run)) return;
            try {
                resolve(frame.contentWindow.engine.start((name,detail) => {
                    if (live(run)) owner.phase(name,detail);
                },epoch,owner.api.safety.usable,retainedOnly));
            } catch (error) { reject(error); }
        };
        frame.onerror = () => reject(Error('Engine frame'));
        frame.src = new URL('./#engine',base).href;
        document.body.append(frame);
    });
    run.ready.then(() => {
        if (live(run)) owner.phase('prepared');
    },() => {
        if (!live(run)) return;
        stop('unavailable');
        owner.phase('setup-failed');
    });
    owner.phase('preparing');
}

function demandSafety() {
    return createDemandSession({
        guarded:true,bus,dashboardKey,manualKey,electOwner:elect,revoke,
        snapshot() { return {...reconcile(),fault:storageFault}; },
        begin(epoch,retainedOnly) {
            const state = reconcile();
            if (!ownsModel || session || state.epoch !== epoch || confirmation !== epoch ||
                storageFault || localStorage.getItem(manualKey) !== null) return false;
            localStorage.setItem(resumeKey,epoch);
            const grant = permission();
            if (!grant.allowed || grant.epoch !== epoch) return false;
            prepare(epoch,retainedOnly);
            return true;
        },
        fail() { stop(); owner.phase('stop-unconfirmed'); },
    });
}

async function runUi(source,signal,onStart,target) {
    const run = session;
    const aborted = () => new DOMException('Model work paused','AbortError');
    if (!run || !live(run) || signal?.aborted) throw aborted();
    return new Promise((resolve,reject) => {
        const finish = (deliver,value) => {
            if (!run.pending.delete(detached)) return;
            signal?.removeEventListener('abort',interrupted);
            deliver(value);
        };
        const interrupted = () => finish(reject,aborted());
        const detached = ({stage}) => {
            if (stage === 'paused') interrupted();
            else finish(reject,Error('Translation unavailable'));
        };
        const check = () => { if (!live(run) || signal?.aborted) throw aborted(); };
        run.pending.add(detached);
        signal?.addEventListener('abort',interrupted,{once:true});
        let first = false;
        run.queue = run.queue.then(async () => {
            check();
            await run.ready;
            check();
            first = !run.started;
            run.started = true;
            onStart?.();
            const result = await run.frame.contentWindow.engine.generate(source,signal,target);
            check();
            finish(resolve,result);
        }).catch(error => {
            if (error?.name === 'FenceError' && live(run)) {
                const terminated = stop('unavailable',true);
                const reason = ['worker-lost','drain-timeout','drain-rejected','invalid-proof','counter-moved',
                    'counter-reset','cancel-failed','no-submit'].includes(error.code) ? error.code : 'unknown';
                if (!owner.api.safety.engineFault({reason,first,terminated,cancelled:!!signal?.aborted,
                        complete:error.complete === true})) owner.phase('setup-failed');
            }
            if (error?.name === 'AbortError') interrupted();
            else finish(reject,Error('Translation unavailable'));
        });
    });
}

// An interrupted caller returns before the worker drains. Wait for the
// actual queue, including its GPU fence, without delaying the next job.
async function whenDrained() {
    const run = session;
    if (!run) return false;
    const queue = run.queue;
    await queue;
    return run === session && queue === run.queue && !run.pending.size && live(run);
}

async function control() {
    const sw = navigator.serviceWorker;
    if (!sw) throw Error('No local runtime cache');
    const workerURL = new URL('sw.js',base).href;
    if (sw.controller?.scriptURL === workerURL) return;
    const guard = new AbortController();
    let timeout;
    try {
        const controlled = new Promise(resolve => {
            sw.addEventListener('controllerchange',() => {
                if (sw.controller?.scriptURL === workerURL) resolve();
            },{signal:guard.signal});
        });
        const install = async () => {
            await sw.register('./sw.js',{scope:'./',updateViaCache:'none'});
            await sw.ready;
            if (sw.controller?.scriptURL !== workerURL) await controlled;
        };
        await Promise.race([install(),new Promise((resolve,reject) => {
            timeout = setTimeout(() => reject(Error('Runtime cache timeout')),120000);
        })]);
    } finally { clearTimeout(timeout); guard.abort(); }
}

function checkWorker() {
    return new Promise((resolve,reject) => {
        const worker = new Worker(new URL('preflight.js',base),{type:'module'});
        const finish = ready => {
            clearTimeout(deadline);
            worker.terminate();
            if (ready) resolve();
            else reject(Error('Hardware WebGPU unavailable'));
        };
        const deadline = setTimeout(() => finish(false),15000);
        worker.onmessage = event => finish(event.data === true);
        worker.onerror = () => finish(false);
        worker.postMessage(1);
    });
}

function installEngine() {
    const cancel = new AbortController();
    let epoch, ownerPermission, runtime, inference;
    function checkWork() {
        cancel.signal.throwIfAborted();
        const state = permission();
        if (!ownerPermission?.() || !state.allowed || state.epoch !== epoch)
            throw new DOMException('Model work paused','AbortError');
    }
    window.engine = {
        async start(phase,grant,canWork,retainedOnly) {
            epoch = grant;
            ownerPermission = canWork;
            checkWork();
            phase('preflight');
            await checkWorker();
            checkWork();
            phase('shell');
            await control();
            checkWork();
            phase('runtime');
            const {Wllama} = await import('./wllama.js');
            checkWork();
            let gpu = false, layers = 0, cancelFailed = false;
            const logger = (...args) => {
                if (args[0] === 'Failed to cancel request') cancelFailed = true;
                const line = args.join(' ');
                if (/using device WebGPU/.test(line)) gpu = true;
                const match = line.match(/offloaded (\d+)\/(\d+) layers to GPU/);
                if (match) layers = Number(match[1]);
            };
            const url = file => new URL(file,base).href;
            runtime = new Wllama({default:url('wllama.wasm')},{
                logger:{debug:logger,log:logger,warn:logger,error:logger},
            });
            runtime.setCompat({wasm:url('compat.wasm')});
            phase('storage');
            const storage = await openModelStorage();
            checkWork();
            const file = await verifiedModel(storage,settings.file,settings.model,{
                signal:cancel.signal,permitted:checkWork,phase,retainedOnly,
            });
            checkWork();
            phase('load');
            try {
                await runtime.loadModel([file],settings.inference);
                checkWork();
                if (!gpu || layers < 1) throw Error('No GPU layers');
                inference = await createUiInference(runtime,checkWork,() => cancelFailed);
                // A live session that stays open for days can renew its model
                // without reading or copying the weights again.
                let renewed = Date.now();
                const translate = inference;
                inference = async (...args) => {
                    if (Date.now() - renewed >= 86400000) {
                        checkWork();
                        await storage.renew();
                        renewed = Date.now();
                    }
                    return translate(...args);
                };
            } catch (error) {
                await runtime.exit().catch(() => {});
                throw error;
            }
        },
        generate(source,signal,target) { return inference(source,signal,target); },
        cancel(fault = false) {
            cancel.abort();
            const worker = fault && runtime?.proxy?.worker;
            if (worker) worker.terminate();
            runtime?.exit().catch(() => {});
            return !!worker;
        },
    };
}

if (inEngine) installEngine();
else if (window.parent === window) {
    const role = /^#dq-(\d{1,24})-0-(dashboard|cached~[a-z]{2,3}(?:-[A-Za-z]{2,4})?)$/.exec(location.hash);
    if (role?.[2] === 'dashboard') startDashboardPage(role[1],{bus,dashboardKey,revoke});
    else if (role) {
        window.addEventListener('storage',({key}) => {
            if (key === stopKey || key === resumeKey || key === null) reconcile();
        });
        bus.addEventListener('message',({data}) => {
            if (data?.type !== 'stop') return;
            if (data.storageFault) storageFault = true;
            reconcile();
        });
        owner = createUiOwner({safety:demandSafety(),run:runUi,whenDrained});
        startDemandPage(owner.api,reset => createResultService(settings,reset));
    }
}
