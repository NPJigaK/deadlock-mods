// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {runInNewContext} from "node:vm";

const files = ["view-guard", "ui-fields", "controls", "demand-queue", "demand-state", "demand-reader", "lifecycle",
    "strip-metrics", "shared-width", "paired-position", "paired-layer", "demand-browser", "hud"];
const base = readFileSync(new URL("../languages.js", import.meta.url),"utf8")
    .replace("/*LANGUAGE_CATALOG*/",readFileSync(new URL("../targets.json",import.meta.url),"utf8"));
const script = base + "\n" + files.map(name=>readFileSync(new URL(name + ".js",import.meta.url),"utf8")).join("\n");

function panel(parent, id = "", classes = "", y = 0, text = "") {
    const p = {
        id,parent,children:[],classes:new Set(classes.split(" ")),style:{},events:{},text,y,x:0,
        visible:true,scrolloffset_y:0,actuallayoutheight:24,actuallayoutwidth:150,data:{},
        IsValid(){return !this.dead;}, GetParent(){return this.parent;},
        BHasClass(name){return this.classes.has(name);}, GetPositionWithinWindow(){return [this.x,this.y];},
        GetChildCount(){return this.children.length;}, GetChild(i){return this.children[i];},
        DeleteAsync(){this.dead=true;this.parent.children.splice(this.parent.children.indexOf(this),1);},
        RemoveAndDeleteChildren(){while(this.children.length)this.children[0].DeleteAsync();},
        SetPanelEvent(name,fn){this.events[name]=fn;},
        MoveChildBefore(a,b){this.children.splice(this.children.indexOf(a),1);this.children.splice(this.children.indexOf(b),0,a);},
        FindChildTraverse(name){for(const c of this.children){const hit=c.id===name?c:c.FindChildTraverse(name);if(hit)return hit;}},
        FindChildrenWithClassTraverse(name){return this.children.flatMap(c=>[...(c.classes.has(name)?[c]:[]),...c.FindChildrenWithClassTraverse(name)]);}
    };
    if(parent)parent.children.push(p);
    return p;
}
function fixture(language = "unknown-language"){
    const hud=panel(null,"Hud","loaded connectedToHideout connectedToGame InHideout");
    const mirror=panel(hud,"BTIdentityOnly");
    mirror.data={BuildID:"41",Version:"2"};
    panel(mirror,"","BuildID",0,"ID 41");panel(mirror,"","Version",0,"version 2");panel(mirror,"","BuildName",0,"Test build");
    panel(hud,"PopupManager");const tips=panel(hud,"TooltipManager");
    const shop=panel(hud,"CitadelHudHeroShop","showingFavorites gShopOpen");
    const selected=panel(shop,"ShopModsSelectedBuild"), outer=panel(selected,"SelectedBuildOuter");
    panel(outer,"","SelectedBuildName",0,"Test build");
    panel(outer,"","BuildHeaderContainer").actuallayoutwidth=900;
    panel(panel(outer,"ControlButtons"),"","InfoIcon");
    const box=panel(selected,"CategoryContainer");box.actuallayoutheight=100;
    const row=panel(panel(box),"BuildCategoryHeader");row.actuallayoutwidth=300;
    panel(row,"BuildCategoryName","",0,"Early items");
    const item=panel(tips,"","TooltipVisible HasAnnotation");item.paneltype="CitadelTooltipModDetails";
    const body=panel(item,"PrimaryTooltipContainer");
    panel(body,"ModName","",0,"Test orb");
    const note=panel(panel(body,"","NotesContainer"),"","ModifiesLabel",0,"Buy this first.");note.data.Annotation=note.text;
    const frame=panel(hud,"BTTranslatorBrowser"), tasks=[], commands=[], tooltips=[];
    let now=0, serial=0, title, client;
    frame.SetURL=url=>{
        if(url==="about:blank")return commands.push({action:"detach"});
        const [,address,id,action,data]=new URL(url).hash.match(/^#dq-(\d+)-(\d+)-(\w+)(?:~(.*))?$/);
        client=address;commands.push({id:+id,action,data});
    };
    const $={GetContextPanel:()=>hud,Language:()=>language,CreatePanel:(type,parent,id)=>panel(parent,id),
        DispatchEvent:(...args)=>tooltips.push(args),Localize:(key,p)=>p.data[key.split("_").at(-1)]||key,
        RegisterEventHandler:(type,p,handler)=>{if(type==="HTMLTitle")title=handler;},
        Schedule:(s,fn)=>tasks.push({at:now+s*1000,fn})};
    runInNewContext(script+'\nstartBuildTranslatorHud($, {url:"https://example.test/release/"});',{$,Date:{now:()=>now}});
    function reply(event,id,extra={}){title(null,"bt-dq:"+JSON.stringify({client,n:++serial,event,id,...extra}));}
    function advance(dt){const until=now+dt;while(tasks.length){tasks.sort((a,b)=>a.at-b.at);if(tasks[0].at>until)break;
        const task=tasks.shift();now=task.at;task.fn();}now=until;}
    return {hud,shop,note,commands,reply,advance};
}

test("real controls expose language choice on first setup and stop old views while switching",()=>{
    const p=fixture();p.advance(110);
    assert.equal(p.commands[0].action,"cached");assert.equal(p.commands[0].data,"und");
    p.reply("hello",0,{target:"und",needsChoice:true});
    p.reply("gate",0,{blocked:false,manual:false,trip:"",ticket:"11111111-1111-1111-1111-111111111111"});
    p.advance(1500);
    const root=p.hud.FindChildTraverse("BTTranslatorControls");
    assert.ok(root?.visible);assert.equal(root.FindChildTraverse("BTOriginal").visible,false);
    root.FindChildTraverse("BTLanguage").events.onactivate();
    const menu=p.hud.FindChildTraverse("BTLanguageCard");assert.ok(menu?.visible);
    menu.FindChildTraverse("BTLangru").events.onactivate();p.advance(30);
    let current=p.commands.at(-1);assert.equal(current.action,"target");assert.equal(current.data,"ru");
    p.advance(500);assert.equal(p.commands.some(c=>c.action==="resume"),false);
    p.reply("target",current.id,{target:"ru",needsChoice:false,persisted:true});p.advance(150);
    current=p.commands.find(c=>c.action==="resume");assert.ok(current);
    assert.equal(root.FindChildTraverse("BTOriginal").visible,false);
    p.reply("phase",current.id,{phase:"ready",progress:1});p.advance(200);
    assert.equal(root.FindChildTraverse("BTOriginal").visible,true);
    const lookup=p.commands.find(c=>c.action==="lookup");assert.ok(lookup);
    assert.equal(decodeURIComponent(lookup.data), "Buy this first.");
    p.reply("lookup",lookup.id,{texts:["Купите сначала."]});p.advance(150);
    assert.equal(p.note.style.opacity,"0");
    root.FindChildTraverse("BTOptions").events.onactivate();
    p.hud.FindChildTraverse("BTChoose").events.onactivate();
    p.hud.FindChildTraverse("BTLangja").events.onactivate();p.advance(100);
    assert.equal(p.commands.at(-1).action,"target");assert.equal(p.commands.at(-1).data,"ja");
    assert.notEqual(p.note.style.opacity,"0");
});

function previewFixture(language, width = 640) {
    const p = fixture(language);
    const popup = panel(p.hud.FindChildTraverse("PopupManager"), "", "PopupPanel");
    popup.paneltype = "PopupBuildBrowser";
    const root = panel(popup, "HeroBuildSelector");
    const list = panel(root, "HeroBuildList");
    const detail = panel(root, "BuildDetails");
    const id = panel(detail, "", "BuildID"), version = panel(detail, "", "Version");
    const title = panel(detail, "", "BuildName");
    const area = panel(detail, "BuildDetails_Overview");
    const text = panel(area, "", "BuildDescription");
    panel(panel(area, "ShopModsBuild"), "CategoryContainer");
    const bar = panel(detail, "ControlArea");
    bar.actuallayoutwidth = width;
    panel(bar, "", "ExtraInfo");
    panel(panel(bar), "BuildOptionButton");

    function select(name, marked, existing) {
        for (const row of list.children) row.classes.delete("Selected");
        const row = existing || panel(list, "", marked ? "Selected ActiveBuild" : "Selected");
        if (!existing) panel(row, "", "BuildName", 0, name);
        row.classes.add("Selected");
        return row;
    }
    function show(build, name, summary) {
        detail.data = {BuildID:build, Version:"2"};
        id.text = "ID " + build;
        version.text = "version 2";
        title.text = name;
        text.text = summary;
    }
    function visible() {
        const controls = bar.FindChildTraverse("BTTranslatorControls");
        return !!(controls?.visible && controls.FindChildTraverse("BTOriginal").visible);
    }
    function reads() { return p.commands.filter(c => c.action === "lookup"); }
    function controlPanel() { return bar.FindChildTraverse("BTTranslatorControls"); }

    select("Test build", true);
    show("41", "Test build", "Equip boots.");
    p.advance(110);
    p.reply("hello", 0, {target:"ja",needsChoice:false});
    p.reply("gate", 0, {blocked:false,manual:false,trip:"",ticket:"11111111-1111-1111-1111-111111111111"});
    p.advance(900);
    const resume = p.commands.find(c => c.action === "resume");
    assert.ok(resume);
    p.reply("phase", resume.id, {phase:"ready",progress:1});
    p.advance(240);
    assert.equal(controlPanel().visible, true);
    const first = reads().at(-1);
    assert.equal(decodeURIComponent(first.data), "Equip boots.");
    root.classes.add("BuildsLoading");
    p.advance(220);
    p.reply("lookup", first.id, {texts:["ブーツを装備する。"]});
    root.classes.delete("BuildsLoading");
    return {p, root, text, select, show, visible, reads, controlPanel};
}

test("public previews drop stale replies, quarantine a false active badge and recover on a fresh selection", () => {
    const {p, text, select, show, visible, reads, controlPanel} = previewFixture();
    const automatic = select("Automatic", true);
    show("52", "Automatic", "Wait for cover.");
    p.advance(300);
    assert.equal(controlPanel().visible, false);
    p.advance(1200);
    assert.equal(visible(), false);
    const control = controlPanel(), hint = control.FindChildTraverse("BTSelectAnother");
    assert.equal(control.visible, true);
    assert.equal(hint.visible, true);
    assert.equal(hint.text, "Select another build");
    assert.equal(hint.hittest, false);
    assert.equal(control.hittest, false);
    assert.equal(control.hittestchildren, false);
    for (const id of ["BTOriginal", "BTTranslated", "BTLanguage", "BTOptions", "BTPreparing"]) {
        assert.equal(control.FindChildTraverse(id).visible, false);
    }
    assert.notEqual(text.style.opacity, "0");
    assert.equal(reads().length, 1);
    select("Chosen", false);
    show("63", "Chosen", "Upgrade armor.");
    p.advance(600);
    assert.equal(visible(), true);
    assert.equal(hint.visible, false);
    assert.equal(control.hittestchildren, true);
    assert.equal(reads().length, 2);
    assert.equal(decodeURIComponent(reads()[1].data), "Upgrade armor.");
    p.reply("lookup", reads()[1].id, {texts:["防具を強化する。"]});
    p.advance(160);
    assert.equal(text.style.opacity, "0");
    select("Automatic", true, automatic);
    show("52", "Automatic", "Wait for cover.");
    p.advance(600);
    assert.equal(visible(), true);
    assert.equal(hint.visible, false);
    assert.equal(decodeURIComponent(reads().at(-1).data), "Wait for cover.");
    assert.notEqual(text.style.opacity, "0");
});

test("compact Japanese recovery hint disappears during loading and performs no lookup", () => {
    const {p, root, select, show, reads, controlPanel} = previewFixture("japanese", 386);
    select("Automatic", true);
    show("52", "Automatic", "Wait for cover.");
    p.advance(1200);
    const control = controlPanel(), hint = control.FindChildTraverse("BTSelectAnother");
    assert.equal(control.visible, true);
    assert.equal(control.style.width, "68px");
    assert.equal(hint.visible, true);
    assert.equal(hint.text, "別のビルド\nを選択");
    assert.equal(reads().length, 1);
    root.classes.add("BuildsLoading");
    p.advance(100);
    assert.equal(control.visible, false);
    assert.equal(reads().length, 1);
});

function afterRedraw() {
    const view = previewFixture();
    const {p, select, show, visible, reads} = view;
    // One poll sees the next title over the previous details before the
    // list is rebuilt. No verified row pair is available in this fixture.
    select("Automatic", false);
    p.advance(50);
    select("Automatic", true);
    show("52", "Automatic", "Wait for cover.");
    p.advance(1100);
    assert.equal(visible(), false);
    const controls = view.controlPanel();
    assert.equal(controls.visible, true);
    assert.equal(controls.FindChildTraverse("BTSelectAnother").visible, true);
    assert.equal(reads().length, 1);
    return view;
}

for (const [field, data] of [
    ["row ID", {BuildID:"63", Version:"2"}],
    ["row description", {BuildDescription:"Upgrade armor."}],
]) test("a lost " + field + " cannot authorize a late, same-title detail", () => {
    const {p, text, select, show, visible, reads} = afterRedraw();
    const chosen = select("Chosen", false);
    chosen.data = data;
    p.advance(150);
    chosen.data = {};
    show("74", "Chosen", "An unrelated choice.");
    p.advance(600);
    assert.equal(visible(), false);
    assert.equal(reads().length, 1);
    assert.notEqual(text.style.opacity, "0");
});

test("a new selection after an automatic row redraw can read only its own source", () => {
    const {p, root, text, select, show, visible, reads} = afterRedraw();
    select("Chosen", false);
    show("63", "Chosen", "Upgrade armor.");
    p.advance(600);
    assert.notEqual(text.style.opacity, "0");
    assert.equal(visible(), true);
    assert.deepEqual(reads().slice(1).map(c => decodeURIComponent(c.data)), ["Upgrade armor."]);
    const read = reads().at(-1);
    root.visible = false;
    p.advance(300);
    p.reply("lookup", read.id, {texts:["防具を強化する。"]});
    select("Alternate", false);
    show("74", "Alternate", "Keep boots.");
    root.visible = true;
    p.advance(500);
    assert.equal(visible(), true);
    assert.equal(decodeURIComponent(reads().at(-1).data), "Keep boots.");
    assert.notEqual(text.style.opacity, "0");
});
