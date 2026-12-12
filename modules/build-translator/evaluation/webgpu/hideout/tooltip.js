// SPDX-License-Identifier: MPL-2.0
// build-translator: static-html-panel
// Hideout lifecycle test. Keep the stock label bound while a request runs.
(function () {
    "use strict";
    var ctx = $.GetContextPanel();
    var url = URL_HERE;
    var lock = LOCK_HERE;
    // OPTIONAL_OFFICIAL_NAMES
    var prefix = "build-translator:v1:";
    var token = "#Citadel_Item_Build_Annotation";
    var placeholder = $.Localize(token);
    var client, ready = false, serial = 0, hover;

    function note() {
        var primary = ctx.FindChildTraverse("PrimaryTooltipContainer");
        var native = ctx.FindChildTraverse("BuildTranslatorAnnotation");
        var label = ctx.FindChildTraverse("BuildTranslatorTranslation");
        var status = ctx.FindChildTraverse("BTNoteState");
        var progress = ctx.FindChildTraverse("BTNoteProgress");
        var title = ctx.FindChildTraverse("ModName");
        if (!primary || !native || !label || !status || !progress || !title) return null;
        var root = primary.GetParent();
        if (!root.BHasClass("TooltipVisible")) return null;
        for (var p = native.GetParent(); p; p = p.GetParent()) {
            if (p.BHasClass("HasAnnotation")) {
                var text = native.text;
                if (!text || !text.trim() || text === token || text === placeholder) return null;
                return {native:native, label:label, status:status, progress:progress,
                    title:title.text, text:text};
            }
            if (p === root) break;
        }
        return null;
    }
    function same(a,b) {
        return a && b && a.native === b.native && a.label === b.label &&
            a.progress === b.progress && a.status === b.status &&
            a.title === b.title && a.text === b.text;
    }
    function endProgress(entry,reason) {
        if (entry.progressAt === undefined) return;
        if (entry.progress.IsValid()) entry.progress.visible = false;
        var at = Date.now();
        $.Msg("[BT-Note-Progress] " + JSON.stringify({event:"hidden", id:entry.id, at:at,
            visible_ms:at-entry.progressAt, reason:reason}));
        entry.progressAt = undefined;
    }
    function clear(reason) {
        if (!hover) return;
        endProgress(hover,reason);
        if (hover.label.IsValid()) hover.label.visible = false;
        if (hover.status.IsValid()) hover.status.visible = false;
        if (hover.applied && hover.native.IsValid()) hover.native.visible = hover.wasVisible;
        hover = null;
    }
    function issue() {
        if (!ready || !hover || hover.sent || !same(hover,note())) return;
        var entry = hover;
        entry.sent = true;
        entry.id = Date.now() + "-" + (++serial);
        var fragment;
        try {
            fragment = typeof nameFragment === "function"
                ? nameFragment(entry.text, officialIndex, function (key) { return $.Localize(key); })
                : encodeURIComponent(entry.text);
        } catch (error) { return; }
        // This test only accepts whole notes. Never cache a partial translation.
        if (fragment.length > 1000) return;
        // Keep labels in memory for this one hover. Log counts only.
        entry.targets = [];
        if (fragment.indexOf("n/") === 0) {
            var names = JSON.parse(decodeURIComponent(fragment.slice(2)))[1];
            for (var i = 0; i < names.length; i++) entry.targets.push(names[i][1]);
        }
        $.Msg("[BT-Note] request " + Date.now() + " chars=" + entry.text.length);
        client.SetURL(url + "#" + entry.id + ":" + fragment);
        var id = entry.id;
        $.Schedule(0.18, function () {
            // A paused entry may be retried before the previous timer runs.
            if (ctx.IsValid() && entry === hover && entry.id === id && !entry.done && same(entry,note())) {
                entry.progress.visible = true;
                entry.progressAt = Date.now();
                $.Msg("[BT-Note-Progress] " + JSON.stringify({event:"shown", id:id, at:entry.progressAt}));
            }
        });
    }
    function onTitle(first,second) {
        var raw = typeof second === "string" && second.indexOf(prefix) === 0 ? second : first;
        if (typeof raw !== "string" || raw.indexOf(prefix) !== 0) return false;
        var m;
        try { m = JSON.parse(raw.slice(prefix.length)); } catch (error) { return false; }
        if (!m || !ctx.IsValid()) return false;
        if (m.id === "boot" && m.lock === lock) {
            ready = true;
            issue();
            return false;
        }
        if (!hover || !same(hover,note())) return false;
        if (m.id === "status" && m.stage === "resuming" && hover.retryOnResume) {
            hover.status.visible = false;
            hover.retryOnResume = hover.paused = hover.done = hover.sent = false;
            hover.start = Date.now();
            issue();
            return false;
        }
        if (m.id !== hover.id || hover.done) return false;
        hover.done = true;
        hover.status.visible = false;
        var paused = m.stage === "paused";
        var complete = m.stage === "complete" && typeof m.text === "string" && m.text.trim();
        var reason = "failed";
        if (paused) reason = "paused";
        else if (complete) reason = "complete";
        endProgress(hover,reason);
        hover.retryOnResume = paused || m.error === "OwnerClosed";
        if (paused) {
            hover.paused = true;
            hover.status.text = "試合中は新規翻訳を停止中";
            hover.status.visible = true;
        } else if (complete) {
            hover.wasVisible = hover.native.visible;
            hover.applied = true;
            hover.label.text = m.text;
            hover.native.visible = false;
            hover.label.visible = true;
            if (m.route === "menu" && m.stored === true) {
                client.SetURL(url + "#displayed-" + hover.id);
            }
        }
        var info = {at:Date.now(), elapsed:Date.now()-hover.start, applied:!!hover.applied,
            paused:!!hover.paused, chars:hover.text.length, out:hover.applied ? m.text.length : 0};
        if (m.route === "cache" || m.route === "menu") info.route = m.route;
        if (hover.targets && hover.targets.length) {
            info.hints = hover.targets.length;
            info.found = 0;
            var remaining = hover.applied ? m.text : "";
            hover.targets.slice().sort(function (a,b) { return b.length - a.length; }).forEach(function (target) {
                var index = remaining.indexOf(target);
                if (index < 0) return;
                info.found++;
                remaining = remaining.slice(0,index) + "\n" + remaining.slice(index+target.length);
            });
        }
        if (typeof m.sample === "string" && /^[0-9a-f]{20}$/.test(m.sample)) info.sample = m.sample;
        ["ms","downloaded","dispatch","submit"].forEach(function (key) {
            if (typeof m[key] === "number") info[key] = m[key];
        });
        $.Msg("[BT-Note] " + JSON.stringify(info));
        return false;
    }
    function scan() {
        if (!ctx.IsValid()) {
            clear("destroyed");
            return;
        }
        var next = note();
        if (!same(hover,next)) {
            clear(next ? "switched" : "left");
            if (next) {
                hover = next;
                hover.start = Date.now();
                if (!client) {
                    client = ctx.FindChildTraverse("BuildTranslatorBrowser");
                    $.RegisterEventHandler("HTMLStartRequest",client,function () { return false; });
                    $.RegisterEventHandler("HTMLTitle",client,onTitle);
                    client.SetURL(url);
                }
            }
        } else issue();
        $.Schedule(next ? 0 : 0.05,scan);
    }
    $.Schedule(0,scan);
})();
