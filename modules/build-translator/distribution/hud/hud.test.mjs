// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {runInNewContext} from "node:vm";

const source = ["view-guard", "demand-queue", "demand-state", "ui-fields", "demand-browser",
    "lifecycle", "dashboard"].map(n => readFileSync(new URL(n + ".js", import.meta.url), "utf8")).join("\n");
const catalog = [{code:"ja"},{code:"en"},{code:"ru"}];

test("only a settled automatic badge redraw can release a separate public selection", () => {
    const {createDemandState} = runInNewContext(source + "\n({createDemandState})");
    const first = {owner:"preview", root:{}, position:"top", current:"41/2", header:true,
        row:{}, title:"Home", detail:"41/2", marked:true, ready:true, loading:false};
    const loading = {owner:"preview", root:first.root, current:first.current, header:true, loading:true};
    const stale = {...first, row:{}, title:"Automatic", marked:false, carriesEquipped:true, ready:false};
    const badge = {...first, row:{}, title:stale.title, detail:"52/3"};
    const next = {...first, row:{}, title:"Another", detail:"63/1", marked:false};
    const note = {panel:{}, item:"Orb", source:"Wait for cover."};
    const held = [stale, badge, badge];
    for (const [scenario, samples, end, allow] of [
        ["distinct selection", held, next, true],
        ["slow detail", [...held, {...next, ready:false, detail:badge.detail}], next, true],
        ["missing provenance", [{...stale, carriesEquipped:false}, badge, badge], next, false],
        ["late title", [stale, stale, badge, badge], next, false],
        ["other title", [{...stale, title:"Other"}, badge, badge], next, false],
        ["unsettled badge", [stale, badge], next, false],
        ["changed badge", [stale, badge, {...badge, detail:"52/4"}], next, false],
        ["scroll", [stale, badge, {...badge, position:"lower"}], next, false],
        ["reload", [...held, loading], next, false],
        ["equipped panel", held, {...next, row:first.row}, false],
        ["stale panel", held, {...next, row:stale.row}, false],
        ["automatic panel", held, {...next, row:badge.row}, false],
        ["same title", held, {...next, title:badge.title}, false],
        ["same build", held, {...next, detail:"52/4"}, false],
        ["equipped revision", held, {...next, detail:"41/6"}, false],
        ["changed equipment", held, {...next, current:"41/3"}, false],
        ["active marker", held, {...next, marked:true}, false],
        ["conflicting reply", [...held, {...next, detail:"74/1"}], next, false],
    ]) {
        const gate = createDemandState();
        let now = 0;
        const tick = v => gate.observe(v, note, now += 250);
        tick(first);
        assert.equal(tick(first).stable, true);
        for (const step of [loading,...samples,end]) assert.equal(tick(step).stable, false, scenario);
        // A fresh pointer must still pass the independent note ownership check.
        gate.observe(end, null, now += 100);
        tick(end);
        const outcome = tick(end);
        assert.equal(outcome.ready, allow, scenario);
        assert.equal(outcome.cachedNote, null, scenario);
        assert.equal(outcome.note, null, scenario);
    }
});

function transport(localize) {
    let now = 1000, serial = 0, resets = 0;
    const urls = [], tasks = [], handlers = {};
    const frame = {IsValid:()=>true, SetURL:url=>urls.push(url)};
    const hud = {IsValid:()=>true, FindChildTraverse:id=>id === "BTTranslatorBrowser" ? frame : null};
    const $ = {Localize:localize, Schedule(seconds, fn) { tasks.push({at:now + seconds*1000, fn}); },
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

test("shop terms share the prepared cache input and never approve a lost label", () => {
    const p = transport(key => key === "#upgrade_tech_damage_pulse" ? "テスト名" : key);
    p.ready();
    const field = {kind:"note",source:"Never buy torment pulse."};
    let hit, displayed, committed;
    p.browser.results.read([field], values => { hit = values[0]; });
    const encoded = p.latest()[4];
    assert.equal(decodeURIComponent(encoded), "Never buy テスト名.");
    p.receipt("lookup", {texts:["不明な名前"]});
    assert.equal(hit, null);
    p.advance(30);
    p.browser.start(1,field,(text,approve) => { displayed=text; committed=approve; },()=>{});
    assert.equal(p.latest()[4], encoded);
    p.receipt("finished",{text:"別の名前",submit:1});
    assert.equal(displayed,"");
    assert.equal(committed,null);
    const prepare=runInNewContext(source+"\nprepareBuildTerms",{translatorGameLanguage:()=>"ja"});
    const $={Localize:()=>"テスト名"};
    assert.equal(prepare($,"TP, a pulse and torment pulses.","ja").text,"TP, a pulse and torment pulses.");
    assert.equal(prepare($,"Monster Rounds","ru").text,"Monster Rounds");
    assert.equal(prepare({},"fire rate","ja").text,"発射速度");
    assert.equal(prepare({},"fire rate","ru").text,"fire rate");
    assert.equal(prepare($,"Monster Rounds","ja").accepts("テスト 名を買う"),true);
});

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
    assert.equal(p.browser.results.available(), false);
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
