// SPDX-License-Identifier: MPL-2.0
// Included only in the evaluation build of wllama's own model worker.
{
    let dispatch = 0, submit = 0;
    if (typeof GPUComputePassEncoder !== 'undefined' && typeof GPUQueue !== 'undefined') {
        const p = GPUComputePassEncoder.prototype;
        const d = p.dispatchWorkgroups;
        p.dispatchWorkgroups = function (...args) {
            const result = d.apply(this, args);
            ++dispatch;
            return result;
        };
        const q = GPUQueue.prototype;
        const s = q.submit;
        q.submit = function (...args) {
            const result = s.apply(this, args);
            ++submit;
            return result;
        };
    }
    const counts = new BroadcastChannel('worker-counts');
    counts.onmessage = e => counts.postMessage({ id: e.data, dispatch, submit });
}
