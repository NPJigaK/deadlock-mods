// SPDX-License-Identifier: MPL-2.0
// This same validator also runs in Panorama. The browser has no Valve
// resources. The HUD additionally resolves every alias against stock names.
function validateDictionary(data, supportsTarget, stock) {
    function requireRule(value) { if (!value) throw Error("Invalid dictionary"); }
    function record(row, keys) {
        requireRule(row && typeof row === "object" && !Array.isArray(row) &&
            Object.keys(row).length === keys.split(",").length && Object.keys(row).sort().join(",") === keys);
    }
    function fingerprint(text) {
        var compact = text.toLowerCase().replace(/\s/g, ""), a = 2166136261, b = 5381;
        for (var i = 0; i < compact.length; i++) {
            var c = compact.charCodeAt(i);
            a = Math.imul(a ^ c, 16777619) >>> 0;
            b = (b * 33 + c) >>> 0;
        }
        return compact.length + ":" + a + ":" + b;
    }
    function plain(value, limit) {
        return typeof value === "string" && value.length <= limit && value.trim() === value && !!value &&
            !/[<>{}[\]\\|#%$~\x00-\x1f\x7f-\x9f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ud800-\udfff\ufeff\ufffd]/.test(value) &&
            !/(?:https?:|www\.|BT[IHA]\s*\d)/i.test(value);
    }
    function name(value) {
        return plain(value, 64) && /^[A-Za-z0-9][A-Za-z0-9.'& -]*$/.test(value);
    }
    function advice(value) {
        return /\b(?:buy|sell|swap|replace|skip|don't|never|avoid|unless|only|not|if|before|after|until|without|cannot|no)\b/i.test(value);
    }
    record(data, "aliases,revision,schema,slang,terms");
    requireRule(data.schema === 1 && Number.isSafeInteger(data.revision) &&
        data.revision > 0 && data.revision < 2147483647);
    var aliases = Object.create(null), identities = Object.create(null);
    var rows = [], seen = Object.create(null);
    requireRule([data.aliases, data.terms, data.slang].every(Array.isArray) &&
        data.aliases.length + data.terms.length + data.slang.length <= 192);
    data.aliases.forEach(function (row) {
        record(row, "alias,kind,official");
        requireRule(["item","ability","hero"].indexOf(row.kind) >= 0 && name(row.alias) && name(row.official));
        var key = fingerprint(row.alias), original = fingerprint(row.official);
        var words = row.official.match(/[A-Za-z]+/g);
        requireRule(words && !advice(row.alias) && row.alias.replace(/[^A-Za-z]/g, "").length >= 3 &&
            !words.some(function (w) { return fingerprint(w) === key; }) &&
            !aliases[key] && (!identities[original] || identities[original] === row.kind));
        identities[original] = row.kind;
        var entry = stock && stock[original];
        if (stock) requireRule(!(key in stock) && entry && entry[0] === row.kind);
        aliases[key] = entry || true;
    });
    Object.keys(aliases).forEach(function (k) { requireRule(!identities[k]); });
    function add(row, scope) {
        record(row, "example,source,target,translation");
        requireRule(plain(row.source, 64) && /^[a-z]+(?:[ '-][a-z]+)*$/.test(row.source) &&
            row.source.length >= 3 && (scope !== "slang" || row.source.indexOf(" ") >= 0) &&
            !advice(row.source));
        requireRule(typeof row.target === "string" && row.target !== "en" && supportsTarget(row.target) &&
            plain(row.translation, 64) && !/[.!?;:。！？；：]/.test(row.translation) &&
            plain(row.example, 192) && row.example.toLowerCase().indexOf(row.source) >= 0);
        var key = row.target + "/" + row.source, spell = fingerprint(row.source);
        requireRule(!seen[key] && !aliases[spell] && !identities[spell] && (!stock || !(spell in stock)));
        seen[key] = true;
        rows.push({source:row.source, target:row.target, translation:row.translation, scope:scope});
    }
    data.terms.forEach(function (row) { add(row, "term"); });
    data.slang.forEach(function (row) { add(row, "slang"); });
    return {revision:data.revision, aliases:aliases, rows:rows};
}

export {validateDictionary};
