// SPDX-License-Identifier: MPL-2.0
function createTranslatorControls($, root, role, onMode, onTarget, onRetry) {
    var preview = role === "preview", host, anchor, left, row, setup, caption, fill;
    var toggle, rail, thumb, pauseMark, arrow, state, hovered, picker, choice, recovery, parts;
    var ui = translatorUI($);
    var lastPaint = "", lastHint = "", width = 0, gap = 0;
    var ink = "#10130D", paper = "#FFEFD7", green = "#69E799";
    var shortLabels = Math.max(ui.original.length, ui.translated.length) <= 2;
    var fullWidth = shortLabels ? 122 : 162, narrowWidth = shortLabels ? 86 : 116;
    var compactWidth = 68, arrowWidth = 28;

    function live(p) { return !!p && p.IsValid(); }
    function find(p, id) { return live(p) ? p.FindChildTraverse(id) : null; }
    function child(p, name) {
        if (!live(p)) return null;
        var matches = p.FindChildrenWithClassTraverse(name);
        if (matches && matches.length > 1)
            matches = matches.filter(function (q) { return live(q) && q.visible && measure(q); });
        return matches && matches.length === 1 ? matches[0] : null;
    }
    function toolbar(build, id) {
        var first = find(build, id), container = live(first) && first.GetParent();
        if (!live(container)) return null;
        // Redraws can leave the old sibling attached under the same ID.
        var found = null;
        for (var i = 0; i < container.GetChildCount(); i++) {
            var p = container.GetChild(i);
            if (!live(p) || p.id !== id || !p.visible || !measure(p)) continue;
            if (found) return null;
            found = p;
        }
        return found;
    }
    function measure(p) {
        var w = p.actuallayoutwidth, scale = p.actualuiscale_x || 1;
        return w > 0 && w < 100000 && scale > 0 ? Math.round(w / scale) : 0;
    }
    function locate(view) {
        // A retired toolbar can still pass IsValid while a new one owns
        // the shop. Bind to the same subtree the reader just verified.
        var build = preview ? view && view.details || find(root, "BuildDetails") :
            view && view.selected || find(find(root, "CitadelHudHeroShop"), "ShopModsSelectedBuild");
        host = toolbar(build, preview ? "ControlArea" : "ControlButtons");
        anchor = preview ? find(host, "BuildOptionButton") : child(host, "InfoIcon");
        left = preview ? child(host, "ExtraInfo") : child(live(host) && host.GetParent(), "BuildHeaderContainer");
        if (!preview && !left) left = child(build, "BuildHeaderContainer");
    }
    function leave() {
        var old = hovered;
        hovered = null;
        lastHint = "";
        if (live(old)) {
            old.style.brightness = "1";
            if ($.DispatchEvent) $.DispatchEvent("UIHideTextTooltip", old);
        }
    }
    function hide() {
        state = null;
        lastPaint = "";
        if (live(row) && row.visible) row.visible = false;
        if (picker) picker.close();
        leave();
    }
    function hint(button) {
        if (button === arrow.button) return ui.settings;
        if (button === choice.button) return state.failed ? ui.retry : ui.choose;
        var text = state.translated ? ui.showOriginal : ui.showTranslation;
        if (state.count >= 0) {
            var count = String(state.count) + (state.total > 0 ? "/" + state.total : "");
            text += "\n" + ui.translatedCount.replace("{count}", count);
        }
        if (state.failed) return text + "\n" + ui.setupError;
        return text + (state.cacheOnly || state.locked ? "\n" + ui.savedOnly : "");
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
    function button(id, size, activate) {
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
        return { button: p, label: label(p, size, "BT" + id + "Label") };
    }
    function shape(owner, id) {
        var p = $.CreatePanel("Panel", owner, id);
        p.hittest = p.hittestchildren = false;
        p.style.verticalAlign = "center";
        p.style.borderRadius = "12px";
        return p;
    }
    function showSwitch(w, paused) {
        // One hit target, including the label. Never shift the options
        // button when the displayed mode changes or a result arrives.
        var full = width === fullWidth, compact = width === compactWidth;
        var small = width === 86, size = small ? 16 : 20;
        var span = small ? 27 : 36, inset = full ? 10 : 6;
        var offset = inset + span + (small ? 3 : shortLabels ? 8 : 5);
        var on = state.translated;
        toggle.button.style.width = w + "px";
        rail.style.width = span + "px";
        rail.style.height = size + "px";
        rail.style.marginLeft = inset + "px";
        rail.style.backgroundColor = on ? green : "#566067";
        thumb.style.width = thumb.style.height = (size - 6) + "px";
        thumb.style.marginLeft = (on ? span - size + 3 : 3) + "px";
        thumb.style.backgroundColor = on ? ink : paper;
        pauseMark.visible = !!paused;
        toggle.label.visible = !compact;
        if (!compact) {
            toggle.label.style.fontSize = full ? "16px" : "14px";
            toggle.label.style.marginLeft = offset + "px";
            toggle.label.style.width = (w - offset - (small ? 1 : 4)) + "px";
            toggle.label.style.color = on ? green : paper;
            toggle.label.text = on ? ui.translated : ui.original;
        }
    }
    function mount() {
        parts = null;
        row = $.CreatePanel("Panel", host, "BTTranslatorControls");
        row.visible = false;
        if (!preview) host.MoveChildBefore(row, anchor);
        row.style.flowChildren = "right";
        row.style.verticalAlign = "center";
        row.style.horizontalAlign = preview ? "right" : "left";
        row.style.backgroundColor = ink;
        row.style.borderRadius = "18px";
        row.style.height = preview ? "34px" : "36px";
        if (preview) row.style.marginBottom = "14px";
        row.hittest = true;
        toggle = button("View", 16, function () {
            // Update immediately so two clicks within one HUD tick cancel.
            state.translated = !state.translated;
            onMode(state.translated);
            paint();
        });
        toggle.label.style.horizontalAlign = "left";
        toggle.label.style.textAlign = "center";
        rail = shape(toggle.button, "BTRail");
        thumb = shape(rail, "BTThumb");
        pauseMark = label(thumb, 10, "BTPaused");
        pauseMark.style.color = green;
        pauseMark.text = "Ⅱ";
        function menu(choose) {
            if (!picker) picker=createLanguagePicker($,root,state.target,onTarget,{
                status:function(){return state;}, retry:onRetry
            });
            picker.setTarget(state.target);
            picker.open(choose);
        }
        choice = button("Language",14,function(){
            if(state.failed && state.canRetry)onRetry();
            else if(state.targetSelectable)menu(true);
        });
        arrow = button("Options",12,function(){menu(false);});
        var divider = shape(arrow.button, "BTDivider");
        divider.style.width = "1px";
        divider.style.height = "18px";
        divider.style.backgroundColor = "#FFEFD74D";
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
        caption.style.maxWidth = "90%";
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
        parts = [toggle.button, toggle.label, rail, thumb, pauseMark, choice.button, choice.label,
            arrow.button, arrow.label, recovery, setup, caption, track, fill];
    }
    function paint() {
        var ready = state.ready && !state.targetPending && !state.needsChoice;
        var selectable = !ready && !state.targetPending && (state.canRetry || (state.needsChoice && state.targetSelectable));
        var compact = width === compactWidth, progress = Math.round(Math.max(0,Math.min(1,state.progress || 0))*100);
        var paused = state.cacheOnly && state.translated && state.misses;
        var key=[width,gap,ready,selectable,progress,state.translated,state.locked,state.failed,state.canRetry,paused,state.targetPending,state.selectAnother].join("/");
        if(key===lastPaint && row.visible && (state.selectAnother ? recovery.visible :
                ready ? toggle.button.visible && arrow.button.visible :
                selectable ? choice.button.visible : setup.visible)) return;
        row.style.width=width+"px";
        row.style.marginRight=gap+"px";
        row.hittest = row.hittestchildren = !state.selectAnother;
        recovery.visible = !!state.selectAnother;
        if (state.selectAnother) {
            toggle.button.visible = choice.button.visible = arrow.button.visible = setup.visible = false;
            recovery.style.fontSize = compact ? "11px" : width === fullWidth ? "14px" : "12px";
            recovery.text = width === fullWidth ? ui.another : ui.anotherShort;
            row.visible = true;
            lastPaint=key;
            return;
        }
        setup.visible=!ready && !selectable;
        if(setup.visible) {
            caption.text = state.targetPending ? ui.changing : state.failed ? ui.unavailable :
                width < fullWidth ? ui.setup : ui.preparing;
            fill.GetParent().style.width = (width < fullWidth ? width - 22 : width - 18) + "px";
            fill.style.width = progress+"%";
        }
        var arrowSize = width === fullWidth ? arrowWidth : 20;
        toggle.button.visible = arrow.button.visible = !!ready;
        choice.button.visible = !!selectable;
        if (ready) {
            showSwitch(width-arrowSize, paused);
            arrow.button.style.width = arrowSize+"px";
            arrow.label.text = "▼";
        } else if (selectable) {
            choice.button.style.width = width+"px";
            choice.label.text = state.canRetry ? ui.retry : ui.language;
        }
        row.visible=true;
        lastPaint=key;
    }
    function update(next, view) {
        locate(view);
        if (!live(host) || !live(anchor) || !live(left) || !anchor.visible ||
                !measure(anchor) || !measure(host)) return hide();
        var mounted = live(row) && row.GetParent() === host && parts && parts.every(live);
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
            if (live(row)) row.DeleteAsync(0);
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
