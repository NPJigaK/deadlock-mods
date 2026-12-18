// SPDX-License-Identifier: MPL-2.0
// Included in the pinned wllama model worker, including its compatibility build.
{
    let fallback = null;
    if (navigator.gpu) {
        const gpu = Object.getPrototypeOf(navigator.gpu);
        const request = gpu.requestAdapter;
        gpu.requestAdapter = async function (...args) {
            const adapter = await request.apply(this,args);
            if (adapter && !adapter.info && typeof adapter.requestAdapterInfo === 'function')
                Object.defineProperty(adapter,'info',{value:await adapter.requestAdapterInfo()});
            if (adapter) fallback = adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter ?? null;
            return adapter;
        };
    }
    let submit = 0;
    const queues = new Set();
    if (typeof GPUQueue !== 'undefined') {
        const q = GPUQueue.prototype;
        const original = q.submit;
        q.submit = function (...args) {
            const result = original.apply(this,args);
            queues.add(this);
            ++submit;
            return result;
        };
    }
    self.addEventListener('message', async event => {
        const port = event.ports[0];
        if (event.data?.verb !== 'bt.gpu.fence' || !port) return;
        event.stopImmediatePropagation();
        const before = submit;
        try {
            await Promise.all(Array.from(queues, queue => queue.onSubmittedWorkDone()));
            port.postMessage({before,after:submit,queues:queues.size,fallback});
        } catch {
            port.postMessage(null);
        } finally {
            port.close();
        }
    });
}
