// SPDX-License-Identifier: MPL-2.0
var BUILD_TRANSLATOR_LANGUAGES = /*LANGUAGE_CATALOG*/;
var BUILD_TRANSLATOR_UI = /*UI_CATALOG*/;
function translatorLocale($) {
    try { return String($.Language() || "").toLowerCase().replace(/_/g, "-"); } catch (_) { return ""; }
}
function translatorLanguageCode(raw) {
    var aliases = {
        english:"en", japanese:"ja", schinese:"zh", tchinese:"zh-TR", koreana:"ko", korean:"ko",
        russian:"ru", spanish:"es", latam:"es", portuguese:"pt", brazilian:"pt", thai:"th",
        turkish:"tr", danish:"da", vietnamese:"vi", indonesian:"id", french:"fr", german:"de",
        romanian:"ro", polish:"pl", swedish:"sv", ukrainian:"uk", dutch:"nl", italian:"it",
        norwegian:"nb", greek:"el", hungarian:"hu", bulgarian:"bg", finnish:"fi", czech:"cs",
        arabic:"ar", "zh-tw":"zh-TR", "zh-hant":"zh-TR", "zh-hk":"zh-TR"
    };
    if (Object.prototype.hasOwnProperty.call(aliases, raw)) return aliases[raw];
    if (/^zh-(hant|tw|hk|mo)(-|$)/.test(raw)) return "zh-TR";
    var code = raw.split("-")[0];
    for (var i=0; i<BUILD_TRANSLATOR_LANGUAGES.length; i++) {
        var item = BUILD_TRANSLATOR_LANGUAGES[i];
        if (raw === item.code.toLowerCase()) return item.code;
    }
    return BUILD_TRANSLATOR_LANGUAGES.some(function (item) { return item.code === code; }) ? code : "und";
}
function translatorGameLanguage($) {
    return translatorLanguageCode(translatorLocale($));
}
// Use the game's locale even after a player saves a different translation
// target. Both Spanish catalogs share one model target.
function translatorUI($) {
    var raw = translatorLocale($), key = translatorLanguageCode(raw);
    if (raw === "latam" || /^es-(419|ar|bo|cl|co|cr|cu|do|ec|gt|hn|mx|ni|pa|pe|pr|py|sv|uy|ve)(-|$)/.test(raw))
        key = "es-419";
    return Object.prototype.hasOwnProperty.call(BUILD_TRANSLATOR_UI, key) ?
        BUILD_TRANSLATOR_UI[key] : BUILD_TRANSLATOR_UI.en;
}

// Mount only on demand. The backdrop is a sibling of the card and consumes
// outside activation so dismissing an open menu cannot select a shop item.
function createLanguagePicker($, parent, currentCode, onTarget, actions) {
    var overlay, card, page = 0, perPage = 12, view = "", lifetime = 0;
    var ui = translatorUI($), language = BUILD_TRANSLATOR_LANGUAGES;
    function valid(p) { return p && p.IsValid(); }
    function make(type, owner, id, style) {
        var p = $.CreatePanel(type, owner, id);
        Object.keys(style).forEach(function (k) { p.style[k] = style[k]; });
        return p;
    }
    function label(owner, value, size, color) {
        var p = make("Label", owner, "", {verticalAlign:"center",horizontalAlign:"center",
            fontSize:size+"px",fontWeight:"bold",color:color||"#FFEFD7",whiteSpace:"nowrap",
            maxWidth:"93%",textOverflow:"shrink"});
        p.hittest = false;
        p.text = value;
        return p;
    }
    function note(owner, id, value, highlight) {
        // Keep the marker in its own column, including after soft wraps.
        var line=make("Panel",owner,id,{width:"100%",flowChildren:"right",marginTop:"6px"});
        line.hittest=line.hittestchildren=false;
        var marker=make("Label",line,"",{width:"21px",fontSize:"15px",fontWeight:"bold",
            color:highlight ? "#69E799" : "#AFC7CF",verticalAlign:"top"});
        marker.text="※";
        var body=make("Label",line,"",{width:"fill-parent-flow(1)",whiteSpace:"normal",
            fontSize:"15px",color:highlight ? "#FFEFD7" : "#D5DFE1",textAlign:"left"});
        body.text=value;
    }
    function button(owner, id, value, width, fn, selected) {
        var round = lifetime;
        var p = make("Button",owner,id,{width:width,height:"35px",margin:"2px",borderRadius:"4px",
            backgroundColor:selected ? "#69E799" : "#FFFFFF0C", opacity:fn ? "1" : "0.46"});
        p.hittest = true;
        label(p,value,16,selected ? "#0F201D" : "#FFEFD7");
        if (fn) {
            p.SetPanelEvent("onmouseover",function(){ if (valid(p)) p.style.brightness="1.45"; });
            p.SetPanelEvent("onmouseout",function(){ if (valid(p)) p.style.brightness="1"; });
            p.SetPanelEvent("onactivate",function(){ if(round===lifetime && active()) fn(); });
        }
        return p;
    }
    function active() { return valid(overlay) && overlay.visible && valid(card); }
    function close() {
        lifetime++;
        if (valid(overlay)) { overlay.visible=false; overlay.DeleteAsync(0); }
        overlay=card=null;
        view="";
    }
    function redraw(next) {
        if (!active()) return;
        lifetime++;
        view=next;
        card.RemoveAndDeleteChildren();
        var title = next==="languages" ? ui.picker : next==="confirm" ? ui.confirm : ui.settings;
        label(card,title,21).style.marginBottom="10px";
        var s=actions.status();
        if (!s) return close();
        if (next==="languages") {
            var row;
            for(var i=page*perPage; i<Math.min((page+1)*perPage, language.length); i++){
                if(i%2===0)row=make("Panel",card,"",{flowChildren:"right",horizontalAlign:"center"});
                (function (item) {
                    var caption=item.label===item.name ? item.name : item.label+"  ·  "+item.name;
                    button(row,"BTLang"+item.code.replace(/-/g,""),caption,"196px",function(){
                        close();
                        if(item.code!==currentCode) onTarget(item.code);
                    },item.code===currentCode);
                })(language[i]);
            }
            var nav=make("Panel",card,"",{flowChildren:"right",horizontalAlign:"center",marginTop:"8px"});
            button(nav,"BTPrevious","‹","56px",page>0 ? function(){page--;redraw("languages");} : null);
            button(nav,"BTDone",ui.close+"   "+(page+1)+" / "+Math.ceil(language.length/perPage),"276px",close);
            button(nav,"BTNext","›","56px",(page+1)*perPage<language.length ? function(){page++;redraw("languages");} : null);
            return;
        }
        if (next==="confirm") {
            label(card,ui.keep,14);
            button(card,"BTKeep",ui.cancel,"396px",close);
            button(card,"BTErase",ui.erase,"396px",function(){
                if(!actions.status() || !actions.status().canClear) return close();
                redraw("clearing");
                var epoch=lifetime;
                actions.clear(function(ok){ if(epoch===lifetime && active())redraw(ok?"cleared":"failed"); });
            });
            return;
        }
        if(next!=="main") {
            label(card,next==="clearing" ? ui.clearing : next==="cleared" ? ui.cleared : ui.clearError,16);
        } else {
            var selected=language.filter(function(x){return x.code===currentCode;})[0];
            button(card,"BTChoose",ui.target+"    "+(selected ? selected.label : "—")+"  ›","444px",function(){
                page=Math.max(0,Math.floor(language.indexOf(selected)/perPage));redraw("languages");
            });
            if(s.persisted===false && !s.needsChoice)
                label(card,ui.sessionOnly,14);
            button(card,"BTPractice",ui.practice+"    "+
                (s.cacheOnly ? ui.off : ui.on),"444px", s.locked || s.failed ? null : function(){
                    var state=actions.status(); close(); if(state && !state.locked && !state.failed)actions.cache(!state.cacheOnly);
                },!s.cacheOnly&&!s.locked);
            var help=make("Panel",card,"BTHelp",{flowChildren:"down",width:"438px",
                horizontalAlign:"center",marginBottom:"10px"});
            help.hittest=help.hittestchildren=false;
            note(help,"BTPerformance",ui.performance);
            note(help,"BTMatches",ui.matches);
            note(help,"BTQueue",ui.queue,true);
            note(help,"BTHover",ui.hover);
            button(card,"BTClear",ui.clear,"444px",s.canClear?function(){redraw("confirm");}:null);
            if(s.canRetry)button(card,"BTRetrySetup",ui.retry,"444px",function(){close();actions.retry();});
        }
        button(card,"BTClose",ui.close,"444px",close);
    }
    function open(choose) {
        if(active() || !valid(parent))return;
        overlay=make("Panel",parent,"",{ignoreParentFlow:"true",width:"100%",height:"100%",zIndex:"9800"});
        overlay.hittest=true;
        var bg=make("Button",overlay,"BTDismiss",{width:"100%",height:"100%",backgroundColor:"#0A101877"});
        bg.hittest=true;
        bg.SetPanelEvent("onactivate",close);
        card=make("Panel",overlay,"BTLanguageCard",{horizontalAlign:"center",verticalAlign:"center",
            backgroundColor:"#172330",border:"1px solid #B8D3CA55",borderRadius:"8px",
            padding:"16px",flowChildren:"down",width:"482px"});
        card.hittest=true;
        card.SetPanelEvent("oncancel",close);
        page=0;
        redraw(choose?"languages":"main");
    }
    function update(code) { if(currentCode!==code) { currentCode=code;close(); } }
    return {open:open,close:close,destroy:close,setTarget:update};
}
