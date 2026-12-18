// SPDX-License-Identifier: MPL-2.0
// HUD transport. Only the scheduler chooses a field. A reply is staged until
// its owning surface, native source and current permission have been rechecked.
function createDemandBrowser($, hud, options, onTarget) {
    "use strict";
    var frame, registeredFrame, client = String(Date.now()) + String(Math.floor(Math.random() * 1000000));
    var seq = 0, last = 0, phase = "cold", progress = 0, issued = 0, phaseAt = 0;
    var current, cancelPending = false;
    var manual = false, blocked = false, ticket = "", trip = "";
    var covered = false, invalidate = false, view = 0;
    var lookup, reset, sentAt = 0, saving = 0;
    var idleSince = null, idleSent = null;
    var receiveDictionary = createDictionaryReceiver(), pendingDictionary;
    var recovery = "", lostJob = false;
    var target = "und", needsChoice = true, targetPending = null, persisted = true;
    function send(id, action, suffix) {
        idleSince = idleSent = null;
        pendingDictionary = null;
        sentAt = Date.now();
        frame.SetURL(options.url + "#dq-" + client + "-" + id + "-" + action + (suffix || ""));
    }
    // Give lifecycle commands priority on the one hash transport. A lookup
    // never changes the active model ticket and a hit cannot begin a spinner.
    function later(fn) {
        if (Date.now()-sentAt >= 12) fn();
        else $.Schedule(0.015, function () { if (hud.IsValid()) later(fn); });
    }
    function finishRead(job, texts) {
        var values = [], next = 0;
        for (var i = 0; i < job.inputs.length; i++) {
            var input = job.inputs[i];
            if (input.blocked) values.push(null);
            else if (input.literal) values.push(input.restore(input.literal));
            else if (next < texts.length) values.push(input.restore(texts[next++]));
            else break; // The browser can return just a prefix of the batch.
        }
        job.done(values.length ? values : [null]);
    }
    function read(fields, done, equipped) {
        if (targetPending || target === "und") { done([null]); return; }
        var job = lookup = {done:done, inputs:[]};
        later(function () {
            if (lookup !== job || !frame || !frame.IsValid()) return;
            // A literal colon cannot appear in an encoded field. Leave the
            // unrequested suffix eligible for the next revalidated tick.
            var encoded = "", count = 0;
            for (var i = 0; i < fields.length; i++) {
                if (!uiInput(fields[i].source)) break;
                var input = prepareBuildTerms($, fields[i].source, target);
                // A label or list of labels needs neither inference nor a
                // disk request. Preserve its position in a mixed batch.
                if (input.literal || input.blocked) { job.inputs.push(input); continue; }
                var part = (count ? ":" : "") + encodeURIComponent(input.text);
                if (encoded.length + part.length > 10800) break;
                job.inputs.push(input);
                encoded += part;
                count++;
            }
            if (!count) { lookup = null; finishRead(job, []); return; }
            job.count = count;
            job.seq = ++seq;
            send(seq, equipped ? "equipped" : "lookup", "~" + encoded);
        });
        $.Schedule(2, function () { if (lookup === job) { lookup = null; done([null]); } });
        return function () { if (lookup === job) lookup = null; };
    }
    // One short, revocable grant per uninterrupted closed-shop interval.
    // A newer command also revokes the grant, so this never displaces a stop.
    function observeIdle(closed, now) {
        if (!closed || phase !== "ready" || !issued || manual || blocked || covered || invalidate ||
                targetPending || target === "und" || current || cancelPending || lookup || saving) {
            pendingDictionary = null;
            if (idleSent !== null && phase === "ready" && now - idleSent < 2500 && frame.IsValid())
                send(++seq, "wake");
            idleSince = idleSent = null;
            return;
        }
        if (idleSent !== null) {
            // Recheck the shop on a HUD tick. Never replace the dictionary
            // inside a title callback while a field might be bound.
            var next = pendingDictionary;
            pendingDictionary = null;
            if (next && now >= idleSent && now - idleSent < 2500 && (next.installed || next.activate())) {
                if (!next.installed) onTarget();
                send(++seq, "accepted", "~" + next.revision);
                idleSent = now;
            }
            return;
        }
        if (idleSince === null || now < idleSince) idleSince = now;
        if (now - idleSince < 1500 || now - sentAt < 12) return;
        send(++seq, "idle", "~" + issued + ":" + view + ":" + now + ":" + buildDictionaryRevision);
        idleSent = now;
    }
    function command(action) {
        cancelPending = false;
        issued = ++seq;
        phaseAt = Date.now();
        phase = action === "pause" || action === "automatic" ? "stopping" : "loading";
        progress = 0;
        var proof = (action === "resume" || action === "automatic") ? "~" + ticket : "";
        ticket = "";
        send(issued, action, proof);
    }
    function fail() {
        if (phase === "failed") return;
        phase = "failed";
        current = null;
        lookup = null;
        cancelPending = false;
        targetPending = null;
        lostJob = true;
        // Lose the entire isolated worker on an unacknowledged stop or timeout.
        if (frame && frame.IsValid()) frame.SetURL("about:blank");
    }
    function validTarget(code) {
        return typeof code === "string" && (code === "und" || BUILD_TRANSLATOR_LANGUAGES.some(function (entry) {
            return entry.code === code;
        }));
    }
    function acceptTarget(m) {
        if (!validTarget(m.target) || typeof m.needsChoice !== "boolean" || (m.target === "und") !== m.needsChoice)
            return false;
        target = m.target;
        needsChoice = m.needsChoice;
        return true;
    }
    function setTarget(code) {
        if (!validTarget(code) || code === "und" || code === target || targetPending ||
                ["waiting", "released", "ready", "loading"].indexOf(phase) < 0) return false;
        if (current) cancel(current.id);
        lookup = null;
        saving = 0;
        var job = targetPending = {code:code};
        onTarget();
        later(function () {
            if (targetPending !== job || !frame.IsValid()) return;
            job.seq = ++seq;
            send(seq, "target", "~" + code);
        });
        $.Schedule(5, function () { if (targetPending === job) fail(); });
        return true;
    }
    function fault(d) {
        var retry = d.retry === true;
        if (recovery !== (retry ? "waiting" : "stopped")) {
            lostJob = true;
            recovery = retry ? "waiting" : "stopped";
        }
    }
    function title(a,b) {
        var raw = typeof b === "string" && b.indexOf("bt-dq:") === 0 ? b : a;
        if (typeof raw !== "string" || raw.indexOf("bt-dq:") !== 0 || raw.length > 4096) return false;
        var m;
        try { m = JSON.parse(raw.slice(6)); } catch (_) { return false; }
        if (phase === "failed" || !m || m.client !== client || !Number.isSafeInteger(m.n) ||
            m.n <= last || !Number.isSafeInteger(m.id)) return false;
        last = m.n;
        if (m.event === "dictionary") {
            // Offline snapshots arrive before hello. A downloaded snapshot
            // must belong to the most recent still-active idle interval.
            if (m.id === 0 && phase === "connecting") {
                var saved = receiveDictionary(m);
                if (saved && saved.activate()) onTarget();
            } else if (m.id === seq && phase === "ready" && idleSent !== null) {
                pendingDictionary = receiveDictionary(m);
            }
            return false;
        }
        if (m.event === "lookup" && lookup && lookup.seq === m.id) {
            var batch = lookup;
            var validBatch = Array.isArray(m.texts) && m.texts.length > 0 && m.texts.length <= lookup.count &&
                m.texts.every(function (text) {
                    return text === null || typeof text === "string" && text.trim() && text.length <= 1600 &&
                        !/<\||[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text);
                });
            lookup = null;
            finishRead(batch, validBatch ? m.texts : []);
            return false;
        }
        if (m.event === "reset" && m.id === 0) {
            lookup = null;
            saving = 0;
            if (reset) reset();
            return false;
        }
        if (m.event === "hello" && m.id === 0 && phase === "connecting") {
            if (!acceptTarget(m)) { fail(); return false; }
            phase = "waiting";
        } else if (m.event === "target" && targetPending && m.id === targetPending.seq) {
            if (m.target !== targetPending.code || !acceptTarget(m) || typeof m.persisted !== "boolean") { fail(); return false; }
            persisted = m.persisted;
            targetPending = null;
            onTarget();
        } else if (m.event === "gate" && m.id >= issued && m.id <= seq) {
            if (typeof m.ticket !== "string" || !/^[a-f0-9-]{36}$/.test(m.ticket) ||
                    typeof m.manual !== "boolean" || typeof m.blocked !== "boolean" ||
                    typeof m.trip !== "string" || !/^(?:\d{1,24}\.\d{1,16})?$/.test(m.trip)) {
                fail(); return false;
            }
            current = null;
            cancelPending = false;
            ticket = m.ticket;
            manual = m.manual;
            blocked = m.blocked;
            trip = m.trip;
            covered = m.covered === true;
            view = 0;
            invalidate = false;
            phase = "released";
            if (m.fault) fault(m.fault);
        } else if (m.event === "cover" && m.id === issued &&
                (phase === "loading" || phase === "ready")) {
            if (typeof m.covered !== "boolean" || !Number.isSafeInteger(m.view) || m.view <= view) {
                fail(); return false;
            }
            covered = m.covered;
            view = m.view;
            // A fast open/close between HUD samples must invalidate the old
            // surface too. The page has already cancelled its generation.
            invalidate = true;
            if (current) cancel(current.id);
        } else if (m.event === "phase" && m.phase === "failed") {
            fail();
        } else if (m.event === "phase" && m.id === issued && issued) {
            if (m.phase === "failed") { fail(); return false; }
            if (m.phase === "released") { phase = "released"; current = null; }
            else if (phase === "loading" && (m.phase === "loading" || m.phase === "ready")) phase = m.phase;
            else return false;
            progress = Math.max(0, Math.min(1, Number(m.progress) || 0));
            if (phase === "ready" && recovery === "waiting") recovery = "";
        } else if (phase === "ready" && current && m.id === current.seq) {
            var job = current;
            if (m.event === "started" && !job.began) {
                job.began = true;
                job.started();
            } else if (m.event === "finished" || m.event === "failed") {
                current = null;
                var valid = m.event === "finished" && !targetPending && job.target === target &&
                    typeof m.text === "string" && m.text.trim() && m.text.length <= 1600 &&
                    Number.isSafeInteger(m.submit) && m.submit > 0 && !/<\||[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(m.text);
                var restored = valid && job.input.restore(m.text);
                job.done(restored || "", restored ? function () {
                    // The runner calls this only on a revalidated binding.
                    if (phase !== "ready" || covered || blocked || targetPending || target !== job.target) return;
                    saving = job.seq;
                    later(function () {
                        if (saving !== job.seq) return;
                        saving = 0;
                        if (phase === "ready" && !covered && !blocked && !targetPending && target === job.target && frame.IsValid())
                            send(++seq, "store", "~" + job.seq);
                    });
                } : null);
            }
        }
        return false;
    }
    function tick(safe) {
        if (!safe && phase !== "cold") pause();
        if (phase === "cold") {
            frame = hud.FindChildTraverse("BTTranslatorBrowser");
            if (!frame || !frame.IsValid()) { fail("frame"); return; }
            phase = "connecting";
            phaseAt = Date.now();
            if (registeredFrame !== frame) {
                registeredFrame = frame;
                $.RegisterEventHandler("HTMLStartRequest", frame, function () { return false; });
                $.RegisterEventHandler("HTMLTitle", frame, title);
            }
            send(0, "cached", "~" + translatorGameLanguage($));
        } else if (phase !== "failed" && (!frame.IsValid() ||
            ((phase === "connecting" || phase === "waiting") && Date.now() - phaseAt > 30000) ||
            (phase === "loading" && Date.now() - phaseAt > 600000) ||
            (current && Date.now() - current.at > 90000))) fail(!frame.IsValid() ? "frame" :
                current ? "request-timeout" : phase === "loading" ? "load-timeout" : "connect-timeout");
    }
    function stopWith(action) {
        saving = 0;
        current = null;
        command(action);
        // No further safe tick is guaranteed, including during panel disposal.
        // An earlier deadline must never tear down a later session.
        var stopId = issued, stopClient = client;
        $.Schedule(5, function () {
            if (issued === stopId && client === stopClient && phase === "stopping" && hud.IsValid()) fail("stop-timeout");
        });
    }
    function pause() {
        if (phase === "loading" || phase === "ready") stopWith("pause");
        else saving = 0;
    }
    function start(id, field, done, started) {
        if (phase !== "ready" || covered || current || targetPending || target === "und" || !uiInput(field.source)) { done(""); return; }
        var input = prepareBuildTerms($, field.source, target);
        if (input.blocked || input.literal) { done(input.literal || ""); return; }
        cancelPending = false;
        var job = current = {id:id, at:Date.now(), done:done, started:started, target:target, input:input};
        function launch() {
            if (current !== job || phase !== "ready" || covered || targetPending || target !== job.target) return;
            if (saving) { $.Schedule(0.015, function () { later(launch); }); return; }
            job.seq = ++seq;
            send(seq, field.kind, "~" + (view ? view + ":" : "") + encodeURIComponent(job.input.text));
        }
        later(launch);
    }
    function cancel(id) {
        if (!current || current.id !== id) return;
        current = null;
        // A same-tick replacement includes cancellation. Do not race two
        // SetURL calls when a note preempts an ordinary field.
        cancelPending = true;
        $.Schedule(0.01, function () {
            if (cancelPending && !current && phase === "ready" && !targetPending) {
                cancelPending = false;
                send(++seq, "cancel");
            }
        });
    }
    return {start:start, cancel:cancel, release:pause, tick:tick, pause:pause, observeIdle:observeIdle,
        results:{
            available:function () { return !targetPending && target !== "und" && (phase === "ready" || phase === "released" || phase === "loading"); },
            read:read, onReset:function (fn) { reset = fn; }
        },
        setTarget:setTarget,
        retry:function () {
            // An older OFF preference or an unclassified legacy stop needs
            // an explicit retry. Automatic mode still needs a new gate and
            // a separate, safe resume before any model work can start.
            if (manual && phase === "released" && recovery !== "stopped") {
                if (!ticket || blocked || covered || invalidate || targetPending || target === "und") return false;
                stopWith("automatic");
                return true;
            }
            if (phase !== "failed" && recovery !== "stopped") return false;
            if (frame && frame.IsValid()) frame.SetURL("about:blank");
            client = String(Date.now()) + String(Math.floor(Math.random() * 1000000));
            seq = last = issued = view = 0;
            receiveDictionary = createDictionaryReceiver();
            pendingDictionary = null;
            idleSince = idleSent = null;
            phase = "cold";
            recovery = ticket = trip = "";
            manual = blocked = covered = invalidate = false;
            current = lookup = null;
            saving = 0;
            target = "und";
            needsChoice = true;
            onTarget();
            return true;
        },
        takeLostJob:function () {
            var lost = lostJob;
            lostJob = false;
            return lost;
        },
        resume:function () {
            if (phase === "released" && recovery !== "stopped" &&
                ticket && !blocked && !manual && !covered && !targetPending && target !== "und") command("resume");
        },
        takeCover:function () {
            var hidden = invalidate || covered;
            invalidate = false;
            return hidden;
        },
        status:function () {
            return {phase:phase, progress:progress, manual:manual, blocked:blocked, trip:trip,
                target:target, needsChoice:needsChoice, targetPending:!!targetPending, persisted:persisted,
                targetSelectable:!targetPending && ["waiting", "released", "ready", "loading"].indexOf(phase) >= 0,
                recovering:recovery === "waiting", exhausted:recovery === "stopped"};
        }, delayedStart:true};
}
