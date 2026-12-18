// SPDX-License-Identifier: MPL-2.0
// A view is a live binding. It cannot identify a cached translation.
function createDemandState() {
    "use strict";
    var guard = createViewGuard(), last, rows = [], serial = 0;
    var since = 0, motion = 0, direction = 1, hovered, hoverAt, veto;
    var lastPreview = "", lastAcceptedAt = 0, rapid = false;
    var canRetain = false, wasMoving = false;
    function rowKey(row) {
        if (!row) return "";
        var n = rows.indexOf(row);
        if (n < 0) {
            if (rows.length >= 128) { rows = []; serial++; }
            n = rows.push(row) - 1;
        }
        return serial + "/" + n;
    }
    function sameText(a, b) {
        return a && b && a.item === b.item && a.source === b.source;
    }
    function sameSurface(a, b) {
        return a && b && a.owner === b.owner && a.root === b.root && a.box === b.box &&
            a.area === b.area && a.list === b.list && a.row === b.row && a.details === b.details &&
            a.rowSummary === b.rowSummary && a.rowConflict === b.rowConflict &&
            a.detail === b.detail && a.current === b.current && a.title === b.title &&
            a.marked === b.marked && a.paired === b.paired && a.loading === b.loading &&
            a.header === b.header && a.ready === b.ready;
    }
    function observe(v, note, now) {
        var preview = v && v.owner === "preview";
        var previousRoot = last && last.root;
        var changed = !sameSurface(last, v);
        if (changed) {
            // A fading tooltip may outlive its popup, including on a cache hit.
            if (hovered) veto = hovered;
            hovered = null;
            since = motion = now;
            direction = 1;
        }
        if (note !== undefined) {
            if (!sameText(note, veto)) veto = null;
            if (!note || !sameText(hovered, note) || hovered.panel !== note.panel) hoverAt = now;
            hovered = note;
        }
        // Missing observations do not establish that an old tooltip disappeared.
        var open = !!v && (preview || v.owner === "active");
        var moving = open && !changed && (last.position !== v.position || last.offset !== v.offset);
        if (moving) {
            // Panorama scrolloffset_y becomes more negative on downward scroll.
            if (v.offset !== last.offset) direction = v.offset < last.offset ? 1 : -1;
            motion = now;
        }
        if (!open || !last || last.root !== v.root) {
            rows = [];
            guard = createViewGuard();
        }
        var samePane = preview && last && last.root === v.root && last.details === v.details &&
            last.area === v.area && !!v.details && !!v.area;
        last = v;
        var state = guard.observe(open ? {
            owner:v.owner, open:true, ready:v.ready, selected:preview ? rowKey(v.row) : v.current,
            detail:v.detail, loading:v.loading, paired:v.paired, activePreview:v.marked,
            equipped:v.header ? v.current : "", carriesEquipped:v.carriesEquipped, rowConflict:v.rowConflict,
            rowTitle:v.title, rowSummary:v.rowSummary, moving:!!moving, samePane:!!samePane
        } : {});
        var stable = !!(open && state.eligible && !changed && !moving && v.position &&
            v.detail && v.ready && !v.loading && (!preview || v.row));
        // The guard needs a second stationary sample after motion. Bridge
        // that gap only for a previously accepted, continuously bound view.
        // This never authorizes a new selection, an item note or a reply.
        var retain = !!(!stable && canRetain && !changed && (moving || wasMoving) &&
            open && v.position && v.ready && !v.loading);
        canRetain = stable || retain;
        wasMoving = moving;
        // Only count accepted changes. An outgoing row, badge rebuild or
        // geometry update is not a new preview. Keep one prior timestamp.
        if (!preview || v.loading || !previousRoot || previousRoot !== v.root) {
            lastPreview = "";
            rapid = false;
        }
        if (stable && preview && lastPreview !== v.detail) {
            rapid = !!lastPreview && now >= lastAcceptedAt && now - lastAcceptedAt <= 800;
            lastPreview = v.detail;
            lastAcceptedAt = now;
        }
        var delay = !preview ? 0 : rapid ? 500 : 200;
        var quiet = now - motion >= 110;
        var ready = stable && (!preview || now - since >= 200) && quiet;
        // The row pair is independent of the visible detail. A matching name,
        // summary or green badge is insufficient. Zero is local to the active shop.
        var linked = stable && ownsDemandNote(preview, v.current, v.detail, v.header, v.marked, v.paired);
        var allowed = !!(linked && note && !veto && note.item && note.source);
        return {stable:stable, retain:retain, settling:motion !== since && !quiet,
            ready:ready, linked:linked, changed:changed, direction:direction,
            selectAnother:!!state.selectAnother && !changed && !moving && !!v.position,
            replay:!!state.replay && !changed && !moving && !!v.position,
            previewWait:delay, deferPreview:preview && now - since < delay,
            cachedNote:allowed && ready ? note : null,
            note:allowed && ready && now - hoverAt >= 160 ? note : null,
            blocked:!!note && (!linked || !!veto), moving:!!moving};
    }
    return {observe:observe, needsDismissal:function () { return !!(hovered || veto); }};
}

// Misses are rebuilt from the current view. A delayed callback only stages
// its value. A later tick must grant the same job a fresh binding before use.
function createDemandRunner(engine) {
    "use strict";
    var queue = createDemandQueue(), memo = Object.create(null), order = [];
    var flight = null, received = null, released = false, lastScope = "";
    var disk = engine.results, read = null, missed = [], generation = 0, quiet = false;
    var failed = [], previousNote = "", heldNote = "";
    function forgetRead() {
        var old = read;
        read = null;
        if (old && old.cancel) old.cancel();
    }
    function remember(k, text) {
        var i = order.indexOf(k);
        if (i >= 0) order.splice(i, 1);
        order.push(k);
        memo[k] = text;
        if (order.length > 384) delete memo[order.shift()];
    }
    function invalidate() {
        generation++;
        forgetRead();
        stop();
        order = []; missed = []; failed = [];
        heldNote = previousNote;
        memo = Object.create(null);
        quiet = true;
    }
    if (disk) disk.onReset(invalidate);
    function stop(keepRead) {
        if (!keepRead) forgetRead();
        queue.stop();
        if (flight) {
            var old = flight;
            flight = received = null;
            engine.cancel(old.id);
        }
    }
    function release() {
        stop(true);
        if (!released) { released = true; engine.release(); }
    }
    function key(scope, field) {
        // In-memory display values include localized names. Scope includes
        // the game UI locale, target and name policy. Disk keys use the
        // prepared model input. Panel identity is checked separately.
        if (disk) return JSON.stringify([scope, field.source]);
        return JSON.stringify([scope, field.kind, field.source, field.item || ""]);
    }
    function translatedField(f, text) {
        return {panel:f.panel, source:f.source, kind:f.kind, order:f.order, translation:text};
    }
    // Scrolling may expose another already translated row. Consult only
    // completed in-memory entries, without reads, writes or queue updates.
    function recall(fields, scope) {
        var display = [];
        if (scope && scope === lastScope) fields.forEach(function (f) {
            var text = memo[key(scope, f)];
            if (text) display.push(translatedField(f, text));
        });
        return display;
    }
    function step(frame, now) {
        var scope = frame.scope;
        if (!scope || scope !== lastScope) { stop(); lastScope = scope; failed = []; missed = []; }
        if (frame.interacted) quiet = false;
        var noteKey = frame.note ? key(scope, frame.note) : "";
        if (heldNote !== noteKey) heldNote = "";
        if (noteKey !== previousNote) {
            if (noteKey) failed = failed.filter(function (k) { return k !== noteKey; });
            previousNote = noteKey;
        }
        var permitted = !!scope && frame.enabled === true;
        if (!permitted && frame.preparing) stop(true);
        else if (!permitted) release();
        else released = false;
        var visible = [], note = null, work = [], total = 0, hits = 0, hidden = 0, deferred = 0;
        var translated = frame.translated === true;
        var wanted = null, readMatched = false;
        function want(k, f, rank) {
            if (!wanted) wanted = {keys:[], fields:[], priority:rank};
            if (wanted.priority === rank && wanted.keys.length < 12 && wanted.keys.indexOf(k) < 0) {
                wanted.keys.push(k);
                wanted.fields.push(f);
            }
        }
        function use(f, rank) {
            if (!scope || !f || !f.source || !f.panel || !f.panel.IsValid()) return;
            var k = key(scope, f), value = memo[k];
            if (rank === 1) total++;
            if (rank >= 2) hidden++;
            if (disk && !permitted && (!translated || rank >= 2)) return;
            if (disk && value === undefined) {
                var index = read ? read.keys.indexOf(k) : -1;
                if (index >= 0) {
                    readMatched = true;
                    if (read.texts && index < read.texts.length) {
                        if (read.texts[index]) {
                            value = read.texts[index];
                            remember(k, value);
                        } else {
                            missed.push(k);
                            if (missed.length > 384) missed.shift();
                        }
                    }
                }
                if (value === undefined && rank <= 1 && translated && missed.indexOf(k) < 0) {
                    want(k, f, rank);
                    return;
                }
            }
            if (value !== undefined) {
                if (disk && rank <= 1 && order[order.length-1] !== k) remember(k, value);
                if (rank === 1) hits++;
                if (!translated || rank >= 2) return;
                if (rank === 0) note = {field:f, text:value};
                else visible.push(translatedField(f, value));
            } else if (frame.ready && permitted && (rank === 0 || !frame.deferPreview) &&
                    (translated || rank > 0) && failed.indexOf(k) < 0 &&
                    (!quiet || rank === 0 && !heldNote) && (rank !== 0 || frame.note)) {
                // Limit speculative misses only. Never split a field, change its
                // cache key or demote a visible field when switching modes.
                if (rank >= 2 && frame.lookaheadMaxChars && f.source.length > frame.lookaheadMaxChars) {
                    deferred++;
                    return;
                }
                if (disk && missed.indexOf(k) < 0) {
                    want(k, f, rank);
                    return;
                }
                work.push({key:k, field:f, priority:translated ? rank : Math.max(2, rank)});
            }
        }
        if (translated) use(frame.note || disk && frame.cachedNote, 0);
        frame.visible.forEach(function (f) { use(f, 1); });
        frame.near.forEach(function (f) { use(f, 2); });
        frame.background.forEach(function (f) { use(f, 3); });
        if (read && (read.texts || !readMatched || wanted && wanted.priority < read.priority)) forgetRead();
        if (disk && wanted && !read && disk.available()) {
            read = wanted;
            wanted.at = now;
            var serial = generation;
            wanted.cancel = disk.read(wanted.fields, function (texts) {
                if (read === wanted && serial === generation) {
                    wanted.texts = texts;
                }
            }, frame.equipped);
        }
        // A disk hit must not preempt a running translation. Do not launch
        // a new lower-priority request while a foreground lookup is pending.
        if (wanted && !flight) work = work.filter(function (job) { return job.priority <= wanted.priority; });
        var next = queue.update(work, permitted);
        if (flight && (!next || next.id !== flight.id)) {
            var old = flight;
            flight = received = null;
            engine.cancel(old.id);
        }
        if (next && received && received.id === next.id) {
            var entry = queue.finish(next.id), result = received.text, approve = received.approve;
            flight = received = null;
            if (entry && typeof result === "string" && result.trim()) {
                remember(entry.key, result);
                if (disk) missed = missed.filter(function (k) { return k !== entry.key; });
                if (approve) approve();

                // Commit and dispatch the next miss in this same, revalidated tick.
                return step(frame, now);
            }
            // Leave the native field readable. A new deliberate hover may
            // try a failed note again. Never hammer the engine on every tick.
            failed.push(entry.key);
            if (failed.length > 200) failed.shift();

            next = null;
        }
        if (next && !flight) {
            flight = {id:next.id, priority:next.entry.priority, at:engine.delayedStart ? null : now};
            engine.start(next.id, next.entry.field, function (text, approve) {
                if (flight && flight.id === next.id && !received) received = {id:next.id, text:text, approve:approve};
            }, function () {
                if (flight && flight.id === next.id && flight.at === null) flight.at = Date.now();
            });
        }
        var busy = next && translated && next.entry.priority <= 1 && flight.at !== null && now - flight.at >= 150;
        return {visible:visible, note:note,
            noteFailed:!!noteKey && failed.indexOf(noteKey) >= 0,
            total:total, hits:hits, hidden:hidden, pending:work.length,
            deferred:deferred, busy:busy ? next.entry.field : null, priority:next ? next.entry.priority : -1};
    }
    return {step:step, recall:recall, stop:stop, release:release, invalidate:invalidate};
}
