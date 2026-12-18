// SPDX-License-Identifier: MPL-2.0
// Use only the free part of this header. Native optional tags, descriptions
// and their hit regions keep their entire rectangles, including the gap.
function readingWidth(left, width, headerWidth, siblings) {
    var end = headerWidth - 6;
    siblings.forEach(function (box) {
        if (box.width > 0 && box.left >= left + width - 1) end = Math.min(end, box.left - 4);
    });
    return Math.max(width, Math.floor(end - left));
}

function readingSizes(kind) {
    return kind === "overview" ? [18, 17, 16] : kind === "heading" ? [16, 15, 14] : [15, 14];
}

// The source can be a single Latin line. Allow CJK ascenders and descenders
// to use the rest of the existing strip, and leave space above the cards.
function readingHeight(kind, sourceHeight, headerHeight, nextRow) {
    var free = kind === "overview" ? nextRow - 8 : headerHeight - 2;
    return free > sourceHeight && free < 2000 ? Math.floor(free) : sourceHeight;
}

// Wrapped heights are valid only at the width used by the measuring label.
// A category with several lines of native prose can be much taller than
// an ordinary item header. Use that space without growing the strip.
function readableTextPlan(kind, w, h, samples) {
    if (!(w > 0 && h > 0) || !samples.length || samples.some(function (s) {
        return !(s.width > 0 && s.single > 0);
    })) return null;
    function plan(s, mode, height) { return {size:s.size, mode:mode, height:height}; }
    var last = samples[samples.length - 1], i;
    for (i = 0; i < samples.length; i++) {
        var s = samples[i];
        if (s.width <= w && s.single <= h) return plan(s, "single", s.single);
    }
    for (i = 0; i < samples.length; i++) {
        var row = samples[i];
        if (row.wrapWidth === w && row.wrap > row.single && row.wrap <= h)
            return plan(row, "wrap", row.wrap);
    }
    if (last.single > h || w < last.size * 2) return plan(last, "original", h);
    // Leave the final visible line ellipsized when even the smallest
    // measured size overflows. Keep the full result in the hover tooltip.
    if (last.wrapWidth === w && last.wrap > h && h >= last.single * 2) {
        return {size:last.size, mode:"more", multiline:true, height:Math.floor(h / last.single) * last.single};
    }
    return plan(last, "more", last.single);
}
