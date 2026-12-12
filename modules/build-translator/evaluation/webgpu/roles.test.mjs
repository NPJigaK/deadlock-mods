// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { planRoles, resolveRoles } from './roles.mjs';
import { digest, planMeaning } from './stages.mjs';

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const models = read('models.json');
const terms = read('trial-terms.json');
const config = {
    items: [
        {source: 'Signal', target: '信号'},
        {source: 'Signal Bell', target: '合図の鐘'},
        {source: 'Amber Cord', target: '琥珀のひも'},
    ],
    keep: ['MS', 'TQ'],
    roles: [
        {source: 'your team', target: '味方チーム'},
        {source: 'the enemy team', target: '敵チーム'},
    ],
};
const plan = (notes, model = models['hy-q8']) => planRoles(notes, model, terms, config);
const requestsFor = (plan, index) => plan.study.cases[index].calls.map(id => plan.requests[id - 1]);
const sourceText = request => request.messages.at(-1).content.split('\n\n[Source Text]\n').at(-1);
const rowsFor = plan => plan.requests.map((_, i) => ({id: i + 1, finish: 'stop', result: '訳文。'}));
const assertFallback = ({status, text}, original) => {
    assert.equal(status, 'fallback');
    assert.equal(text, original);
};

for (const modelId of ['hy-q8', 'plamo-8']) {
    test(`${modelId} keeps the meaning baselines and masks only complete matches`, () => {
        const model = models[modelId];
        const note = 'Vs. barriers. Becomes Signal Bell. If YOUR TEAM gains 20 souls, ' +
            'use SIGNAL and MS (TQ), then Signal Bell for 3s every 7 seconds. ' +
            'Avoid ms, tq, ATQ, TQ_count and Signalling. Ask your teammate to wait for the enemy team.';
        const control = 'Ask your teammate to wait.';
        const result = plan([note, control, note], model);
        const meaning = planMeaning([note, control, note], model, terms, config.items);
        for (const index of [0, 1, 2]) {
            const [a, e] = requestsFor(result, index);
            const [baseline, , , , expanded] = requestsFor(meaning, index);
            assert.deepEqual(a, baseline);
            assert.deepEqual(e, expanded);
        }

        const [, , p, r, j] = requestsFor(result, 0);
        assert.equal(sourceText(p),
            'Against barriers. Upgrades to 【甲】. If YOUR TEAM gains 20 souls, ' +
            'use 【乙】 and 【丙】 (【丁】), then 【戊】 for 3s every 7 seconds. ' +
            'Avoid ms, tq, ATQ, TQ_count and Signalling. Ask your teammate to wait for the enemy team.');
        assert.equal(sourceText(r),
            'Against barriers. Upgrades to 【甲】. If 【乙】 gains 20 souls, ' +
            'use 【丙】 and 【丁】 (【戊】), then 【己】 for 3s every 7 seconds. ' +
            'Avoid ms, tq, ATQ, TQ_count and Signalling. Ask your teammate to wait for 【庚】.');
        assert.equal(sourceText(j),
            'Against barriers. Upgrades to 【甲】. If 味方チーム gains 20 souls, ' +
            'use 【乙】 and 【丙】 (【丁】), then 【戊】 for 3s every 7 seconds. ' +
            'Avoid ms, tq, ATQ, TQ_count and Signalling. Ask your teammate to wait for 敵チーム.');
        for (const request of [p, r, j]) {
            const written = JSON.stringify(request);
            assert.match(written, /ソウル/);
            assert.match(written, /3秒間/);
            assert.match(written, /7秒ごとに/);
            assert.doesNotMatch(written, /合図の鐘|信号|\bMS\b|\bTQ\b/);
        }
        const [first, unchanged, repeat] = result.study.cases.map(({calls}) => calls);
        assert.deepEqual(first, repeat);
        assert.equal(new Set(first).size, 5);
        assert.equal(unchanged.length, 5);
        assert.equal(new Set(unchanged).size, 1);
        assert.deepEqual(result.study.requestSha256, result.requests.map(digest));
    });
}

test('identical masked requests share inference and restore names per case', () => {
    const result = plan(['If your team needs MS, buy Signal Bell.',
        'If the enemy team needs TQ, buy Amber Cord.']);
    const [[, , p1, r1, j1], [, , p2, r2, j2]] = result.study.cases.map(({calls}) => calls);
    assert.notEqual(p1, p2);
    assert.equal(r1, r2);
    assert.notEqual(j1, j2);
    const rows = rowsFor(result);
    rows[r1 - 1].result = '【丙】を買う。条件は【甲】が【乙】を必要とすること。';
    const raw = structuredClone(rows);
    const [first, second] = resolveRoles(result, rows);
    assert.deepEqual(first[3], {status: 'restored', text: '合図の鐘を買う。条件は味方チームがMSを必要とすること。'});
    assert.deepEqual(second[3], {status: 'restored', text: '琥珀のひもを買う。条件は敵チームがTQを必要とすること。'});
    assert.deepEqual(rows, raw);
});

test('valid output passes through or restores, while invalid output returns the source', () => {
    const note = 'After your team buys Signal Bell, save MS.';
    const collision = 'After 【甲】 falls, save TQ.';
    const control = 'Wait outside the lane.';
    const result = plan([note, collision, control]);
    const [[a, e, p, r, j], collisionCalls, [, , controlP]] = result.study.cases.map(({calls}) => calls);
    const rows = rowsFor(result);
    rows[a - 1].result = '  味方が買ったら温存する。\n';
    rows[e - 1].result = '味方が合図の鐘を買ったら温存する。';
    rows[p - 1].result = '【乙】を温存する。条件は味方が【甲】を買うこと。';
    rows[r - 1].result = '【甲】の【乙】を待ち、【丙】を温存する。';
    rows[j - 1].result = '味方チームの【甲】購入後、【乙】を温存する。';
    const resolve = () => resolveRoles(result, rows);
    assert.deepEqual(resolve()[0], [
        {status: 'plain', text: rows[a - 1].result},
        {status: 'plain', text: rows[e - 1].result},
        {status: 'restored', text: 'MSを温存する。条件は味方が合図の鐘を買うこと。'},
        {status: 'restored', text: '味方チームの合図の鐘を待ち、MSを温存する。'},
        {status: 'restored', text: '味方チームの合図の鐘購入後、MSを温存する。'},
    ]);
    assert.deepEqual(collisionCalls.slice(2), [null, null, null]);
    for (const entry of resolve()[1].slice(2)) {
        assertFallback(entry, collision);
    }

    for (const invalid of [
        {result: '【甲】を待ち、【乙】を温存する。'},
        {result: '【甲】の【乙】を待ち、【乙】を温存する。'},
        {result: '【甲】の【乙】を待ち、【丙】を温存する。【丁】'},
        {finish: 'length'},
        {result: '   '},
    ]) {
        const updated = rows.map(row => row.id === r ? {...row, ...invalid} : row);
        assertFallback(resolveRoles(result, updated)[0][3], note);
    }
    assert.deepEqual(resolve()[2][2], {status: 'plain', text: rows[controlP - 1].result});
    rows[controlP - 1].result = '【甲】で待つ。';
    assertFallback(resolve()[2][2], control);
});

test('role matching leaves unresolved pronouns and contractions to the model', () => {
    const input = "You're with their team. You’ll help them, then you leave.";
    const result = planRoles([input], models['hy-q8'], terms, read('trial-roles.json'));
    const [, , p, r, j] = requestsFor(result, 0);
    assert.equal(sourceText(p), input);
    assert.equal(sourceText(r), "You're with their team. You’ll help them, then 【甲】 leave.");
    assert.equal(sourceText(j), "You're with their team. You’ll help them, then あなた leave.");
});

test('explicit configs require all three lists and reserve the marker characters', () => {
    const make = custom => planRoles(['Wait.'], models['hy-q8'], terms, custom);
    for (const custom of [null, [], {items:[], roles:[]}]) {
        assert.throws(() => make(custom), /Expected item/);
    }
    assert.throws(() => make({...config, keep:['【甲】']}), /marker brackets/);
});

test('only columns that exceed the marker budget fall back before inference', () => {
    const note = 'If your team has ' + 'MS '.repeat(10) + 'left, wait.';
    const result = plan([note]);
    const [, , p, r, j] = result.study.cases[0].calls;
    assert.equal(r, null);
    const rows = rowsFor(result);
    for (const id of [p, j]) {
        rows[id - 1].result = '【甲】【乙】【丙】【丁】【戊】【己】【庚】【辛】【壬】【癸】';
    }
    const readings = resolveRoles(result, rows)[0];
    assert.deepEqual(readings[3], {status:'fallback', reason:'unsafe-input', text:note});
    assert.equal(readings[2].text, 'MS'.repeat(10));
    assert.equal(readings[4].text, 'MS'.repeat(10));
    rows[p - 1].result += '【';
    assertFallback(resolveRoles(result, rows)[0][2], note);
});
