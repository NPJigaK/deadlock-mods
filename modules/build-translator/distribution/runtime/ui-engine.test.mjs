// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createUiInference} from './ui-engine.js';
import {generate, request, settings} from './overview.mjs';
import {contradictoryAdvice} from './result-policy.mjs';
import {createResultService} from './result-service.mjs';
import {targets} from './targets.mjs';

function fakeWorker() {
    let submit = 0, requests = [], badFence = false;
    return {
        requests,
        async tokenize() { return Array(100).fill(0); },
        proxy:{worker:{postMessage(message,[port]) {
            assert.equal(message.verb,'bt.gpu.fence');
            port.postMessage({fallback:false,queues:1,before:submit,after:badFence ? submit+1 : submit});
            port.close();
        }}},
        async createChatCompletion(input) {
            requests.push(input);
            ++submit;
            input.onData({choices:[{delta:{content:'A translated sentence.'},finish_reason:'stop'}]});
        },
        breakFence() { badFence = true; },
    };
}

test('all supported targets map to the exact whole-field translation prompt', () => {
    for (const target of Object.values(targets)) {
        assert.match(request('Buy armor.',target).messages[0].content,/\[Source Text\]\nBuy armor\.$/);
        assert.ok(request('Buy armor.',target).messages[0].content.includes('into ' + target + ','));
    }
    assert.throws(() => request('','Japanese'));
    assert.throws(() => request('Buy armor.','Japanese\nmalformed'));
});

test('long fields can finish beyond 256 tokens within the same context', async () => {
    const worker = fakeWorker();
    const short = request('Buy armor.','Japanese');
    const long = request('Detailed purchase advice. '.repeat(18),'Japanese');
    assert.equal(short.max_tokens,256);
    assert.equal(long.max_tokens,512);
    await generate(worker, short);
    await generate(worker, long);
    assert.deepEqual(worker.requests.map(r=>r.max_tokens),[256,512]);
    worker.tokenize = async () => Array(700).fill(0);
    await generate(worker,long);
    assert.equal(worker.requests.at(-1).max_tokens,settings.n_ctx-700-32);
    worker.tokenize = async () => Array(settings.n_ctx).fill(0);
    await assert.rejects(generate(worker,long),/exceeds context/);
    assert.equal(worker.requests.length,3);
});

test('partial generations and context exhaustion never return text', async () => {
    const worker = fakeWorker();
    const input = request('Buy armor.','Japanese');
    for (const chunk of [
        {choices:[{delta:{content:'partial'},finish_reason:'length'}]},
        {choices:[{delta:{content:'partial'},finish_reason:'stop'}],usage:{total_tokens:settings.n_ctx}},
        {choices:[{delta:{content:'partial'},finish_reason:'stop'}],timings:{cache_n:400,prompt_n:300,predicted_n:324}},
        {prompt_progress:{total:settings.n_ctx},choices:[{delta:{content:'partial'},finish_reason:'stop'}]},
    ]) {
        worker.createChatCompletion = async options => options.onData(chunk);
        await assert.rejects(generate(worker,input),/Incomplete translation/);
    }
});

test('only clear Japanese trade contradictions reject the complete answer', () => {
    const examples = [
        ['Sell Quiet Bell.', '静かな鐘を買う。', true],
        ['Buy Quiet Bell.', '静かな鐘を売却。', true],
        ["Don't buy Quiet Bell.", '静かな鐘を購入する。', true],
        ['Never sell this.', 'これを売ろう。', true],
        ['Please dont buy オーブ.', 'オーブを購入する。', true],
        ['Please dont buy オーブ.', 'オーブを購入しないでください。', false],
        ['Buy Quiet Bell.', '静かな鐘を買わないでください。', true],
        ['Replace Quiet Bell with Amber Cord.', 'Amber CordをQuiet Bellに交換する。', true],
        ['Swap Quiet Bell for Amber Cord.', 'Amber CordからQuiet Bellに変更する。', true],
        ['Buy Quiet Bell.', '静かな鐘を入手する。', false],
        ['Sell Quiet Bell.', '静かな鐘を手放す。', false],
        ["Don't buy.", '購入は不要。', false],
        ['Buy Quiet Bell.', '静かな鐘に買い替える。', false],
        ['Sell for Amber Cord.', '琥珀の紐を買う。', false],
        ['Sell Quiet Bell and buy Amber Cord.', '静かな鐘を買う。', false],
        ['Do not sell unless marked.', '印が付いたら売る。', false],
        ['Replace Quiet Bell with Amber Cord.', 'Quiet BellをAmber Cordに交換する。', false],
        ['Swap Quiet Bell with Amber Cord.', 'Amber CordをQuiet Bellに交換する。', false],
        ['売ってください。', '静かな鐘を買う。', false],
    ];
    const results = createResultService({file:{sha256:'a'.repeat(64)},inference:settings},()=>{});
    results.select('ja');
    try {
        for (const [source,text,rejected] of examples) {
            assert.equal(contradictoryAdvice(source,'Japanese',text),rejected,source);
            assert.equal(contradictoryAdvice(source,'English',text),false,source);
            assert.equal(results.offer(1,source,{text,finish:'stop'}),rejected ? null : text,source);
        }
    } finally { results.close(); }
});

test('inference requires physical queue completion, even for complete text', async () => {
    const worker = fakeWorker();
    const run = await createUiInference(worker,() => {},() => false);
    assert.deepEqual(await run('Buy armor.',new AbortController().signal,'English'),{
        text:'A translated sentence.',finish:'stop',submit:1,
    });
    worker.breakFence();
    await assert.rejects(run('Buy armor.',new AbortController().signal,'Japanese'),{
        name:'FenceError',code:'counter-moved',complete:true,
    });
});

test('cancelled generation drains then recomputes the interrupted prompt', async () => {
    const worker = fakeWorker();
    const controller = new AbortController();
    const original = worker.createChatCompletion;
    worker.createChatCompletion = async input => { await original(input); controller.abort(); };
    const run = await createUiInference(worker,() => {},() => false);
    await assert.rejects(run('Buy armor.',controller.signal,'Japanese'),{name:'AbortError'});
    await run('Buy armor.',new AbortController().signal,'Japanese');
    assert.equal(worker.requests[0].cache_prompt,true);
    assert.equal(worker.requests[1].cache_prompt,false);
});
