// SPDX-License-Identifier: MPL-2.0
// Shared by the local desktop screen and the optional Panorama script. The
// generated index lists longer names first. Look up UI labels only on demand.
export function nameFragment(text, index, localize) {
    var plain = encodeURIComponent(text);
    if (plain.length > 1000 || !index) return plain;
    var names = [], used = [];
    function boundary(ch) { return !ch || /[\s.,!?;:()[\]{}"“”/]/.test(ch); }
    Object.keys(index).forEach(function (key) {
        var source = index[key];
        if (names.length === 4) return;
        var found = false;
        for (var start = text.indexOf(source); start >= 0; start = text.indexOf(source, start + 1)) {
            var end = start + source.length;
            if (!boundary(text.charAt(start - 1)) || !boundary(text.charAt(end))) continue;
            if (used.some(function (span) { return start < span[1] && end > span[0]; })) continue;
            used.push([start, end]);
            found = true;
        }
        if (!found) return;
        var target;
        try { target = localize("#" + key); } catch (error) { return; }
        if (typeof target !== "string" || !target.trim() || target === key || target.length > 64 ||
            /[#<>{}\x00-\x1f\x7f]/.test(target)) return;
        names.push([source, target]);
    });
    if (!names.length) return plain;
    // A literal slash cannot appear in an encodeURIComponent-only fragment.
    var annotated = "n/" + encodeURIComponent(JSON.stringify([text, names]));
    // An extra label must not displace a previously usable three-name request.
    if (annotated.length > 1000 && names.length === 4) {
        annotated = "n/" + encodeURIComponent(JSON.stringify([text, names.slice(0, 3)]));
    }
    return annotated.length <= 1000 ? annotated : plain;
}
