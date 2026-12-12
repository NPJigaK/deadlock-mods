// SPDX-License-Identifier: MPL-2.0
// Included only in the evaluation build of wllama's own model worker.
{
    // The embedded Chromium can expose adapter details through the older
    // async method. The WebGPU bindings in wllama 4 read adapter.info.
    if (navigator.gpu) {
        const gpu = Object.getPrototypeOf(navigator.gpu);
        const request = gpu.requestAdapter;
        gpu.requestAdapter = async function (...args) {
            const adapter = await request.apply(this, args);
            if (adapter && !adapter.info && typeof adapter.requestAdapterInfo === 'function') {
                Object.defineProperty(adapter, 'info', { value: await adapter.requestAdapterInfo() });
            }
            return adapter;
        };
    }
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
