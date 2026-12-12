// SPDX-License-Identifier: MPL-2.0
// Runs in the restarted Chrome profile. Both engines use the installed assets.
const plain = note =>
    'Translate the following text into Japanese. Note that you should only output the translated result without any additional explanation:\n\n' + note;
const situation = 'These are item purchase tips in a competitive team video game.';
const advice = 'These are player-written item purchase tips for a multiplayer game. ' +
    'The author discusses lane advantage, opposing heroes, abilities and item order. ' +
    'Preserve every name, number, condition, exception and negation. ' +
    'Leave ambiguous shorthand unresolved. Add no advice.';
export const guidance = mode => mode === 'advice' ? advice : mode === 'context' ? situation : '';
const contextual = (note, background) =>
    '[Background Information]\n' + background +
    '\n\nPlease translate the following text into Japanese, taking the provided background information into consideration.\n\n[Source Text]\n' + note;

function formatNote(prompt, background, note) {
    if (prompt === 'plamo') return note;
    if (prompt === 'index') {
        if (!background) return '请将以下文本翻译为日语，直接输出翻译结果，不要进行任何解释。\n\n' + note;
        return '请将以下文本翻译成日语，并且严格遵循所有约束要求。\n\n【源文】\n' + note +
            '\n\n【约束要求】\n1. 【注意】' + background + '\n\n只输出译文，不要有任何额外说明。';
    }
    if (background === advice && prompt !== 'hy') {
        return advice + '\nTranslate the following note into natural Japanese. ' +
            'Return only the translation without explanation.\n\n' + note;
    }
    return background ? contextual(note, background) : plain(note);
}

export function ggufRequest(prompt, note, background = advice, terms = []) {
    const plamo = prompt === 'plamo';
    if (terms.length && !plamo) {
        background += '\nReference the following translations:\n' +
            terms.map(t => t.source + ' translates to ' + t.target).join('\n');
    }
    const extra = plamo ? {
        chat_template_kwargs: { target_lang: 'ja', ...(background && { context: background }),
            ...(terms.length && { glossary: terms }) },
        stop: ['<|plamo:tag|>', '<|plamo:bos|>'],
    } : ['qwen', 'index', 'gemma'].includes(prompt) ? { chat_template_kwargs: { enable_thinking: false } } : {};
    // The default Ministral assistant preamble alone uses most of this context.
    const messages = prompt === 'mistral' ? [{ role: 'system', content: 'You are a translator.' }] : [];
    messages.push({ role: 'user', content: formatNote(prompt, background, note) });
    return { messages, temperature: 0, max_tokens: 96, ...extra };
}

export function shopRequest(prompt, { text, item, category }, terms = []) {
    if (!item) return ggufRequest(prompt, text);
    const context = { item, ...(category && { category }) };
    const background = advice + '\nShop labels (context only, do not translate these labels): ' +
        JSON.stringify(context);
    return ggufRequest(prompt, text, background, terms);
}

async function gguf(prompt, background, mode) {
    const { Wllama } = await import('/wllama.js');
    const w = new Wllama({ default: location.origin + '/wllama.wasm' });
    const models = await w.modelManager.getModels();
    if (models.length !== 1) throw Error('Missing or ambiguous GGUF cache');
    await w.loadModel(models[0], {
        n_ctx: 512, n_gpu_layers: 99, n_threads: 1, log_level: 2, seed: 1,
        ...(['meaning','roles','trade','trade-bounds','names','clauses'].includes(mode) && {rpc_workers:0}),
        ...(prompt === 'gemma' && { reasoning: false }),
    });
    return async note => {
        const request = typeof note === 'string' ? ggufRequest(prompt, note, background) : note;
        const out = await w.createChatCompletion(request);
        return {
            result: out.choices[0].message.content,
            finish: out.choices[0].finish_reason,
            tokens: out.usage?.completion_tokens,
        };
    };
}

async function onnx(background) {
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
    return async note => {
        const [out] = await pipe([{ role: 'user', content: formatNote('hy', background, note) }], {
            max_new_tokens: 96, do_sample: false,
        });
        return { result: out.generated_text.at(-1).content };
    };
}

export async function measure({ format, prompt, notes, mode }) {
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
    const background = guidance(mode);
    const run = format === 'onnx' ? await onnx(background) : await gguf(prompt, background, mode);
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
