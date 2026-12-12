// SPDX-License-Identifier: MPL-2.0
// Runs in the restarted Chrome profile. Both engines use the installed assets.
const plain = note =>
    'Translate the following text into Japanese. Note that you should only output the translated result without any additional explanation:\n\n' + note;
const situation = 'These are item purchase tips in a competitive team video game.';
const contextual = note =>
    '[Background Information]\n' + situation +
    '\n\nPlease translate the following text into Japanese, taking the provided background information into consideration.\n\n[Source Text]\n' + note;

async function gguf(prompt, context) {
    const { Wllama } = await import('/wllama.js');
    const w = new Wllama({ default: location.origin + '/wllama.wasm' });
    const models = await w.modelManager.getModels();
    if (models.length !== 1) throw Error('Missing or ambiguous GGUF cache');
    await w.loadModel(models[0], {
        n_ctx: 512, n_gpu_layers: 99, n_threads: 1, log_level: 2, seed: 1,
    });
    const plamo = prompt === 'plamo';
    const extra = plamo ? {
        chat_template_kwargs: { target_lang: 'ja', ...(context && { context: situation }) },
        stop: ['<|plamo:tag|>', '<|plamo:bos|>'],
    } : prompt === 'qwen' ? { chat_template_kwargs: { enable_thinking: false } } : {};
    const format = plamo ? note => note : context ? contextual : plain;
    return async note => {
        const out = await w.createChatCompletion({
            messages: [{ role: 'user', content: format(note) }],
            temperature: 0, max_tokens: 96, ...extra,
        });
        return {
            result: out.choices[0].message.content,
            finish: out.choices[0].finish_reason,
            tokens: out.usage?.completion_tokens,
        };
    };
}

async function onnx(context) {
    const { pipeline, env } = await import('/tf.js');
    env.allowLocalModels = true;
    env.allowRemoteModels = false;
    env.useBrowserCache = false;
    env.localModelPath = '/models/';
    env.backends.onnx.wasm.wasmPaths = location.origin + '/ort/';
    env.backends.onnx.wasm.numThreads = 1;
    const pipe = await pipeline('text-generation', 'hy-onnx', {
        device: 'webgpu', dtype: 'q4f16',
    });
    const format = context ? contextual : plain;
    return async note => {
        const [out] = await pipe([{ role: 'user', content: format(note) }], {
            max_new_tokens: 96, do_sample: false,
        });
        return { result: out.generated_text.at(-1).content };
    };
}

export async function measure({ format, prompt, notes, context }) {
    if (!navigator.serviceWorker.controller) throw Error('No offline controller');
    const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!a || a.info.isFallbackAdapter) throw Error('No hardware WebGPU adapter');
    const { vendor, architecture, isFallbackAdapter } = a.info;
    const adapter = {
        vendor, architecture, isFallbackAdapter, fp16: a.features.has('shader-f16'),
        maxBuffer: a.limits.maxBufferSize, isolated: crossOriginIsolated,
    };
    // The counter only covers page-side ONNX kernels. wllama runs in a worker.
    let dispatches = 0;
    if (format === 'onnx') {
        const proto = GPUComputePassEncoder.prototype;
        const dispatch = proto.dispatchWorkgroups;
        proto.dispatchWorkgroups = function (...args) {
            dispatches++;
            return dispatch.apply(this, args);
        };
    }
    const run = format === 'onnx' ? await onnx(context) : await gguf(prompt, context);
    const setupMs = Math.round(performance.now());
    const rows = [];
    for (const [i, note] of notes.entries()) {
        const before = dispatches;
        const start = performance.now();
        const output = await run(note);
        const end = performance.now();
        rows.push({
            id: i + 1, ms: Math.round(end - start), elapsedMs: Math.round(end),
            pageDispatches: format === 'onnx' ? dispatches - before : null, ...output,
        });
    }
    return { adapter, setupMs, rows };
}
