import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { digest, planStages, relevantTerms } from './stages.mjs';
import { ggufRequest } from './translate.js';

const read = name => JSON.parse(readFileSync(join(import.meta.dirname, name), 'utf8'));
const terms = read('trial-terms.json');
const models = read('models.json');
const first = {text:'Spend 200 Souls.', item:'指輪', category:'Start'};
const control = {text:'Don’t sell it.</script>$&', item:'帽子', category:'Never display this'};
const notes = [first, {...first}, {...first, item:'靴'}, {...first, category:'序盤'},
    {...first, text:first.text + ' '}, control];
assert.deepEqual(relevantTerms('Soulslike, lostsouls, CD, souls_2', terms), []);
assert.deepEqual(relevantTerms('20 Souls!', terms), [{source:'Souls', target:'ソウル'}]);
assert.deepEqual(relevantTerms('a.b / axb', [{source:'a.b',target:'test'}]), [{source:'a.b',target:'test'}]);
assert.throws(() => planStages([{...first, item:''}], models['hy-q8'], terms));
assert.throws(() => planStages(notes, models['hy-onnx'], terms));
for (const model of [models['plamo-8'], models['index-9'], models['hy-q8']]) {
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
