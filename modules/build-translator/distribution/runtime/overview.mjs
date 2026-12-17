// SPDX-License-Identifier: MPL-2.0
// Whole-field translation prompt and streaming completion for the pinned model.
export const settings = Object.freeze({
    n_ctx: 1024, n_gpu_layers: 99, n_threads: 1, log_level: 2, seed: 1, rpc_workers: 0, n_parallel: 1,
});

const background = 'These are player-written item purchase tips for a multiplayer game. ' +
    'The author discusses lane advantage, opposing heroes, abilities and item order. ' +
    'Preserve every name, number, condition, exception and negation. ' +
    'Leave ambiguous shorthand unresolved. Add no advice.';

export function request(source, target) {
    if (typeof source !== 'string' || !source.trim() || source.length > 1200 || source.includes('<|'))
        throw Error('Invalid translation source');
    if (typeof target !== 'string' || !/^[A-Za-z][A-Za-z ()-]{0,80}$/.test(target))
        throw Error('Invalid target language');
    const content = '[Background Information]\n' + background +
        '\n\nPlease translate the following text into ' + target +
        ', taking the provided background information into consideration.\n\n[Source Text]\n' + source;
    return {
        messages: [{role:'user', content}], temperature:0, max_tokens:256, cache_prompt:false,
        stream:true, timings_per_token:true, return_progress:true,
    };
}

export async function generate(w, input, signal) {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    let result = '', finish = null;
    signal?.addEventListener('abort',cancel,{once:true});
    try {
        await w.createChatCompletion({
            ...input, abortSignal:controller.signal,
            onData(chunk) {
                if (controller.signal.aborted) return;
                const choice = chunk.choices?.[0];
                finish = choice?.finish_reason ?? finish;
                result += choice?.delta?.content ?? '';
            },
        });
    } finally { signal?.removeEventListener('abort',cancel); }
    signal?.throwIfAborted();
    if (finish !== 'stop' || !result.trim()) throw Error('Incomplete translation');
    return {text:result, finish};
}
