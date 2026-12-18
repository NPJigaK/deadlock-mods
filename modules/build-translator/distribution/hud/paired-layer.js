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
    var covers = uiTextCovers();
    var started, host;
    function valid(p) { return p && p.IsValid(); }
    function shown(p) { return valid(p) && p.visible && p.actuallayoutwidth > 0 && p.actuallayoutheight > 0; }
    var remove = covers.discard;
    function leave() {
        var old = popup;
        popup = null;
        if (old && old.row.held) old.row.dirty = true;
        try { if (old && valid(old.label)) $.DispatchEvent("UIHideTextTooltip", old.label); } catch (_) {}
    }
    function dropLabel(e) {
        covers.release(e);
        if (popup === e) leave();
        remove(e.label);
        e.label = null;
    }
    function drop(row) {
        row.entries.forEach(function (e) {
            dropLabel(e);
            if (e.probes) e.probes.forEach(function (p) { remove(p.line); });
            e.wraps.forEach(function (fit) { fit.lines.forEach(remove); });
        });
    }
    function clear() {
        covers.retry();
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
            (!e.label || uiTranslationIntact(e) && e.label.GetParent() === e.row.surface);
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
    // A prose-only category can have an empty item area below the header.
    // Use its aligned overlay only while it contains no cards or controls.
    // Never change the flow, clipping or hit regions of the native panels.
    function proseSpace(header, size, boxes, fields, old) {
        if (boxes.length !== fields.length) return;
        var overlay = uiProseOverlay(header);
        if (!overlay ||
            overlay.actualuiscale_x !== header.actualuiscale_x || overlay.actualuiscale_y !== header.actualuiscale_y) return;
        for (var j = 0; j < overlay.GetChildCount(); j++) {
            var child = overlay.GetChild(j);
            if (shown(child) && !(old && old.entries.some(function (e) { return e.label === child; }))) return;
        }
        var g = local(overlay, header);
        if (Math.abs(g.x) > 1 || Math.abs(g.y) > 1 || Math.abs(g.w-size.w) > 1 || g.h <= size.h+4) return;
        return {panel:overlay, height:g.h-4};
    }
    // Read siblings once per header. Badges and untranslated fields retain
    // their entire native hit areas, even if the queue has skipped them.
    function makeRow(parent, fields, boxes, size, spare) {
        var row = {parent:parent, boxes:boxes, size:size, scale:parent.actualuiscale_x || 1,
            surface:spare ? spare.panel : parent, extra:spare && spare.height, entries:[], dirty:true, advance:0};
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
            row.entries.push({field:field, parent:parent, g:g, row:row, before:w, limit:size.w-6, wraps:[],
                room:row.extra || Math.min(size.h, readingHeight(field.kind, g.h, size.h, 0)), siblings:others});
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
    function probe(e, size, width) {
        if (!canvas) {
            canvas = $.CreatePanel("Panel", host, "");
            canvas.hittest = canvas.hittestchildren = false;
            canvas.style.ignoreParentFlow = "true";
            canvas.style.width = "1840px";
            canvas.style.height = "960px";
        }
        var p = label(canvas, e, size);
        p.style.color = "#00000000";
        p.style.whiteSpace = width ? "normal" : "nowrap";
        p.style.width = width ? width + "px" : "fit-children";
        p.style.height = "fit-children";
        started = true;
        return p;
    }
    function measure(e) {
        var sizes = stripSizes(e.field.kind, e.row.scale);
        // Keep the last size out of ordinary one-line allocation. Only
        // adopt it if it can replace an ellipsis with the entire string.
        sizes.push(13);
        e.probes = sizes.map(function (size) {
            return {line:probe(e, size), size:size};
        });
        e.at = Date.now();
        e.tries = 0;
    }
    function collect(e) {
        if (!e.probes) return;
        var samples = e.probes.map(function (probe) {
            if (!shown(probe.line)) return {size:probe.size};
            var g = local(probe.line, canvas);
            return {size:probe.size, width:g.w, single:g.h};
        });
        if (e.room < 72 || e.row.entries.length > 1) e.compact = samples.pop();
        var plan = readableTextPlan(e.field.kind, e.before, e.room, samples);
        if (!plan && ++e.tries < 4) return;
        e.probes.forEach(function (p) { remove(p.line); });
        e.probes = null;
        if (!plan) return;
        e.samples = samples;
        e.original = plan;
        e.row.dirty = true;
    }
    // Only measure wrapping when the single line actually overflows. Keep
    // the measurements on this mounted row, never in the translation cache.
    function samplesAt(e, width) {
        var samples = e.samples;
        if (width < 1 || !samples.some(function (s) {
            return s.width > width && e.room > s.single + 2;
        })) return samples;
        var fit = e.wraps.filter(function (f) { return f.width === width; })[0];
        if (!fit) {
            fit = {width:width, tries:0, lines:samples.map(function (s) {
                return s.width > width && e.room > s.single + 2 ? probe(e, s.size, width) : null;
            })};
            e.wraps.push(fit);
        }
        return fit.samples || samples;
    }
    function collectWrap(e, fit) {
        if (!fit.lines.length) return;
        if (fit.lines.some(function (p) { return p && !shown(p); }) && ++fit.tries < 4) return;
        fit.samples = e.samples.map(function (s, i) {
            var p = fit.lines[i];
            if (!shown(p)) return s;
            var g = local(p, canvas);
            if (Math.abs(g.w - fit.width) > 1) return s;
            return {size:s.size, width:s.width, single:s.single, wrap:g.h, wrapWidth:fit.width};
        });
        fit.lines.forEach(remove);
        fit.lines = [];
        e.row.dirty = true;
    }
    function fitEntry(e) {
        if (!e.plan || e.plan.mode !== "more") return;
        var w = e.w - e.leadOffset;
        e.plan = readableTextPlan(e.field.kind, w, e.room, samplesAt(e, w));
    }
    function hint(e) { return e.combined || stripLiteral(e.field.translation); }
    function draw(e) {
        if (!e.plan || e.plan.mode === "original") { dropLabel(e); return; }
        var plan = e.plan;
        var x = e.g.x + e.shift + e.leadOffset;
        var y = e.top === undefined ? Math.max(e.row.extra ? 2 : 0, Math.floor((e.row.size.h-plan.height)/2)) : e.top;
        var width = Math.min(e.w - e.leadOffset, plan.mode === "single" ? e.samples[0].width + 5 : e.w);
        if (!e.label) {
            var target = e.label = label(e.row.surface, e, plan.size);
            target.hittest = true;
            target.SetPanelEvent("onmouseover", function () {
                if (target !== e.label || popup === e || rows.indexOf(e.row) < 0 || stale()) return;
                if (view.owner === "active" && e.row.extra && e.plan.mode === "wrap" &&
                    !e.combined && e.row.entries.length === 1) return;
                leave();
                popup = e;
                $.DispatchEvent("UIShowTextTooltip", target, hint(e));
            });
            target.SetPanelEvent("onmouseout", function () { if (popup === e && target === e.label) leave(); });
        }
        var s = e.label.style;
        s.position = x + "px " + y + "px 0px";
        s.width = width + "px";
        s.height = plan.height + "px";
        s.fontSize = plan.size + "px";
        s.color = e.field.kind === "heading" ? "#FFEFD7" : "#E7DCCA";
        if (e.row.extra) s.textShadow = "0px 1px 2px #00000094";
        s.whiteSpace = plan.mode === "wrap" || plan.multiline ? "normal" : "nowrap";
        s.textOverflow = plan.mode === "more" ? "ellipsis" : "clip";
        e.end = x + width;
    }
    function layout(row) {
        if (!row.dirty) return;
        row.dirty = false;
        var entries = row.entries, h = entries[0], d = entries[1];
        var pair = h && d && h.field.kind === "heading" && d.field.kind === "description" &&
            h.field.order === d.field.order;
        var held = popup && popup.row === row ? popup : null;
        // Crossing directly from one translated label to its neighbor
        // must not snap the first one back underneath the new hover.
        if (pair && held && row.held && row.held !== held && h.label && d.label) {
            row.held = held;
            return;
        }
        row.held = null;
        entries.forEach(function (e) {
            if (e === held) return;
            e.shift = e.leadOffset = 0;
            e.top = undefined;
            e.shared = e.shortened = false;
            e.combined = null;
            e.w = e.before;
            e.plan = e.original;
            fitEntry(e);
        });
        if (pair && h.plan && d.plan) {
            var t = {pair:entries, first:row.first, initialAdvance:row.advance};
            if (held) {
                // Do not resize, replace, or move the field under the pointer.
                row.held = held;
                if (held === d) anchorHeld(t, point);
                var arriving = held === h ? d : h;
                fitEntry(arriving);
                if (rowPending(row)) return;
                draw(arriving);
                var text = pairedHint(h, d, held.label);
                if (text && text !== held.combined) {
                    h.combined = d.combined = text;
                    $.DispatchEvent("UIShowTextTooltip", held.label, text);
                }
                return;
            }
            pairStripEntries(entries, samplesAt);
            anchorFinal(t);
        } else if (entries.length === 1 && h !== held && h.plan && h.plan.mode === "more") {
            fitAfterOptional(h, samplesAt);
        } else if (pair) {
            if (d.plan) {
                row.first = d;
                row.advance = d.leadOffset = placeFirstDescription(d, h);
            } else if (h.plan) {
                row.first = h;
                if (h.plan.mode === "more") {
                    var w = Math.min(h.w, d.g.x-h.g.x-11);
                    if (w >= 2*h.plan.size && w !== h.w) {
                        h.w = w;
                        fitEntry(h);
                    }
                }
            }
        }
        // A follow-up frame will use the real line breaks. Do not briefly
        // show an ellipsis or move a completed label while probes settle.
        if (!rowPending(row)) {
            if (!held) {
                entries.forEach(fitCompactLine);
                if (pair && h.plan && d.plan && h.plan.mode !== "more" && d.plan.mode !== "more")
                    h.combined = d.combined = null;
            }
            entries.forEach(draw);
        }
    }
    function rowPending(row) {
        return row.entries.some(function (e) {
            return e.wraps.some(function (fit) { return fit.lines.length; });
        });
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
    function clippedRow(row, v) {
        if (!uiClipped(row.surface, v.area, false) || !shown(v.box) ||
            rowPending(row) || !row.entries.some(function (e) { return e.label; }) ||
            !row.entries.every(function (e) { return !e.probes && attached(e); })) return false;
        var index = row.entries[0].field.order - 1;
        var card = index >= 0 && index < v.box.GetChildCount() && v.box.GetChild(index);
        return shown(card) && card.FindChildTraverse("BuildCategoryHeader") === row.parent &&
            (row.surface === row.parent || row.surface === uiProseOverlay(row.parent));
    }
    function paint(display, busy, v, visible, nextScope, scrolling) {
        covers.retry();
        started = false;
        if (view && (nextScope !== scope || view.owner !== v.owner || view.detail !== v.detail ||
            view.area !== v.area || view.box !== v.box || view.root !== v.root || stale())) clear();
        view = v;
        scope = nextScope;
        host = v.owner === "preview" ? v.root : hud.FindChildTraverse("CitadelHudHeroShop");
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
            var spare = proseSpace(parent, size, boxes, fields, row);
            if (row && (row.size.w !== size.w || row.size.h !== size.h || row.scale !== (parent.actualuiscale_x || 1) ||
                row.surface !== (spare ? spare.panel : parent) || row.extra !== (spare && spare.height) ||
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
            if (!row) {
                row = makeRow(parent, fields, boxes, size, spare);
                // Track new rows before touching the first native panel. A
                // later group may throw before the whole pass is complete.
                if (row) rows.push(row);
            }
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
                    measure(e);
                } else collect(e);
                e.wraps.forEach(function (fit) { collectWrap(e, fit); });
                if (e.probes) pending++;
            });
            layout(row);
            row.entries.forEach(function (entry) {
                covers.show(entry, entry.field.panel, entry.field.kind === "heading" ? "1" : "0.6", "1");
            });
            if (rowPending(row)) pending++;
            if (busy && busy.panel.GetParent() === parent) busy = busyField(busy, row);
        });
        rows.forEach(function (row) {
            if (next.indexOf(row) >= 0) return;
            if (clippedRow(row, v)) next.push(row);
            else drop(row);
        });
        rows = next;
        if (!pending) { remove(canvas); canvas = null; }
        base.paint(display.filter(function (f) { return !category(f); }), busy, v.area, scrolling);
        // Only a new set of probes needs a prompt follow-up. A missing
        // layout retries at the usual cadence, without a polling loop.
        return started;
    }
    function scroll() {
        leave();
        base.scroll();
        // A clipped or recycled row must not invalidate its neighbors.
        for (var i = rows.length - 1; i >= 0; i--) {
            if (!rows[i].entries.every(attached)) drop(rows.splice(i, 1)[0]);
        }
    }
    return {paint:paint, scroll:scroll, clear:clear, stale:stale, visible:function () { return rows.length > 0 || base.visible(); }};
}
