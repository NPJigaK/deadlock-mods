// SPDX-License-Identifier: MPL-2.0
// Only native geometry and the ready description cross this boundary.
// Preserve both the source's footprint and the displayed text at full size.
// Text near a badge, a wrap or a narrow gap stays in its original position.
function placementReserve(start, x, room, nativeWidth, textWidth, single, blocked) {
    var span = x + room - start;
    if (blocked || !single || x <= start || nativeWidth <= 0 || textWidth <= 0 ||
        room - nativeWidth < span / 4) return 0;
    var slack = room - Math.max(nativeWidth, textWidth + 5);
    return Math.max(0, Math.floor(Math.min(slack, span / 3 - (x - start))));
}

function placeFirstDescription(d, h) {
    var blocked = d.shift || h.shift || h.g.x + h.g.w > d.g.x + 1 ||
        d.siblings.some(function (s) { return s.panel !== h.field.panel; });
    return placementReserve(h.g.x, d.g.x, d.w, d.g.w, d.samples[0].width,
        d.plan.mode === "single", blocked);
}

function anchorClear(h, d) {
    return !h.shift && !d.shift && h.g.x + h.g.w <= d.g.x + 1 &&
        !d.siblings.some(function (b) { return b.panel !== h.field.panel; }) &&
        !h.siblings.some(function (b) { return b.panel !== d.field.panel; });
}

// While reading the description, draw only the arriving heading. Save
// its original independent plan so the final allocator sees clean input.
function anchorHeld(t, point) {
    var h = t.pair[0], d = t.pair[1];
    if (t.first !== d || !anchorClear(h,d) || h.plan.mode !== "more") return;
    var scale = h.parent.actualuiscale_x || 1;
    var gap = Math.floor((point(d.label)[0] - point(h.parent)[0]) / scale) - h.g.x - 12;
    if (gap <= h.w) return;
    var sample = h.samples.filter(function (s) {
        return s.width + 4 <= gap && s.single <= h.room && s.size >= h.plan.size;
    })[0];
    t.restoreHeading = {w:h.w, plan:h.plan};
    if (sample) h.plan = {mode:"single", height:sample.single, size:sample.size};
    h.w = gap;
}

// Use the standard final plan as a hard floor. The description can
// stay farther right when it still fits there with its final font.
function anchorFinal(t) {
    var h = t.pair[0], d = t.pair[1], desired = t.initialAdvance;
    if (h.top !== undefined || t.first !== d || !desired ||
        h.plan.mode !== "single" || d.plan.mode !== "single" || desired <= d.shift) return;
    // The original slots can already fit both strings. In that case
    // the allocator deliberately does nothing. The checked offset still
    // fits the unchanged description and only increases the existing gap.
    if (!h.shared || !d.shared) {
        if (!h.shared && !d.shared && anchorClear(h,d) && desired + d.samples[0].width + 5 <= d.w)
            d.leadOffset = desired;
        return;
    }
    var size = d.samples.filter(function (s) { return s.size === d.plan.size; })[0];
    if (!size) return;
    var extra = Math.min(desired-d.shift, Math.floor(d.w - size.width - 5));
    if (extra > 0) {
        d.shift += extra;
        d.w -= extra;
    }
}

// Called after the second result has been drawn while the first is held.
// Only the text in the already open popup may change. Never pass through
// author markup and never pair a partial, stale or unbound result.
function pairedHint(h, d, target) {
    if (!h || !d || h.parent !== d.parent || h.field.order !== d.field.order ||
        h.field.kind !== "heading" || d.field.kind !== "description" ||
        (target !== h.label && target !== d.label) ||
        (h.plan.mode !== "more" && d.plan.mode !== "more")) return "";
    function ready(e) {
        var p = e.field.panel, q = e.label;
        return e.field.translation && p && p.IsValid() && p.visible && p.GetParent() === e.parent &&
            p.text === e.field.source && q && q.IsValid() && q.visible && q.GetParent() === (e.row ? e.row.surface : e.parent);
    }
    if (!ready(h) || !ready(d)) return "";
    return stripTooltip(h.field.translation, d.field.translation);
}
