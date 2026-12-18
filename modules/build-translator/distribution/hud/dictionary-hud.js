// SPDX-License-Identifier: MPL-2.0
// Keep the original index separate: an update can withdraw an alias but can
// never overwrite a game identity or supply a resource token of its own.
var stockBuildNames = BUILD_TRANSLATOR_NAMES;
var buildDictionaryRevision = 0;
var currentDictionaryText = "";
function compileBuildDictionary(data) {
    var compiled = validateDictionary(data, function (target) {
        return BUILD_TRANSLATOR_LANGUAGES.some(function (row) { return row.code === target; });
    }, stockBuildNames);
    var names = Object.create(stockBuildNames);
    var limit = 0;
    Object.keys(stockBuildNames).concat(Object.keys(compiled.aliases)).forEach(function (key) {
        limit = Math.max(limit, parseInt(key, 10));
    });
    Object.keys(compiled.aliases).forEach(function (key) { names[key] = compiled.aliases[key]; });
    var prose = buildProseMatcher(compiled.rows);
    return function activate() {
        if (compiled.revision <= buildDictionaryRevision) return false;
        BUILD_TRANSLATOR_NAMES = names;
        officialNameLimit = limit;
        buildProseRules = prose;
        buildDictionaryRevision = compiled.revision;
        currentDictionaryText = JSON.stringify(data);
        return true;
    };
}
compileBuildDictionary(BUILD_TRANSLATOR_DICTIONARY)();

// CEF may coalesce title events. Accept one ordered, bounded document or none.
// The caller checks the session and idle grant before trusting each part.
function createDictionaryReceiver() {
    var packet = null;
    return function receive(m) {
        if (!Number.isSafeInteger(m.part) || !Number.isSafeInteger(m.parts) ||
                m.parts < 1 || m.parts > 22 || m.part < 0 || m.part >= m.parts ||
                typeof m.chunk !== "string" || !m.chunk || m.chunk.length > 1500) {
            packet = null;
            return;
        }
        if (!m.part) packet = {id:m.id, parts:m.parts, next:0, data:""};
        if (!packet || packet.id !== m.id || packet.parts !== m.parts ||
                packet.next !== m.part || packet.data.length + m.chunk.length > 32768) {
            packet = null;
            return;
        }
        packet.data += m.chunk;
        if (++packet.next < packet.parts) return;
        var text = packet.data;
        packet = null;
        try {
            var data = JSON.parse(text);
            if (data.revision > buildDictionaryRevision) {
                return {revision:data.revision, activate:compileBuildDictionary(data)};
            }
            // A dashboard veto can race a valid receipt. A later idle
            // interval may acknowledge the exact already-installed pack.
            if (m.id && data.revision === buildDictionaryRevision && text === currentDictionaryText)
                return {revision:data.revision, installed:true};
        } catch (_) { /* Incompatible game, malformed data or incomplete transfer. */ }
    };
}
