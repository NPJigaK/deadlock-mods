// SPDX-License-Identifier: MPL-2.0
// The guarded runner supplies complete, validated results. A row may be
// measured before its other result exists. Nothing here starts inference,
// looks up a translation, edits a build or changes a native layout slot.
// The native width and the next origin are rounded independently at
// preview scale. A native edge can project one unit into a neighbor.
// Inset only the overlay, before measuring, so the fit and hit box agree.
function pairedSlot(g, others) {
    var start = g.x, end = g.x + g.w;
    others.forEach(function (b) {
        if (b.left >= g.x + g.w - 1) end = Math.min(end, b.left - 4);
        else if (b.left + b.width <= g.x + 1) start = Math.max(start, b.left + b.width + 4);
    });
    return {x:start, y:g.y, w:end-start, h:g.h};
}

function createPairedLayer($, hud) {
    var base = uiPaintLayer($), rows = [], view, scope, popup, canvas;
    function valid(p) { return p && p.IsValid(); }
    function shown(p) { return valid(p) && p.visible && p.actuallayoutwidth > 0 && p.actuallayoutheight > 0; }
    function remove(p) { if (valid(p)) { p.visible = false; p.DeleteAsync(0); } }
    function leave() {
        var old = popup;
        popup = null;
        if (old && valid(old.label)) $.DispatchEvent("UIHideTextTooltip", old.label);
        if (old && old.row.held) old.row.dirty = true;
    }
    function dropLabel(e) {
        if (popup === e) leave();
        if (e.label && valid(e.field.panel) && uiOpacityHidden(e.field.panel.style.opacity))
            e.field.panel.style.opacity = e.opacity;
        remove(e.label);
        e.label = null;
    }
    function drop(row) {
        row.entries.forEach(function (e) {
            if (e.probes) e.probes.forEach(function (p) { remove(p.line); });
            dropLabel(e);
        });
    }
    function clear() {
        leave();
        rows.forEach(drop);
        rows = [];
        remove(canvas);
        canvas = view = null;
        base.clear();
    }
    function attached(e) {
        var p = e.field.panel;
        return shown(p) && shown(e.parent) && p.GetParent() === e.parent && p.text === e.field.source &&
            (!e.label || valid(e.label) && e.label.visible && e.label.GetParent() === e.parent);
    }
    function stale() {
        return base.stale() || rows.some(function (row) {
            return row.entries.some(function (e) { return !attached(e); });
        });
    }
    function point(p) { var pt = uiPoint(p); return [pt.x, pt.y]; }
    function local(p, parent) {
        var a = uiPoint(p), b = uiPoint(parent), sx = parent.actualuiscale_x || 1, sy = parent.actualuiscale_y || sx;
        return {x:Math.round((a.x-b.x)/sx), y:Math.round((a.y-b.y-(parent.scrolloffset_y || 0))/sy),
            w:Math.round(p.actuallayoutwidth/sx), h:Math.round(p.actuallayoutheight/sy)};
    }
    function nativeBoxes(parent, old) {
        var boxes = [];
        for (var i = 0; i < parent.GetChildCount(); i++) {
            var p = parent.GetChild(i);
            if (!shown(p) || p === base.cuePanel() ||
                old && old.entries.some(function (e) { return e.label === p; })) continue;
            var g = local(p, parent);
            boxes.push({panel:p, g:g, left:g.x, width:g.w});
        }
        return boxes;
    }
    function sameBoxes(a, b) {
        return a.length === b.length && a.every(function (box, i) {
            var g = box.g, other = b[i].g;
            return box.panel === b[i].panel && g.x === other.x && g.y === other.y && g.w === other.w && g.h === other.h;
        });
    }
    // Read siblings once per header. Badges and untranslated fields retain
    // their entire native hit areas, even if the queue has skipped them.
    function makeRow(parent, fields, boxes, size) {
        var row = {parent:parent, boxes:boxes, size:size, scale:parent.actualuiscale_x || 1,
            entries:[], dirty:true, advance:0};
        fields.forEach(function (field) {
            var box = boxes.filter(function (b) { return b.panel === field.panel; })[0];
            if (!box) return;
            var g = box.g, others = boxes.filter(function (b) { return b !== box; });
            if (g.x < 0 || g.w < 1 || g.h < 1 || g.x + g.w > size.w + 1 || others.some(function (b) {
                return b.left < g.x + g.w - 1 && b.left + b.width > g.x + 1;
            })) return;
            g = pairedSlot(g, others);
            if (g.w < 1) return;
            var w = Math.min(size.w - g.x, readingWidth(g.x, g.w, size.w, others));
            row.entries.push({field:field, parent:parent, g:g, row:row, before:w, limit:size.w-6,
                room:Math.min(size.h, readingHeight(field.kind, g.h, size.h, 0)), siblings:others});
        });
        // Partial geometry can otherwise leave one translated entry borrowing
        // space from an invalid sibling, or keep retrying probes every tick.
        return row.entries.length === fields.length ? row : null;
    }
    function label(parent, e, size) {
        var p = $.CreatePanel("Label", parent, "");
        p.hittest = p.hittestchildren = false;
        p.style.ignoreParentFlow = "true";
        p.style.horizontalAlign = "left";
        p.style.verticalAlign = "top";
        p.style.fontSize = size + "px";
        p.style.fontWeight = e.field.kind === "heading" ? "bold" : "semi-bold";
        p.style.whiteSpace = "nowrap";
        p.style.textOverflow = "clip";
        p.text = e.field.translation;
        return p;
    }
    function measure(e, host) {
        if (!canvas) {
            canvas = $.CreatePanel("Panel", host, "");
            canvas.hittest = canvas.hittestchildren = false;
            canvas.style.ignoreParentFlow = "true";
            canvas.style.width = "1840px";
            canvas.style.height = "960px";
        }
        e.probes = stripSizes(e.field.kind, e.row.scale).map(function (size) {
            var p = label(canvas, e, size);
            p.style.color = "#00000000";
            p.style.width = p.style.height = "fit-children";
            return {line:p, size:size};
        });
        e.at = Date.now();
        e.tries = 0;
    }
    function collect(e) {
        if (!e.probes) return;
        var samples = e.probes.map(function (probe) {
            if (!shown(probe.line)) return {size:probe.size};
            var g = local(probe.line, canvas);
            return {size:probe.size, width:g.w, single:g.h, wrap:g.h};
        });
        var plan = readableTextPlan(e.field.kind, e.before, e.room, samples);
        if (!plan && ++e.tries < 4) return;
        e.probes.forEach(function (p) { remove(p.line); });
        e.probes = null;
        if (!plan) return;
        e.samples = samples;
        e.original = plan;
        e.row.dirty = true;
    }
    function hint(e) { return e.combined || stripLiteral(e.field.translation); }
    function draw(e) {
        if (!e.plan || e.plan.mode === "original") { dropLabel(e); return; }
        var plan = e.plan, native = e.field.panel;
        var x = e.g.x + e.shift + e.leadOffset, y = Math.max(0, Math.floor((e.row.size.h-plan.height)/2));
        var width = Math.min(e.w - e.leadOffset, plan.mode === "single" ? e.samples[0].width + 5 : e.w);
        if (!e.label) {
            var target = e.label = label(e.parent, e, plan.size);
            target.hittest = true;
            target.SetPanelEvent("onmouseover", function () {
                if (target !== e.label || popup === e || rows.indexOf(e.row) < 0 || stale()) return;
                leave();
                popup = e;
                $.DispatchEvent("UIShowTextTooltip", target, hint(e));

            });
            target.SetPanelEvent("onmouseout", function () { if (popup === e && target === e.label) leave(); });
            e.opacity = native.style.opacity || (e.field.kind === "heading" ? "1" : "0.6");
            native.style.opacity = "0";

        }
        var s = e.label.style;
        s.position = x + "px " + y + "px 0px";
        s.width = width + "px";
        s.height = plan.height + "px";
        s.fontSize = plan.size + "px";
        s.color = e.field.kind === "heading" ? "#FFEFD7" : "#E7DCCA";
        s.textOverflow = plan.mode === "more" ? "ellipsis" : "clip";
        e.end = x + width;
    }
    function layout(row) {
        if (!row.dirty) return;
        row.dirty = row.held = false;
        var entries = row.entries, h = entries[0], d = entries[1];
        var pair = h && d && h.field.kind === "heading" && d.field.kind === "description" &&
            h.field.order === d.field.order;
        var held = popup && popup.row === row ? popup : null;
        entries.forEach(function (e) {
            if (e === held) return;
            e.shift = e.leadOffset = 0;
            e.shared = e.shortened = false;
            e.combined = null;
            e.w = e.before;
            e.plan = e.original;
        });
        if (pair && h.plan && d.plan) {
            var t = {pair:entries, first:row.first, initialAdvance:row.advance};
            if (held) {
                // Do not resize, replace, or move the field under the pointer.
                row.held = true;
                if (held === d) anchorHeld(t, point);
                draw(held === h ? d : h);
                var text = pairedHint(h, d, held.label);
                if (text && text !== held.combined) {
                    h.combined = d.combined = text;
                    $.DispatchEvent("UIShowTextTooltip", held.label, text);

                }
                return;
            }
            pairStripEntries(entries);
            anchorFinal(t);
        } else if (pair) {
            if (d.plan) {
                row.first = d;
                row.advance = d.leadOffset = placeFirstDescription(d, h);
            } else if (h.plan) {
                row.first = h;
                if (h.plan.mode === "more") {
                    var w = Math.min(h.w, d.g.x-h.g.x-11);
                    if (w >= 2*h.plan.size) h.w = w;
                }
            }
        }
        entries.forEach(draw);
    }
    function busyField(busy, row) {
        var box = row.boxes.filter(function (b) { return b.panel === busy.panel; })[0];
        if (!box) return null;
        var edge = 0;
        row.boxes.forEach(function (b) {
            if (b.left >= box.left) return;
            var e = row.entries.filter(function (x) { return x.field.panel === b.panel; })[0];
            edge = Math.max(edge, e && e.label ? e.end : b.left + b.width);
        });
        return {panel:busy.panel, kind:busy.kind, source:busy.source, gutter:Math.floor(box.left-edge)};
    }
    function category(f) { return f.kind === "heading" || f.kind === "description"; }
    function paint(display, busy, v, visible, nextScope) {
        var measured = false;
        if (view && (nextScope !== scope || view.owner !== v.owner || view.detail !== v.detail ||
            view.box !== v.box || view.root !== v.root || stale())) clear();
        view = v;
        scope = nextScope;
        var host = v.owner === "preview" ? v.root : hud.FindChildTraverse("CitadelHudHeroShop");
        var groups = [], next = [], pending = 0;
        function result(f) {
            return display.filter(function (item) {
                return item.panel === f.panel && item.source === f.source && item.kind === f.kind &&
                    item.order === f.order && item.translation;
            })[0];
        }
        if (valid(host)) visible.forEach(function (f) {
            if (!category(f) || !shown(f.panel) || f.panel.text !== f.source) return;
            var parent = f.panel.GetParent();
            if (!shown(parent)) return;
            var group = groups.filter(function (g) { return g.parent === parent; })[0];
            if (!group) groups.push(group = {parent:parent, fields:[]});
            group.fields.push(result(f) || f);
        });
        groups.forEach(function (group) {
            var parent = group.parent, fields = group.fields, size = local(parent, parent);
            var row = rows.filter(function (r) { return r.parent === parent; })[0];
            var boxes = nativeBoxes(parent, row);
            if (row && (row.size.w !== size.w || row.size.h !== size.h || row.scale !== (parent.actualuiscale_x || 1) ||
                !sameBoxes(row.boxes, boxes) || row.entries.length !== fields.length ||
                row.entries.some(function (e, i) {
                    var a = e.field, b = fields[i];
                    return a.panel !== b.panel || a.source !== b.source || a.kind !== b.kind || a.order !== b.order ||
                        (a.translation && a.translation !== b.translation);
                }))) {
                drop(row);
                rows.splice(rows.indexOf(row),1);
                row = null;
            }
            if (!fields.some(function (f) { return f.translation; }) &&
                !(busy && busy.panel.GetParent() === parent)) return;
            if (!row) row = makeRow(parent, fields, boxes, size);
            if (!row) {
                if (busy && busy.panel.GetParent() === parent) busy = null;
                return;
            }
            next.push(row);
            row.entries.forEach(function (e) {
                var hit = result(e.field);
                if (!hit) return;
                if (e.at === undefined) {
                    e.field = hit;
                    measure(e, host);
                    measured = true;
                } else collect(e);
                if (e.probes) pending++;
            });
            layout(row);
            if (busy && busy.panel.GetParent() === parent) busy = busyField(busy, row);
        });
        rows.forEach(function (row) { if (next.indexOf(row) < 0) drop(row); });
        rows = next;
        if (!pending) { remove(canvas); canvas = null; }
        base.paint(display.filter(function (f) { return !category(f); }), busy);
        // Only a new set of probes needs a prompt follow-up. A missing
        // layout retries at the usual cadence, without a polling loop.
        return measured;
    }
    return {paint:paint, clear:clear, stale:stale, visible:function () { return rows.length > 0 || base.visible(); }};
}
