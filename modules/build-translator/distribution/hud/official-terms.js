// SPDX-License-Identifier: MPL-2.0
// The build supplies English name fingerprints, kinds and resource keys.
// Match on demand, without scanning the whole catalog or copying translations.
var officialNameLimit = Object.keys(BUILD_TRANSLATOR_NAMES).reduce(function (limit, key) {
    return Math.max(limit, parseInt(key, 10));
}, 0);

function officialBoundary(ch) {
    return !ch || /[\s.,!?;:()[\]{}"'“”‘’/+&|=<>*~\-–—→、。！？（）【】]/.test(ch);
}

function officialMatches(source) {
    var found = [];
    for (var i = 0; i < source.length; i++) {
        if (!officialBoundary(source.charAt(i-1)) || /\s/.test(source.charAt(i))) continue;
        // The t in "don't pulse" belongs to the verb. Other apostrophes
        // can mark an elision or quote before a legitimate name.
        if (/[Tt]/.test(source.charAt(i)) && /['’]/.test(source.charAt(i-1)) &&
            /[Nn]/.test(source.charAt(i-2))) continue;
        var best = null, count = 0, a = 2166136261, b = 5381;
        for (var j = i; j < source.length && count < officialNameLimit; j++) {
            if (/\s/.test(source.charAt(j))) continue;
            var code = source.charCodeAt(j);
            if (code >= 65 && code <= 90) code += 32;
            a = Math.imul(a ^ code, 16777619) >>> 0;
            b = (b*33 + code) >>> 0;
            count++;
            if (!officialBoundary(source.charAt(j+1))) continue;
            var entry = BUILD_TRANSLATOR_NAMES[count + ":" + a + ":" + b];
            if (entry !== undefined) best = {start:i, end:j+1, entry:entry};
        }
        if (!best) continue;
        // Reserve the longest span even if it is ambiguous or unavailable.
        // A shorter item inside an ability must not take its place.
        if (best.entry) found.push(best);
        i = best.end - 1;
    }
    return found;
}

// Ordinary senses that need a local cue. This is a reviewed list of
// exceptions, separate from the generated identities and stat glossary.
var commonBuildWords = {
    hero: ("seven pocket graves silver ivy lash mirage haze paradox kelvin dynamo warden " +
        "wraith viscous victor drifter shiv calico rem").split(" "),
    ability: ("combo flight stake barrage grapple willpower affliction malice burrow fixation " +
        "scorn rake rend riposte doorway napalm singularity assassinate bloodletting " +
        "telekinesis jumpstart afterburn").split(" "),
    item: ("unstoppable leech refresher indomitable berserker capacitor fortitude colossus " +
        "scourge frenzy grit headhunter infuser inhibitor juggernaut rebuttal silencer ricochet " +
        "decay sharpshooter suppressor knockdown stalker activereload arcticblast burstfire " +
        "cheatdeath closequarters coldfront extendedmagazine extracharge extrahealth extraregen " +
        "extraspirit extrastamina glasscannon greaterexpansion healingbooster hollowpoint " +
        "improvedspirit infiniterounds longrange luckyshot magiccarpet openingrounds pointblank " +
        "rapidrecharge reactivebarrier returnfire splitshot surgeofpower dispelmagic weightedshots weaponshield").split(" ")
};

// Check each occurrence separately, even in "against Seven for seven seconds".
function officialContext(source, span, list) {
    if (list) return true;
    var kind = span.entry[0];
    var name = source.slice(span.start, span.end).toLowerCase().replace(/\s/g, "");
    if (commonBuildWords[kind].indexOf(name) < 0) return true;
    var before = source.slice(Math.max(0, span.start-88), span.start).toLowerCase()
        .replace(/\bvs\./g, "vs ").split(/[.!?;\n|]/).pop().trim().replace(/\s+/g, " ");
    var after = source.slice(span.end, span.end+72).toLowerCase().split(/[.!?;\n|]/)[0].trim();
    if (kind === "hero") {
        if (name === "seven" && /^(?:seconds?|secs?|s|minutes?|mins?|items?|shots?|stacks?|times?|hits?|points?|levels?|slots?|players?|enemies|souls?|more|or more)\b/.test(after)) return false;
        if (name === "pocket" && /\b(?:in|into|out of) (?:the|your|my|a)$/.test(before)) return false;
        if (name === "silver" && /^(?:bullet|lining|rank|tier)\b/.test(after)) return false;
        return /\b(?:against|vs|versus|counter|counters|countering|enemy|their|allied|playing|play as|focus|kill|avoid|fight|fighting|target|chase|on|as|dealing with)(?: (?:an?|the|fed|enemy))?$/.test(before) ||
            /\b(?:against|vs|versus|counter|enemy)\b.{1,42}(?:,|\/|\band|\bor)$/.test(before) ||
            /^(?:['’]s|has|gets|uses|ult|build|matchup|players?|counters?|is (?:fed|ahead|strong|on))\b/.test(after);
    }
    if (kind === "ability") {
        return /\b(?:use|using|cast|casting|level|upgrade|max|max out|unlock|channel|press|activate|dodge|interrupt|counter|avoid|cancel|cooldown of|points? in)(?: your| their| his| her)?$/.test(before) ||
            /^(?:cooldown|cd|damage|range|duration|first|second|last|at level)\b/.test(after);
    }
    if (name === "weaponshield" && (/\b(?:(?:break|destroy|grant)(?:s|ing)?|(?:deplet|remov|los|restor)(?:es?|ing))(?: (?:the|your|their|his|her))?$/.test(before) ||
        /^(?:breaks?|expires?|runs? out|is (?:broken|gone|depleted))\b/.test(after))) return false;
    if (/^(?:range|distance|combat|fights?|shots?|weapons?|accuracy|bonus|playstyle|engagements?)\b/.test(after)) return false;
    var shop = before.replace(/\s+(?:an?|the|your|another|early|a second)$/, "");
    return /\b(?:buy|buying|bought|sell|selling|sold|purchase|pick up|pickup|get|getting|grab|rush|rushing|take|skip|delay|drop|swap|replace|upgrade|avoid|keep|equip|prioritize|build|use|pop|activate)$/.test(shop) ||
        /\b(?:instead of|upgrade to|build into|swap to|switch to|save for|save up for|before|after|prio|alternative to|replacement for)$/.test(shop) ||
        /\b(?:replace|trade|swap|sell|skip|upgrade|combine|pair|buy|choose|get)\b.{0,46}\b(?:over|for|with|into|to|plus|or|and|before|after)$/.test(shop) ||
        /^(?:first|second|third|last|instead|builds? into|upgrades? to|costs?|swaps?|alternatives?|replacements?|is (?:cheaper|expensive|optional|mandatory|a must|worth|a good buy))\b/.test(after);
}

function officialLabel($, entry) {
    var token = entry[1], keys = [token];
    if (entry[0] === "hero") keys.push(token + ":n", "Steam_RP_" + token);
    for (var i = 0; i < keys.length; i++) {
        var label;
        try { label = $.Localize("#" + keys[i]); } catch (_) { continue; }
        if (typeof label !== "string") continue;
        // Some locales annotate hero nouns with a grammatical gender.
        label = label.replace(/^#\|(?:m[ap]?|[fn])\|#/, "").trim();
        if (!label || label.length > 96 || label === keys[i] || label === token ||
            /[#<>{}\x00-\x1f\x7f]/.test(label)) continue;
        return label;
    }
    return "";
}

// Compile the validated dictionary once per activation. Each target has its own
// literal trie, so matching costs depend on the field and possible prefixes,
// and do not require a scan of unrelated entries or an executable pattern.
function proseSpace(ch) {
    return /[^\S\r\n\v\f\u2028\u2029]/.test(ch);
}

function proseBoundary(source, at) {
    var ch = source.charAt(at);
    if (!officialBoundary(ch)) return false;
    // Quotes can surround a phrase, but an apostrophe inside a word cannot
    // create a second word start or end (e.g. in "don't" or "rate's").
    return !/['’]/.test(ch) || !/[a-z]/i.test(source.charAt(at-1)) ||
        !/[a-z]/i.test(source.charAt(at+1));
}

function buildProseMatcher(rows) {
    var targets = Object.create(null);
    rows.forEach(function (row) {
        var node = targets[row.target] || (targets[row.target] = {edges:Object.create(null)});
        var key = row.source.toLowerCase().replace(/[^\S\r\n\v\f\u2028\u2029]+/g, " ");
        for (var i = 0; i < key.length; i++) {
            var ch = key.charAt(i);
            node = node.edges[ch] || (node.edges[ch] = {edges:Object.create(null)});
        }
        node.translation = row.translation;
    });
    return function (source, target) {
        var root = targets[target], cursor = 0, pieces = [], required = [];
        if (!root) return {text:source, required:required};
        for (var i = 0; i < source.length; i++) {
            if (!proseBoundary(source, i-1) || /\s/.test(source.charAt(i))) continue;
            var node = root, best = null, end = i;
            for (var j = i; j < source.length;) {
                var ch = source.charAt(j++);
                if (/[A-Z]/.test(ch)) ch = ch.toLowerCase();
                if (proseSpace(ch)) {
                    ch = " ";
                    while (j < source.length && proseSpace(source.charAt(j))) j++;
                }
                node = node.edges[ch];
                if (!node) break;
                if (node.translation !== undefined && proseBoundary(source, j)) {
                    best = node.translation;
                    end = j;
                }
            }
            if (best === null) continue;
            pieces.push(source.slice(cursor, i), best);
            required.push(best);
            cursor = end;
            i = end-1;
        }
        pieces.push(source.slice(cursor));
        return {text:pieces.join(""), required:required};
    };
}

var buildProseRules = buildProseMatcher([]);

function requiredBuildVocabulary(answer, required, target) {
    if (!required.length) return true;
    // Retain the existing Japanese stat check's tolerance of whitespace
    // between characters. Other vocabularies retain word spacing.
    function normalized(s) {
        return s.toLowerCase().replace(/\s+/g, target === "ja" ? "" : " ");
    }
    function wordChar(ch) {
        return /[0-9_]/.test(ch) || ch.toLowerCase() !== ch.toUpperCase();
    }
    var text = normalized(answer);
    // Long translations claim their occurrences first. Each matched phrase
    // needs its own occurrence, even when two approved translations overlap.
    var words = required.map(normalized).sort(function (a, b) { return b.length-a.length; });
    var occupied = [], next = Object.create(null);
    return words.every(function (word) {
        for (var i = text.indexOf(word, next[word] || 0); i >= 0; i = text.indexOf(word, i+1)) {
            var end = i + word.length;
            if (target !== "ja" && (wordChar(word.charAt(0)) && wordChar(text.charAt(i-1)) ||
                    wordChar(word.charAt(word.length-1)) && wordChar(text.charAt(end)))) continue;
            var j = i;
            while (j < end && !occupied[j]) j++;
            if (j < end) continue;
            for (j = i; j < end; j++) occupied[j] = true;
            next[word] = end;
            return true;
        }
        return false;
    });
}

// Keep names out of prose inference even when the two languages match.
// This also keeps game labels from defeating the engine's English command
// checks. The browser stores only the template. Rebind its references to
// this field's UI labels on each lookup, just as for a live translation.
function prepareBuildTerms($, source, target) {
    var ui = translatorGameLanguage($), hits = officialMatches(source);
    var cursor = 0, rest = "";
    hits.forEach(function (hit) {
        rest += source.slice(cursor, hit.start);
        cursor = hit.end;
    });
    rest += source.slice(cursor);
    var list = !!hits.length && /^[\s,;/+&|:()[\].!?*<>→\-–—]*$/.test(rest);
    var slots = [], pieces = [], resolved = Object.create(null), required = [];
    function prose(s) {
        if (list) return s;
        var result = buildProseRules(s, target);
        required = required.concat(result.required);
        return result.text;
    }
    cursor = 0;
    hits.forEach(function (hit) {
        if (!officialContext(source, hit, list)) return;
        var token = hit.entry[1];
        if (resolved[token] === undefined) resolved[token] = officialLabel($, hit.entry);
        // On a missing resource preserve exactly what the author wrote.
        var label = resolved[token] || source.slice(hit.start, hit.end);
        pieces.push(prose(source.slice(cursor, hit.start)));
        if (list) pieces.push(label);
        else {
            var ref = "BT" + hit.entry[0].charAt(0).toUpperCase() + (slots.length + 1);
            slots.push({ref:ref, label:label});
            pieces.push(ref);
        }
        cursor = hit.end;
    });
    pieces.push(prose(source.slice(cursor)));
    var text = pieces.join("");
    if (!uiInput(text) || /BT[IHA]\s*\d/i.test(source)) return {blocked:true};

    function restore(answer) {
        if (typeof answer !== "string" || !answer.trim() || translatorGameLanguage($) !== ui) return null;
        if (list) return answer === text ? text : null;
        if (!requiredBuildVocabulary(answer, required, target)) return null;
        if (slots.length) {
            var seen = [], invalid = false;
            answer = answer.replace(/BT([IHA])\s*(\d+)/gi, function (match, kind, n, at) {
                var slot = slots[Number(n)-1];
                if (!slot || slot.ref !== "BT" + kind.toUpperCase() + n || seen[n] ||
                        /[A-Za-z0-9_]/.test(answer.charAt(at-1) + answer.charAt(at+match.length))) {
                    invalid = true;
                    return "";
                }
                seen[n] = true;
                return slot.label;
            });
            if (invalid || !slots.every(function (_, i) { return seen[i+1]; })) return null;
        }
        if (/BT[IHA]\s*\d/i.test(answer) || answer.length > 1600) return null;
        return answer;
    }
    return {text:text, literal:list ? text : null, restore:restore};
}
