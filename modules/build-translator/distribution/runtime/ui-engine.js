// SPDX-License-Identifier: MPL-2.0
import { generate, request } from './overview.mjs';

const progressByStage = {
    preparing:0, preflight:0.05, shell:0.1, runtime:0.15, storage:0.2,
    download:0.25, verify:0.6, load:0.75,
};
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

export function createUiOwner(controls) {
    let observer, latest;
    function notify() {
        try { observer?.({...latest}); }
        catch { /* A disconnected observer cannot affect model permission. */ }
    }
    function phase(name, detail = {}) {
        let state;
        if (Object.hasOwn(progressByStage, name)) {
            const progress = name === 'download' && detail.total > 0 && count(detail.done) !== null ?
                0.25 + 0.3 * Math.min(1, detail.done / detail.total) : progressByStage[name];
            state = {phase:'loading', progress};
        } else if (name === 'prepared') {
            state = {phase:'ready', progress:1};
        } else if (name === 'released') {
            state = {phase:'released', progress:0};
        } else if (name === 'other-owner') {
            state = {phase:'duplicate', progress:0};
        } else if (name === 'setup-failed' || name === 'stop-unconfirmed') {
            state = {phase:'failed', progress:0, reason:name === 'stop-unconfirmed' ? 'permission' : 'setup'};
        }
        if (!state || JSON.stringify(state) === JSON.stringify(latest)) return;
        latest = state;
        notify();
    }
    return {phase, api:Object.freeze({
        connect(callback) { observer = callback; if (latest) notify(); },
        ...controls,
    })};
}

function fenceError(code) {
    const error = Error('Model worker could not confirm GPU completion');
    error.name = 'FenceError';
    error.code = code;
    return error;
}

function fence(worker) {
    return new Promise((resolve, reject) => {
        const {port1, port2} = new MessageChannel();
        const finish = (report, failure) => {
            clearTimeout(timer);
            port1.close();
            port2.close();
            if (failure) reject(fenceError(failure));
            else if (!report) reject(fenceError('drain-rejected'));
            else if (report.fallback !== false || count(report.queues) === null ||
                count(report.before) === null || count(report.after) === null) reject(fenceError('invalid-proof'));
            else if (report.before !== report.after) reject(fenceError('counter-moved'));
            else resolve(report);
        };
        const timer = setTimeout(() => finish(null, 'drain-timeout'), 5000);
        port1.onmessage = ({data}) => finish(data);
        try { worker.postMessage({verb:'bt.gpu.fence'}, [port2]); }
        catch { finish(null, 'worker-lost'); }
    });
}

export async function createUiInference(w, checkWork, cancellationFailed) {
    const worker = w.proxy?.worker;
    if (!worker) throw fenceError('worker-lost');
    let baseline = await fence(worker);
    const interrupted = new Set();
    checkWork();
    return async (source, signal, target) => {
        checkWork();
        signal?.throwIfAborted();
        const identity = JSON.stringify([target,source]);
        const input = {...request(source,target), cache_prompt:!interrupted.has(identity)};
        let answer, submit;
        try {
            answer = await generate(w,input,signal);
        } finally {
            // Keep the single slot until the physical queue confirms a drain,
            // including after cancellation and incomplete generations.
            checkWork();
            try {
                if (cancellationFailed()) throw fenceError('cancel-failed');
                const report = await fence(worker);
                checkWork();
                if (cancellationFailed()) throw fenceError('cancel-failed');
                if (report.after < baseline.after) throw fenceError('counter-reset');
                submit = report.after - baseline.after;
                baseline = report;
                if (!signal?.aborted && answer && (!report.queues || submit === 0)) throw fenceError('no-submit');
            } catch (error) {
                if (error?.name === 'FenceError') error.complete = !!answer;
                throw error;
            }
            if (!answer || signal?.aborted) {
                interrupted.add(identity);
                if (interrupted.size > 384) interrupted.delete(interrupted.values().next().value);
                signal?.throwIfAborted();
            }
        }
        interrupted.delete(identity);
        return {...answer,submit};
    };
}
