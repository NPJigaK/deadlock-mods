// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

function shop() {
    const jobs=[], handlers={}, urls=[];
    const panel=()=>({text:'',visible:false,IsValid:()=>true});
    const root={BHasClass:k=>k==='TooltipVisible'};
    const source={...panel(),visible:true,GetParent:()=>({BHasClass:k=>k==='HasAnnotation'})};
    const label=panel(),status=panel();
    const panels={
        PrimaryTooltipContainer:{GetParent:()=>root},BuildTranslatorAnnotation:source,
        BuildTranslatorTranslation:label,BTNoteState:status,ModName:panel(),
        BuildTranslatorBrowser:{SetURL:url=>urls.push(url)},
    };
    const ctx={IsValid:()=>true,FindChildTraverse:id=>panels[id]};
    const $={GetContextPanel:()=>ctx,Localize:t=>t,Msg:()=>{},
        RegisterEventHandler:(name,_,callback)=>{handlers[name]=callback;},
        Schedule:(delay,fn)=>jobs.push({delay,fn})};
    runInNewContext(readFileSync(new URL('./tooltip.js',import.meta.url),'utf8'),
        {$,URL_HERE:'https://example.invalid/',LOCK_HERE:'example'});
    function advance(spinner=false) {
        const i=jobs.findIndex(j=>(j.delay===0.18)===spinner);
        assert.notEqual(i,-1);
        jobs.splice(i,1)[0].fn();
    }
    function hover(text) { source.text=text; advance(); advance(); }
    function answer(data) { handlers.HTMLTitle('build-translator:v1:'+JSON.stringify(data)); }
    const id=()=>urls.at(-1).split('#')[1].split(':')[0];
    hover('Buy this first.');
    answer({id:'boot',lock:'example'});
    return {source,label,status,hover,answer,advance,id};
}

test('slow stale results cannot replace a newly cached note',()=>{
    const s=shop();
    const old=s.id();
    s.advance(true);
    assert.ok(s.source.visible && s.status.visible && !s.label.visible);
    s.hover('Skip this.');
    const next=s.id();
    assert.notEqual(old,next);
    s.answer({id:old,stage:'complete',text:'先に買う'});
    assert.ok(s.source.visible && !s.label.visible);
    s.answer({id:next,stage:'complete',text:'見送る',route:'cache'});
    s.advance(true);
    assert.ok(!s.source.visible && s.label.visible && !s.status.visible);
    assert.equal(s.label.text,'見送る');
    s.hover('');
    assert.ok(s.source.visible && !s.label.visible && !s.status.visible);
});

test('a paused note keeps its original and retries on menu return only while visible',()=>{
    const s=shop();
    const id=s.id();
    s.answer({id,stage:'paused',text:null});
    s.advance(true);
    assert.ok(s.source.visible && !s.label.visible && s.status.visible);
    assert.equal(s.status.text,'試合中は新規翻訳を停止中');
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
