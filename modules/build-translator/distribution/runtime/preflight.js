// SPDX-License-Identifier: MPL-2.0
// Prove the browser can execute a hardware compute shader before a model transfer.
self.onmessage = async () => {
    let device, ready = false;
    try {
        const adapter = await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
        if (!adapter) throw Error('No adapter');
        const info = adapter.info || await adapter.requestAdapterInfo?.() || {};
        if ((info.isFallbackAdapter ?? adapter.isFallbackAdapter) !== false ||
                /swiftshader|llvmpipe/i.test(JSON.stringify(info))) throw Error('Software adapter');
        device = await adapter.requestDevice();
        const buffer = device.createBuffer({size:4,usage:GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC});
        const read = device.createBuffer({size:4,usage:GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST});
        const module = device.createShaderModule({code:
            '@group(0) @binding(0) var<storage, read_write> n: u32; @compute @workgroup_size(1) fn main(){ n = 6u*7u; }'});
        const pipe = await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
        const bind = device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer}}]});
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipe);
        pass.setBindGroup(0,bind);
        pass.dispatchWorkgroups(1);
        pass.end();
        encoder.copyBufferToBuffer(buffer,0,read,0,4);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        ready = new Uint32Array(read.getMappedRange())[0] === 42;
        read.unmap();
    } catch { /* Send only a capability outcome. */ }
    finally { device?.destroy(); postMessage(ready); }
};
