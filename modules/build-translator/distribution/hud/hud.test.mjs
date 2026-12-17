// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {runInNewContext} from "node:vm";

const source = ["view-guard", "demand-queue", "demand-state", "ui-fields", "demand-browser",
    "lifecycle", "dashboard"].map(n => readFileSync(new URL(n + ".js", import.meta.url), "utf8")).join("\n");
const catalog = [{code:"ja"},{code:"en"},{code:"ru"}];

function transport() {
    let now = 1000, serial = 0, resets = 0;
    const urls = [], tasks = [], handlers = {};
    const frame = {IsValid:()=>true, SetURL:url=>urls.push(url)};
    const hud = {IsValid:()=>true, FindChildTraverse:id=>id === "BTTranslatorBrowser" ? frame : null};
    const $ = {Schedule(seconds, fn) { tasks.push({at:now + seconds*1000, fn}); },
        RegisterEventHandler(event, panel, fn) { handlers[event] = fn; }};
    const context = {Date:{now:()=>now}, BUILD_TRANSLATOR_LANGUAGES:catalog, translatorGameLanguage:()=>"ja"};
    const {createDemandBrowser} = runInNewContext(source + "\n({createDemandBrowser})", context);
    const browser = createDemandBrowser($, hud, {url:"https://example.test/release/"}, () => { resets++; });
    function latest() { return urls.at(-1).match(/#dq-(\d+)-(\d+)-([^~]+)(?:~(.*))?/); }
    function receipt(event, data, id = Number(latest()[2]), client = latest()[1]) {
        handlers.HTMLTitle("bt-dq:" + JSON.stringify({client,n:++serial,event,id,...data}));
    }
    function advance(ms) {
        const until = now + ms;
        while (tasks.some(t => t.at <= until)) {
            tasks.sort((a,b)=>a.at-b.at);
            const task = tasks.shift(); now = task.at; task.fn();
        }
        now = until;
    }
    function gate() { receipt("gate", {blocked:false,manual:false,trip:"",ticket:"11111111-1111-1111-1111-111111111111"}); }
    function ready() {
        browser.tick(true);
        receipt("hello", {target:"ja",needsChoice:false}); gate(); browser.resume();
        receipt("phase", {phase:"ready",progress:1}); advance(20);
    }
    return {browser, urls, latest, receipt, advance, gate, ready, resets:()=>resets};
}

test("release boot waits for target and a live gate; unknown target cannot resume", () => {
    const p = transport();
    p.browser.tick(true);
    assert.equal(p.latest()[3], "cached"); assert.equal(p.latest()[4], "ja");
    p.receipt("hello", {target:"und",needsChoice:true}); p.gate();
    p.browser.resume(); assert.equal(p.latest()[3], "cached");
    assert.equal(p.browser.results.available(), false);
    assert.equal(p.browser.setTarget("ru"), true);
    p.advance(30); assert.equal(p.latest()[3], "target");
    p.browser.resume(); assert.equal(p.latest()[3], "target");
    p.receipt("target", {target:"ru",needsChoice:false,persisted:true});
    assert.equal(p.browser.status().target, "ru");
    p.browser.resume(); assert.equal(p.latest()[3], "resume");
});

test("switching target retires old translation and lookup before acknowledgment", () => {
    const p = transport(); p.ready();
    let done = 0, lookup = 0;
    const field = {kind:"heading",source:"First item"};
    p.browser.start(1, field, () => { done++; }, () => {});
    const old = Number(p.latest()[2]);
    p.advance(20); p.browser.results.read([field], () => { lookup++; });
    const oldLookup = Number(p.latest()[2]);
    assert.equal(p.browser.setTarget("ru"), true);
    assert.equal(p.browser.status().targetPending, true);
    p.receipt("finished", {text:"old result",submit:1}, old);
    p.receipt("lookup", {texts:["old cache"]}, oldLookup);
    p.advance(50);
    assert.equal(done, 0); assert.equal(lookup, 0);
    assert.equal(p.browser.results.canClear(), false);
    assert.equal(p.browser.setTarget("en"), false);
    assert.equal(p.latest()[3], "target");
    p.receipt("target", {target:"ru",needsChoice:false,persisted:true}, old);
    assert.equal(p.browser.status().targetPending, true);
    p.receipt("target", {target:"ru",needsChoice:false,persisted:true});
    assert.equal(p.browser.status().targetPending, false);
    assert.equal(p.resets(), 2);
});

test("failed target write and explicit retry retire the old transport identity", () => {
    const p = transport(); p.ready();
    const oldClient = p.latest()[1];
    p.browser.setTarget("ru"); p.advance(5100);
    assert.equal(p.browser.status().phase, "failed");
    assert.equal(p.urls.at(-1), "about:blank");
    assert.equal(p.browser.retry(), true); p.browser.tick(true);
    assert.notEqual(p.latest()[1], oldClient);
    p.receipt("hello", {target:"ru",needsChoice:false}, 0, oldClient);
    assert.equal(p.browser.status().phase, "connecting");
    p.receipt("hello", {target:"ja",needsChoice:false});
    assert.equal(p.browser.status().target, "ja");
});

test("accept authored multilingual fields while rejecting numeric and malformed controls", () => {
    const {uiInput} = runInNewContext(source + "\n({uiInput})");
    for (const text of ["日本語", "中国", "Купить", "العربية", "한글", "เกราะ", "Café", "Upgrade"])
        assert.equal(uiInput(text), true, text);
    for (const text of ["", "55.6%", " /foo ", "<|bad", "\u0001bad", "\ud800", "x".repeat(1201)])
        assert.equal(uiInput(text), false, text);
});

test("lookahead holds long unused fields and memo cannot cross targets", () => {
    const {createDemandRunner} = runInNewContext(source + "\n({createDemandRunner})");
    const pending = [], starts = [];
    const engine = {release(){},cancel(){},start(id,f,done){starts.push(f.source);pending.push(done);}};
    const runner = createDemandRunner(engine);
    const panel = {IsValid:()=>true};
    const f = source => ({panel,kind:"description",source});
    const one = f("Current field"), long = f("A".repeat(121));
    const frame = {scope:"hy-q8/ja/whole/1",enabled:true,ready:true,translated:true,
        visible:[one],near:[long],background:[],lookaheadMaxChars:120};
    runner.step(frame, 10); pending.shift()("日本語");
    assert.equal(runner.step(frame, 20).visible[0].translation, "日本語");
    assert.deepEqual(starts, [one.source]);
    runner.invalidate();
    const changed = runner.step({...frame, scope:"hy-q8/ru/whole/1",interacted:true},30);
    assert.equal(changed.visible.length, 0);
    assert.deepEqual(starts, [one.source,one.source]);
});

test("dashboard observer remains live beyond fifteen minutes and issues a veto on transition", () => {
    let now = 0, clear = true;
    const urls = [], callbacks = [], handlers = {};
    const frame = {IsValid:()=>true,SetURL:url=>urls.push(url)};
    const root = {id:"Dashboard", visible:true, IsValid:()=>true, BHasClass:key=>
        key === "connectedToGame" || clear && key === "connectedToHideout" || !clear && key === "connecting_server",
        FindChildTraverse:id=>id === "BTTranslatorBrowser" ? frame : null};
    const $ = {GetContextPanel:()=>root, RegisterEventHandler:(name,p,fn)=>{handlers[name] = fn;}, Schedule:(s,fn)=>callbacks.push(fn)};
    const {startBuildTranslatorDashboard} = runInNewContext(source + "\n({startBuildTranslatorDashboard})", {Date:{now:()=>now}});
    startBuildTranslatorDashboard($,{url:"https://example.test/release/"});
    const tick = t => { now = t; callbacks.shift()(); };
    tick(100); tick(700);
    const client = urls.at(-1).match(/#dq-(\d+)/)[1];
    handlers.HTMLTitle("bt-dq:" + JSON.stringify({client,n:1,event:"hello",id:0}));
    tick(900001); assert.match(urls.at(-1), /-clear~900001$/);
    clear = false; tick(900080); assert.match(urls.at(-1), /-veto$/);
});
