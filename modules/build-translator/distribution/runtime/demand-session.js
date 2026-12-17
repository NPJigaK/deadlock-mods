// SPDX-License-Identifier: MPL-2.0
// Staged alongside the demand dispatcher. A dashboard is never a model owner.
// Persist the preference independently of the temporary stop in app.js.
// Only a live dashboard can report that its current veto has cleared.
export function startDashboardPage(client, options) {
    const {bus, dashboardKey, revoke} = options;
    let revision = 0, latest = 0, serial = 0, active = false;
    const title = (event, id) => {
        document.title = 'bt-dq:' + JSON.stringify({client, event, id, n:++serial});
    };
    const key = () => client + '.' + revision;
    function block(id) {
        revision = id;
        localStorage.setItem(dashboardKey, key());
        revoke('dashboard');
    }
    function fail() {
        active = false;
        bus.postMessage({type:'stop', storageFault:true});
        title('failed', latest);
    }
    window.addEventListener('hashchange', event => {
        const hash = new URL(event.newURL).hash;
        const m = /^#dq-(\d{1,24})-(\d+)-(veto|clear|cover)(?:~(\d+))?$/.exec(hash);
        if (!active || !m || m[1] !== client) return;
        const id = Number(m[2]);
        if (!Number.isSafeInteger(id) || id <= latest) return;
        latest = id;
        try {
            if (localStorage.getItem(dashboardKey) !== key()) return fail();
            if (m[3] === 'veto') {
                block(id);
                title('veto', id);
            } else if (m[4] && (m[3] === 'cover' || location.hash === hash)) {
                // A later Back can already be in location.hash when the
                // cover arrives. Always invalidate, only reopen on a live hash.
                // Timestamps come from the native observer, never a browser timer.
                bus.postMessage({type:'dashboard-clear', key:key(), at:Number(m[4]), covered:m[3] === 'cover'});
            }
        } catch { fail(); }
    });
    navigator.locks.request(dashboardKey, {ifAvailable:true}, lock => {
        if (!lock) return fail();
        block(0);
        active = true;
        title('hello', 0);
        return new Promise(resolve => window.addEventListener('pagehide', () => {
            if (active) {
                try {
                    // Controller loss revokes permission but is not a match.
                    localStorage.removeItem(dashboardKey);
                    revoke('dashboard');
                } catch { fail(); }
            }
            active = false;
            resolve();
        }, {once:true}));
    }).catch(fail);
}

export function createDemandSession({guarded, bus, dashboardKey, manualKey, electOwner, revoke, snapshot, begin, fail}) {
    const ttl = 2500;
    let publish, onCover, active = false, heartbeat, deadline, prior, ticket, initialMonitor, running = false;
    let faultReport, retryAt = 0, usedRetry = false;
    const current = () => {
        const {epoch, fault, allowed} = snapshot();
        if (fault) throw Error('No reliable stop information');
        const pref = localStorage.getItem(manualKey);
        if (pref !== null && pref !== '1') throw Error('Invalid preference');
        const monitor = guarded ? localStorage.getItem(dashboardKey) : null;
        const age = Date.now() - heartbeat?.at;
        const fresh = !guarded || !!monitor && monitor === heartbeat?.key && age >= 0 && age < ttl;
        const blocked = !fresh || guarded && heartbeat.at < retryAt;
        return {epoch, manual:pref === '1', monitor, blocked, allowed,
            covered:fresh && heartbeat?.covered === true};
    };
    function failed() {
        active = false;
        clearTimeout(deadline);
        fail();
    }
    function sync(force = false) {
        if (!active) return;
        try {
            let next = current();
            if (!force && prior && (!running || next.allowed) &&
                    prior.epoch === next.epoch && prior.manual === next.manual &&
                    prior.monitor === next.monitor && prior.blocked === next.blocked) {
                if (prior.covered === next.covered) return;
                if (running) {
                    // Cover changes revoke jobs only. Never replace a stop,
                    // extend a stale observation or create a grant here.
                    prior = next;
                    onCover(next.covered);
                    return;
                }
            }
            // A lost heartbeat must invalidate the running engine too. A subsequent
            // clear message cannot prepare a frame or replay an older HUD command.
            if (running && prior?.epoch === next.epoch) {
                revoke('safety');
                next = current();
            }
            running = false;
            prior = next;
            ticket = crypto.randomUUID();
            // A newly created HUD may have already observed departure and
            // return. Its first stored revision is a baseline, never a grant.
            // A live report for that revision is still required.
            if (initialMonitor === undefined) initialMonitor = next.monitor;
            const trip = next.monitor && next.monitor !== initialMonitor &&
                !next.monitor.endsWith('.0') ? next.monitor : '';
            publish({ticket, blocked:next.blocked, manual:next.manual, trip, covered:next.covered,
                ...(faultReport ? {fault:faultReport} : {})});
        } catch { failed(); }
    }
    // Called by the model owner after discarding the failed engine. No
    // command from a page fragment or a title can request recovery. Revoke
    // first, then require a new dashboard observation AND a new HUD grant.
    function engineFault(detail) {
        if (!active || !running || !guarded) return false;
        try {
            const s = current();
            const retry = !usedRetry && detail.first && detail.terminated && !detail.cancelled &&
                s.allowed && !s.manual && !s.blocked && !s.covered && s.epoch === prior.epoch &&
                ['drain-timeout','drain-rejected','worker-lost'].includes(detail.reason);
            usedRetry = true;
            faultReport = {...detail, retry};
            retryAt = retry ? Date.now() + 1500 : Infinity;
            revoke('safety');
            sync(true);
            return true;
        } catch { failed(); return true; }
    }
    function clear({data}) {
        if (!active || data?.type !== 'dashboard-clear' || !Number.isSafeInteger(data.at)) return;
        try {
            const age = Date.now() - data.at;
            if (age < 0 || age >= ttl || !/^\d{1,24}\.\d+$/.test(data.key) ||
                    data.key !== localStorage.getItem(dashboardKey) ||
                    heartbeat?.key === data.key && data.at <= heartbeat.at) return;
            // Observe an expired lease even if a throttled timer has not fired.
            sync();
            heartbeat = {at:data.at, key:data.key, covered:data.covered === true};
            clearTimeout(deadline);
            deadline = setTimeout(() => sync(), ttl - age + 1);
            sync();
        } catch { failed(); }
    }
    async function connect(deliver, visibility) {
        publish = deliver;
        onCover = visibility;
        try {
            if (!await electOwner()) return failed();
            const old = snapshot();
            // An unclassified legacy stop has no trustworthy automatic recovery.
            if (old.fault) return failed();
            if (!old.allowed && !/^(safety|dashboard|manual)\.[a-f0-9-]{36}$/.test(old.epoch))
                localStorage.setItem(manualKey, '1');
            active = true;
            if (guarded) bus.addEventListener('message', clear);
            bus.addEventListener('message', ({data}) => {
                if (data?.type === 'stop') sync();
            });
            window.addEventListener('storage', () => sync());
            window.addEventListener('pagehide', () => {
                clearTimeout(deadline);
                if (active) revoke('safety');
                active = false;
            }, {once:true});
            // Never inherit a running grant or a stale acknowledgment at boot.
            revoke('safety');
            sync();
        } catch { failed(); }
    }
    function command(action, proof) {
        if (!active) return;
        try {
            sync();
            if (!active) return;
            if (action === 'pause' || action === 'manual') {
                if (action === 'manual') localStorage.setItem(manualKey, '1');
                revoke(action === 'manual' ? 'manual' : 'safety');
                sync();
                return;
            }
            if (running) return;
            if (!ticket || proof !== ticket || prior.blocked || prior.covered || action === 'resume' && prior.manual) {
                sync(true);
                return;
            }
            if (action === 'automatic') {
                localStorage.removeItem(manualKey);
                sync(true);
            } else if (action === 'resume' && !prior.manual) {
                running = true;
                ticket = null;
                if (!begin(prior.epoch, !!faultReport)) sync(true);
            }
        } catch { failed(); }
    }
    function usable() {
        sync();
        return active && running;
    }
    // A start only schedules the load. A stop before readiness must not
    // turn a retained-only recovery into a network-enabled preparation.
    function prepared() { if (usable()) faultReport = undefined; }
    return {connect, command, engineFault, prepared, usable, canTranslate:() => usable() && !prior.covered};
}
