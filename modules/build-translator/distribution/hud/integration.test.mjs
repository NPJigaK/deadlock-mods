// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import {test} from "node:test";
import {runInNewContext} from "node:vm";

const files = ["view-guard", "ui-fields", "controls", "demand-queue", "demand-state", "demand-reader", "lifecycle",
    "strip-metrics", "shared-width", "paired-position", "paired-layer", "official-terms", "dictionary-hud", "demand-browser", "hud"];
const directory = new URL("../ui/", import.meta.url);
const ui = Object.fromEntries(readdirSync(directory).filter(f=>f.endsWith(".json")).map(f=>[
    f.slice(0,-5), JSON.parse(readFileSync(new URL(f,directory), "utf8"))
]));
const base = readFileSync(new URL("../languages.js", import.meta.url),"utf8")
    .replace("/*UI_CATALOG*/",JSON.stringify(ui))
    .replace("/*LANGUAGE_CATALOG*/",readFileSync(new URL("../targets.json",import.meta.url),"utf8"));
const script = base + "\nvar BUILD_TRANSLATOR_NAMES = {};\n" +
    "var BUILD_TRANSLATOR_DICTIONARY = {schema:1,revision:1,aliases:[],terms:[],slang:[]};\n" +
    readFileSync(new URL("../runtime/dictionary-data.mjs",import.meta.url),"utf8").replace("export {validateDictionary};","") +
    files.map(name=>readFileSync(new URL(name + ".js",import.meta.url),"utf8")).join("\n");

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
    return {hud,shop,note,commands,reply,advance,tooltips};
}

test("only a stable closed shop grants maintenance and reopening revokes it",()=>{
    const p=fixture("japanese");
    p.shop.classes.delete("gShopOpen");
    const grants=()=>p.commands.filter(c=>c.action==="idle");
    p.advance(110);
    p.reply("hello",0,{target:"ja",needsChoice:false});
    p.reply("gate",0,{blocked:false,manual:false,trip:"",ticket:"11111111-1111-1111-1111-111111111111"});
    p.advance(2500);
    const resume=p.commands.find(c=>c.action==="resume");
    assert.equal(grants().length,0);
    p.reply("phase",resume.id,{phase:"ready",progress:1});
    p.advance(1300);
    assert.equal(grants().length,0);
    p.advance(650);
    assert.equal(grants().length,1);
    assert.ok(grants()[0].data.startsWith(resume.id+":0:"));
    p.advance(800);
    p.shop.classes.add("gShopOpen");
    p.shop.visible=false;
    p.advance(300);
    assert.ok(p.commands.some(c=>c.action==="wake"));
    p.advance(3000);
    p.shop.classes.delete("gShopOpen");
    p.shop.classes.add("gBrowsingBuilds");
    p.advance(3000);
    p.shop.classes.delete("gBrowsingBuilds");
    p.hud.classes.add("in_matchmaking");
    p.advance(3000);
    assert.equal(grants().length,1);
});

test("a legacy manual stop stays paused until an explicit, guarded setup retry",()=>{
    for(const interrupt of [false,true]){
        const p=fixture("japanese");
        const get=id=>p.hud.FindChildTraverse("BT"+id);
        const ticket="11111111-1111-1111-1111-111111111111";
        const fresh="22222222-2222-2222-2222-222222222222";
        p.advance(110);
        p.reply("hello",0,{target:"ja",needsChoice:false});
        p.reply("gate",0,{blocked:false,manual:true,trip:"",ticket});
        p.advance(1400);
        assert.ok(!p.commands.some(c=>["manual","automatic","resume"].includes(c.action)));
        get("Options").events.onactivate();
        assert.equal(get("Practice"),undefined);
        if(interrupt)p.hud.classes.add("in_matchmaking");
        get("RetrySetup").events.onactivate();
        if(interrupt){
            p.advance(800);
            assert.ok(!p.commands.some(c=>["automatic","resume"].includes(c.action)));
            continue;
        }
        const action=p.commands.at(-1);
        assert.equal(action.action,"automatic");
        assert.equal(action.data,ticket);
        p.advance(300);
        assert.ok(!p.commands.some(c=>c.action==="resume"));
        p.reply("gate",action.id,{blocked:false,manual:false,trip:"",ticket:fresh});
        p.advance(200);
        const resume=p.commands.find(c=>c.action==="resume");
        assert.equal(resume.data,fresh);
        p.reply("phase",resume.id,{phase:"ready",progress:1});
        p.advance(200);
        get("Options").events.onactivate();
        assert.equal(get("RetrySetup"),undefined);
        assert.equal(get("Practice"),undefined);
    }
});

test("real controls expose language choice on first setup and stop old views while switching",()=>{
    const p=fixture();p.advance(110);
    assert.equal(p.commands[0].action,"cached");assert.equal(p.commands[0].data,"und");
    p.reply("hello",0,{target:"und",needsChoice:true});
    p.reply("gate",0,{blocked:false,manual:false,trip:"",ticket:"11111111-1111-1111-1111-111111111111"});
    p.advance(1500);
    const root=p.hud.FindChildTraverse("BTTranslatorControls");
    assert.ok(root?.visible);assert.equal(root.FindChildTraverse("BTView").visible,false);
    root.FindChildTraverse("BTLanguage").events.onactivate();
    const menu=p.hud.FindChildTraverse("BTLanguageCard");assert.ok(menu?.visible);
    menu.FindChildTraverse("BTLangru").events.onactivate();p.advance(30);
    let current=p.commands.at(-1);assert.equal(current.action,"target");assert.equal(current.data,"ru");
    p.advance(500);assert.equal(p.commands.some(c=>c.action==="resume"),false);
    p.reply("target",current.id,{target:"ru",needsChoice:false,persisted:true});p.advance(150);
    current=p.commands.find(c=>c.action==="resume");assert.ok(current);
    assert.equal(root.FindChildTraverse("BTView").visible,false);
    p.reply("phase",current.id,{phase:"ready",progress:1});p.advance(200);
    assert.equal(root.FindChildTraverse("BTView").visible,true);
    const lookup=p.commands.find(c=>c.action==="equipped");assert.ok(lookup);
    assert.equal(decodeURIComponent(lookup.data), "Buy this first.");
    p.reply("lookup",lookup.id,{texts:["Купите сначала."]});p.advance(150);
    assert.equal(p.note.style.opacity,"0");
    root.FindChildTraverse("BTOptions").events.onactivate();
    p.hud.FindChildTraverse("BTChoose").events.onactivate();
    p.hud.FindChildTraverse("BTLangja").events.onactivate();p.advance(100);
    assert.equal(p.commands.at(-1).action,"target");assert.equal(p.commands.at(-1).data,"ja");
    assert.notEqual(p.note.style.opacity,"0");
});

function attachPreview(p, width = 640) {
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
        return !!(controls?.visible && controls.FindChildTraverse("BTView").visible);
    }
    function reads() { return p.commands.filter(c => c.action === "lookup"); }
    function controlPanel() { return bar.FindChildTraverse("BTTranslatorControls"); }

    return {p, root, popup, text, select, show, visible, reads, controlPanel};
}

function previewFixture(language, width = 640) {
    const f = attachPreview(fixture(language), width);
    const {p, root, select, show, reads, controlPanel} = f;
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
    return f;
}

// Exercise both the fast preview watcher and the slower HUD scheduler.
// All coordinates are window positions, as they are in Panorama.
function scrollingPreview(){
    const f=previewFixture("japanese");
    const {p,root,text,reads}=f;
    const area=text.parent, list=root.FindChildTraverse("HeroBuildList");
    area.actuallayoutheight=100;
    p.advance(600);
    assert.equal(reads().length,2);
    p.reply("lookup",reads().at(-1).id,{texts:["ブーツを装備する。"]});
    p.advance(180);
    const label=area.children.find(c=>c.text==="ブーツを装備する。");
    assert.ok(label);
    return {...f,area,list,label};
}

test("preview keeps the same translated overview during wheel motion and the first stationary sample",()=>{
    const {p,text,area,list,label,controlPanel}=scrollingPreview();
    const before=p.commands.length;
    for(const y of [-2,-5,-8,-42,-42,-42,-7,-4,0,0,0,0]){
        text.y=area.scrolloffset_y=y;
        list.children[0].y=list.scrolloffset_y=y*2;
        for(let i=0;i<7;i++){
            p.advance(10);
            assert.equal(text.style.opacity,"0");
            assert.ok(!label.dead);
        }
    }
    assert.equal(p.commands.length,before);
    const toggle=controlPanel().FindChildTraverse("BTView");
    text.y=area.scrolloffset_y=-4;
    p.advance(70);
    toggle.events.onactivate();
    assert.ok(label.dead);
    assert.notEqual(text.style.opacity,"0");
    p.advance(250);
    assert.notEqual(text.style.opacity,"0");
});

// The displayed row and the scroll offset can reach Panorama on different ticks.
for(const first of ["offset","position"]){
    test("preview keeps its local overview position when "+first+" updates first",()=>{
        const {p,text,area,label}=scrollingPreview();
        const before=p.commands.length, position=label.style.position;
        function check(ms){
            for(let i=0;i<ms;i+=2){
                p.advance(2);
                assert.equal(text.style.opacity,"0");
                assert.equal(label.style.position,position);
                assert.ok(area.children.find(c=>c.text===label.text)===label);
                assert.ok(label.visible && !label.dead);
                assert.equal(p.commands.length,before);
            }
        }
        text.y=area.scrolloffset_y=-72;
        check(180);
        if(first==="offset")area.scrolloffset_y=-4;
        else text.y=-4;
        check(62);
        text.y=area.scrolloffset_y=-4;
        check(240);
    });
}

test("a delayed offset cannot pin the overview off screen during the next wheel gesture",()=>{
    const {p,text,area,label}=scrollingPreview();
    const position=label.style.position;
    text.y=area.scrolloffset_y=-340;
    p.advance(380);
    text.y=-3;
    p.advance(140);
    for(let i=0;i<20;i++){
        text.y=area.scrolloffset_y=-3-i%6;
        p.advance(60);
        assert.ok(!label.dead && label.visible);
        assert.equal(label.style.position,position);
        assert.equal(text.style.opacity,"0");
    }
});

test("a distant overview follows a quick reversal and still honors a settled layout change",()=>{
    const {p,text,area,label}=scrollingPreview();
    const before=p.commands.length;
    text.y=area.scrolloffset_y=-340;
    p.advance(380);
    assert.ok(!label.dead);
    text.y=-3;
    p.advance(67);
    assert.equal(label.style.position,"-10px -10px 0px");
    assert.equal(text.style.opacity,"0");
    area.scrolloffset_y=-3;
    p.advance(230);
    assert.ok(!label.dead);
    assert.equal(p.commands.length,before);
    // A permanent inset is a real layout change. It must not be frozen.
    text.y+=12;
    p.advance(320);
    const translated=area.children.filter(c=>c.text===label.text);
    assert.equal(translated.length,1);
    assert.equal(translated[0].style.position,"-10px 2px 0px");
    assert.equal(text.style.opacity,"0");
});

test("scroll cannot keep an overview after a selection, version, source, or viewport change",()=>{
    for(const loss of ["row","version","source","invalid","loading","target"]){
        const {p,root,select,text,area,label,controlPanel}=scrollingPreview();
        text.y=area.scrolloffset_y=-5;
        p.advance(70);
        assert.ok(!label.dead);
        text.y=area.scrolloffset_y=-8;
        if(loss==="row")select("Other",false);
        if(loss==="version")root.FindChildTraverse("BuildDetails").data.Version="3";
        if(loss==="source")text.text="Different advice.";
        if(loss==="invalid")area.scrolloffset_y=NaN;
        if(loss==="loading")root.classes.add("BuildsLoading");
        if(loss==="target"){
            controlPanel().FindChildTraverse("BTOptions").events.onactivate();
            p.hud.FindChildTraverse("BTChoose").events.onactivate();
            p.hud.FindChildTraverse("BTLangru").events.onactivate();
        }
        p.advance(15);
        assert.ok(label.dead,loss);
        assert.notEqual(text.style.opacity,"0",loss);
    }
});

function scrollingShop(){
    const p=fixture("japanese");
    p.hud.FindChildTraverse("TooltipManager").children[0].classes.delete("TooltipVisible");
    const area=p.shop.FindChildTraverse("CategoryContainer");
    const first=area.FindChildTraverse("BuildCategoryName");
    const header=first.parent;
    const second=panel(panel(panel(area),"BuildCategoryHeader"),"BuildCategoryName","",0,"Late items");
    second.parent.actuallayoutwidth=300;
    function move(y){
        area.scrolloffset_y=y;
        first.y=header.y=header.parent.y=y;
        second.y=second.parent.y=second.parent.parent.y=y+85;
    }
    move(0);
    p.advance(110);
    p.reply("hello",0,{target:"ja",needsChoice:false});
    p.reply("gate",0,{blocked:false,manual:false,trip:"",ticket:"11111111-1111-1111-1111-111111111111"});
    p.advance(800);
    const resume=p.commands.find(c=>c.action==="resume");
    p.reply("phase",resume.id,{phase:"ready",progress:1});
    p.advance(200);
    const read=p.commands.find(c=>c.action==="equipped");
    assert.equal(decodeURIComponent(read.data),"Early items:Late items");
    p.reply("lookup",read.id,{texts:["序盤","終盤"]});
    p.advance(180);
    const label=header.children.find(c=>c.text==="序盤");
    assert.ok(label);
    return {p,first,second,move,label};
}

function switchVisible(root) {
    const controls = root.FindChildTraverse("BTTranslatorControls");
    return !!(controls?.visible && controls.FindChildTraverse("BTView").visible);
}

function assertHeading(native, translation) {
    const labels = native.parent.children.filter(c=>c.text===translation && !c.dead && c.visible);
    assert.equal(native.style.opacity, "0");
    assert.equal(labels.length, 1);
}

// A pause caused by a HUD fault can be acknowledged independently of the
// shop recovering. Supply the same gate and ready events as during setup.
function advanceWithEngine(p) {
    let cursor = p.commands.length;
    return dt=>{
        for(let elapsed=0;elapsed<dt;elapsed+=50){
            p.advance(Math.min(50,dt-elapsed));
            while(cursor<p.commands.length){
                const command=p.commands[cursor++];
                if(command.action==="pause")p.reply("gate",command.id,{blocked:false,manual:false,trip:"",
                    ticket:"22222222-2222-2222-2222-222222222222"});
                if(command.action==="resume")p.reply("phase",command.id,{phase:"ready",progress:1});
            }
        }
    };
}

test("repeated reader faults leave originals visible and the equipped switch recovers with one poller",()=>{
    const {p,first,second}=scrollingShop();
    assertHeading(first,"序盤");
    assertHeading(second,"終盤");
    assert.ok(switchVisible(p.shop));
    const find=p.hud.FindChildTraverse;
    let failing=false, reads=0, faults=0;
    p.hud.FindChildTraverse=function(id){
        if(id==="BTIdentityOnly"){
            reads++;
            if(failing){faults++;throw Error("temporary reader failure");}
        }
        return find.call(this,id);
    };
    const advance=advanceWithEngine(p);
    advance(600);
    const normalReads=reads;
    assert.ok(normalReads>0);
    for(let cycle=0;cycle<2;cycle++){
        failing=true;
        for(let i=0;i<120 && faults<6;i++){
            advance(100);
            assert.notEqual(first.style.opacity,"0");
            assert.notEqual(second.style.opacity,"0");
            assert.equal(switchVisible(p.shop),false);
        }
        assert.ok(faults>=6,`polling stopped after ${faults} consecutive faults`);
        failing=false;
        faults=0;
        advance(5000);
        assert.ok(switchVisible(p.shop));
        assertHeading(first,"序盤");
        assertHeading(second,"終盤");
        const before=reads;
        advance(600);
        assert.ok(reads-before>0 && reads-before<=normalReads+1,"one HUD poller after recovery");
    }
});

test("a hidden browser and mismatched build identities cannot retain translations across shop handoffs",()=>{
    const {p,first,second}=scrollingShop();
    const {popup,text,select,show,visible,reads}=attachPreview(p);
    const row=select("Preview",false);
    row.data={BuildID:"63",Version:"2"};
    show("74","Preview","Keep boots.");
    p.shop.classes.add("gBrowsingBuilds");
    p.advance(600);
    assert.notEqual(first.style.opacity,"0");
    assert.notEqual(second.style.opacity,"0");
    assert.notEqual(text.style.opacity,"0");
    assert.equal(visible(),false);
    assert.equal(switchVisible(p.shop),false);
    assert.equal(reads().length,0);
    show("63","Preview","Upgrade armor.");
    p.advance(600);
    assert.equal(visible(),true);
    assert.equal(decodeURIComponent(reads().at(-1).data),"Upgrade armor.");
    p.reply("lookup",reads().at(-1).id,{texts:["防具を強化する。"]});
    p.advance(250);
    assertHeading(text,"防具を強化する。");
    const translated=text.parent.children.find(c=>c.text==="防具を強化する。");
    popup.visible=false;
    p.advance(600);
    assert.equal(visible(),false);
    assert.equal(switchVisible(p.shop),false);
    assert.notEqual(text.style.opacity,"0");
    assert.ok(translated.dead || !translated.visible);
    assert.notEqual(first.style.opacity,"0");
    assert.notEqual(second.style.opacity,"0");
    // The browser has closed but the game has not destroyed the popup.
    p.shop.classes.delete("gBrowsingBuilds");
    const mirror=p.hud.FindChildTraverse("BTIdentityOnly");
    mirror.data.BuildID="74";
    p.advance(600);
    assert.equal(switchVisible(p.shop),false);
    assert.notEqual(first.style.opacity,"0");
    assert.notEqual(second.style.opacity,"0");
    mirror.data.BuildID="41";
    p.advance(800);
    assert.ok(switchVisible(p.shop));
    assertHeading(first,"序盤");
    assertHeading(second,"終盤");
});

for(const operation of ["read","write"])test("a transient opacity "+operation+" fault cannot strand other headings during teardown",()=>{
    const {p,first,second,label}=scrollingShop();
    assertHeading(first,"序盤");
    assertHeading(second,"終盤");
    const other=second.parent.children.find(c=>c.text==="終盤");
    const advance=advanceWithEngine(p);
    let failing=true, opacity=first.style.opacity, faults=0;
    Object.defineProperty(first.style,"opacity",{
        get(){if(failing && operation==="read"){faults++;throw Error("temporary style read failure");}return opacity;},
        set(value){if(failing && operation==="write"){faults++;throw Error("temporary style write failure");}opacity=value;}
    });
    // A native redraw may dispose of generated labels while the original
    // fields are still mounted and retain their script-assigned opacity.
    label.DeleteAsync();
    other.DeleteAsync();
    p.shop.classes.add("gEditingBuilds");
    for(let i=0;i<12;i++){
        advance(100);
        assert.notEqual(second.style.opacity,"0");
        assert.equal(switchVisible(p.shop),false);
    }
    assert.ok(faults>0);
    failing=false;
    advance(2000);
    assert.notEqual(first.style.opacity,"0");
    assert.notEqual(second.style.opacity,"0");
    p.shop.classes.delete("gEditingBuilds");
    advance(2000);
    assert.ok(switchVisible(p.shop));
    assertHeading(first,"序盤");
    assertHeading(second,"終盤");
});

test("a replacement preview wins over a hidden sibling without borrowing its saved text",()=>{
    const {p,popup,text}=scrollingPreview();
    popup.classes.add("Hidden");
    const next=attachPreview(p);
    next.select("Another",false).data={BuildID:"52",Version:"2"};
    next.show("52","Another","Buy armor.");
    p.advance(800);
    assert.equal(next.visible(),true);
    assert.notEqual(text.style.opacity,"0");
    assert.notEqual(next.text.style.opacity,"0");
    assert.equal(decodeURIComponent(next.reads().at(-1).data),"Buy armor.");
    next.popup.visible=false;
    p.advance(800);
    assert.equal(next.visible(),false);
    assert.equal(switchVisible(p.shop),true);
});

test("native redraws cannot leave a hidden switch or empty overlays over the equipped build",()=>{
    const {p,first,second,label}=scrollingShop();
    const count=p.commands.length;
    const buttons=p.shop.FindChildTraverse("ControlButtons");
    const controls=buttons.FindChildTraverse("BTTranslatorControls");
    controls.visible=false;
    label.text="";
    second.parent.children.find(c=>c.text==="終盤").actuallayoutwidth=0;
    p.advance(350);
    assert.ok(switchVisible(p.shop));
    assertHeading(first,"序盤");
    assertHeading(second,"終盤");
    buttons.visible=false;
    const replacement=panel(buttons.parent,"ControlButtons");
    panel(replacement,"","InfoIcon");
    p.advance(300);
    assert.ok(controls.dead || !controls.visible);
    assert.ok(switchVisible(replacement));
    const old=buttons.parent.FindChildrenWithClassTraverse("BuildHeaderContainer")[0];
    old.actuallayoutwidth=0;
    old.parent.children.splice(old.parent.children.indexOf(old),1);
    panel(buttons.parent,"","BuildHeaderContainer").actuallayoutwidth=900;
    p.advance(300);
    assert.ok(switchVisible(replacement));
    assert.equal(p.commands.length,count);
});

test("a missing switch child can be replaced without losing the current translation",()=>{
    const {p,first}=scrollingShop();
    const old=p.shop.FindChildTraverse("BTTranslatorControls");
    old.FindChildTraverse("BTThumb").DeleteAsync();
    p.advance(400);
    const row=p.shop.FindChildTraverse("BTTranslatorControls");
    assert.notEqual(old,row);
    assert.ok(old.dead && row.FindChildTraverse("BTThumb").visible);
    assert.ok(switchVisible(p.shop));
    assertHeading(first,"序盤");
    row.FindChildTraverse("BTView").events.onactivate();
    p.advance(400);
    assert.notEqual(first.style.opacity,"0");
});

test("a persistent toolbar failure cannot cycle the model on partial samples",()=>{
    const {p,first}=scrollingShop(), advance=advanceWithEngine(p);
    const buttons=p.shop.FindChildTraverse("ControlButtons");
    let failing=true, faults=0;
    Object.defineProperty(buttons,"actuallayoutwidth",{get(){
        if(failing){faults++;throw Error("invalid toolbar");}
        return 150;
    }});
    const before=p.commands.length;
    const count=key=>p.commands.slice(before).filter(c=>c.action===key).length;
    advance(8500);
    assert.equal(count("resume"),0);
    assert.equal(count("pause"),1);
    assert.ok(faults>=5 && faults<12);
    assert.notEqual(first.style.opacity,"0");
    failing=false;
    advance(5000);
    assert.equal(count("resume"),1);
    assert.ok(switchVisible(p.shop));
    assertHeading(first,"序盤");
});

test("a native opacity reset cannot leave two copies of a heading or overview",()=>{
    const {p,first}=scrollingShop();
    first.style.opacity="1";
    p.advance(300);
    assertHeading(first,"序盤");
    const preview=scrollingPreview();
    preview.text.style.opacity="0.7";
    preview.p.advance(300);
    assertHeading(preview.text,"ブーツを装備する。");
    preview.controlPanel().FindChildTraverse("BTView").events.onactivate();
    assert.equal(preview.text.style.opacity,"0.7");
});

for(const failDelete of [false,true])test("old labels retire even if hiding fails, delete fault "+failDelete,()=>{
    const {p,first,label}=scrollingShop();
    let visible=true, attempts=0;
    Object.defineProperty(label,"visible",{get:()=>visible,set(v){
        if(!v && ++attempts===1)throw Error("stale visibility");
        visible=v;
    }});
    const del=label.DeleteAsync;
    let calls=0;
    label.DeleteAsync=function(){
        if(++calls===1 && failDelete)throw Error("busy deleting");
        del.call(this);
    };
    p.shop.FindChildTraverse("BTView").events.onactivate();
    first.text="Changed source";
    p.advance(1000);
    assert.ok(label.dead);
    assert.notEqual(first.style.opacity,"0");
});

test("a preview label with no area leaves its source readable until layout completes",()=>{
    const {p,text,area,label}=scrollingPreview();
    const count=p.commands.length;
    label.style.opacity="0";
    const children=area.children, append=children.push;
    children.push=function(child){
        child.actuallayoutheight=0;
        return append.call(this,child);
    };
    p.advance(300);
    assert.ok(label.dead);
    const replacement=children.find(c=>c.text==="ブーツを装備する。");
    assert.ok(replacement);
    assert.notEqual(text.style.opacity,"0");
    assert.equal(replacement.style.opacity,"0");
    replacement.actuallayoutheight=25;
    p.advance(180);
    assertHeading(text,"ブーツを装備する。");
    assert.notEqual(replacement.style.opacity,"0");
    assert.equal(p.commands.length,count);
});

test("a match during fault recovery can display saved text but cannot resume the engine",()=>{
    const {p,first}=scrollingShop();
    const find=p.hud.FindChildTraverse;
    const advance=advanceWithEngine(p);
    p.hud.FindChildTraverse=function(id){
        if(id==="BTIdentityOnly")throw Error("temporary reader failure");
        return find.call(this,id);
    };
    advance(4000);
    const count=p.commands.length;
    p.hud.classes.delete("InHideout");
    p.hud.classes.delete("connectedToHideout");
    p.hud.FindChildTraverse=find;
    advance(4000);
    assert.ok(switchVisible(p.shop));
    assertHeading(first,"序盤");
    assert.ok(!p.commands.slice(count).some(c=>["resume","heading","note","idle"].includes(c.action)));
});

test("wheel motion retires the note and spinner without dropping the translated heading",()=>{
    const {p,move,label}=scrollingShop();
    p.note.x=35;
    p.hud.FindChildTraverse("TooltipManager").children[0].classes.add("TooltipVisible");
    p.advance(240);
    const read=p.commands.at(-1);
    assert.equal(decodeURIComponent(read.data),"Buy this first.");
    p.reply("lookup",read.id,{texts:[null]});
    p.advance(90);
    const job=p.commands.at(-1);
    assert.equal(job.action,"note");
    p.reply("started",job.id);
    p.advance(225);
    const ring=p.note.parent.children.find(c=>c.style.animationName==="RotateIcon");
    assert.ok(ring);
    move(-6);
    p.advance(90);
    assert.equal(p.commands.at(-1).action,"cancel");
    assert.ok(ring.dead);
    p.reply("finished",job.id,{text:"遅れた応答",submit:1});
    const count=p.commands.length;
    for(const y of [-8,-10,-13,-9,-6]){
        move(y);
        p.advance(60);
        assert.ok(!label.dead);
        assert.notEqual(p.note.style.opacity,"0");
        assert.equal(p.commands.length,count);
    }
    p.advance(240);
    assert.equal(p.commands.at(-1).action,"note");
    assert.notEqual(p.commands.at(-1).id,job.id);
    assert.ok(!p.commands.some(c=>c.action==="store"));
});

test("equipped headings follow scrolling and a cached row can re-enter without another lookup",()=>{
    const {p,first,second,move,label}=scrollingShop();
    const before=p.commands.length;
    label.events.onmouseover();
    for(const y of [-3,-6,-8,-5,-5,-5,-5]){
        move(y);
        p.advance(65);
        assert.ok(!label.dead);
        assert.equal(first.style.opacity,"0");
    }
    assert.equal(p.tooltips.at(-1)[0],"UIHideTextTooltip");
    const other=second.parent.children.find(c=>c.text==="終盤");
    // Native clipping alone must not cause even a single frame of source
    // text when the user reverses the wheel before the next sample.
    move(-42);
    p.advance(225);
    move(-12);
    for(let i=0;i<16;i++){
        assert.equal(first.style.opacity,"0");
        assert.ok(!label.dead);
        p.advance(5);
    }
    move(-42);
    first.visible=false;
    p.advance(70);
    assert.ok(label.dead);
    assert.ok(!other.dead);
    assert.equal(second.style.opacity,"0");
    move(-12);
    first.visible=true;
    p.advance(75);
    assert.equal(first.style.opacity,"0");
    assert.equal(p.commands.length,before);
    move(-6);
    first.text="Replace this note.";
    p.advance(65);
    assert.notEqual(first.style.opacity,"0");
    assert.equal(p.commands.length,before);
});

test("retained headings expire beyond one viewport and cannot survive a recycled source",()=>{
    for(const reason of ["distant","recycled","removed"]){
        const {p,first,move,label}=scrollingShop();
        move(-42);
        p.advance(70);
        assert.ok(!label.dead);
        if(reason==="distant")move(-145);
        if(reason==="recycled")first.text="A new heading";
        if(reason==="removed")first.parent.parent.parent.children.shift();
        p.advance(70);
        assert.ok(label.dead,reason);
        assert.notEqual(first.style.opacity,"0",reason);
    }
});

const locales = {
    english:"en", japanese:"ja", russian:"ru", schinese:"zh", tchinese:"zh-TR",
    thai:"th", korean:"ko", koreana:"ko", brazilian:"pt", portuguese:"pt",
    spanish:"es", latam:"es-419", indonesian:"id", czech:"cs", german:"de", french:"fr",
    polish:"pl", turkish:"tr", italian:"it", ukrainian:"uk", "es_MX":"es-419",
    "zh-Hant-TW":"zh-TR", "pt-BR":"pt", "ja_JP":"ja", "zh_CN":"zh", "en-US":"en"
};

test("interface follows the game locale independently of the default model target",()=>{
    const code=runInNewContext(base+"\n[translatorUI,translatorGameLanguage]");
    assert.deepEqual(Object.keys(ui).sort(),[...new Set(Object.values(locales))].sort());
    for(const [raw,locale] of Object.entries(locales)) {
        const game={Language:()=>raw};
        assert.deepEqual({...code[0](game)},ui[locale],raw);
        assert.equal(code[1](game),locale==="es-419"?"es":locale,raw);
    }
    for(const game of [{}, {Language:()=>"__proto__"}, {Language:()=>"unknown-language"},
        {Language:()=>{throw Error("not available");}}, {Language:()=>"finnish"}])
        assert.deepEqual({...code[0](game)},ui.en);
    assert.equal(code[1]({Language:()=>"finnish"}),"fi");
    assert.equal(code[1]({Language:()=>"unknown-language"}),"und");
});

test("both surfaces use one toggle and a separate settings arrow at each width",()=>{
    const setup=runInNewContext(script+"\ncreateTranslatorControls");
    for(const role of ["preview","hud"]) for(const [width,space] of [[122,165],[86,92],[68,70]]) {
        const {hud}=fixture("japanese"), events=[], tips=[];
        const owner=hud.FindChildTraverse("ShopModsSelectedBuild");
        owner.FindChildrenWithClassTraverse("BuildHeaderContainer")[0].actuallayoutwidth=364+space;
        const bar=panel(panel(hud,"BuildDetails"),"ControlArea");
        panel(bar,"","ExtraInfo");
        panel(panel(bar),"BuildOptionButton");
        bar.actuallayoutwidth=314+space;
        const $={Language:()=>"japanese",CreatePanel:(type,p,id)=>panel(p,id),DispatchEvent:(...t)=>tips.push(t)};
        const c=setup($,hud,role,b=>events.push(b));
        const state={ready:true,translated:true,count:2,total:5,target:"ru"};
        c.update({...state});
        const get=id=>hud.FindChildTraverse("BT"+id);
        const view=get("View"), arrow=get("Options");
        assert.equal(get("TranslatorControls").style.width,width+"px");
        assert.ok(view.visible && arrow.visible);
        assert.equal(get("ViewLabel").visible,width!==68);
        const size=view.style.width;
        const pos=get("Thumb").style.marginLeft;
        assert.equal(get("Rail").hittest,false);
        assert.equal(get("Thumb").hittest,false);
        view.events.onmouseover();
        assert.match(tips.at(-1)[2],/原文を表示\n翻訳済み　2\/5件/);
        view.events.onactivate();
        assert.notEqual(get("Thumb").style.marginLeft,pos);
        assert.equal(view.style.width,size);
        if (width!==68) assert.equal(get("ViewLabel").text,"原文");
        view.events.onactivate();
        assert.deepEqual(events,[false,true]);
        assert.equal(get("Thumb").style.marginLeft,pos);
        c.update({...state,locked:true,cacheOnly:true,misses:true});
        assert.equal(get("Paused").visible,true);
        assert.equal(get("OptionsLabel").text,"▼");
        arrow.events.onactivate();
        assert.equal(get("Practice"),undefined);
        assert.equal(get("RetrySetup"),undefined);
        get("Close").events.onactivate();
        view.events.onactivate();
        assert.equal(get("Paused").visible,false);
        c.update({...state,ready:false,progress:0.51});
        assert.equal(get("Progress").style.width,"51%");
        assert.equal(view.visible,false);
        assert.equal(arrow.visible,false);
        view.events.onactivate();
        assert.deepEqual(events,[false,true,false]);
        c.hide();
        arrow.events.onactivate();
        assert.equal(get("LanguageCard"),undefined);
    }
});

test("settings and five usage notes follow each UI locale without an erase control",()=>{
    for(const [language,key] of Object.entries(locales)) {
        const {p,controlPanel}=previewFixture(language);
        const labels=ui[key];
        p.advance(750);
        const get=id=>p.hud.FindChildTraverse("BT"+id);
        const arrow=controlPanel().FindChildTraverse("BTOptions");
        arrow.events.onmouseover();
        assert.equal(p.tooltips.at(-1)[2],labels.settings);
        arrow.events.onactivate();
        const card=get("LanguageCard");
        assert.equal(card.children[0].text,labels.settings);
        assert.equal(get("Choose").children[0].text,labels.target+"    日本語  ›");
        assert.equal(get("Practice"),undefined);
        assert.equal(get("RetrySetup"),undefined);
        assert.equal(labels.practice,undefined);
        const notes=get("Help").children;
        assert.equal(notes.length,5);
        for(const [i,id] of ["performance","itemNote","hover","queue","matches"].entries()) {
            assert.equal(notes[i].children[0].text,"※");
            assert.equal(notes[i].children[1].text,labels[id]);
            assert.equal(notes[i].children[1].style.whiteSpace,"normal");
        }
        assert.equal(get("Clear"),undefined);
        assert.equal(get("Erase"),undefined);
        assert.equal(labels.clear,undefined);
        get("Close").events.onactivate();
        assert.equal(get("LanguageCard"),undefined);
    }
});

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
    for (const id of ["BTView", "BTLanguage", "BTOptions", "BTPreparing"]) {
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

function publicPreviewWithText() {
    const view=afterRedraw();
    const {p,select,show,reads,text}=view;
    const original=select("Chosen",false);
    show("63","Chosen","Upgrade armor.");
    p.advance(700);
    const read=reads().at(-1);
    assert.equal(decodeURIComponent(read.data),"Upgrade armor.");
    p.reply("lookup",read.id,{texts:["防具を強化する。"]});
    p.advance(200);
    assertHeading(text,"防具を強化する。");
    return {...view,original};
}

for(const paired of [false,true])test("a relisted preview replays exact hits and accepts a new selection, paired "+paired,()=>{
    const {p,select,show,reads,text,visible,controlPanel}=publicPreviewWithText();
    const before=p.commands.length;
    select("Chosen",true);
    p.advance(1000);
    assert.ok(visible());
    assertHeading(text,"防具を強化する。");
    const button=controlPanel().FindChildTraverse("BTView");
    button.events.onactivate();
    p.advance(280);
    assert.notEqual(text.style.opacity,"0");
    button.events.onactivate();
    p.advance(280);
    assertHeading(text,"防具を強化する。");
    assert.equal(p.commands.length,before);
    const different=select("Different",false);
    if(paired)different.data={BuildID:"74",Version:"2"};
    show("74","Different","Keep boots.");
    p.advance(800);
    assert.ok(visible());
    assert.notEqual(text.style.opacity,"0");
    assert.equal(decodeURIComponent(reads().at(-1).data),"Keep boots.");
    p.reply("lookup",reads().at(-1).id,{texts:["ブーツを残す。"]});
    p.advance(200);
    assertHeading(text,"ブーツを残す。");
});

test("a relisted preview without a saved translation ignores a late reply and offers a way out", () => {
    const {p, select, show, reads, visible, controlPanel, text} = afterRedraw();
    select("Chosen", false);
    show("63", "Chosen", "Upgrade armor.");
    p.advance(600);
    const read = reads().at(-1);
    assert.equal(decodeURIComponent(read.data), "Upgrade armor.");
    const before = reads().length;
    select("Chosen", true);
    p.advance(200);
    p.reply("lookup", read.id, {texts:["防具を強化する。"]});
    p.advance(1000);
    assert.equal(visible(), false);
    assert.ok(controlPanel().visible && controlPanel().FindChildTraverse("BTSelectAnother").visible);
    assert.notEqual(text.style.opacity, "0");
    assert.equal(reads().length, before);
    select("Different", false);
    show("74", "Different", "Keep boots.");
    p.advance(750);
    assert.equal(visible(), true);
    assert.equal(decodeURIComponent(reads().at(-1).data), "Keep boots.");
});

test("a relisted preview may return to its previously confirmed selection",()=>{
    const {p,select,original,text,visible}=publicPreviewWithText();
    select("Chosen",true);
    p.advance(600);
    select("Chosen",false,original);
    p.advance(600);
    assert.ok(visible());
    assertHeading(text,"防具を強化する。");
});

for (const data of [{BuildDescription:"Keep boots."},{BuildID:"85",Version:"2"}])
test("a manual selection after relisting cannot lose its "+Object.keys(data)[0],()=>{
    const {p,select,show,text,visible}=publicPreviewWithText();
    select("Chosen",true);
    p.advance(600);
    const before=p.commands.length;
    const row=select("Different",false);
    row.data=data;
    p.advance(170);
    row.data={};
    show("74","Different","Wrong advice.");
    p.advance(900);
    assert.equal(p.commands.length,before);
    assert.equal(visible(),false);
    assert.notEqual(text.style.opacity,"0");
});

for(const fault of ["different source","row conflict","late revision","recycled row","different equipment","loading"])
test("relisting does not authorize stale or unverified text after "+fault,()=>{
    const {p,root,select,show,text}=publicPreviewWithText();
    const before=p.commands.length;
    if(fault==="loading"){
        root.classes.add("BuildsLoading");
        p.advance(300);
        root.classes.delete("BuildsLoading");
    }
    const row=select("Chosen",true);
    if(fault==="row conflict")row.data={BuildID:"74",Version:"2"};
    if(fault==="different equipment")p.hud.FindChildTraverse("BTIdentityOnly").data.BuildID="85";
    p.advance(600);
    if(fault==="late revision")show("74","Chosen","Do not buy.");
    if(fault==="different source")text.text="Do not buy.";
    if(fault==="recycled row"){
        row.FindChildrenWithClassTraverse("BuildName")[0].text="Wrong";
        show("74","Wrong","Do not buy.");
    }
    p.advance(1000);
    assert.equal(p.commands.length,before);
    assert.notEqual(text.style.opacity,"0");
    assert.ok(!text.parent.children.some(c=>c.text==="防具を強化する。" && !c.dead && c.visible));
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

// Synthetic Panorama measurements. The same script paints both surfaces.
// The renderer supplies line breaks, including script-specific word breaks.
function headerFixture({owner="active",width=400,height=120,scale=1,badge=false,second=0}={}) {
    const hud=panel(null,"Hud"), shop=panel(hud,"CitadelHudHeroShop"), header=panel(shop,"BuildCategoryHeader");
    const sizes=new Map(), tips=[], created=[];
    const view={owner,root:shop,detail:"example",box:header};
    function rect(p,x,w,h) {
        Object.assign(p,{x:x*scale,y:0,actualuiscale_x:scale,actualuiscale_y:scale,
            actuallayoutwidth:w*scale,actuallayoutheight:h*scale});
        return p;
    }
    rect(header,0,width,height);
    const fields=[];
    function add(kind,x,w) {
        const native=rect(panel(header),x,w,18);
        native.text="Example "+kind;
        const f={kind,order:1,panel:native,source:native.text,translation:"Rendered "+kind};
        fields.push(f);
        return f;
    }
    const h=add("heading",8,second ? second-20 : badge ? 108 : 120);
    const d=second ? add("description",second,Math.min(80,width-second-6)) : null;
    const tag=badge ? rect(panel(header,"tag"),120,30,20) : null;
    const item=rect(panel(shop,"card"),12,86,104);
    item.y=height*scale;
    const $={DispatchEvent:(...args)=>tips.push(args),CreatePanel(type,parent,id) {
        const p=panel(parent,id);
        created.push(p);
        p.actualuiscale_x=p.actualuiscale_y=scale;
        if(type==="Label") {
            const metrics=()=>sizes.get(p.text);
            const size=()=>parseFloat(p.style.fontSize);
            Object.defineProperties(p,{
                actuallayoutwidth:{get(){return scale*(parseFloat(this.style.width)||metrics().line(size()));}},
                actuallayoutheight:{get(){
                    return scale*(parseFloat(this.style.height)||(this.style.whiteSpace==="normal"
                        ? metrics().wrap(parseFloat(this.style.width),size()) : 18));
                }}
            });
            p.GetPositionWithinWindow=()=>String(p.style.position||"0 0").split(" ").map(n=>parseFloat(n)*scale);
        }
        return p;
    }};
    const layer=runInNewContext(script+"\ncreatePairedLayer($,hud)",{$,hud});
    const one=(hits=fields)=>layer.paint(hits,null,view,fields,"test");
    function settle(hits) { for(let i=0;i<6;i++)one(hits); }
    function metric(f,full,wrap=()=>18) {
        sizes.set(f.translation,{line:typeof full==="number"?()=>full:full,wrap});
    }
    function output(f) { return header.children.find(p=>p.text===f.translation); }
    function emptyCard(cardHeight) {
        const category=rect(panel(shop),0,width,cardHeight);
        shop.children.splice(shop.children.indexOf(header),1);
        category.children.push(header);
        header.parent=category;
        const mods=rect(panel(category,"ModsContainer"),0,width,cardHeight-height);
        const overlay=rect(panel(category,"Overlay"),0,width,cardHeight);
        return {mods,overlay};
    }
    return {h,d,tag,item,header,fields,created,view,layer,one,settle,metric,output,tips,emptyCard};
}

test("prose can use an empty category but gives its space back as soon as a card appears",()=>{
    for(const owner of ["active","preview"]) {
        const p=headerFixture({width:700,height:68,owner,scale:owner==="active"?1:0.63});
        const {mods,overlay}=p.emptyCard(148);
        p.metric(p.h,3300,(w,size)=>size>=15?160:132);
        p.settle();
        const text=overlay.children[0];
        assert.equal(text.style.height,"132px");
        assert.equal(text.style.fontSize,"14px");
        assert.equal(text.style.position,"8px 2px 0px");
        text.events.onmouseover();
        assert.equal(p.tips.length,owner==="active"?0:1);
        panel(mods);
        p.settle();
        assert.ok(text.dead);
        assert.equal(p.output(p.h).style.textOverflow,"ellipsis");
        assert.equal(overlay.children.length,0);
        p.layer.clear();
        assert.ok(p.created.every(q=>q.dead));
    }
});

test("an occupied or shifted overlay never extends the allowed text area",()=>{
    for(const mode of ["button","shifted","badge"]) {
        const p=headerFixture({width:620,height:84,badge:mode==="badge"});
        const {overlay}=p.emptyCard(154);
        if(mode==="button")panel(overlay,"control");
        if(mode==="shifted")overlay.x=5;
        p.metric(p.h,2500,(w,size)=>size>13?144:80);
        p.settle();
        const label=p.output(p.h);
        assert.equal(label.style.fontSize,"13px");
        assert.equal(label.style.height,"80px");
        assert.equal(label.style.textOverflow,"clip");
    }
});

test("the visible tail of a translated paragraph survives scrolling past the source",()=>{
    for(const owner of ["active","preview"]) {
        const p=headerFixture({width:700,height:68,owner});
        const {overlay,mods}=p.emptyCard(148);
        const box=panel(null),area=panel(null),category=overlay.parent;
        box.children=[category];
        area.actuallayoutheight=250;
        p.h.panel.id="BuildCategoryName";
        p.metric(p.h,3300,()=>132);
        p.settle();
        const label=overlay.children[0];
        const visible=runInNewContext(script+"\nuiVisibleFields");
        function scroll(y) {
            for(const q of [p.h.panel,p.header,category,overlay])q.y=-y;
            const fields=visible(area,box,owner==="preview",q=>q.text);
            p.layer.paint(p.fields,null,p.view,fields,"test");
            return fields.length;
        }
        assert.equal(scroll(70),1);
        assert.equal(overlay.children[0],label);
        assert.equal(scroll(149),0);
        assert.ok(label.dead);
        panel(mods);
        assert.equal(scroll(70),0);
    }
});

test("only a complete lone heading may use the empty side of a stationary optional badge",()=>{
    for(const compact of [false,true]) {
        const p=headerFixture({badge:true,width:compact?300:520,height:31});
        p.tag.classes.add("OptionalLabel");
        p.metric(p.h,242,()=>60);
        p.settle();
        const label=p.output(p.h);
        assert.equal(label.style.textOverflow,compact?"ellipsis":"clip");
        assert.equal(parseInt(label.style.position),compact?8:158);
        assert.equal(p.tag.x,120);
        assert.deepEqual(p.tag.style,{});
    }
});

test("a tight heading may reclaim its leading margin only to remove the ellipsis",()=>{
    for(const width of [110,124]) {
        const p=headerFixture({badge:true,width:180,height:32});
        p.metric(p.h,size=>size===13?width:136,()=>44);
        p.settle();
        const label=p.output(p.h),left=parseInt(label.style.position);
        assert.equal(label.style.textOverflow,width===110?"clip":"ellipsis");
        assert.equal(label.style.fontSize,width===110?"13px":"14px");
        assert.ok(left>=4);
        assert.ok(left+parseInt(label.style.width)<=p.tag.x-4);
        assert.equal(p.tag.x,120);
    }
});

test("prefer two complete lines inside the original strip when a side column would spill below it",()=>{
    const p=headerFixture({width:700,height:51,second:430});
    const {overlay}=p.emptyCard(125);
    p.metric(p.h,390);
    p.metric(p.d,560,w=>w<560?60:18);
    p.settle();
    const [h,d]=overlay.children;
    assert.equal(h.style.position,"8px 6px 0px");
    assert.equal(d.style.position,"8px 26px 0px");
    assert.equal(d.style.textOverflow,"clip");
    assert.equal(p.header.actuallayoutheight,51);
});

test("tall category prose uses actual wrapped height, with no item movement or repeated probes",()=>{
    for(const owner of ["active","preview"]) {
        const p=headerFixture({owner,width:1038,height:136,scale:owner==="active"?1:0.63});
        const original=[p.item.y,p.item.actuallayoutheight,p.header.actuallayoutheight];
        p.metric(p.h,3900,(w,size)=>w<1024 || size>16 ? 144 : size===16 ? 108 : 92);
        p.settle();
        const label=p.output(p.h);
        assert.equal(label.style.whiteSpace,"normal");
        assert.equal(label.style.textOverflow,"clip");
        assert.equal(label.style.height,"108px");
        assert.equal(label.style.width,"1024px");
        assert.equal(label.style.fontSize,"16px");
        assert.equal(label.style.position,"8px 14px 0px");
        assert.deepEqual([p.item.y,p.item.actuallayoutheight,p.header.actuallayoutheight],original);
        const count=p.created.length;
        p.settle();
        assert.equal(p.created.length,count);
        assert.deepEqual(p.created.filter(q=>!q.dead),[label]);
        p.layer.clear();
        assert.notEqual(p.h.panel.style.opacity,"0");
        assert.ok(p.created.every(q=>q.dead));
    }
});

test("wrap at the final width, keep the badge intact and retain full hover text on overflow",()=>{
    const p=headerFixture({badge:true,height:62});
    p.metric(p.h,400,w=>w===108 ? 90 : 36);
    p.settle();
    const label=p.output(p.h);
    assert.equal(label.style.width,"108px");
    assert.equal(label.style.whiteSpace,"normal");
    assert.equal(label.style.textOverflow,"ellipsis");
    assert.equal(label.style.height,"54px");
    label.events.onmouseover();
    assert.equal(p.tips.at(-1)[2],p.h.translation);
    label.events.onmouseout();
    assert.equal(p.tips.at(-1)[0],"UIHideTextTooltip");
    assert.equal(p.tag.style.opacity,undefined);
    p.tag.x=220;
    p.settle();
    const wider=p.output(p.h);
    assert.ok(label.dead);
    assert.equal(wider.style.width,"208px");
    assert.equal(wider.style.height,"36px");
    assert.equal(wider.style.textOverflow,"clip");
});

test("use the free gap next to a short heading and remeasure the longer description",()=>{
    const p=headerFixture({height:42,second:180});
    p.metric(p.h,60);
    p.metric(p.d,503,w=>w>=300 && w<350 ? 36 : 72);
    p.settle();
    const h=p.output(p.h),d=p.output(p.d);
    assert.equal(d.style.width,"310px");
    assert.equal(d.style.position,"84px 3px 0px");
    assert.equal(d.style.height,"36px");
    assert.equal(d.style.textOverflow,"clip");
    assert.equal(h.style.position,"8px 12px 0px");
    assert.equal(parseInt(h.style.width)+8+12,84);
});

test("stack complete fields only within an uninterrupted strip and defer while hovered",()=>{
    const p=headerFixture({height:62,second:190});
    p.metric(p.h,245,w=>w>=386 ? 18 : 80);
    p.metric(p.d,660,w=>w>=386 ? 36 : 100);
    p.settle([p.h]);
    const label=p.output(p.h),before={...label.style};
    label.events.onmouseover();
    p.settle();
    assert.deepEqual(label.style,before);
    label.events.onmouseout();
    p.settle();
    const d=p.output(p.d);
    assert.equal(label.style.position,"8px 3px 0px");
    assert.equal(d.style.position,"8px 23px 0px");
    assert.equal(d.style.height,"36px");
    assert.equal(d.style.width,"386px");
    assert.equal(d.style.textOverflow,"clip");
    assert.equal(label.style.textOverflow,"clip");
});

test("a shallow strip stays on one line and stale wrap probes cannot paint a new view",()=>{
    const p=headerFixture({height:26});
    p.metric(p.h,600,()=>36);
    p.settle();
    const label=p.output(p.h);
    assert.equal(label.style.whiteSpace,"nowrap");
    assert.equal(label.style.textOverflow,"ellipsis");
    p.header.actuallayoutheight=80;
    p.one();
    p.one();
    assert.ok(label.dead);
    assert.ok(p.created.some(q=>!q.dead && q.style.whiteSpace==="normal"));
    p.view.detail="other";
    p.h.panel.text="Different source";
    p.one([]);
    assert.equal(p.output(p.h),undefined);
    assert.ok(p.created.every(q=>q.dead));
    assert.notEqual(p.h.panel.style.opacity,"0");
});

test("crossing from a held description to a late heading keeps both hit boxes apart",()=>{
    const p=headerFixture({width:600,height:62,second:80});
    p.metric(p.h,300,w=>w>150?36:100);
    p.metric(p.d,70);
    p.settle([p.d]);
    const d=p.output(p.d);
    d.events.onmouseover();
    p.settle();
    const h=p.output(p.h);
    const layout=[h.style.position,d.style.position];
    d.events.onmouseout();
    h.events.onmouseover();
    p.settle();
    assert.deepEqual([h.style.position,d.style.position],layout);
    assert.ok(parseInt(h.style.position)+parseInt(h.style.width)<=parseInt(d.style.position));
    h.events.onmouseout();
    p.settle();
    assert.ok(parseInt(h.style.position)+parseInt(h.style.width)<=parseInt(d.style.position));
});
