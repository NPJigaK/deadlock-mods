// SPDX-License-Identifier: MPL-2.0
// One HUD owns the gate. A known stop overrides browser
// readiness, manual resume, queued work and any pending translation reply.
function createMatchLifecycle() {
    "use strict";
    var first = null, blocked = false, left = false;
    var outside = null, trip = "", holding = false;
    function observe(input, now) {
        var display = input.display === true;
        // Never apply evidence of a previous trip to a new connection.
        if (input.trip && input.trip !== trip) {
            trip = input.trip;
            blocked = true;
            left = false;
            first = outside = null;
        }
        if (input.conflict) { blocked = true; left = false; first = null; }
        if (input.away) { blocked = true; first = null; }
        if (input.away && display && !input.conflict) {
            if (outside === null || now < outside) outside = now;
            if (now - outside >= 500) left = true;
        } else outside = null;
        var mode;
        if (input.conflict) mode = "conflict";
        else if (input.away) mode = "away";
        else if (!input.safe) mode = "unknown";
        else if (input.veto) mode = "veto";
        else if (blocked && !left) mode = "blocked";
        // Escape is not a grant. Only preserve an existing guarded session
        // across an otherwise fully verified Hideout sample.
        else if (input.menu) mode = holding && input.resident === true &&
            now >= first ? "suspended" : "unknown";
        else {
            if (first === null || now < first) first = now;
            mode = now - first >= 500 ? "allowed" : "settling";
            if (mode === "allowed") { left = false; blocked = false; }
        }
        holding = mode === "allowed" || mode === "suspended";
        if (!holding && mode !== "settling") first = null;
        return {mode:mode, allow:mode === "allowed", suspend:mode === "suspended",
            display:display && !input.menu,
            cacheOnly:mode !== "allowed" && mode !== "settling"};
    }
    return {observe:observe};
}
