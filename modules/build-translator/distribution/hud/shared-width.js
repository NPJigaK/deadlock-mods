// SPDX-License-Identifier: MPL-2.0
// Geometry only. Keep both fields and their identities separate, even in a combined tooltip.
function stripSizes(kind, scale) {
    var base = readingSizes(kind);
    if (kind === "overview" || !(scale > 0 && scale < 0.85)) return base;
    // Aim for 12 and 11 screen pixels without overflowing the existing strip.
    var target = kind === "heading" ? 12 : 11;
    var ceiling = Math.min(base[0] + 3, Math.ceil(target / scale));
    while (base[0] < ceiling) base.unshift(base[0] + 1);
    return base;
}

// First look for a boundary that shows both measured strings on one line.
// A native badge or any other visible control divides the strip into separate lanes.
function splitStrip(left, right, obstacles, heading, description, hRoom, dRoom) {
    var gap = 12, pad = 4, best = null, score = -1;
    if (!(right > left) || obstacles.some(function (box) {
        return box.width > 0 && box.left < right && box.left + box.width > left;
    })) return null;
    heading.forEach(function (h) {
        if (!(h.width > 0 && h.single > 0 && h.single <= hRoom)) return;
        description.forEach(function (d) {
            if (!(d.width > 0 && d.single > 0 && d.single <= dRoom)) return;
            var first = Math.ceil(h.width) + pad, rest = right - left - first - gap;
            if (rest < Math.ceil(d.width) + pad) return;
            // Keep the two sizes close, giving the heading first choice on a tie.
            var quality = Math.min(h.size, d.size + 1) * 100 + 2 * h.size + d.size;
            if (quality <= score) return;
            best = {heading:first, start:left + first + gap, description:rest};
            score = quality;
        });
    });
    return best;
}

function planStripPair(h, d) {
    if (!h || !d || h.parent !== d.parent || h.field.kind !== "heading" ||
        d.field.kind !== "description" || h.field.order !== d.field.order || h.shift || d.shift ||
        h.g.x + h.g.w > d.g.x + 1 || !h.plan || !d.plan) return false;
    var barriers = h.siblings.filter(function (b) { return b.panel !== d.field.panel; });
    var end = Math.min(h.limit, d.g.x + d.w);
    var allocation = splitStrip(h.g.x, end, barriers,
        h.samples, d.samples, h.room, d.room);
    // When both already need ellipses, preserve the entire heading if a
    // meaningful description preview (at least four ems) also fits.
    var shortened = false;
    if (!allocation && h.plan.mode === "more" && d.plan.mode === "more") {
        var reserve = {width:d.plan.size * 4, size:d.plan.size, single:d.plan.height};
        allocation = splitStrip(h.g.x, end, barriers, h.samples, [reserve], h.room, d.room);
        shortened = true;
    }
    if (!allocation) return false;
    // Leave native spacing alone if the same sizes already fit independently.
    var hSize = readableTextPlan("heading", allocation.heading, h.room, h.samples);
    var dSize = shortened ? d.plan : readableTextPlan("description", allocation.description, d.room, d.samples);
    if (hSize.mode !== "single" || (!shortened && dSize.mode !== "single")) return false;
    if (h.plan.mode === "single" && d.plan.mode === "single" &&
        (hSize.size < h.plan.size || dSize.size < d.plan.size ||
        (hSize.size === h.plan.size && dSize.size === d.plan.size))) return false;
    h.w = allocation.heading;
    d.shift = allocation.start - d.g.x;
    d.w = allocation.description;
    h.plan = hSize;
    d.plan = dSize;
    h.shared = d.shared = true;
    h.shortened = d.shortened = shortened;
    return true;
}

// If the complete pair cannot share one line, use the gap left by a
// short translation. A visible badge or an untranslated field is a hard
// boundary. A new width needs its own actual wrapped height.
function fillStripGap(h, d, samplesAt) {
    if (h.shared || d.shared) return;
    var short, long;
    if (h.plan.mode === "single" && d.plan.mode === "more") { short = h; long = d; }
    else if (d.plan.mode === "single" && h.plan.mode === "more") { short = d; long = h; }
    else return;
    var s = short.samples.filter(function (sample) { return sample.size === short.plan.size; })[0];
    var right = Math.min(h.limit, d.g.x + d.w), width = s.width + 4;
    var free = right - h.g.x - width - 12;
    if (free <= long.w || width > short.w) return;
    short.w = width;
    long.w = free;
    d.shift = right - d.w - d.g.x;
    h.shared = d.shared = true;
    long.plan = readableTextPlan(long.field.kind, free, long.room, samplesAt(long, free));
}

// A tall, uninterrupted strip can fit a heading above its description.
// Only use this arrangement if both complete fields fit at measured sizes.
function stackStrip(h, d, samplesAt) {
    var width = h.limit - h.g.x, room = Math.min(h.room, d.room), gap = 2;
    if (width < 1 || room < h.samples[h.samples.length-1].single +
        d.samples[d.samples.length-1].single + gap) return;
    var headings = samplesAt(h, width), descriptions = samplesAt(d, width);
    var first, second;
    for (var i = 0; i < headings.length; i++) {
        first = readableTextPlan("heading", width, room, [headings[i]]);
        if (first.mode !== "single" && first.mode !== "wrap") continue;
        second = readableTextPlan("description", width, room-first.height-gap, descriptions);
        if (!second || (second.mode !== "single" && second.mode !== "wrap")) continue;
        h.top = Math.max(h.row.extra ? 2 : 0, Math.floor((h.row.size.h-first.height-second.height-gap)/2));
        d.top = h.top + first.height + gap;
        h.plan = first;
        d.plan = second;
        h.w = d.w = width;
        d.shift = h.g.x - d.g.x;
        h.shared = d.shared = true;
        h.shortened = d.shortened = false;
        return;
    }
}

// Keep the native Optional label and its tooltip in place. A lone
// heading can use its empty far side only if it fits there in full.
function fitAfterOptional(e, samplesAt) {
    if (e.field.kind !== "heading" || e.siblings.length !== 1) return;
    var badge = e.siblings[0];
    if (!badge.panel.BHasClass("OptionalLabel") || badge.left < e.g.x + e.g.w - 1) return;
    var left = badge.left + badge.width + 8, w = e.limit - left;
    if (w <= e.w) return;
    var plan = readableTextPlan("heading", w, e.room, samplesAt(e, w));
    if (!plan || plan.mode !== "single" && plan.mode !== "wrap") return;
    e.w = w;
    e.shift = left - e.g.x;
    e.plan = plan;
}

// A few pixels in the leading margin can save a short heading. Never
// take them from a preceding label or change this field's right edge.
function fitCompactLine(e) {
    var s = e.compact;
    if (!s || !e.plan || e.plan.mode !== "more" || !(s.width > 0 && s.single > 0 && s.single <= e.room)) return;
    var need = Math.max(0, s.width + 1 - (e.w - e.leadOffset));
    if (need > 0) {
        if (e.field.kind !== "heading" || e.shift || e.leadOffset || need > Math.min(8, e.g.x-4) ||
            e.siblings.some(function (b) { return b.left < e.g.x; })) return;
        e.shift -= need;
        e.w += need;
    }
    e.plan = {size:s.size, mode:"single", height:s.single};
}

function stripLiteral(text) {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function stripTooltip(heading, description) {
    // Only the markup here is trusted. Keep the two translations distinct.
    return "<b>" + stripLiteral(heading) + "</b><br>" + stripLiteral(description);
}

function pairStripEntries(entries, samplesAt) {
    for (var i = 1; i < entries.length; i++) {
        var h = entries[i-1], d = entries[i];
        if (h.field.kind !== "heading" || d.field.kind !== "description" ||
            h.field.order !== d.field.order || h.parent !== d.parent) continue;
        h.partner = d;
        d.partner = h;
        var clear = anchorClear(h, d);
        planStripPair(h, d);
        if (clear && samplesAt) {
            if (d.shortened) d.plan = readableTextPlan("description", d.w, d.room, samplesAt(d, d.w));
            fillStripGap(h, d, samplesAt);
            if (h.plan.mode === "more" || d.plan.mode === "more" ||
                h.row.extra && Math.max(h.plan.height,d.plan.height) > h.row.size.h)
                stackStrip(h, d, samplesAt);
        }
        if (h.plan.mode === "original" || d.plan.mode === "original") continue;
        if (h.plan.mode === "more" || d.plan.mode === "more") {
            h.combined = d.combined = stripTooltip(h.field.translation, d.field.translation);
        }
    }
}
