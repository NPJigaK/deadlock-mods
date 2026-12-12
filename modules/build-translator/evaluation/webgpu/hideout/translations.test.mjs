// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {noteKey,requestFor} from './translations.js';
import {ggufRequest,guidance} from '../translate.js';

const settings = {
    edition:'download', file:{sha256:'a'.repeat(64)}, inference:{seed:1},
    request:ggufRequest('plamo','',guidance('context')),
    terms:[{source:'fire rate',target:'発射速度'}],
};
const text='Only buy this for fire rate.';
const key=(s,input=text)=>noteKey(s,requestFor(s,input));

test('copies, changed order, page update and unrelated terms preserve the same request',async()=>{
    const before=await key(settings);
    const changed={...settings,lock:'new page',build:32,version:2,author:'other',
        terms:[...settings.terms,{source:'range',target:'射程'}]};
    assert.equal(await key(changed),before);
    const after=structuredClone(settings);
    after.terms[0].target='射撃速度';
    assert.notEqual(await key(after),before);
    assert.equal(await key(after,'Wait.'),await key(settings,'Wait.'));
    assert.equal(requestFor(settings,'bonfire rate').chat_template_kwargs.glossary,undefined);
});

test('exact input, edition, weights, generation options, context and language affect reuse',async()=>{
    const before=await key(settings);
    for (const altered of [text+' ',text.toUpperCase(),'Do not '+text])
        assert.notEqual(await key(settings,altered),before);
    for (const patch of [{edition:'lite'},{file:{sha256:'b'.repeat(64)}},{inference:{seed:2}}])
        assert.notEqual(await key({...settings,...patch}),before);
    for (const patch of [{target_lang:'ko'},{context:'An updated heading'}]) {
        const changed=structuredClone(settings);
        Object.assign(changed.request.chat_template_kwargs,patch);
        assert.notEqual(await key(changed),before);
    }
});

test('one edit misses one entry across a reordered build',async()=>{
    const input=['Keep 700 souls.',text,'Always keep this.'];
    const cache=new Set(await Promise.all(input.map(t=>key(settings,t))));
    const revision=[input[2],'Keep 800 souls.',input[1]];
    const reuse=await Promise.all(revision.map(async t=>cache.has(await key(settings,t))));
    assert.deepEqual(reuse,[true,false,true]);
});
