// SPDX-License-Identifier: MPL-2.0
// The HUD owns the stock details mirror, popup manager and tooltip manager.
// No timers, panel writes, card scans or game actions in this reader.
function createDemandReader($, hud) {
    "use strict";
    var prefix = "#Citadel_HeroBuilds_";
    function live(p) { return !!p && p.IsValid(); }
    function has(p, c) { return live(p) && p.BHasClass(c); }
    function find(p, name) { return live(p) ? p.FindChildTraverse(name) : null; }
    function one(p, cls) {
        if (!live(p)) return null;
        var list = p.FindChildrenWithClassTraverse(cls);
        return list && list.length === 1 ? list[0] : null;
    }
    function value(s) {
        if (typeof s !== "string" || !s.trim() || /^(?:#Citadel_|\{[a-z]:)/i.test(s.trim())) return "";
        return s;
    }
    function raw(p) { return live(p) ? value(p.text) : ""; }
    function loc(p, key) { return live(p) ? value($.Localize(prefix + key, p)) : ""; }
    function number(s) {
        var groups = s.match(/[0-9]+/g);
        return groups && groups.length === 1 && !/[-+.]\s*\d/.test(s) &&
            /^(0|[1-9][0-9]*)$/.test(groups[0]) ? groups[0] : "";
    }
    function pair(p, labels) {
        var id = number(loc(p, "BuildID")), version = number(loc(p, "Version"));
        if (!id || id === "0" || !version) return "";
        if (labels && (number(raw(one(p, "BuildID"))) !== id ||
                number(raw(one(p, "Version"))) !== version)) return "";
        return id + "/" + version;
    }
    function size(p) {
        return live(p) && p.visible && p.actuallayoutheight > 0 && p.actuallayoutheight < 100000;
    }
    function position(p, selected) {
        if (!size(p) || typeof p.scrolloffset_y !== "number" || !(Math.abs(p.scrolloffset_y) < 1000000)) return "";
        var first = p.GetChildCount() && p.GetChild(0);
        var top = uiPoint(p).y, at = live(first) ? uiPoint(first).y : NaN;
        // A reopened list can retain a hidden first row at a sentinel coordinate.
        if (!(Math.abs(at) < 1000000) && live(selected) && selected.GetParent() === p) {
            at = uiPoint(selected).y;
        }
        if (!(Math.abs(top) < 1000000 && Math.abs(at) < 1000000)) return "";
        return [Math.round(top), Math.round(at - top), p.scrolloffset_y, p.actuallayoutheight].join("/");
    }
    function equipped(shop) {
        var mirror = find(hud, "BTIdentityOnly"), selected = find(shop, "ShopModsSelectedBuild");
        var title = raw(one(find(selected, "SelectedBuildOuter"), "SelectedBuildName"));
        return {current:pair(mirror, true), title:title, header:!!title && title === raw(one(mirror, "BuildName")),
            box:find(selected, "CategoryContainer"), selected:selected, mirror:mirror};
    }
    function view(shop, a) {
        if (!size(shop) || !has(shop, "gShopOpen") || has(shop, "gEditingBuilds")) return null;
        var manager = find(hud, "PopupManager");
        if (!live(manager)) return null;
        var popups = manager.FindChildrenWithClassTraverse("PopupPanel");
        if (!popups) return null;
        var shown = popups.filter(function (p) { return live(p) && p.visible && !has(p, "Hidden"); });
        // A closed browser can remain mounted before or alongside its
        // replacement. A hidden selector cannot own the current selection.
        if (!shown.length) {
            if (has(shop, "gBrowsingBuilds") || !has(shop, "showingFavorites")) return null;
            var leftover = find(manager, "HeroBuildSelector");
            if (live(leftover)) {
                var parent = leftover, depth = 0;
                while (live(parent) && parent !== manager && parent.paneltype !== "PopupBuildBrowser" && depth++ < 8)
                    parent = parent.GetParent();
                if (!live(parent) || parent.paneltype !== "PopupBuildBrowser" || popups.indexOf(parent) < 0) return null;
            }
            var pos = position(a.box);
            return {owner:"active", root:hud, selected:a.selected, area:a.box, box:a.box, details:a.mirror,
                current:a.current, detail:a.current, header:a.header, title:a.title,
                position:pos, offset:pos ? a.box.scrolloffset_y : 0, loading:false,
                ready:!!(pos && a.current && a.header && live(a.selected) && a.selected.visible)};
        }
        if (shown.length !== 1 || shown[0].paneltype !== "PopupBuildBrowser") return null;
        var root = find(shown[0], "HeroBuildSelector");
        if (!live(root) || !root.visible) return null;
        var v = {owner:"preview", root:root, popup:shown[0], loading:has(root, "BuildsLoading"), ready:false,
            current:a.current, header:a.header};
        if (v.loading) return v;
        var list = find(root, "HeroBuildList"), row = one(list, "Selected");
        var detail = find(root, "BuildDetails"), area = find(detail, "BuildDetails_Overview");
        var box = find(find(area, "ShopModsBuild"), "CategoryContainer");
        var id = pair(detail, true), rowId = pair(row, false);
        var title = raw(one(row, "BuildName")), summary = loc(row, "BuildDescription");
        var p = position(area), l = position(list, row);
        v.row = row;
        v.list = list;
        v.details = detail;
        v.area = area;
        v.box = box;
        v.detail = id;
        v.title = title;
        v.rowSummary = summary;
        v.marked = has(row, "ActiveBuild");
        v.paired = !!rowId && rowId === id;
        v.rowConflict = !!rowId && rowId !== id;
        v.position = p && l ? p + ":" + l : "";
        v.offset = p ? area.scrolloffset_y : 0;
        var mounted = v.position && live(row) && row.GetParent() === list && live(box) && id && title;
        var detailTitle = raw(one(detail, "BuildName"));
        // A title mismatch alone could be a late reply for any row. Only
        // recognize the exact equipped title and version still on screen.
        v.carriesEquipped = !!(mounted && !rowId && !v.marked && a.header && id === a.current &&
            detailTitle === a.title && title !== detailTitle);
        v.ready = !!(mounted && title === detailTitle && (!rowId || v.paired) &&
            (!summary || summary === raw(one(detail, "BuildDescription"))));
        return v;
    }
    // Revoke an existing drawing between scheduler samples. Never use this
    // cheaper check to authorize a selection, a cache hit or an engine call.
    function previewLoss(v) {
        if (!live(v.popup) || !v.popup.visible || has(v.popup, "Hidden") ||
                !live(v.root) || !v.root.visible || has(v.root, "BuildsLoading") ||
                !live(v.box) || !live(v.details) || !live(v.list)) return "closed";
        if (!has(v.row, "Selected") || v.row.GetParent() !== v.list ||
                has(v.row, "ActiveBuild") !== v.marked) return "row";
        var area = position(v.area), list = position(v.list, v.row);
        if (!area || !list) return "layout";
        if (area + ":" + list !== v.position) {
            // A recycled selection can change details during the same wheel
            // event. Only the original row and revision may ride the scroll.
            if (pair(v.details, true) !== v.detail || pair(v.row, false) !== (v.paired ? v.detail : "") ||
                    raw(one(v.row, "BuildName")) !== v.title || raw(one(v.details, "BuildName")) !== v.title ||
                    loc(v.row, "BuildDescription") !== v.rowSummary) return "detail";
            return "scroll";
        }
        return "";
    }
    function tooltipGone() {
        // A closed shop can still have a fading tooltip. Inspect only the
        // visibility list while waiting for it to disappear, never its text.
        var manager = find(hud, "TooltipManager");
        var visible = live(manager) && manager.FindChildrenWithClassTraverse("TooltipVisible");
        return !!visible && visible.length === 0;
    }
    function note() {
        var manager = find(hud, "TooltipManager");
        // Only a positive absence retires a dismissal veto. A partial layout
        // or two fading tooltips must not masquerade as a new pointer entry.
        if (!live(manager)) return undefined;
        var visible = manager.FindChildrenWithClassTraverse("TooltipVisible");
        if (!visible || visible.some(function (p) { return !live(p); })) return undefined;
        // A single card can show extra tooltip panels at the same time.
        // Only a unique item detail under this manager can own an annotation.
        var items = visible.filter(function (p) { return p.paneltype === "CitadelTooltipModDetails"; });
        if (!visible.length) return null;
        if (items.length !== 1 || items[0].GetParent() !== manager) return undefined;
        var tip = items[0];
        var outer = find(tip, "PrimaryTooltipContainer");
        if (!live(outer) || outer.GetParent() !== tip) return undefined;
        var item = raw(find(outer, "ModName")), notes = one(outer, "NotesContainer");
        var label = one(notes, "ModifiesLabel"), source = raw(label);
        if (!item || !source || !uiInput(source) || !size(label) ||
                $.Localize("#Citadel_Item_Build_Annotation", label) !== source) return undefined;
        for (var p = label, i = 0; live(p) && i < 24; p = p.GetParent(), i++) {
            if (has(p, "HasAnnotation")) return {kind:"note", panel:label, item:item, source:source, order:0};
            if (p === tip) break;
        }
        return undefined;
    }
    // Collect only the native text fields. Each read has a cap independent
    // of the number and complexity of item cards in the same category.
    function mounted(box) {
        var all = [];
        function add(panel, kind, order) {
            var source = raw(panel);
            if (uiInput(source)) all.push({panel:panel, kind:kind, order:order, source:source});
        }
        if (live(box)) {
            for (var i = 0; i < Math.min(box.GetChildCount(), 80); i++) {
                var h = find(box.GetChild(i), "BuildCategoryHeader");
                if (!live(h)) continue;
                add(find(h, "BuildCategoryName"), "heading", i + 1);
                add(one(h, "CategoryDescription"), "description", i + 1);
            }
        }
        return all;
    }
    function visibleFields(v) { return uiVisibleFields(v.area, v.box, v.owner === "preview", raw); }
    function fields(v, direction) {
        var visible = visibleFields(v);
        var rest = [], near = [], top = uiPoint(v.area).y, bottom = top + v.area.actuallayoutheight;
        mounted(v.box).forEach(function (f) {
            if (!size(f.panel) || visible.some(function (x) { return x.panel === f.panel; })) return;
            var pos = uiPoint(f.panel), end = pos.y + f.panel.actuallayoutheight;
            if (!(Math.abs(pos.x) < 100000 && Math.abs(pos.y) < 100000)) return;
            f.distance = direction < 0 ? top - end : pos.y - bottom;
            if (f.distance >= 0 && f.distance <= v.area.actuallayoutheight) near.push(f);
            rest.push(f);
        });
        near.sort(function (a,b) { return a.distance - b.distance || a.order - b.order; });
        near = near.slice(0, 4);
        return {visible:visible, near:near, background:v.owner === "active" ?
            rest.filter(function (f) { return near.indexOf(f) < 0; }) : []};
    }
    return {equipped:equipped, view:view, previewLoss:previewLoss, note:note, fields:fields, mounted:mounted,
        visibleFields:visibleFields, tooltipGone:tooltipGone};
}
