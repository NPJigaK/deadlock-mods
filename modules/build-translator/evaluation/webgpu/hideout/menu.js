// SPDX-License-Identifier: MPL-2.0
(function () {
    "use strict";
    var ctx = $.GetContextPanel();
    var prefix = "build-translator:v1:";
    var url = URL_HERE;
    var companion = typeof NEXT_HERE === "string" ? NEXT_HERE : "";
    var slot = 1;
    var panel, displayed = 0, lastDisplay = 0, returning = false;
    // Opt-in Hideout test only. The normal prepare and retirement URLs never
    // schedule transitions. On a controlled restart the page starts paused.
    function simulate(stage, seq) {
        if (url.indexOf("#simulate-") < 0 || returning) return;
        if (stage === "displayed" && seq > lastDisplay) {
            // HTMLTitle can repeat the previous title during navigation.
            lastDisplay = seq;
            if (++displayed !== 2) return;
            $.Schedule(8, function () {
                if (panel.IsValid()) panel.SetURL(url.replace("#simulate-", "#match-"));
            });
        }
        if (stage === "paused-miss") {
            returning = true;
            $.Schedule(18, function () {
                if (panel.IsValid()) panel.SetURL(url.replace("#simulate-", "#prepare-"));
            });
        }
    }
    var start = Date.now(), last = start, windowStart = start, count = 0, max = 0, slow = 0;
    function tick() {
        var now = Date.now();
        var gap = now - last;
        last = now;
        max = Math.max(max, gap);
        count++;
        if (gap > 33) slow++;
        if (now - windowStart > 2000) {
            $.Msg("[BT-Gap] " + now + " " + (now-windowStart) + " " + count + " " + max + " " + slow);
            count = 0; max = 0; slow = 0; windowStart = now;
        }
        if (now - start < 600000 && ctx.IsValid()) $.Schedule(0, tick);
    }
    function onTitle(first, second) {
        var title = typeof second === "string" && second.indexOf(prefix) === 0 ? second : first;
        if (typeof title !== "string" || title.indexOf(prefix) !== 0) return false;
        var m;
        try { m = JSON.parse(title.slice(prefix.length)); } catch (err) { return false; }
        if (!m || m.id !== "status") return false;
        var details = {at:Date.now(), elapsed:Date.now()-start, slot:slot};
        function copy(from, keys) {
            keys.forEach(function (key) {
                if (from[key] !== undefined && /^[a-zA-Z0-9_./-]{1,32}$/.test(String(from[key]))) details[key] = from[key];
            });
        }
        copy(m.profile || {}, ["controlled","chrome","jspi","relaxed","isolated","freeMiB","persisted","opfs","vendor",
            "arch","fallback","fp16","maxBufferMiB","check","engine","sw","cache","workerVendor","adapterAPI",
            "readyMs","loadMs","loadAt","loadedAt","buffers","device","layers","bufferMiB","cpu","error"]);
        if (details.error) details.cause = details.error;
        copy(m, ["stage","phaseAt","inferenceAt","finishedAt","total","done","ms","detachMs","downloaded","stored","error"]);
        $.Msg("[BT-Menu] " + JSON.stringify(details));
        simulate(m.stage, m.seq);
        if (companion && (m.stage === "seeded" || m.stage === "retired")) {
            var next = companion;
            companion = "";
            $.Schedule(1, function () {
                if (!panel.IsValid()) return;
                slot = 2;
                panel.SetURL(next);
            });
        }
        return false;
    }
    $.Msg("[BT-Menu] start " + start);
    $.Schedule(0, tick);
    $.Schedule(0.5, function () {
        panel = ctx.FindChildTraverse("BTPrepareBrowser");
        if (!panel || typeof panel.SetURL !== "function") {
            $.Msg("[BT-Menu] no-html-panel"); return;
        }
        $.RegisterEventHandler("HTMLStartRequest", panel, function () { return false; });
        $.RegisterEventHandler("HTMLTitle", panel, onTitle);
        panel.SetURL(url);
        $.Msg("[BT-Menu] requested " + Date.now());
    });
})();
