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
        messages: [{role:'user', content}], temperature:0, max_tokens:source.length > 320 ? 512 : 256, cache_prompt:false,
        stream:true, timings_per_token:true, return_progress:true,
    };
}

export async function generate(w, input, signal) {
    signal?.throwIfAborted();
    // The pinned chat model adds a short wrapper to the single user message.
    // Reserve space for it and derive the effective limit from the exact input
    // and pinned tokenizer. Never depend on rolling the context during output.
    const tokens = await w.tokenize(input.messages[0].content, {addSpecial:true});
    signal?.throwIfAborted();
    const maxTokens = Math.min(input.max_tokens, settings.n_ctx - tokens.length - 32);
    if (maxTokens < 1) throw Error('Translation exceeds context');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    let result = '', finish = null, beyondContext = false;
    signal?.addEventListener('abort',cancel,{once:true});
    try {
        await w.createChatCompletion({
            ...input, max_tokens:maxTokens, abortSignal:controller.signal,
            onData(chunk) {
                if (controller.signal.aborted) return;
                const timing = chunk.timings;
                if (chunk.prompt_progress?.total >= settings.n_ctx ||
                    chunk.usage?.total_tokens >= settings.n_ctx ||
                    timing && timing.cache_n + timing.prompt_n + timing.predicted_n >= settings.n_ctx) {
                    beyondContext = true;
                    controller.abort();
                    return;
                }
                const choice = chunk.choices?.[0];
                finish = choice?.finish_reason ?? finish;
                result += choice?.delta?.content ?? '';
            },
        });
    } finally { signal?.removeEventListener('abort',cancel); }
    signal?.throwIfAborted();
    if (beyondContext || finish !== 'stop' || !result.trim()) throw Error('Incomplete translation');
    return {text:result, finish};
}
