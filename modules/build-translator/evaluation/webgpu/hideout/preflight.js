// SPDX-License-Identifier: MPL-2.0
// Run inside a module worker before fetching the model.
self.onmessage = async () => {
    const info = {
        chrome: Number((navigator.userAgent.match(/Chrome\/(\d+)/) || [])[1] || 0),
        jspi: Boolean(WebAssembly.Suspending && WebAssembly.promising),
        relaxed: WebAssembly.validate(new Uint8Array([
            0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,
            10,15,1,13,0,65,0,253,15,65,0,253,15,253,128,2,11
        ])),
        isolated: self.crossOriginIsolated,
    };
    let stage = 'storage', device;
    try {
        const storage = navigator.storage;
        const { quota, usage } = await storage.estimate();
        info.freeMiB = Math.floor((quota - usage) / 1048576);
        info.persisted = await storage.persisted();
        const root = await storage.getDirectory();
        const key = 'check-' + crypto.randomUUID();
        const entry = await root.getFileHandle(key, { create: true });
        const handle = await entry.createSyncAccessHandle();
        try {
            const value = new Uint8Array(1);
            handle.write(new Uint8Array([42]), { at: 0 });
            handle.flush();
            handle.read(value, { at: 0 });
            if (value[0] !== 42) throw Error('OPFS');
        } finally {
            handle.close();
            await root.removeEntry(key);
        }
        info.opfs = true;
        stage = 'adapter';
        const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
        if (!adapter) throw Error('No adapter');
        info.adapterAPI = adapter.info ? 'info' : 'requestAdapterInfo';
        const desc = adapter.info || await adapter.requestAdapterInfo?.() || {};
        info.vendor = desc.vendor;
        info.arch = desc.architecture;
        info.fallback = desc.isFallbackAdapter ?? adapter.isFallbackAdapter ?? null;
        info.fp16 = adapter.features.has('shader-f16');
        info.maxBufferMiB = Math.floor(adapter.limits.maxBufferSize / 1048576);
        if (info.fallback || /swiftshader|llvmpipe/i.test(JSON.stringify(info))) throw Error('Software adapter');
        stage = 'device';
        device = await adapter.requestDevice();
        stage = 'shader';
        const buffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        const read = device.createBuffer({ size: 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        const module = device.createShaderModule({ code:
            '@group(0) @binding(0) var<storage, read_write> n: u32; @compute @workgroup_size(1) fn main(){ n = 6u*7u; }' });
        const pipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } });
        const bind = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: {buffer} }] });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipe);
        pass.setBindGroup(0, bind);
        pass.dispatchWorkgroups(1);
        pass.end();
        encoder.copyBufferToBuffer(buffer, 0, read, 0, 4);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        info.check = new Uint32Array(read.getMappedRange())[0];
        read.unmap();
        if (info.check !== 42) throw Error('Readback');
        stage = 'ok';
    } catch (error) {
        info.error = error.name;
    } finally {
        device?.destroy();
        postMessage({ stage, info });
    }
};
