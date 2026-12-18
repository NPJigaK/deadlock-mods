// SPDX-License-Identifier: MPL-2.0
// The caller submits a fresh, ordered list of eligible cache misses each tick.
function createDemandQueue() {
    var maxEntries = 200;
    var lastId = 0;
    var running = null;

    function update(ordered, enabled) {
        if (enabled !== true || !Array.isArray(ordered)) {
            stop();
            return null;
        }

        var best = null;
        var bestPriority = 5;
        var matching = null;
        var matchingPriority = 5;
        // Only the overall winner and the best entry for the running key can
        // be chosen. Strict comparisons keep the first entry at each priority.
        for (var i = 0, eligible = 0; i < ordered.length && eligible < maxEntries; i++) {
            var entry = ordered[i];
            if (!entry || typeof entry !== "object") continue;
            var key = entry.key;
            var priority = entry.priority;
            if (typeof key !== "string" || !key.length || typeof priority !== "number" ||
                priority < 0 || priority > 4 || priority % 1 !== 0) continue;
            eligible++;
            if (priority < bestPriority) {
                best = entry;
                bestPriority = priority;
            }
            if (running && key === running.key && priority < matchingPriority) {
                matching = entry;
                matchingPriority = priority;
            }
        }

        if (!best) {
            stop();
        } else if (matching && matchingPriority === bestPriority) {
            running.entry = matching;
        } else {
            running = {id: ++lastId, key: best.key, entry: best};
        }
        return current();
    }

    function finish(id) {
        if (!running || id !== running.id) return null;
        var entry = running.entry;
        stop();
        return entry;
    }

    function stop() {
        running = null;
    }

    function current() {
        return running ? {id: running.id, entry: running.entry} : null;
    }

    return {update: update, finish: finish, stop: stop, current: current};
}
