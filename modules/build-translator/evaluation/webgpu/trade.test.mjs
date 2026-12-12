// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { planMeaning, digest } from './stages.mjs';
import { checkTrade, expandBounds, expandTrade, planTrade } from './trade.mjs';

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const models = read('models.json');
const terms = read('trial-terms.json');
const items = [{source:'Quiet Bell', target:'静かな鐘'}];

test('whole-note expansions keep exclusions, alternatives and clause order', () => {
    for (const [text, expected] of [
        ["Don't buy if they don't own it.", 'Do not buy this item if they do not own it.'],
        ['Dont sell unless it’s broken.', 'Do not sell this item unless it’s broken.'],
        ['Only buy this one after a win.', 'Buy this item only after a win.'],
        ['Can be sold if you need room.', 'You can sell this item if you need room.'],
        ['Can sell later. Keep two.', 'You can sell this item later. Keep two.'],
        ['Can buy early if it helps.', 'You can buy this item early if it helps.'],
        ['Sell Quiet Bell to buy this!', 'Sell Quiet Bell in order to buy this item!'],
        ['Replace this or Amber Cord with Quiet Bell.', 'Replace either this item or Amber Cord with Quiet Bell.'],
        ['try to buy last unless you can’t wait', 'try to buy this item last unless you cannot wait'],
        ['If he doesn’t buy it, I won’t.', 'If he does not buy it, I will not.'],
    ]) assert.equal(expandTrade(text), expected);
});

test('does not expand arbitrary item names, subjects, slang or multiple commands', () => {
    for (const s of [
        'I can sell it if needed.', 'Buy Last Chance.', 'Sell Quiet Bell to buy this one.',
        'He can be sold later.', 'Sold out.', 'DontCare', 'Cant', 'Wont', 'Cash wont last.',
        'Replace this with Amber Cord.', 'Keep this or swap it.', "You shouldn't've left.",
        'Can sell Quiet Bell if short.', 'Sell it. I need to buy this.', 'Buy this item if needed.',
    ]) assert.equal(expandTrade(s), s);
});

for (const id of ['hy-q8','plamo-8']) {
    test(id + ' retains A/E, keeps original item and time hints, and shares identical calls', () => {
        const notes = ["Don't buy this if Quiet Bell lasts for 4s.", 'Stay close.', 'Buy Quiet Bell.',
            "Don't buy this if Quiet Bell lasts for 4s.", 'Sellers beware.'];
        const old = planMeaning(notes, models[id], terms, items);
        const {requests, study} = planTrade(notes, models[id], terms, items);
        assert.deepEqual(study.columns, ['A','E','N','H','T']);
        assert.deepEqual(study.requestSha256, requests.map(digest));
        for (const [i,c] of study.cases.entries()) {
            assert.equal(c.text, notes[i]);
            for (const [now, then] of [[0,0],[1,4]]) {
                assert.deepEqual(requests[c.calls[now]-1], old.requests[old.study.cases[i].calls[then]-1]);
            }
        }
        const [first, plain, named, repeat, sellers] = study.cases.map(row => row.calls);
        assert.deepEqual(first, repeat);
        assert.equal(new Set(first).size, 5);
        assert.equal(new Set(plain).size, 1);
        assert.equal(new Set(sellers).size, 1);
        assert.equal(named[1], named[2]);
        assert.equal(named[3], named[4]);
        for (const col of [1,2,3,4]) {
            const request = JSON.stringify(requests[first[col]-1]);
            assert.match(request,/静かな鐘/);
            assert.match(request,/4秒間/);
            assert.equal(request.includes('買う'), col >= 3);
            assert.equal(request.includes('Do not buy this item'), col === 2 || col === 4);
        }
    });
}

test('warnings flag lost cues without rewriting, certifying or crossing row boundaries', () => {
    const cases = [
        ['Sell the bell and buy the cord.', '鈴を買う。', ['sale']],
        ['Sell the bell and buy the cord.', 'ひもを売って鈴を買う。', []], // reversed objects still pass
        ['Buy the cord.', 'ひもを売る。', ['purchase']],
        ['Swap the bell for the cord.', '鈴を取る。', ['exchange']],
        ["Don't sell unless marked.", '今すぐ売る。', ['negative','exception']],
        ['Dont buy.', '買うな。', []],
        ['Do not buy.', '購入しないで。', []],
        ['Sell if needed.', '必要なら売却。', []],
    ];
    const plan = {study:{cases:cases.map(([text],i) => ({text,calls:[i+1]}))}};
    const rows = cases.map(([,result],i)=>({id:i+1, result, finish:'stop'}));
    const copy = structuredClone(rows);
    assert.deepEqual(checkTrade(plan, rows), cases.map(([, ,warning])=>[warning]));
    assert.deepEqual(rows, copy);
    rows[0].finish = 'length';
    rows[1].id = 0;
    assert.deepEqual(checkTrade(plan,rows).slice(0,2),[[['incomplete']],[['incomplete']]]);
});

test('only approved destinations and tier descriptions expand, prices stay untouched', () => {
    const names = new Set(['quiet bell','amber cord']);
    for (const [source, expected] of [
        ['Sell for Quiet Bell.', 'Sell this item to get Quiet Bell.'],
        ['Sell Amber Cord for this.', 'Sell Amber Cord to get this.'],
        ['Sell it for another active T3 later.', 'Sell it to get another active T3 later.'],
        ['Do not sell for Quiet Bell or Amber Cord.', 'Do not sell this item to get Quiet Bell or Amber Cord.'],
    ]) assert.equal(expandBounds(source, names), expected);
    for (const source of [
        'Sell it for 900 souls.', 'Sell for Quiet Bell or something else.', 'Sell for this.',
        'Sell it for Quiet Bell Plus.', 'Sell the team for Quiet Bell.', 'Do not sell Amber Cord.',
        'Sell it for this.', 'Sell Quiet Bell for Quiet Bell.', 'Sell for this or Amber Cord.',
    ]) assert.equal(expandBounds(source, names),source);
});

test('strict count conversions preserve the integer boundary and skip non-counts', () => {
    const expand = source => expandBounds(source, new Set());
    assert.equal(expand('More than four allies.'),'at least 5 allies.');
    assert.equal(expand('Fewer than 2 empty slots.'),'at most 1 empty slot.');
    assert.equal(expand('more than 11 other items'),'at least 12 other items');
    for (const text of ['at least two items', 'more than 2.5 items', 'more than 4s',
        'no more than 2 slots', 'more than 500 souls', 'fewer than 3 stacks',
        'more than 2 items per minute', 'fewer than two slots on average']) {
        assert.equal(expand(text), text);
    }
});

test('the separate follow-up retains E and reuses unchanged controls', () => {
    const notes = read('trade-boundaries.json');
    const controls = read('trade-checks.json');
    assert.equal(new Set([...notes,...controls]).size,32);
    for (const model of [models['hy-q8'], models['plamo-8']]) {
        const main = planTrade(notes,model,terms,items);
        const paired = planTrade(notes,model,terms,items,['Amber Cord','Quiet Bell']);
        assert.deepEqual(paired.study.columns,['E','B']);
        for (const [i, row] of paired.study.cases.entries()) {
            const base = main.study.cases[i].calls[1];
            assert.deepEqual(paired.requests[row.calls[0]-1],main.requests[base-1]);
            assert.equal(row.calls[0]===row.calls[1],row.normalized===notes[i]);
        }
    }
});
