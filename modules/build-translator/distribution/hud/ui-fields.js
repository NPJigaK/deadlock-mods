// SPDX-License-Identifier: MPL-2.0
function uiPoint(panel) {
    var pos = panel.GetPositionWithinWindow();
    return { x:pos.x === undefined ? pos[0] : pos.x, y:pos.y === undefined ? pos[1] : pos.y };
}

function uiInput(text) {
    if (!text || !text.trim() || text.length > 1200 || /<\||[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text) ||
            !/[^\s0-9\u0020-\u0040\u005b-\u0060\u007b-\u00bf\u2000-\u206f\u3000-\u303f]/.test(text) || /^\s*\/\w+\s*$/.test(text)) return false;
    try { return encodeURIComponent(text).length <= 10800; } catch (_) { return false; }
}

// Only a card with no items can display text past its native header.
// Look at direct children so a nested item cannot supply either panel.
function uiProseOverlay(header) {
    var category = header.GetParent(), mods, overlay;
    if (!category || !category.IsValid() || !category.visible ||
        category.actuallayoutheight <= header.actuallayoutheight) return;
    for (var i = 0; i < category.GetChildCount(); i++) {
        var p = category.GetChild(i);
        if (p.id === "ModsContainer") mods = p;
        else if (p.id === "Overlay") overlay = p;
        else if (p !== header && p.visible && p.actuallayoutwidth > 0 && p.actuallayoutheight > 0) return;
    }
    if (mods && mods.IsValid() && !mods.GetChildCount() && overlay && overlay.IsValid() &&
        overlay.visible && overlay.actuallayoutheight > 0 && overlay.actuallayoutwidth > 0) return overlay;
}

function uiVisibleFields(area, box, preview, raw) {
    var result = [], groups = [];
    function valid(p) { return p && p.IsValid() && p.visible && p.actuallayoutheight > 0; }
    if (!valid(area)) return result;
    var top = uiPoint(area).y, bottom = top + area.actuallayoutheight;
    function one(parent, cls) {
        var labels = parent.FindChildrenWithClassTraverse(cls);
        return labels && labels.length === 1 ? labels[0] : null;
    }
    function add(panel, kind, order, strip) {
        if (!valid(panel)) return;
        var pos = uiPoint(panel);
        if (Math.abs(pos.x) >= 100000 ||
            !strip && !(pos.y < bottom && pos.y + panel.actuallayoutheight > top)) return;
        var source = raw(panel);
        if (uiInput(source)) result.push({panel:panel, kind:kind, source:source, order:order});
    }
    if (preview) add(one(area, "BuildDescription"), "overview", 0);
    if (valid(box)) {
        for (var i = 0; i < Math.min(80, box.GetChildCount()); i++) {
            var parent = box.GetChild(i);
            if (!valid(parent)) continue;
            var header = parent.FindChildTraverse("BuildCategoryHeader");
            if (!valid(header)) continue;
            var pos = uiPoint(header);
            if (pos.y >= bottom) continue;
            // A wrapped translation can still be on screen after the
            // source baseline or even the whole heading has scrolled off.
            if (pos.y + header.actuallayoutheight <= top) {
                if (pos.y + parent.actuallayoutheight <= top) continue;
                var overlay = uiProseOverlay(header);
                if (!overlay || uiPoint(overlay).y + overlay.actuallayoutheight <= top) continue;
            }
            groups.push({x:Math.round(pos.x), y:Math.round(pos.y), header:header, index:i + 1});
        }
    }
    groups.sort(function (a,b) { return a.y - b.y || a.x - b.x || a.index - b.index; });
    groups.forEach(function (group) {
        add(group.header.FindChildTraverse("BuildCategoryName"), "heading", group.index, true);
        add(one(group.header, "CategoryDescription"), "description", group.index, true);
    });
    return result;
}

// Keep rows one viewport beyond either edge. The single overview can stay
// mounted for the entire view. Clipped labels never add work or hit counts.
function uiClipped(panel, area, keepDistant) {
    if (!area || !area.IsValid() || !area.visible || !panel || !panel.IsValid() || !panel.visible) return false;
    var point = uiPoint(panel), y = point.y - uiPoint(area).y, h = area.actuallayoutheight;
    var end = y + panel.actuallayoutheight;
    return Math.abs(point.x) < 100000 && h > 0 && end > y &&
        (end <= 0 && (keepDistant || end > -h) || y >= h && (keepDistant || y < 2*h));
}

// The renderer can serialize zero with a fractional part. An empty inline
// value means the game has restored its own stylesheet and owns the field.
function uiOpacityHidden(value) {
    return value === 0 || (typeof value === "string" && value.trim() !== "" && Number(value) === 0);
}

// Retain only an unrestored native handle and its old opacity across
// teardown. A temporarily unreadable panel must not strand other rows.
function uiTextCovers() {
    var pending = [], retiring = [];
    function restore(mask) {
        try {
            if (mask.source.IsValid() && uiOpacityHidden(mask.source.style.opacity))
                mask.source.style.opacity = mask.opacity;
            return true;
        } catch (_) { return false; }
    }
    function retry() {
        if (pending.length) pending = pending.filter(function (mask) { return !restore(mask); });
        if (retiring.length) retiring = retiring.filter(function (p) { return !uiDiscardPanel(p); });
    }
    function discard(p) {
        if (!uiDiscardPanel(p) && retiring.indexOf(p) < 0) retiring.push(p);
    }
    function release(entry) {
        var mask = entry.mask;
        entry.mask = null;
        if (mask && !restore(mask)) pending.push(mask);
    }
    function show(entry, source, fallback, opacity) {
        if (!entry.label || entry.mask && uiOpacityHidden(source.style.opacity)) return;
        var label = entry.label;
        // Panorama lays out a newly created label on a later frame.
        // Leave the original readable until the replacement has an area.
        if (!label.visible || !label.text.trim() || !(label.actuallayoutwidth > 0 && label.actuallayoutheight > 0) ||
                pending.some(function (mask) { return mask.source === source; })) {
            label.style.opacity = "0";
            return;
        }
        var old = source.style.opacity;
        label.style.opacity = opacity;
        entry.mask = {source:source, opacity:old || fallback};
        source.style.opacity = "0";
    }
    return {show:show, release:release, retry:retry, discard:discard};
}

function uiTranslationIntact(entry) {
    var label = entry.label;
    return label && label.IsValid() && label.visible && !!label.text.trim() &&
        (!entry.mask || (label.actuallayoutwidth > 0 && label.actuallayoutheight > 0 &&
            !uiOpacityHidden(label.style.opacity)));
}

function uiDiscardPanel(p) {
    // Panorama may reject either operation during a popup change.
    if (!p) return true;
    try { if (!p.IsValid()) return true; } catch (_) {}
    try { p.visible = false; } catch (_) {}
    try { p.DeleteAsync(0); return true; } catch (_) {}
    try { p.style.opacity = "0"; p.hittest = false; } catch (_) {}
    return false;
}

// Native labels stay in flow, preserving hit targets and scroll height.
function uiPaintLayer($) {
    var covers = uiTextCovers();
    var layers = [], ring, ringParent, ringSource, ringPosition, ringField, ringSize;
    function valid(p) { return p && p.IsValid(); }
    function bound(panel, source) {
        return valid(panel) && panel.visible && panel.actuallayoutwidth > 0 && panel.actuallayoutheight > 0 &&
            (source === undefined || panel.text === source);
    }
    function remove(layer) {
        covers.release(layer);
        covers.discard(layer.label);
    }
    function stop() {
        covers.discard(ring);
        ring = ringParent = ringSource = ringPosition = ringField = ringSize = null;
    }
    function clear() {
        covers.retry();
        layers.forEach(remove);
        layers = [];
        stop();
    }
    function mount(type, parent) {
        var p = $.CreatePanel(type, parent, "");
        p.hittest = false;
        p.hittestchildren = false;
        p.style.ignoreParentFlow = "true";
        p.style.horizontalAlign = "left";
        p.style.verticalAlign = "top";
        return p;
    }
    function geometry(panel, parent) {
        var a = uiPoint(panel), b = uiPoint(parent);
        var sx = parent.actualuiscale_x || 1, sy = parent.actualuiscale_y || sx;
        // Siblings inherit parent scrolling. Undo it once when converting a
        // window point to a local position, before converting to UI units.
        var offset = parent.scrolloffset_y || 0;
        return { left:Math.round((a.x - b.x) / sx), top:Math.round((a.y - b.y - offset) / sy),
            windowTop:Math.round((a.y - b.y) / sy),
            w:Math.round(panel.actuallayoutwidth / sx), h:Math.round(panel.actuallayoutheight / sy) };
    }
    function draw(field) {
        var native = field.panel;
        if (!field.translation || !bound(native, field.source)) return;
        var parent = native.GetParent();
        if (!valid(parent)) return;
        var g = geometry(native, parent);
        if (!(g.w > 0 && g.h > 0 && Math.abs(g.left) < 100000 && Math.abs(g.top) < 100000)) return;
        var p = mount("Label", parent);
        var heading = field.kind === "heading", overview = field.kind === "overview";
        var note = field.kind === "note";
        p.style.position = (g.left - (overview ? 10 : 0)) + "px " + (g.top - (overview ? 10 : 0)) + "px 0px";
        p.style.width = g.w + "px";
        p.style.height = g.h + "px";
        p.style.fontSize = (note ? 13 : overview ? 18 : heading ? 16 : 15) + "px";
        p.style.fontWeight = heading ? "bold" : "semi-bold";
        p.style.color = "#FFEFD7";
        p.style.textOverflow = "shrink";
        p.text = field.translation;
        layers.push({ source:native, label:p, parent:parent, box:g, text:field.source,
            fallback:heading || note ? "1" : overview ? "0.7" : "0.6",
            opacity:heading || note ? "1" : overview ? "0.78" : "0.65",
            kind:field.kind, translation:field.translation });
    }
    function attached(old) {
        return bound(old.source, old.text) && valid(old.parent) && uiTranslationIntact(old) &&
            old.source.GetParent() === old.parent && old.label.GetParent() === old.parent;
    }
    function placed(old, scrolling) {
        if (!attached(old)) return false;
        var g = geometry(old.source, old.parent), prev = old.box;
        // The native label and its sibling already scroll together. Its
        // window Y and the parent's offset can update on different ticks.
        if (prev.left !== g.left || prev.w !== g.w || prev.h !== g.h) return false;
        if (old.kind !== "overview") return prev.top === g.top;
        // Confirm a new inset twice after motion before replacing a good
        // anchor. A delayed offset can outlast a stationary sample.
        if (scrolling || prev.top === g.top) old.pendingTop = undefined;
        else if (old.pendingTop === g.top) return false;
        else old.pendingTop = g.top;
        return true;
    }
    function stale() {
        if (ringField && (!valid(ring) || !valid(ringParent) || !bound(ringSource, ringField.source) ||
                ring.GetParent() !== ringParent || ringSource.GetParent() !== ringField.parent)) return true;
        for (var i = 0; i < layers.length; i++) if (!attached(layers[i])) return true;
        return false;
    }
    function paint(fields, busy, area, scrolling) {
        covers.retry();
        for (var i = layers.length - 1; i >= 0; i--) {
            var old = layers[i];
            var keep = placed(old, scrolling) && (fields.some(function (f) {
                return f.panel === old.source && f.kind === old.kind && f.source === old.text &&
                    f.translation === old.translation;
            }) || old.kind === "overview" && uiClipped(old.source, area, true));
            if (!keep) remove(layers.splice(i, 1)[0]);
        }
        fields.forEach(function (f) {
            // A first placement also needs a consistent coordinate pair.
            if (scrolling && f.kind === "overview") return;
            if (!layers.some(function (p) { return f.panel === p.source; })) draw(f);
        });
        layers.forEach(function (entry) {
            covers.show(entry, entry.source, entry.fallback, entry.opacity);
        });
        if (!busy || !bound(busy.panel, busy.source) || !valid(busy.panel.GetParent()) ||
                layers.some(function (old) { return old.source === busy.panel; })) { stop(); return; }
        var panel = busy.panel, parent = panel.GetParent(), g = geometry(panel, parent);
        var note = busy.kind === "note", overview = busy.kind === "overview";
        var side = note ? 15 : overview ? 13 : 11;
        if (note && g.left <= side) {
            // The label can fill NotesContainer. Use the containing tooltip's gutter in that case.
            for (var p = parent.GetParent(), n = 0; valid(p) && n < 24; p = p.GetParent(), n++) {
                if (p.id !== "PrimaryTooltipContainer") continue;
                parent = p;
                g = geometry(panel, parent);
                break;
            }
        }
        // Preserve the native gutter. The overview's own content origin
        // includes ten pixels of inset. A narrower ring must still clear text.
        if (!note) side = Math.min(side, g.left - 1, g.h);
        // A description may have a preceding heading or badge in the same row.
        if (!note && busy.gutter !== undefined) side = Math.min(side, Math.floor(busy.gutter));
        if (!(side >= 8 && g.left > side && g.h > 0 && Math.abs(g.top) < 100000)) { stop(); return; }
        var gap = busy.gutter === side ? 0 : 1;
        var left = g.left - side - gap - (overview ? 10 : 0);
        var top = g.top + (note ? 0 : Math.max(0, Math.round((Math.min(24, g.h) - side) / 2))) - (overview ? 10 : 0);
        if (overview && g.windowTop < 10) {
            // A long overview can straddle the top of the scroll port.
            // Indicate the first visible line only while a whole cue fits.
            if (g.windowTop + g.h < side + 3) { stop(); return; }
            top = Math.max(top, g.top - g.windowTop - 10 + 3);
        }
        if (!valid(ring) || ringParent !== parent || ringSource !== panel || ringSize !== side) {
            stop();
            ring = mount("Panel", parent);
            ringParent = parent;
            ringSource = panel;
            ringSize = side;
            ring.style.width = ring.style.height = side + "px";
            ring.style.backgroundImage = 'url("s2r://panorama/images/control_icons/spinner_png.vtex")';
            ring.style.backgroundSize = "contain";
            ring.style.washColor = "#FFEAC4";
            ring.style.animationName = "RotateIcon";
            ring.style.animationDuration = "1.25s";
            ring.style.animationTimingFunction = "linear";
            ring.style.animationIterationCount = "infinite";
        }
        ringField = {source:busy.source, parent:panel.GetParent()};
        var pos = left + "px " + top + "px 0px";
        if (ringPosition !== pos) {
            ring.style.position = pos;
            ringPosition = pos;
        }
    }
    function scroll() {
        stop();
        for (var i = layers.length - 1; i >= 0; i--) {
            if (layers[i].kind === "note" || !attached(layers[i])) remove(layers.splice(i, 1)[0]);
        }
    }
    return {paint:paint, scroll:scroll, clear:clear, stale:stale, cuePanel:function () { return valid(ring) ? ring : null; },
        visible:function () { return !!ring || layers.length > 0; }};
}
