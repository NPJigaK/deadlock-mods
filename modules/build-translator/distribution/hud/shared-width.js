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

function stripLiteral(text) {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function stripTooltip(heading, description) {
    // Only the markup here is trusted. Keep the two translations distinct.
    return "<b>" + stripLiteral(heading) + "</b><br>" + stripLiteral(description);
}

function pairStripEntries(entries) {
    for (var i = 1; i < entries.length; i++) {
        var h = entries[i-1], d = entries[i];
        if (h.field.kind !== "heading" || d.field.kind !== "description" ||
            h.field.order !== d.field.order || h.parent !== d.parent) continue;
        h.partner = d;
        d.partner = h;
        planStripPair(h, d);
        if (h.plan.mode === "original" || d.plan.mode === "original") continue;
        if (h.plan.mode === "more" || d.plan.mode === "more") {
            h.combined = d.combined = stripTooltip(h.field.translation, d.field.translation);
        }
    }
}
