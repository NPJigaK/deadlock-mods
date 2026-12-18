// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {contradictoryAdvice} from "../runtime/result-policy.mjs";
import {runInNewContext} from "node:vm";

// Authored examples only. The package generates this input at build time.
function key(text) {
    const name = text.toLowerCase().replace(/\s/g,"");
    let a=2166136261, b=5381;
    for(const c of name){
        a=Math.imul(a^c.charCodeAt(0),16777619)>>>0;
        b=(b*33+c.charCodeAt(0))>>>0;
    }
    return [name.length,a,b].join(":");
}
const names = {
    [key("Torment Pulse")]:["item","upgrade_tech_damage_pulse"],
    [key("Monster Rounds")]:["item","upgrade_non_player_bonus"],
    [key("Weapon Shielding")]:["item","upgrade_weapon_shielding"],
    [key("Enchanter's Emblem")]:["item","upgrade_magic_shield"],
    [key("Lady Geist")]:["hero","hero_ghost"],
    [key("Seven")]:["hero","hero_seven"],
    [key("Pocket")]:["hero","hero_pocket"],
    [key("Unstoppable")]:["item","upgrade_stop"],
    [key("Long Range")]:["item","upgrade_range"],
    [key("Combo")]:["ability","ability_combo"],
    [key("Bold Step")]:["ability","ability_step"],
    [key("Other Bold Step")]:null,
    [key("Step")]:["item","upgrade_step"],
};
// Stable test fixture. New community aliases must not need fake game
// tokens here. The package build checks the real file against the client.
const dictionary = {schema:1,revision:1,aliases:[
    {kind:"item",alias:"Enchanter Emblem",official:"Enchanter's Emblem"},
    {kind:"item",alias:"Enchanters Emblem",official:"Enchanter's Emblem"},
    {kind:"item",alias:"T Pulse",official:"Torment Pulse"},
    {kind:"item",alias:"Weapon Shield",official:"Weapon Shielding"}
],terms:[{source:"fire rate",target:"ja",translation:"発射速度",example:"More fire rate."}],
slang:[{source:"lowkey for-fundps",target:"ja",translation:"どちらかというと楽しさ重視の火力系",
    example:"Try these lowkey for-fundps builds."}]};
const validator = readFileSync(new URL("../runtime/dictionary-data.mjs", import.meta.url), "utf8")
    .replace("export {validateDictionary};", "");
const source = "var BUILD_TRANSLATOR_NAMES = "+JSON.stringify(names)+";\n"+
    "var BUILD_TRANSLATOR_LANGUAGES = " + readFileSync(new URL("../targets.json",import.meta.url),"utf8") + ";\n" +
    "var BUILD_TRANSLATOR_DICTIONARY = "+JSON.stringify(dictionary)+";\n"+validator+
    ["view-guard", "demand-queue", "demand-state", "ui-fields", "official-terms", "dictionary-hud", "demand-browser",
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
    return {browser, urls, latest, receipt, advance, gate, ready, resets:()=>resets,
        idle:closed=>browser.observeIdle(closed,now),prepare:(s,target="ja")=>context.prepareBuildTerms($,s,target)};
}

function nextDictionary() {
    const data = structuredClone(dictionary);
    data.revision++;
    data.aliases = [{kind:"item",alias:"Torm Pulse",official:"Torment Pulse"}];
    data.slang.push({source:"fun pick",target:"ja",translation:"楽しさ重視の候補",example:"A fun pick."});
    data.terms.push({source:"fire rate",target:"ru",translation:"темп огня",example:"More fire rate."});
    return data;
}
function transfer(p, data, id, skip = -1) {
    const body = JSON.stringify(data);
    const parts = Math.ceil(body.length/300);
    for (let part=0;part<parts;part++) if (part !== skip)
        p.receipt("dictionary",{parts,part,chunk:body.slice(300*part,300*(part+1))},id);
}
function idle(p) {
    p.idle(true); p.advance(1550); p.idle(true);
    assert.equal(p.latest()[3],"idle");
    return Number(p.latest()[2]);
}
test("only a fresh closed-shop tick accepts a complete compatible update and resets the HUD",()=>{
    const p=transport(()=> "波動");
    p.ready();
    const same=p.prepare("Keep moving.").text;
    const old=p.prepare("A fun pick.").text;
    const id=idle(p);
    transfer(p,nextDictionary(),id);
    assert.equal(p.prepare("T Pulse").literal,"波動");
    assert.equal(p.prepare("Torm Pulse").literal,null);
    assert.equal(p.resets(),0);
    p.idle(true);
    assert.equal(p.resets(),1);
    assert.equal(p.latest()[3],"accepted");
    assert.equal(p.latest()[4],"2");
    assert.equal(p.prepare("T Pulse").literal,null);
    assert.equal(p.prepare("Torm Pulse","ru").literal,"波動");
    assert.equal(p.prepare("Torment Pulse").literal,"波動");
    assert.equal(p.prepare("More fire rate.","ru").text,"More темп огня.");
    assert.equal(p.prepare("A fun pick.").text,"A 楽しさ重視の候補.");
    assert.notEqual(p.prepare("A fun pick.").text,old);
    assert.equal(p.prepare("Keep moving.").text,same);
});
test("offline dictionary restores before the first lookup and never falls back to an older revision",()=>{
    const p=transport(()=> "波動");
    p.browser.tick(false);
    transfer(p,nextDictionary(),0);
    transfer(p,dictionary,0);
    p.receipt("hello",{target:"ja",needsChoice:false},0);
    p.gate();
    p.advance(30);
    let read;
    p.browser.results.read([{source:"Torm Pulse"}],texts=>{read=texts[0];});
    assert.equal(read,"波動");
    assert.equal(p.resets(),1);
    assert.equal(p.urls.length,1);
});
test("a missing part, stale grant, shop reopen, match or incompatible identity preserves the working rules",()=>{
    for (const reason of ["lost","stale","expired","reopened","match","wrong kind","collision","alias chain","absent"]) {
        const p=transport(()=> "波動"); p.ready();
        const id=idle(p), data=nextDictionary();
        if (reason==="wrong kind") data.aliases[0].kind="hero";
        if (reason==="collision") data.aliases[0].alias="Monster Rounds";
        if (reason==="alias chain") data.aliases[0].official="T Pulse";
        if (reason==="absent") data.aliases[0].official="Clockwork Parcel";
        transfer(p,data,reason==="stale"?id-1:id,reason==="lost"?1:-1);
        if (reason==="reopened") p.idle(false);
        if (reason==="match") p.browser.tick(false);
        if (reason==="expired") p.advance(2501);
        p.idle(true);
        assert.equal(p.resets(),0,reason);
        assert.equal(p.prepare("T Pulse").literal,"波動");
        assert.equal(p.prepare("A fun pick.").text,"A fun pick.");
        assert.notEqual(p.latest()[3],"accepted");
    }
});
test("approved vocabulary cannot hide a direct negation from the Japanese trade check",()=>{
    const p=transport();
    const field=p.prepare("Never buy lowkey for-fundps items.");
    assert.match(field.text,/^Never buy どちらかというと楽しさ重視の火力系 items\.$/);
    assert.equal(field.restore("かなり強力な装備を買う。"),null);
    assert.equal(contradictoryAdvice(field.text,"Japanese","楽しさ重視の火力系装備を買う。"),true);
    assert.equal(p.prepare("This is lowkey strong.").text,"This is lowkey strong.");
});

test("shop terms share the prepared cache input and never approve a lost label", () => {
    const p = transport(key => key === "#upgrade_tech_damage_pulse" ? "テスト名" : key);
    p.ready();
    const field = {kind:"note",source:"Never buy torment pulse."};
    let hit, displayed, committed;
    p.browser.results.read([field], values => { hit = values[0]; });
    const encoded = p.latest()[4];
    assert.equal(decodeURIComponent(encoded), "Never buy BTI1.");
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
    assert.equal(prepare($,"Monster Rounds","ru").literal,"テスト名");
    assert.equal(prepare({},"fire rate","ja").text,"発射速度");
    assert.equal(prepare({},"fire rate","ru").text,"fire rate");
    assert.equal(prepare($,"Monster Rounds","ja").restore("別の表記"),null);
});

function localized(input) { return input.restore(input.text); }

function prepareTerms(language="ja", labels={}) {
    const table = {
        "#upgrade_weapon_shielding":"盾装備", "#upgrade_magic_shield":"星章",
        "#upgrade_tech_damage_pulse":"波動", "#hero_ghost:n":"#|f|#幽霊嬢",
        "#hero_seven":"セブン", "#hero_pocket":"ポケット", "#upgrade_stop":"無敵",
        "#upgrade_range":"遠距離装備", "#ability_combo":"連撃", "#ability_step":"大前進",
        "#upgrade_step":"一歩", ...labels
    };
    const prepare = runInNewContext(source+"\nprepareBuildTerms",{translatorGameLanguage:()=>language});
    const calls=[];
    const $={Localize:key=>{calls.push(key);return table[key]??key;}};
    return {calls, run:(s,target="ja")=>prepare($,s,target)};
}

test("full item, hero and ability names use stock tokens, case and spacing are immaterial",()=>{
    const {run,calls}=prepareTerms();
    for(const s of ["Weapon Shielding","weaPOnShielding","WEAPON   SHIELDING","weapon\tshielding","WeaPon　SHIELDING"])
        assert.equal(run(s).literal,"盾装備");
    const all=run("weaponshielding / LADYgeist + Bold Step / Enchanter'sEmblem");
    assert.equal(all.literal,"盾装備 / 幽霊嬢 + 大前進 / 星章");
    assert.ok(calls.includes("#hero_ghost:n"));
    assert.ok(!calls.includes("#upgrade_step"));
    assert.equal(localized(run("Buy Enchanter's Emblem instead of WEAPONSHIELDING.")),"Buy 星章 instead of 盾装備.");
    assert.equal(localized(run("A Lady Geist with BoldStep")),"A 幽霊嬢 with 大前進");
    assert.equal(localized(run("Torment   Pulse swaps")),"波動 swaps");
    assert.equal(run("Other Bold Step").text,"Other Bold Step");
    assert.equal(localized(run("Use bold step/step.")),"Use 大前進/一歩.");
});

test("reviewed spellings resolve through the UI locale, independently of the target",()=>{
    const {run}=prepareTerms();
    for(const s of ["T Pulse","TPulse","t   PULSE","T　pulse"])
        assert.equal(run(s,"ru").literal,"波動");
    assert.equal(run("WeaponShield / Enchanter Emblem / EnchantersEmblem").literal,"盾装備 / 星章 / 星章");
    assert.equal(localized(run("Buy 'T pulse'.")),"Buy '波動'.");
    assert.equal(localized(run("Prendi l’Enchanter's Emblem.")),"Prendi l’星章.");
    assert.equal(localized(run("Achète l'Enchanter Emblem.")),"Achète l'星章.");
    const alias=run("Replace Weapon Shield with T Pulse.");
    const full=run("Replace Weapon Shielding with Torment Pulse.");
    assert.equal(alias.text,full.text);
    assert.equal(alias.text,"Replace BTI1 with BTI2.");
    assert.equal(alias.restore("BTI1をBTI2に交換。"),"盾装備を波動に交換。");
    assert.equal(alias.restore("BTI1を交換。"),null);
    assert.equal(prepareTerms("en",{"#upgrade_tech_damage_pulse":"Torment Pulse"}).run("TPulse").literal,"Torment Pulse");
    assert.equal(prepareTerms("ja",{"#upgrade_tech_damage_pulse":"#missing"}).run("t  Pulse").literal,"t  Pulse");
});

test("no guessed abbreviations, contractions, partial names, spelling repairs or interior substrings",()=>{
    const {run,calls}=prepareTerms();
    for(const t of ["TP", "EE", "T-Pulse", "Pulse", "Geist", "Enchanter", "T Pulses", "not pulse",
        "Don't pulse yet.", "It isn’t pulse damage.", "Weapon Shields", "Weapon-Shielding", "SuperWeaponShielding",
        "TormentPulses", "tormentpulse2", "my_ladygeist", "Other Bold Step", "torment pulse_extra", "ÉTorment Pulse"]){
        assert.equal(run(t).text,t);
    }
    assert.deepEqual(calls,[]);
});

test("ambiguous nouns require local evidence, independently at each occurrence",()=>{
    const {run}=prepareTerms();
    for(const t of ["Wait seven seconds.", "You are unstoppable.", "You are UNSTOPPABLE!",
        "Buy seven items.", "In your pocket", "Fight at long range.", "This combo works.",
        "This grants 200 weapon shield for 4s.", "If your weapon shield breaks, retreat.",
        "Break their weapon shield first.", "Wait until after your weapon shield breaks."])
        assert.equal(run(t).text,t);
    for(const [text,expected] of [
        ["Against seven for seven seconds.", "Against セブン for seven seconds."],
        ["Good against pocket","Good against ポケット"],
        ["Buy unstoppable","Buy 無敵"],["vs. POCKET and Seven","vs. ポケット and セブン"],
        ["Buy longrange first.", "Buy 遠距離装備 first."],
        ["Weapon Shield swaps", "盾装備 swaps"],
        ["WeaponShield replacements", "盾装備 replacements"],
        ["Buy Weapon Shield if your weapon shield breaks.", "Buy 盾装備 if your weapon shield breaks."],
        ["Cast Combo, then try a combo.", "Cast 連撃, then try a combo."],
        ["Seven / Pocket", "セブン / ポケット"]
    ]) assert.equal(localized(run(text)),expected);
});

test("UI names survive a different prose language, damaged references never reach the player",()=>{
    const {run}=prepareTerms("en",{"#hero_ghost":"Lady Geist","#upgrade_weapon_shielding":"Weapon Shielding",
        "#ability_step":"Bold Step"});
    const a=run("Use BoldStep against ladygeist before buying WeaponShielding for fire rate.");
    assert.equal(a.text,"Use BTA1 against BTH2 before buying BTI3 for 発射速度.");
    assert.equal(a.restore("発射速度のためにBTI3を買う前にBTH2にBTA1を使う。"),
        "発射速度のためにWeapon Shieldingを買う前にLady GeistにBold Stepを使う。");
    for (const t of ["BTA1 BTH2 BTI3", "BTA1 BTH2 発射速度", "BTA1 BTH2 BTH2 BTI3 発射速度",
        "BTI1 BTH2 BTI3 発射速度", "BTA1 BTH2 BTI3 BTH4 発射速度", "BTA1 BTH2 BTI30 発射速度",
        "BTA1 BTH2 XBTI3 発射速度"]) assert.equal(a.restore(t),null,t);
    assert.ok(run("Buy Weapon Shielding BTI1").blocked);
    assert.equal(run("Weapon Shielding").literal,"Weapon Shielding");
    assert.equal(prepareTerms().run("Try ladygeist","ru").restore("Выберите BTH1"),"Выберите 幽霊嬢");
    assert.equal(prepareTerms("ja").run("Try LadyGeist","ja").restore("別の人物"),null);
});

test("exact labels are counted, missing localization and malformed labels cannot invent a name",()=>{
    const {run}=prepareTerms();
    const both=run("Buy Torment Pulse and sell TormentPulse.");
    assert.equal(both.restore("波動を買う。"),null);
    assert.equal(both.restore("BTI1を買ってBTI2を売る。"),"波動を買って波動を売る。");
    for(const value of ["#bad","upgrade_weapon_shielding","<bad>","a".repeat(100)," ", "{unbound}"]){
        const missing=prepareTerms("ja",{"#upgrade_weapon_shielding":value}).run("Buy WeaponShielding");
        assert.equal(localized(missing),"Buy WeaponShielding");
    }
    const long=prepareTerms("ja",{"#upgrade_weapon_shielding":"x".repeat(90)});
    assert.ok(long.run("Weapon Shielding ".repeat(64)).blocked);
});

test("Japanese labels do not bypass trade checks or revive obsolete literal translations",()=>{
    const {run}=prepareTerms();
    for(const [source,wrong] of [
        ["Buy Weapon Shielding.", "BTI1を売る。"],
        ["Buy T Pulse.", "BTI1を売る。"],
        ["Sell Weapon Shield.", "BTI1を買う。"],
        ["Sell Enchanter's Emblem.", "BTI1を買う。"],
        ["Never buy weaponshielding.", "BTI1を購入する。"],
        ["Swap Torment Pulse for Weapon Shielding.", "BTI2をBTI1に交換する。"]
    ]) assert.equal(contradictoryAdvice(run(source).text,"Japanese",wrong),true,source);
    const a=run("Buy Weapon Shielding.");
    assert.notEqual(a.text,"Buy 盾装備.");
    assert.equal(a.restore("盾装備を売る。"),null);
    assert.equal(a.restore("BTI1を買う。"),"盾装備を買う。");
    assert.equal(run("Buy Torment Pulse.").restore("BTI1を買う。"),"波動を買う。");
    const hero=prepareTerms("en",{"#hero_seven":"Seven"}).run("Against Seven.","en");
    assert.equal(hero.restore("Against Seventeen."),null);
    assert.equal(hero.restore("Against BTH1."),"Against Seven.");
});

test("direct official labels share batches without displacing cache hits or warming the model",()=>{
    const p=transport(key=>({"#upgrade_weapon_shielding":"防具","#hero_ghost":"人物","#ability_step":"技"})[key] || key);
    p.ready();
    const field=source=>({source,kind:"heading"});
    let got;
    const before=p.urls.length;
    p.browser.results.read([field("WEAPONSHIELDING"),field("Lady Geist / Bold Step")],v=>{got=Array.from(v);});
    assert.deepEqual(got,["防具","人物 / 技"]);
    assert.equal(p.urls.length,before);
    const mixed=["LadyGeist","Buy weapon shielding.","BoldStep","Last"].map(field);
    p.browser.results.read(mixed,v=>{got=Array.from(v);},true);
    assert.equal(decodeURIComponent(p.latest()[4]),"Buy BTI1.:Last");
    p.receipt("lookup",{texts:["BTI1を買う。"]});
    assert.deepEqual(got,["人物","防具を買う。","技"]);
    p.advance(25);
    p.browser.results.read(mixed,v=>{got=Array.from(v);},true);
    p.receipt("lookup",{texts:["古い誤訳","末尾"]});
    assert.deepEqual(got,["人物",null,"技","末尾"]);
});

test("only validated restored results can be displayed from the browser or approved for storage",()=>{
    const p=transport(k=>k==="#hero_ghost"?"幽霊嬢":k);
    p.ready();
    p.browser.setTarget("ru");
    p.advance(30);
    p.receipt("target",{target:"ru",needsChoice:false,persisted:true});
    p.advance(30);
    const field={kind:"note",source:"Avoid LadyGeist."};
    let hit,done,approved;
    p.browser.results.read([field],v=>{hit=v[0];});
    const input=p.latest()[4];
    assert.equal(decodeURIComponent(input),"Avoid BTH1.");
    p.receipt("lookup",{texts:["Избегайте BTH1."]});
    assert.equal(hit,"Избегайте 幽霊嬢.");
    p.advance(25);
    p.browser.start(1,field,(v,approve)=>{done=v;approved=approve;},()=>{});
    assert.equal(p.latest()[4],input);
    p.receipt("finished",{text:"Избегайте BTH2.",submit:1});
    assert.equal(done,"");assert.equal(approved,null);
    p.advance(25);
    p.browser.start(2,field,(v,approve)=>{done=v;approved=approve;},()=>{});
    p.receipt("finished",{text:"Избегайте BTH1.",submit:2});
    assert.equal(done,hit);assert.equal(typeof approved,"function");
    approved();p.advance(25);
    assert.equal(p.latest()[3],"store");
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
