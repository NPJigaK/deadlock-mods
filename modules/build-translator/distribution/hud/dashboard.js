// SPDX-License-Identifier: MPL-2.0
// Only the HUD can prepare a model or send content. The dashboard reports
// fresh observations and can revoke work.
function startBuildTranslatorDashboard($, options) {
    "use strict";
    var root = $.GetContextPanel();
    if (root.id !== "Dashboard" && root.paneltype !== "CitadelDB") return;
    var client = String(Date.now()) + String(Math.floor(Math.random() * 1e6));
    var frame, since = null;
    var armed = false, pending = false, hello = false, seq = 0, last = 0;
    var awaySince = null, departed = false, conflict = false, held = false, nextClear = 0, lastCover;
    var botExitPending = false, clearSince = null, lastSample = null;
    function live(p) { return !!p && p.IsValid(); }
    function has(p, name) { return live(p) && p.BHasClass(name); }
    function veto() {
        if (!pending || !hello || !live(frame)) return;
        pending = false;
        frame.SetURL(options.url + "#dq-" + client + "-" + (++seq) + "-veto");
    }
    function reportState(data, now) {
        var clear = data.visible && data.game && data.hideout && !data.connecting &&
            !data.searching && !data.lobby && !data.rejoin;
        var connecting = data.connecting || data.searching || (data.rejoin && data.game);
        if (!clear) {
            botExitPending = false;
            clearSince = null;
            var lost = since !== null;
            since = null;
            // Loss of a connection during exit can show a transient rejoin
            // button. Never count that as proof of departure or return.
            if ((armed || lost || connecting || data.lobby || data.rejoin) &&
                    (!held || connecting && !conflict)) {
                held = pending = true;
                departed = false;
                awaySince = null;
                veto();
            }
            conflict = connecting;
            if (held && data.visible && data.game && !data.hideout && !connecting) {
                if (awaySince === null || now < awaySince) awaySince = now;
                if (now - awaySince >= 500) departed = true;
            } else awaySince = null;
            return;
        }
        conflict = false;
        awaySince = null;
        if (held && !departed) return;
        // Play can close the bot picker while the dashboard still reports
        // Hideout for another second. Keep sending covered heartbeats until
        // fresh positive samples settle. Any veto above wins immediately.
        if (data.bots) botExitPending = true;
        if (botExitPending) {
            if (data.covered) clearSince = null;
            else {
                if (clearSince === null || now < lastSample || now - lastSample > 750) clearSince = now;
                if (now - clearSince >= 1500) {
                    botExitPending = false;
                    clearSince = null;
                }
            }
            lastSample = now;
        }
        var covered = data.covered || botExitPending;
        if (since === null || now < since) since = now;
        if (now - since < 500) return;
        if (!armed) {
            // A conflict before the page existed needs positive departure
            // and return too. No previous permission exists to revoke here.
            held = pending = false;
            frame = root.FindChildTraverse("BTTranslatorBrowser");
            if (!live(frame)) throw Error("Missing stop panel");
            armed = true;
            $.RegisterEventHandler("HTMLStartRequest", frame, function () { return false; });
            $.RegisterEventHandler("HTMLTitle", frame, title);
            frame.SetURL(options.url + "#dq-" + client + "-0-dashboard");

            return;
        }
        if (!hello || pending || !live(frame)) return;
        if (held) { held = false; nextClear = 0; }
        if (now < nextClear && lastCover === covered) return;
        lastCover = covered;
        nextClear = now + 750;
        frame.SetURL(options.url + "#dq-" + client + "-" + (++seq) +
            (covered ? "-cover~" : "-clear~") + now);
    }
    function title(a, b) {
        var raw = typeof b === "string" && b.indexOf("bt-dq:") === 0 ? b : a;
        if (typeof raw !== "string" || raw.indexOf("bt-dq:") !== 0 || raw.length > 4096) return false;
        var m;
        try { m = JSON.parse(raw.slice(6)); } catch (_) { return false; }
        if (!m || m.client !== client || !Number.isSafeInteger(m.n) || m.n <= last) return false;
        last = m.n;
        if (m.event === "hello" && m.id === 0 && !hello) {
            hello = true;

            veto();
        } else if (m.event === "failed") {
            hello = false;
        }
        return false;
    }
    function observe(now) {
        var data = {visible:root.visible, hideout:has(root,"connectedToHideout"),
            game:has(root,"connectedToGame"),
            connecting:has(root,"connecting_server"), searching:has(root,"in_matchmaking"),
            lobby:has(root,"is_in_lobby"), rejoin:has(root,"CanReconnect") || has(root,"reconnect_available")};
        // The page and its child buttons can remain visible after Back.
        // Only the native dashboard flag follows the active bot page.
        data.bots = has(root, "isShowingPlayPageBots");
        data.covered = data.bots;
        var manager = root.FindChildTraverse("PopupManager");
        if (live(manager)) for (var i = 0; i < manager.GetChildCount(); i++) {
            var popup = manager.GetChild(i);
            if (live(popup) && popup.visible && !has(popup, "Hidden") &&
                    (popup.paneltype === "CitadelPopupRosterSelect" || popup.paneltype === "PopupSettings"))
                data.covered = true;
        }
        reportState(data, now);
    }
    function tick() {
        if (!live(root)) return;
        try { observe(Date.now()); }
        catch (_) { pending = true; if (live(frame)) frame.SetURL("about:blank"); return; }
        $.Schedule(0.075, tick);
    }
    $.Schedule(0.1, tick);
}
