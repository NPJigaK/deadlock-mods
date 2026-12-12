// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nameFragment} from './hideout/names.js';
import {decodeNote, noteKey, requestFor} from './hideout/translations.js';
import {planNames,singleClause} from './names.mjs';
import {ggufRequest, guidance} from './translate.js';

const names = {long:'Blue Amber Cord', short:'Amber Cord', other:'Quiet Bell'};
const lookup = key=>({'#long':'青い紐','#short':'琥珀の紐','#other':'静かな鐘'})[key];
const note = (text,f=lookup) => decodeNote(nameFragment(text,names,f),true);
const text = 'Buy Blue Amber Cord only after Quiet Bell. Keep Quiet Bell.';
const settings = {edition:'download', prompt:'hy', request:ggufRequest('hy','',guidance('context')),
    terms:[{source:'fire rate',target:'発射速度'}],file:{sha256:'1'.repeat(64)},inference:{seed:1}};
const clauses=JSON.parse(readFileSync(new URL('./trial-clauses.json',import.meta.url),'utf8'));

test('rank hints stop before positional or competing meanings',()=>{
    assert.equal(singleClause('Skip this IF BEHIND.',clauses).target,'劣勢なら');
    assert.equal(singleClause("If you're ahead, save.",clauses).target,'優勢なら');
    for (const s of ['If behind cover, wait.',"If you're behind them, dash.",'If ahead of them, stop.',
        'Stay behind.', 'Only if behind-the-line.', 'xif behind.', 'If behind, if behind, wait.',
        'If behind, wait until mid game.', 'Wait until they dash.'])
        assert.equal(singleClause(s,clauses),null);
    for (const row of clauses) assert.deepEqual(singleClause(row.source,clauses),row.incomplete ? null : row);
});

test('never split a verb from its object or change a restricted condition',()=>{
    for (const s of ['If they buy a shield, wait.', 'Save until you can buy boots.',
        'If they buy boots, skip this when behind.', 'Wait until mid game starts.',
        'Only if ahead.', 'Buy it ONLY IF YOU ARE BEHIND.', 'Wait until you can afford.'])
        assert.equal(singleClause(s,clauses),null);
    assert.equal(singleClause('Stay until mid game.',clauses).group,'timing');
    assert.equal(singleClause('When they dash, wait.',clauses).group,'actor');
});

test('a clause changes only the hint block and shares identical controls',()=>{
    const source='For fire rate, keep Quiet Bell until mid game.';
    const catalog=[{token:'test',source:'Quiet Bell',target:'静かな鐘'}];
    const {requests,study}=planNames([source,'Wait here.'],settings,settings.terms,catalog,clauses);
    assert.equal(requests.length,7);
    assert.equal(study.schedule[2].group,'timing');
    assert.deepEqual(requests[1],requestFor(settings,source,[['Quiet Bell','静かな鐘']]));
    const message=requests[2].messages[0].content;
    for(const term of ['Quiet Bell translates to 静かな鐘','fire rate translates to 発射速度',
        'until mid game translates to 中盤まで']) assert.ok(message.includes(term));
    assert.ok(message.endsWith(source));
    assert.deepEqual(requests[2],requests[4]);
    assert.deepEqual(requests[3],requests[6]);
    assert.equal(study.schedule.filter(s=>s.note===2).length,2);
    assert.equal(study.requestsSha256.length,64);
    const actor=planNames(['Go after they dash.'],settings,[],catalog,clauses);
    assert.equal(actor.study.schedule[1].matched,0);
    assert.equal(actor.study.schedule[1].group,'actor');
    assert.throws(()=>planNames(['Only while behind cover.'],settings,[],catalog,clauses));
});

test('prefer the complete UI name, query each matched token once, keep source intact',()=>{
    const calls=[];
    const result=note(text,key=>{calls.push(key); return lookup(key);});
    assert.deepEqual(calls,['#long','#other']);
    assert.deepEqual(result,{text,names:[['Blue Amber Cord','青い紐'],['Quiet Bell','静かな鐘']]});
    assert.deepEqual(note('Blue Amber Cord / Amber Cord.').names.map(p=>p[0]),['Blue Amber Cord','Amber Cord']);
    assert.equal(note('“Quiet Bell” (Amber Cord)').names.length,2);
});

test('unmatched, unavailable or over-budget names preserve the exact plain route',()=>{
    for (const t of ['quiet bell','Quiet Bells','MyQuiet Bell','Quiet Bell-shaped','Quiet Bell_2','QB','n/9%#']) {
        assert.equal(nameFragment(t,names,()=>assert.fail()),encodeURIComponent(t));
    }
    for (const lookup of [t=>t,()=>undefined,()=>'<invalid>',()=>{throw Error('no label');}])
        assert.deepEqual(note(text,lookup),{text,names:[]});
    const long=text+'a'.repeat(886);
    assert.ok(encodeURIComponent(long).length<=1000);
    assert.deepEqual(note(long),{text:long,names:[]});
});

test('four exact labels reach the request, including a previously omitted ability',async()=>{
    const index={a:'Orange Lantern',b:'Yellow Ribbon',c:'Forest Stone',d:'Winter Storm',e:'Gold Leaf'};
    const source="Use Winter Storm with Yellow Ribbon and Orange Lantern. Don't buy Forest Stone or Gold Leaf.";
    const resolve=key=>({'#a':'橙の灯','#b':'黄の紐','#c':'森の石','#d':'冬の嵐','#e':'金の葉'})[key];
    const four=decodeNote(nameFragment(source,index,resolve),true);
    const three=decodeNote(nameFragment(source,{a:index.a,b:index.b,c:index.c},resolve),true);
    assert.deepEqual(four.names,[...three.names,['Winter Storm','冬の嵐']]);
    assert.equal(four.names.length,4);
    assert.equal(four.text,source);
    const req=requestFor(settings,source,four.names);
    assert.ok(req.messages[0].content.endsWith(source));
    assert.match(req.messages[0].content,/Winter Storm translates to 冬の嵐/);
    assert.notEqual(await noteKey(settings,req),await noteKey(settings,requestFor(settings,source,three.names)));
    const tooMany=[...four.names,['Gold Leaf','金の葉']];
    assert.throws(()=>decodeNote('n/'+encodeURIComponent(JSON.stringify([source,tooMany])),true));
});

test('a fourth label over budget preserves the exact three-name fragment and the entire source',()=>{
    const three={a:'Blue Hat',b:'Blue Gem',c:'Blue Pen'};
    const four={...three,d:'Red Hat'};
    const source='Blue Hat, Blue Gem, Blue Pen, Red Hat. '+'a'.repeat(730);
    const resolve=key=>key==='#d' ? '帽'.repeat(24) : '青';
    const prior=nameFragment(source,three,resolve);
    assert.equal(decodeNote(prior,true).names.length,3);
    assert.equal(nameFragment(source,four,resolve),prior);
    assert.equal(decodeNote(prior,true).text,source);
});

test('a missing or unsafe long label does not activate an inner name or lose the rest of the note',()=>{
    for (const value of [null,'青い\u200b紐','青い\u2028紐']) {
        const found=note(text,k=>k==='#long' ? value : lookup(k));
        assert.deepEqual(found,{text,names:[['Quiet Bell','静かな鐘']]});
    }
    const plan=planNames([text],settings,settings.terms,
        Object.entries(names).map(([token,source])=>({token,source,target:token==='long' ? null : lookup('#'+token)})));
    assert.deepEqual(plan.requests[2],requestFor(settings,text,[['Quiet Bell','静かな鐘']]));
});

test('bad envelopes and unsupported stages cannot supply extra instructions',()=>{
    const wrap=value=>'n/'+encodeURIComponent(JSON.stringify(value));
    assert.throws(()=>decodeNote(nameFragment(text,names,lookup),false));
    for (const v of [[text,[]],[text,[['Quiet Bell','a\nb']]],[text,[['Quiet Bell','<|x|>']]],
        [text,[['Absent Name','違う']]],[text,[['Quiet','静か']]],['',null],{},null])
        assert.throws(()=>decodeNote(wrap(v),true));
});

test('manual stat outside a UI name still applies, cache follows the exact final request',async()=>{
    const line='Buy Fire Rate Charm for fire rate.';
    const hint=[['Fire Rate Charm','お守り']];
    const req=requestFor(settings,line,hint);
    const prompt=req.messages[0].content;
    assert.ok(prompt.includes('fire rate translates to 発射速度'));
    assert.ok(prompt.includes('お守り') && prompt.indexOf('お守り') < prompt.indexOf('[Source Text]'));
    assert.ok(!requestFor(settings,'Buy Fire Rate Charm.',hint).messages[0].content.includes('発射速度'));
    const key=async pairs=>noteKey(settings,requestFor(settings,line,pairs));
    assert.notEqual(await key(hint),await key([]));
    assert.notEqual(await key(hint),await key([['Fire Rate Charm','Fire Rate Charm']]));
    assert.equal(await key([]),await key(undefined));
    assert.ok(req.messages[0].content.endsWith(line));
});

test('paired screen reuses the tooltip request and reverses order with identical controls',()=>{
    const plan=planNames([text,'Sell this.'],settings,settings.terms,
        Object.entries(names).map(([token,source])=>({token,source,target:lookup('#'+token)})));
    const {requests,study:{schedule}}=plan;
    assert.equal(requests.length,9);
    assert.deepEqual(requests[2],requestFor(settings,text,note(text).names));
    assert.deepEqual(requests[2],requests[5]);
    assert.deepEqual(requests[3],requests[4]);
    assert.deepEqual(schedule.slice(1,3).map(r=>r.arm),['baseline','official']);
    assert.deepEqual(schedule.slice(5,7).map(r=>r.arm),['official','baseline']);
    assert.throws(()=>planNames(['No names.'],settings,[],[]));
});
