// SPDX-License-Identifier: MPL-2.0
function startBuildTranslatorHud($, options) {
    var hud = $.GetContextPanel();
    var reader = createDemandReader($, hud), gate = createDemandState();
    var life = createMatchLifecycle(), layer = createPairedLayer($, hud);
    var browser = createDemandBrowser($, hud, options, changedTarget);
    var runner = createDemandRunner(browser), access, safe = false;
    var idle = false, painted = false, healthySince = null;
    var slot, previewRoot, previewControls, shopControls, currentMode = "";
    var translated = true, interacted = false, owner = "";
    var hintSince = null, showingHint = false;
    var checking = false, drawn = null, errors = 0, everReady = false;

    function live(p) { return !!p && p.IsValid(); }
    function has(p, name) { return live(p) && p.BHasClass(name); }
    function clearDrawing() { drawn = null; layer.clear(); }
    function hide() {
        var previous = slot;
        slot = null;
        showingHint = false;
        clearDrawing();
        if (previous) previous.hide();
    }
    function changedTarget() {
        // A reply or click cannot carry a result to a different target, on
        // either surface. Keep only freshly validated cache and native text.
        runner.invalidate();
        clearDrawing();
        interacted = true;
    }
    function checkDrawing() {
        checking = false;
        if (!drawn || !live(hud) || !layer.visible()) { drawn = null; return; }
        var reason;
        try {
            reason = reader.previewLoss(drawn);
            if (reason === "scroll") {
                layer.scroll();
                reason = "";
            }
            else if (!reason && layer.stale()) reason = "source";
        }
        catch (_) { reason = "invalid"; }
        if (reason) clearDrawing();
        else watchDrawing(drawn);
    }
    function watchDrawing(v) {
        drawn = v.owner === "preview" && layer.visible() ? v : null;
        if (drawn && !checking) {
            checking = true;
            $.Schedule(0.008, checkDrawing);
        }
    }
    function hudCover() {
        var manager = hud.FindChildTraverse("PopupManager");
        if (!live(manager)) return false;
        for (var i = 0; i < manager.GetChildCount(); i++) {
            var p = manager.GetChild(i);
            if (live(p) && p.visible && !has(p, "Hidden") &&
                    (p.paneltype === "PopupSettings" || p.paneltype === "CitadelPopupRosterSelect")) return true;
        }
        return false;
    }
    function session(ignoreMenu) {
        return hud.visible && has(hud, "loaded") && has(hud, "InHideout") &&
            has(hud, "connectedToHideout") && has(hud, "connectedToGame") &&
            (ignoreMenu || !has(hud, "ShowEscapeMenu")) &&
            !["inHideoutIntro", "in_matchmaking", "connecting_server",
                "CanReconnect", "reconnect_available", "isSpectator", "TeamSpectator",
                "replay_playback", "GameStatePreGame", "connectedToNewPlayerSandbox",
                "connectedToTutorial", "connectedToHeroTraining", "is_in_lobby"].some(function (key) {
                return has(hud, key);
            });
    }
    function mode(on) {
        if (on) interacted = true;
        if (translated === on) return;
        translated = on;
        clearDrawing();
    }
    function target(code) { browser.setTarget(code); }
    function retry() {
        if (!session() || browser.status().manual && (!access || !access.allow)) return;
        browser.retry();
    }
    function controls(v) {
        if (v.owner === "active") {
            if (!shopControls) shopControls = createTranslatorControls($, hud, "hud", mode, target, retry);
            return shopControls;
        }
        if (previewRoot !== v.root) {
            if (previewControls) previewControls.hide();
            previewRoot = v.root;
            previewControls = createTranslatorControls($, previewRoot, "preview", mode, target, retry);
        }
        return previewControls;
    }
    function inactive(now, reason, note) {
        gate.observe(null, note, now);
        hintSince = null;
        if (reason === "suspended" || safe && (reason === "closed" || reason === "covered" || reason === "absent")) runner.stop();
        else { runner.release(); browser.pause(); }
        hide();
        owner = "";
    }
    function resultScope(status) {
        return status.targetPending || status.target === "und" ? "" :
            "hy-q8/" + status.target + "/whole/2/" + translatorLocale($) + "/" + buildDictionaryRevision;
    }
    function sample(now) {
        var covered = browser.takeCover() || hudCover();
        var menu = has(hud, "ShowEscapeMenu") || !!covered;
        safe = !menu && session(true);
        var connected = has(hud, "connectedToGame");
        var away = connected && !has(hud, "InHideout") && !has(hud, "connectedToHideout");
        var conflict = ["connecting_server", "in_matchmaking", "CanReconnect", "reconnect_available",
            "GameStatePreGame", "is_in_lobby"].some(function (key) { return has(hud, key); });
        var visible = hud.visible && has(hud, "loaded") && connected &&
            !["ShowEscapeMenu", "isSpectator", "TeamSpectator", "replay_playback",
                "inHideoutIntro", "connecting_server"].some(function (key) { return has(hud, key); });
        var status = browser.status();
        if (browser.takeLostJob()) runner.stop(true);
        var resident = !status.manual && (status.phase === "ready" || status.phase === "loading");
        access = life.observe({safe:safe || menu && session(true), menu:menu, resident:resident,
            away:away, conflict:conflict, trip:status.trip, veto:status.blocked,
            display:visible && (safe || away)}, now);
        safe = access.allow && !status.manual;
        if (access.suspend) {
            inactive(now, "suspended");
            browser.tick(true);
            return 0.1;
        }
        if (!safe) {
            runner.release();
            browser.tick(false);
        } else {
            browser.tick(true);
            // A failing panel must not cause repeated model unload/reload cycles.
            if (!errors) browser.resume();
        }
        if (!access.display) { inactive(now, "unknown"); return 0.1; }
        var shop = hud.FindChildTraverse("CitadelHudHeroShop");
        if (!live(shop)) { inactive(now, "absent"); return 0.2; }
        if (!has(shop, "gShopOpen") || !shop.visible || !(shop.actuallayoutheight > 0)) {
            var gone = !has(shop, "gShopOpen") && gate.needsDismissal() && reader.tooltipGone();
            inactive(now, "closed", gone ? null : undefined);
            // Invisible geometry alone is not evidence that the shop closed.
            idle = safe && !has(shop, "gShopOpen") && !has(shop, "gBrowsingBuilds") && !has(shop, "gEditingBuilds");
            return 0.18;
        }
        var v = reader.view(shop, reader.equipped(shop)), note = reader.note();
        if (!v) { inactive(now, "covered", note); return 0.08; }
        var state = gate.observe(v, note, now);
        var replay = null;
        if (!state.stable) {
            runner.stop();
            if (state.retain && translated && owner === v.owner && !showingHint && resultScope(status)) {
                // Leave native scroll and clipping in charge. Never adopt a
                // late reply or an item that just passed under the pointer.
                layer.scroll();
                var visibleText = reader.visibleFields(v), scope = resultScope(status);
                var pending = layer.paint(runner.recall(visibleText, scope), null, v, visibleText, scope, true);
                watchDrawing(v);
                return pending ? 0.012 : 0.05;
            }
            if (state.replay && owner === "preview" && currentMode === v.detail && resultScope(status)) {
                var seen = reader.visibleFields(v);
                var saved = runner.recall(seen, resultScope(status));
                if (saved.length) replay = {fields:seen, saved:saved};
            }
            if (state.selectAnother || state.replay && !replay) {
                if (hintSince === null) hintSince = now;
                if (now - hintSince >= 500) {
                    var hintControl = controls(v);
                    if (slot !== hintControl) { hide(); slot = hintControl; }
                    clearDrawing();
                    owner = v.owner;
                    showingHint = true;
                    slot.update({selectAnother:true}, v);
                } else hide();
                return 0.05;
            }
            hintSince = null;
            if (!replay) {
                if (showingHint || v.loading || !v.ready || state.changed || owner !== v.owner) hide();
                else clearDrawing();
                return 0.05;
            }
        }
        hintSince = null;
        showingHint = false;
        if (currentMode !== v.detail) { currentMode = v.detail; translated = true; interacted = true; }
        var control = controls(v);
        if (slot !== control) { hide(); slot = control; }
        owner = v.owner;
        var fields = replay ? {visible:replay.fields} : reader.fields(v, state.direction);
        status = browser.status();
        if (status.phase === "ready") everReady = true;
        var failed = status.phase === "failed" || !!status.exhausted;
        var cacheOnly = !!replay || failed || status.manual || access.cacheOnly;
        var preparing = status.phase !== "ready" && !cacheOnly;
        var languageReady = !status.targetPending && status.target !== "und";
        if (cacheOnly || !languageReady) fields.near = fields.background = [];
        fields.lookaheadMaxChars = 120;
        fields.enabled = safe && !errors && !cacheOnly && languageReady && status.phase === "ready";
        fields.preparing = (preparing && !cacheOnly) || status.targetPending;
        fields.ready = state.ready;
        fields.deferPreview = state.deferPreview;
        fields.translated = translated && languageReady;
        fields.scope = resultScope(status);
        fields.equipped = v.owner === "active";
        fields.note = state.note;
        fields.cachedNote = state.cachedNote;
        fields.interacted = interacted;
        interacted = false;
        // A relisted preview gets exact, in-memory text only. No pending
        // replies, tooltip ownership, disk lookups or inference cross tabs.
        var r = replay ? {visible:fields.translated ? replay.saved : [], hits:replay.saved.length,
            total:replay.fields.length} : runner.step(fields, now);
        var display = r.visible.slice();
        if (r.note) display.push({panel:r.note.field.panel, source:r.note.field.source,
            kind:"note", order:0, translation:r.note.text});
        slot.update({ready:status.phase === "ready" || cacheOnly && (everReady ||
            status.phase === "released" && (status.manual || access.cacheOnly)), progress:status.progress, translated:translated,
            cacheOnly:cacheOnly, failed:failed, locked:failed || access.cacheOnly || status.targetPending || !languageReady,
            count:r.hits, total:r.total, misses:r.total > r.hits, target:status.target, needsChoice:status.needsChoice,
            targetPending:status.targetPending, targetSelectable:status.targetSelectable, persisted:status.persisted, selectionUnsaved:!status.persisted,
            canRetry:(failed || status.manual && status.phase === "released" && access.allow && languageReady) && session()}, v);
        var measuring = layer.paint(display, r.busy, v, fields.visible, fields.scope, state.settling);
        watchDrawing(v);
        painted = true;
        return measuring ? 0.012 : 0.06;
    }
    function tick() {
        var now = Date.now(), delay = 0.2;
        idle = painted = false;
        try {
            if (!live(hud)) return;
            delay = sample(now);
            browser.observeIdle(idle, now);
            // Selection settling can succeed on every pass before a bad
            // toolbar throws. Only a full draw or a closed shop proves recovery.
            if (errors && (idle || painted)) {
                if (healthySince === null || now < healthySince) healthySince = now;
                if (now - healthySince >= 300) errors = 0;
            } else healthySince = null;
        }
        catch (_) {
            // A rebuilt shop can invalidate a handle in the middle of a
            // sample. Revoke the old selection even if its UI cannot close.
            safe = false;
            access = hintSince = healthySince = null;
            owner = "";
            try { gate.observe(null, undefined, now); } catch (_) { gate = createDemandState(); }
            try { hide(); } catch (_) {}
            try { runner.stop(); } catch (_) {}
            try { browser.pause(); } catch (_) {}
            // Retain one poller, with a capped backoff until a clean sample.
            errors = Math.min(5, errors + 1);
            delay = Math.min(2, 0.2 * Math.pow(2, errors - 1));
        }
        $.Schedule(delay, tick);
    }
    $.Schedule(0.1, tick);
}
