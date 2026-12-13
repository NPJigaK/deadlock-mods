// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {nameFragment} from './names.js';
import {decodeNote,nameCounts} from './translations.js';

function shop(options={}) {
    const jobs=[], handlers={}, urls=[], logs=[];
    let tooltipVisible=true, valid=true, now=1000;
    const panel=()=>({text:'',visible:false,IsValid:()=>true});
    const root={BHasClass:k=>k==='TooltipVisible' && tooltipVisible};
    const source={...panel(),visible:true,GetParent:()=>({BHasClass:k=>k==='HasAnnotation'})};
    const label=panel(),status=panel(),progress=panel();
    progress.visible=!!options.visibleAtLoad;
    const panels={
        PrimaryTooltipContainer:{GetParent:()=>root},BuildTranslatorAnnotation:source,
        BuildTranslatorTranslation:label,BTNoteState:status,BTNoteProgress:progress,ModName:panel(),
        BuildTranslatorBrowser:{SetURL:url=>urls.push(url)},
    };
    const ctx={IsValid:()=>valid,FindChildTraverse:id=>panels[id]};
    const $={GetContextPanel:()=>ctx,Localize:t=>options.labels?.[t]??t,Msg:line=>logs.push(line),
        RegisterEventHandler:(name,_,callback)=>{handlers[name]=callback;},
        Schedule:(delay,fn)=>jobs.push({delay,fn})};
    let script=readFileSync(new URL('./tooltip.js',import.meta.url),'utf8');
    if (options.control) script=script.replace('var observeOnly = false;', 'var observeOnly = true;');
    runInNewContext(script,
        {$,Date:{now:()=>now},URL_HERE:'https://example.invalid/',LOCK_HERE:'example',
            ...(options.index && {nameFragment,officialIndex:options.index})});
    function advance(spinner=false) {
        const i=jobs.findIndex(j=>(j.delay===0.18)===spinner);
        assert.notEqual(i,-1);
        const [job]=jobs.splice(i,1);
        now+=job.delay*1000;
        job.fn();
    }
    function hover(text) { source.text=text; advance(); advance(); }
    function leave() { tooltipVisible=false; advance(); }
    function destroy() { valid=false; advance(); }
    function answer(data) { handlers.HTMLTitle('build-translator:v1:'+JSON.stringify(data)); }
    const id=()=>urls.at(-1).split('#')[1].split(':')[0];
    const progressEvents=()=>logs.filter(line=>line.startsWith('[BT-Note-Progress] '))
        .map(line=>JSON.parse(line.slice('[BT-Note-Progress] '.length)));
    hover('Buy this first.');
    if (!options.delayBoot) answer({id:'boot',lock:'example'});
    return {source,label,status,progress,hover,leave,destroy,answer,advance,id,urls,progressEvents,logs};
}

test('a control boots the browser but never sends notes, translates or starts the spinner',()=>{
    const s=shop({control:true,visibleAtLoad:true});
    assert.equal(s.progress.visible,false);
    s.hover('Keep the original text visible.');
    s.advance();
    assert.deepEqual(s.urls,['https://example.invalid/']);
    assert.equal(s.source.visible,true);
    assert.equal(s.label.visible,false);
    assert.equal(s.progress.visible,false);
    assert.equal(s.logs.filter(l=>l.startsWith('[BT-Control] ')).length,2);
    assert.doesNotMatch(s.logs.join(' '),/original|Buy this|BT-Note/);
});

test('a control records a visit that ended before the browser booted',()=>{
    const s=shop({control:true,delayBoot:true});
    s.leave();
    s.answer({id:'boot',lock:'example'});
    assert.deepEqual(s.urls,['https://example.invalid/']);
    assert.equal(s.logs.length,1);
    const data=JSON.parse(s.logs[0].split('] ')[1]);
    assert.deepEqual(data,{at:1000,start:1000,chars:'Buy this first.'.length});
});

test('the tooltip keeps source and translated UI labels inside the fragment only',()=>{
    const text='Do not sell Quiet Bell.';
    const index={test:'Quiet Bell',unresolved:'Other Item'};
    for (const label of ['静かな鐘','Quiet Bell',undefined]) {
        const s=shop({index,labels:{'#test':label}});
        s.hover(text);
        const [url,fragment]=s.urls.at(-1).split('#');
        assert.equal(url,'https://example.invalid/');
        assert.deepEqual(decodeNote(fragment.split(':')[1],true),
            {text,names:label ? [['Quiet Bell',label]] : []});
        const id=s.id();
        s.answer({id,stage:'complete',text:'売らない'});
        assert.equal(s.label.text,'売らない');
        assert.ok(s.label.visible && !s.source.visible);
    }
});

test('the name diagnostic counts accepted, non-overlapping labels without logging text',()=>{
    const s=shop({index:{one:'Quiet Bell',two:'Blue Chime',three:'Invalid Sign'},
        labels:{'#one':'鐘','#two':'青い鐘','#three':'無\u200b効'}});
    for (const [value,count] of [['青い鐘',1],['鐘、青い鐘',2]]) {
        s.hover('Only buy Quiet Bell after Blue Chime and Invalid Sign. '+count);
        const fragment=s.urls.at(-1).split('#')[1].split(':')[1];
        const {names}=decodeNote(fragment,true);
        s.answer({id:s.id(),stage:'complete',text:value,route:count===1?'menu':'cache',...nameCounts(names,value)});
        const record=JSON.parse(s.logs.filter(l=>l.startsWith('[BT-Note] {')).at(-1).slice(10));
        assert.equal(record.hints,2);
        assert.equal(record.found,count);
        assert.doesNotMatch(s.logs.join(' '),/Bell|Chime|Sign|鐘|無/);
    }
    assert.deepEqual(nameCounts([],'no matches'),{});
});

test('slow stale results cannot replace a newly cached note',()=>{
    const s=shop();
    const old=s.id();
    s.advance(true);
    assert.ok(s.source.visible && s.progress.visible && !s.status.visible && !s.label.visible);
    s.hover('Skip this.');
    const next=s.id();
    assert.notEqual(old,next);
    s.answer({id:old,stage:'complete',text:'先に買う'});
    assert.ok(s.source.visible && !s.progress.visible && !s.label.visible);
    s.answer({id:next,stage:'complete',text:'見送る',route:'cache'});
    s.advance(true);
    assert.ok(!s.source.visible && s.label.visible && !s.progress.visible && !s.status.visible);
    assert.equal(s.label.text,'見送る');
    s.leave();
    assert.ok(s.source.visible && !s.label.visible && !s.status.visible);
    assert.deepEqual(s.progressEvents(),[
        {event:'shown',id:old,at:1180},
        {event:'hidden',id:old,at:1180,visible_ms:0,reason:'switched'},
    ]);
});

test('cache replies skip the ring if fast and dismiss it if the lookup ran long',()=>{
    for (const slow of [false,true]) {
        const s=shop({visibleAtLoad:true});
        assert.equal(s.progress.visible,false);
        if (slow) s.advance(true);
        assert.equal(s.progress.visible,slow);
        assert.ok(s.source.visible && !s.label.visible);
        s.answer({id:s.id(),stage:'complete',route:'cache',text:'先に買う'});
        if (!slow) s.advance(true);
        assert.ok(s.label.visible && !s.source.visible && !s.progress.visible);
        assert.deepEqual(s.progressEvents().map(e=>e.event),slow?['shown','hidden']:[]);
    }
});

test('a panel made visible before a fast reply is hidden without inventing progress events',()=>{
    const s=shop();
    s.progress.visible=true;
    s.answer({id:s.id(),stage:'complete',route:'cache',text:'先に買う'});
    assert.ok(s.label.visible && !s.progress.visible);
    s.advance(true);
    assert.deepEqual(s.progressEvents(),[]);
});

test('a paused note keeps its original and retries on menu return only while visible',()=>{
    const s=shop();
    const id=s.id();
    s.advance(true);
    s.answer({id,stage:'paused',text:null});
    assert.ok(s.source.visible && !s.label.visible && !s.progress.visible && s.status.visible);
    assert.equal(s.status.text,'試合中は新規翻訳を停止中');
    assert.equal(s.progressEvents().at(-1).reason,'paused');
    s.answer({id:'status',stage:'resuming'});
    assert.notEqual(s.id(),id);
    s.answer({id:s.id(),stage:'complete',route:'menu',text:'最初に購入'});
    assert.equal(s.label.text,'最初に購入');
    s.hover('Another note.');
    const later=s.id();
    s.answer({id:later,stage:'paused',text:null});
    s.hover('');
    s.answer({id:'status',stage:'resuming'});
    assert.equal(s.id(),later);
    assert.ok(s.source.visible && !s.status.visible && !s.label.visible);
});

test('an old timer cannot show progress early on a resumed request',()=>{
    const s=shop();
    s.answer({id:s.id(),stage:'paused',text:null});
    s.answer({id:'status',stage:'resuming'});
    const id=s.id();
    s.advance(true);
    assert.equal(s.progress.visible,false);
    s.advance(true);
    assert.ok(s.progress.visible && s.source.visible && !s.status.visible);
    s.answer({id,stage:'complete',route:'menu',text:'先に買う'});
    assert.ok(!s.progress.visible && !s.source.visible && s.label.visible);
    assert.deepEqual(s.progressEvents(),[
        {event:'shown',id,at:1360},
        {event:'hidden',id,at:1360,visible_ms:0,reason:'complete'},
    ]);
});

test('error, tooltip close, and context teardown clear progress and keep the source',()=>{
    for (const [reason,finish] of [
        ['failed',s=>s.answer({id:s.id(),stage:'menu-unavailable',error:'Timeout'})],
        ['left',s=>s.leave()],
        ['destroyed',s=>s.destroy()],
    ]) {
        const s=shop();
        s.advance(true);
        assert.equal(s.progress.visible,true);
        finish(s);
        assert.ok(s.source.visible && !s.progress.visible && !s.status.visible && !s.label.visible);
        assert.equal(s.progressEvents().at(-1).reason,reason);
        assert.equal(s.progressEvents().length,2);
    }
});

test('a tooltip opened before its owner retries once on resume',()=>{
    const s=shop();
    const old=s.id();
    s.answer({id:old,stage:'menu-unavailable',error:'OwnerClosed',text:null});
    s.advance(true);
    assert.ok(s.source.visible && !s.status.visible && !s.label.visible);
    s.answer({id:'status',stage:'resuming'});
    const next=s.id();
    assert.notEqual(next,old);
    s.answer({id:'status',stage:'resuming'});
    assert.equal(s.id(),next);
    s.answer({id:old,stage:'complete',route:'menu',stored:true,text:'古い訳'});
    assert.equal(s.id(),next);
    s.answer({id:next,stage:'complete',route:'menu',stored:true,text:'先に買う'});
    assert.ok(s.label.visible && !s.source.visible);
    assert.equal(s.urls.at(-1).split('#')[1],'displayed-'+next);
});

test('simulation counts only fresh, stored translations that reached the visible label',()=>{
    for (const [route,stored] of [['cache',true],['menu',false]]) {
        const s=shop();
        const count=s.urls.length;
        s.answer({id:s.id(),stage:'complete',route,stored,text:'先に買う'});
        assert.ok(s.label.visible);
        assert.equal(s.urls.length,count);
    }
    const {send,jobs}=dashboard('https://example.invalid/#simulate-test');
    send('served',1); send('served',2); send('displayed',3); send('displayed',3);
    assert.ok(!jobs.some(j=>j.delay===8));
    send('displayed',4); send('displayed',4);
    assert.equal(jobs.filter(j=>j.delay===8).length,1);
});

function dashboard(url,companion) {
    const jobs=[],handlers={},urls=[],logs=[];
    const panel={SetURL:value=>urls.push(value),IsValid:()=>true};
    const ctx={IsValid:()=>true,FindChildTraverse:()=>panel};
    const $={GetContextPanel:()=>ctx,Msg:line=>logs.push(line),
        RegisterEventHandler:(name,_,callback)=>{handlers[name]=callback;},
        Schedule:(delay,fn)=>jobs.push({delay,fn})};
    runInNewContext(readFileSync(new URL('./menu.js',import.meta.url),'utf8'),
        {$,URL_HERE:url,NEXT_HERE:companion});
    jobs.find(j=>j.delay===0.5).fn();
    const send=(stage,seq,detail)=>handlers.HTMLTitle('build-translator:v1:'+JSON.stringify({id:'status',stage,seq,...detail}));
    return {send,jobs,urls,logs};
}

test('the dashboard records inference boundaries without a displayed event or note text',()=>{
    const {send,logs}=dashboard('https://example.invalid/#prepare-test');
    send('served',1,{ms:2300,inferenceAt:1100,finishedAt:3400,text:'Secret',token:'Private'});
    const row=JSON.parse(logs.at(-1).split('] ')[1]);
    assert.deepEqual([row.stage,row.inferenceAt,row.finishedAt],['served',1100,3400]);
    assert.doesNotMatch(logs.join(' '),/Secret|Private/);
});

test('a paired dashboard advances once on success and stays on a failed site',()=>{
    for (const [action,complete,failed] of [['seed','seeded','seed-failed'],['retire','retired','retirement-failed']]) {
        const a='https://example.invalid/a/#'+action+'-one';
        const b='https://example.invalid/b/#'+action+'-two';
        const {send,jobs,urls}=dashboard(a,b);
        send(failed,1);
        assert.deepEqual(urls,[a]);
        assert.ok(!jobs.some(j=>j.delay===1));
        send(complete,2); send(complete,2);
        const transitions=jobs.filter(j=>j.delay===1);
        assert.equal(transitions.length,1);
        transitions[0].fn();
        assert.deepEqual(urls,[a,b]);
    }
});
