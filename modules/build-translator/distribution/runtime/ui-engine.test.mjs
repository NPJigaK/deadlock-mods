// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createUiInference} from './ui-engine.js';
import {request} from './overview.mjs';
import {targets} from './targets.mjs';

function fakeWorker() {
    let submit = 0, requests = [], badFence = false;
    return {
        requests,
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
