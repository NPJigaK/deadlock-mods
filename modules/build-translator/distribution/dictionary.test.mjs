// SPDX-License-Identifier: MPL-2.0
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateDictionary} from './runtime/dictionary-data.mjs';
import {supports} from './runtime/targets.mjs';

test('the checked-in snapshot fits the updater and every entry can reach a supported target',()=>{
    const bytes=readFileSync(new URL('./dictionary-v1.json',import.meta.url));
    assert.ok(bytes.length<=32768);
    const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    const pack=validateDictionary(data,supports);
    assert.equal(Object.keys(pack.aliases).length,data.aliases.length);
    assert.equal(pack.rows.length,data.slang.length+data.terms.length);
});
test('reject non-data fields, conflicting identities and context-free or unsafe prose rules',()=>{
    const slang={source:'fun pick',target:'ja',translation:'楽しさ重視の候補',example:'A fun pick.'};
    const alias={kind:'hero',alias:'V Parcel',official:'Velvet Parcel'};
    const data={schema:1,revision:2,aliases:[alias],terms:[],slang:[slang]};
    for(const bad of [
        {revision:0},{revision:3.14},{schema:2},{exec:'code'},{sourceURL:'file'},
        {aliases:[alias,{...alias,alias:'VParcel'}]},
        {aliases:[alias,{...alias,official:'V Parcel',alias:'Ve Parcel'}]},
        {aliases:[{...alias,alias:'Never buy'}]},{aliases:[{...alias,alias:'VP'}]},
        {terms:[slang]},{terms:[{...slang,source:'v parcel',example:'A V Parcel.'}]},
        {slang:new Array(193).fill(slang)}
    ])assert.throws(()=>validateDictionary({...data,...bad},supports));
    for(const entry of [
        {target:'xx'}, {target:'en'}, {source:'fun'}, {source:'(fun)+'}, {pattern:'fun'},
        {source:'never buy',example:'Never buy this.'}, {translation:'<a href>'},
        {translation:'BTI2'}, {translation:'a\nb'}, {translation:'ab\u202e'},
        {translation:'https://example.invalid'}, {example:'Other advice.'}
    ])assert.throws(()=>validateDictionary({...data,slang:[{...slang,...entry}]},supports));
});
