// SPDX-License-Identifier: MPL-2.0
function createTranslatorControls($, root, role, onMode, onCache, onTarget, onClear, onRetry) {
    var preview = role === "preview", host, anchor, left, row, setup, caption, fill;
    var original, translated, arrow, state, hovered, picker, choice, recovery;
    var ja = translatorGameLanguage($) === 'ja';
    function t(en,jp) { return ja ? jp : en; }
    var lastPaint = "", lastHint = "", width = 0, gap = 0;
    var ink = "#10130D", paper = "#FFEFD7", green = "#69E799";
    var fullWidth = 152, narrowWidth = 86, compactWidth = 68, arrowWidth = 28;

    function live(p) { return !!p && p.IsValid(); }
    function find(p, id) { return live(p) ? p.FindChildTraverse(id) : null; }
    function child(p, name) {
        if (!live(p)) return null;
        var matches = p.FindChildrenWithClassTraverse(name);
        return matches && matches.length === 1 ? matches[0] : null;
    }
    function measure(p) {
        var w = p.actuallayoutwidth, scale = p.actualuiscale_x || 1;
        return w > 0 && w < 100000 && scale > 0 ? Math.round(w / scale) : 0;
    }
    function locate() {
        if (preview) {
            host = find(find(root, "BuildDetails"), "ControlArea");
            anchor = find(host, "BuildOptionButton");
            left = child(host, "ExtraInfo");
        } else if (role === "hud") {
            var shop = find(root, "CitadelHudHeroShop");
            var build = find(shop, "ShopModsSelectedBuild");
            host = find(build, "ControlButtons");
            anchor = child(host, "InfoIcon");
            left = child(build, "BuildHeaderContainer");
        }
    }
    function leave() {
        if (live(hovered)) {
            hovered.style.brightness = "1";
            if ($.DispatchEvent) $.DispatchEvent("UIHideTextTooltip", hovered);
        }
        hovered = null;
        lastHint = "";
    }
    function hide() {
        leave();
        state = null;
        if (picker) picker.close();
        lastPaint = "";
        if (live(row) && row.visible) row.visible = false;
    }
    function hint(button) {
        if (button === arrow.button) return t("Translation settings","翻訳設定");
        if (button === choice.button) return state.failed ? t("Setup failed. Retry","準備に失敗しました。再試行") :
            t("Choose the translation language","翻訳先の言語を選択");
        var text = (width === compactWidth ? !state.translated : button === translated.button) ?
            t("Show translations","訳文を表示") : t("Read original","原文を表示");
        if (state.count >= 0) text += "  " + state.count + (state.total > 0 ? "/" + state.total : "") + t(" translated","件 翻訳済み");
        if (state.failed) return text + t("\nSetup failed. Retry in settings.","\n準備失敗。翻訳設定から再試行できます。");
        if (state.locked) return text + t("\nNew translations paused in matches","\n試合中は新規翻訳を停止中");
        return text + (state.cacheOnly ? t("\nSaved translations only","\n保存済みの訳だけを表示") : "");
    }
    function enabled() { return !!state && !state.selectAnother && !state.targetPending && (state.ready || state.canRetry || (state.needsChoice && state.targetSelectable)); }
    function refreshHint() {
        if (!hovered) return;
        if (!enabled() || !live(hovered) || !hovered.visible || hovered.GetParent() !== row) return leave();
        var text = hint(hovered);
        if (text === lastHint) return;
        lastHint = text;
        if ($.DispatchEvent) $.DispatchEvent("UIShowTextTooltip", hovered, text);
    }
    function label(parent, size, id) {
        var p = $.CreatePanel("Label", parent, id || "");
        p.hittest = false;
        p.style.horizontalAlign = "center";
        p.style.verticalAlign = "center";
        p.style.fontWeight = "bold";
        p.style.fontSize = size + "px";
        p.style.color = paper;
        p.style.whiteSpace = "nowrap";
        p.style.textOverflow = "shrink";
        return p;
    }
    function segment(id, size, activate) {
        var p = $.CreatePanel("Button", row, "BT" + id);
        p.style.height = "100%";
        p.hittest = true;
        p.SetPanelEvent("onactivate", function () {
            if (enabled() && live(p) && p.visible && row.visible && p.GetParent() === row) {
                leave();
                activate();
            }
        });
        p.SetPanelEvent("onmouseover", function () {
            if (!enabled() || !p.visible || p.GetParent() !== row) return;
            leave();
            hovered = p;
            p.style.brightness = "1.35";
            refreshHint();
        });
        p.SetPanelEvent("onmouseout", function () { if (p === hovered) leave(); });
        return { button: p, label: label(p, size) };
    }
    function mount() {
        row = $.CreatePanel("Panel", host, "BTTranslatorControls");
        row.visible = false;
        if (!preview) host.MoveChildBefore(row, anchor);
        row.style.flowChildren = "right";
        row.style.verticalAlign = "center";
        row.style.horizontalAlign = preview ? "right" : "left";
        row.style.backgroundColor = ink;
        row.style.borderRadius = preview ? "2px" : "18px";
        row.style.height = preview ? "34px" : "36px";
        if (preview) row.style.marginBottom = "14px";
        row.hittest = true;
        original = segment("Original", 17, function () { onMode(false); });
        translated = segment("Translated", 17, function () {
            onMode(width === compactWidth ? !state.translated : true);
        });
        function menu(choose) {
            if (!picker) picker=createLanguagePicker($,root,state.target,onTarget,{
                status:function(){return state;}, cache:onCache, clear:onClear, retry:onRetry
            });
            picker.setTarget(state.target);
            picker.open(choose);
        }
        choice = segment("Language",14,function(){
            if(state.failed && state.canRetry)onRetry();
            else if(state.targetSelectable)menu(true);
        });
        arrow = segment("Options",12,function(){menu(false);});
        recovery = label(row, 14, "BTSelectAnother");
        recovery.style.width = "100%";
        recovery.style.whiteSpace = "normal";
        recovery.style.textAlign = "center";
        recovery.style.color = "#FFEFD7B0";
        recovery.visible = false;
        setup = $.CreatePanel("Panel", row, "BTPreparing");
        setup.hittest = false;
        setup.style.width = "100%";
        setup.style.height = "100%";
        caption = label(setup, 15);
        caption.style.marginBottom = "4px";
        var track = $.CreatePanel("Panel", setup, "");
        track.hittest = false;
        track.style.horizontalAlign = "center";
        track.style.verticalAlign = "bottom";
        track.style.marginBottom = "4px";
        track.style.height = "2px";
        track.style.backgroundColor = "#FFEFD740";
        fill = $.CreatePanel("Panel", track, "BTProgress");
        fill.hittest = false;
        fill.style.height = "100%";
        fill.style.backgroundColor = green;
    }
    function show(part, visible, w, text, active) {
        part.button.visible = visible;
        if (!visible) return;
        part.button.style.width = w + "px";
        part.button.style.backgroundColor = active ? green : ink;
        part.label.style.color = active ? ink : paper;
        part.label.text = text;
    }
    function paint() {
        var ready = state.ready && !state.targetPending && !state.needsChoice;
        var selectable = !ready && !state.targetPending && (state.canRetry || (state.needsChoice && state.targetSelectable));
        var compact = width === compactWidth, progress = Math.round(Math.max(0,Math.min(1,state.progress || 0))*100);
        var paused = state.cacheOnly && state.translated && state.misses;
        var key=[width,gap,ready,selectable,progress,state.translated,state.locked,state.failed,state.canRetry,paused,state.targetPending,state.selectAnother].join("/");
        if(key===lastPaint)return;
        lastPaint=key;
        row.style.width=width+"px";
        row.style.marginRight=gap+"px";
        row.hittest = row.hittestchildren = !state.selectAnother;
        recovery.visible = !!state.selectAnother;
        if (state.selectAnother) {
            original.button.visible = translated.button.visible = choice.button.visible = arrow.button.visible = setup.visible = false;
            recovery.style.fontSize = compact ? "11px" : width === fullWidth ? "14px" : "12px";
            recovery.text = width === fullWidth ? t("Select another build","別のビルドを選択") :
                compact ? t("Select\nanother build","別のビルド\nを選択") : t("Select\nanother build","別のビルドを\n選択");
            row.visible = true;
            return;
        }
        setup.visible=!ready && !selectable;
        if(setup.visible) {
            caption.text = state.targetPending ? t("Changing…","切替中") : state.failed ? t("Unavailable","準備失敗") :
                width < fullWidth ? t("Setup…","準備中") : t("Preparing translator","翻訳ツールを準備中");
            fill.GetParent().style.width = width < fullWidth ? "46px" : "135px";
            fill.style.width = progress+"%";
        }
        var arrowSize = width === fullWidth ? arrowWidth : 20;
        var w = width-arrowSize;
        original.label.style.fontSize = translated.label.style.fontSize = width === narrowWidth ? "14px" : "16px";
        var full = width === fullWidth;
        show(original,ready && !compact,w/2,t(full?"Original":"Orig.","原文"),!state.translated);
        show(translated,ready,compact?w:w/2,compact&&!state.translated?t("Orig.","原文"):t(full?"Translated":"Trans.","翻訳"),state.translated);
        show(choice,selectable,width,state.canRetry?t("Retry setup","準備を再試行"):t("Language","翻訳先を選択"),false);
        show(arrow,ready,arrowSize,paused?"Ⅱ":"▼",false);
        arrow.label.style.color=paused?green:paper;
        row.visible=true;
    }
    function update(next) {
        if (!live(host) || !live(anchor) || !live(left)) locate();
        if (!live(host) || !live(anchor) || !live(left) || !anchor.visible ||
                !measure(anchor) || !measure(host)) return hide();
        var mounted = live(row) && row.GetParent() === host;
        // The preview has overlapping left/right aligned panels. The active
        // build has a flexible title followed by a right-flowing button group.
        var available;
        if (preview) {
            var options = anchor.GetParent();
            if (!live(options) || options.GetParent() !== host || !measure(options)) return hide();
            gap = measure(options) + 8;
            available = measure(host) - (left.visible ? measure(left) : 0) - gap - 6;
        } else {
            if (anchor.GetParent() !== host || !host.MoveChildBefore) return hide();
            gap = 4;
            // Preserve at least 360 logical pixels for the title and its tags.
            available = measure(left) + (mounted && row.visible ? measure(row) + gap : 0) - 360 - gap;
        }
        if (available < compactWidth) return hide();
        // Rounding on fractional UI scales can move a boundary by a pixel.
        var slack = mounted && row.visible && width === compactWidth ? 4 : 0;
        width = available >= fullWidth + slack ? fullWidth : available >= narrowWidth + slack ? narrowWidth : compactWidth;
        if (!mounted) {
            hide();
            mount();
        }
        state = next;
        if (picker) {
            if (state.selectAnother) picker.close();
            else {
                picker.setTarget(state.target);
                if (state.targetPending) picker.close();
            }
        }
        paint();
        refreshHint();
    }
    return { update: update, hide: hide };
}
