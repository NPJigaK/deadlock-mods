import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { digest, expandShopFragments, meaningHints, planMeaning, planPrompts, planStages, relevantTerms } from './stages.mjs';
import { ggufRequest, guidance } from './translate.js';
import { requestFor } from './hideout/translations.js';

const read = name => JSON.parse(readFileSync(join(import.meta.dirname, name), 'utf8'));
const terms = read('trial-terms.json');
const sides = read('trial-sides.json');
const models = read('models.json');
const first = {text:'Spend 200 Souls.', item:'指輪', category:'Start'};
const control = {text:'Don’t sell it.</script>$&', item:'帽子', category:'Never display this'};
const notes = [first, {...first}, {...first, item:'靴'}, {...first, category:'序盤'},
    {...first, text:first.text + ' '}, control];
assert.deepEqual(relevantTerms('Soulslike, lostsouls, CD, souls_2', terms), []);
assert.deepEqual(relevantTerms('20 Souls!', terms), [{source:'Souls', target:'ソウル'}]);
assert.deepEqual(relevantTerms('If their teammate owns it, check your team.', sides),
    [{source:'your team', target:'味方チーム'}]);
assert.deepEqual(relevantTerms('THEIR TEAM has 100 souls.', sides),
    [{source:'THEIR TEAM', target:'相手チーム'}]);
assert.deepEqual(relevantTerms('a.b / axb', [{source:'a.b',target:'test'}]), [{source:'a.b',target:'test'}]);
assert.throws(() => planStages([{...first, item:''}], models['hy-q8'], terms));
assert.throws(() => planStages(notes, models['hy-onnx'], terms));
assert.throws(() => planPrompts(notes, models['plamo-8'], terms));
assert.throws(() => planPrompts([' '], models['index-9'], terms));
assert.equal(guidance('plain'), '');
const names = [{source:'Quiet Bell',target:'静かな鐘'}];
const mixed = 'Vs. roots. Use Quiet Bell for 2.5s every 14 seconds. Save 20 souls.';
assert.deepEqual(meaningHints(mixed, names), [
    ...names,
    {source:'for 2.5s',target:'2.5秒間'}, {source:'every 14 seconds',target:'14秒ごとに'},
]);
assert.deepEqual(meaningHints('Compare A vs B, every 3 stacks, for 1 slot. Quiet Bells.', names), []);
assert.deepEqual(meaningHints('For 7s, then for 7s.', []), [
    {source:'For 7s',target:'7秒間'}, {source:'for 7s',target:'7秒間'},
]);
assert.throws(() => planMeaning([mixed], models['index-9'], terms));
assert.equal(expandShopFragments('Vs roots. Becomes Quiet Bell if needed.', names),
    'Against roots. Upgrades to Quiet Bell if needed.');
for (const unchanged of ['A vs B.', 'Vs shields unless ahead.', 'Becomes quiet.',
    'Becomes Quiet Bells.', 'Becomes Quiet Bell shaped.', 'Vs healers?', 'Vs. shields only.']) {
    assert.equal(expandShopFragments(unchanged, names), unchanged);
}
for (const model of [models['plamo-8'], models['hy-q8']]) {
    const {requests, study} = planMeaning([mixed,control.text,mixed],model,terms,names);
    const [hit,miss,copy] = study.cases;
    const [a,b,c,d,e] = hit.calls.map(id => requests[id-1]);
    const menu = {terms,prompt:model.prompt,request:ggufRequest(model.prompt,'',guidance('context'))};
    assert.deepEqual(a, requestFor(menu,mixed));
    assert.deepEqual(requests[miss.calls[0]-1], requestFor(menu,control.text));
    assert.deepEqual(hit, copy);
    assert.deepEqual(miss.calls.slice(0,2),miss.calls.slice(2,4).reverse());
    assert.equal(miss.calls[4],miss.calls[0]);
    assert.equal(requests.length, 8);
    assert.equal(new Set(hit.calls).size, 5);
    assert.ok(JSON.stringify(e).includes('Against roots.'));
    const bare = planMeaning(['Vs healing.'], model, terms);
    const [base,context,more,none,expanded] = bare.study.cases[0].calls;
    assert.equal(context,more);
    assert.equal(base,none);
    assert.notEqual(base,expanded);
    assert.deepEqual(requests.map(digest),study.requestSha256);
    for (const request of [a,b,c,d]) {
        const written = JSON.stringify(request);
        assert.ok(written.includes(mixed) && written.includes('ソウル'));
        assert.equal(written.includes('静かな鐘'),request === c || request === d);
        assert.equal(written.includes('14秒ごとに'),request === c || request === d);
    }
}
assert.ok(guidance('context').length > 0 && guidance('advice').length > guidance('context').length);
for (const model of [models['plamo-8'], models['index-9'], models['hy-q8']]) {
    const prompts = planPrompts([first.text, control.text, first.text], model, terms);
    const [matched, unmatched, repeated] = prompts.study.cases;
    assert.deepEqual(matched.matched, ['Souls']);
    assert.deepEqual(matched, repeated);
    assert.equal(new Set(matched.calls).size, 6);
    assert.deepEqual(unmatched.calls.slice(0,3), unmatched.calls.slice(3));
    assert.equal(prompts.requests.length, 1 + 6 + 3);
    assert.equal(new Set(prompts.study.requestSha256).size, prompts.requests.length);
    for (const [i, mode] of ['plain','context','advice'].entries()) {
        const source = prompts.requests[matched.calls[i]-1];
        const guided = prompts.requests[matched.calls[i+3]-1];
        assert.deepEqual(source, ggufRequest(model.prompt, first.text, guidance(mode)));
        assert.ok(JSON.stringify(guided).includes('ソウル'));
        assert.ok(!JSON.stringify(source).includes('ソウル'));
        assert.ok(!JSON.stringify(guided).includes('発射速度'));
        assert.ok(!JSON.stringify(guided).includes('Shop labels'));
        if (mode !== 'plain') assert.ok(JSON.stringify(guided).includes(guidance(mode)));
    }
    const {requests, study} = planStages(notes, model, terms);
    const [base, copy, rename, regroup, rewrite, noTerms] = study.cases.map(x => x.calls);
    assert.equal(study.warmup, 1);
    assert.deepEqual(requests[base[0]-1], ggufRequest(model.prompt, first.text));
    assert.equal(base[0], base[1]);
    assert.equal(new Set(base).size, 4);
    assert.deepEqual(copy, base);
    assert.equal(noTerms[3], noTerms[4]);
    assert.equal(new Set(noTerms).size, 3);
    for (const [other, hits] of [[rename,2], [regroup,3], [rewrite,0]]) {
        assert.deepEqual(base.map((id, i) => id === other[i]), base.map((_, i) => i < hits));
    }
    assert.deepEqual(requests.map(digest), study.requestSha256);
    const serialized = base.map(id => JSON.stringify(requests[id-1]));
    assert.deepEqual(serialized.map(x => x.includes('ソウル')), [false,false,false,false,true]);
    assert.deepEqual(serialized.map(x => x.includes(first.item)), [false,false,true,true,true]);
    assert.deepEqual(serialized.map(x => x.includes(first.category)), [false,false,false,true,true]);
}
const local = join(import.meta.dirname, '.local');
mkdirSync(local, {recursive:true});
const tmp = mkdtempSync(join(local,'context-generator-'));
try {
    const model = models['plamo-8'];
    const {requests, study} = planStages(notes, model, terms);
    const complete = {mode:'stages', id:'plamo-8', revision:model.revision, offlineBoot:true,
        inferenceComplete:true, inputSha256:digest(notes), study,
        rows:requests.map((_, i) => ({id:i+1, result:'訳' + (i+1), finish:'stop'}))};
    const input = join(tmp, 'input.json');
    const source = join(tmp, 'stage.json');
    const dest = join(tmp, 'review');
    writeFileSync(input, JSON.stringify(notes));
    const generate = (patch, ...args) => {
        writeFileSync(source, JSON.stringify({...complete,...patch}));
        return spawnSync(process.execPath, [join(import.meta.dirname,'context-review.mjs'),
            input,source,dest,...args], {encoding:'utf8'});
    };
    for (const patch of [{inputSha256:'bad'}, {study:{...study,cases:[]}}, {offlineBoot:false},
        {rows:complete.rows.slice(1)}, {revision:'different'}]) {
        assert.notEqual(generate(patch,'6').status, 0);
    }
    for (const rows of [['6','6'],['0'],['7']]) assert.notEqual(generate({}, ...rows).status, 0);
    const result = generate({}, '6', '1');
    assert.equal(result.status, 0, result.stderr);
    assert.notEqual(generate({},'6').status, 0);
    const html = readFileSync(join(dest, 'review.html'), 'utf8');
    assert.doesNotMatch(html,/plamo-8|Never display this|it\.<\/script>/);
    const key = JSON.parse(readFileSync(join(dest, 'key.json'), 'utf8'));
    const data = JSON.stringify({id:key.id,cards:key.order.map(n => ({
        note:notes[n-1].text, item:notes[n-1].item, base:'訳'+study.cases[n-1].calls[0],
    }))}).replaceAll('<','\\u003c');
    assert.ok(html.includes(data));
    console.log('Stage comparisons and review generation passed.');
} finally {
    rmSync(tmp, {recursive:true, force:true});
}
