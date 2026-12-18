// A badge cannot identify an equipped build. Local version zero stays
// scoped to the active shop. Only a positive row and detail pair may link.
function ownsDemandNote(preview, current, detail, header, marked, paired) {
    return header === true && typeof current === "string" &&
        /^[1-9][0-9]*\/(0|[1-9][0-9]*)$/.test(current) && current === detail &&
        (!preview || (marked === true && paired === true && !/\/0$/.test(current)));
}

// Only the current Panorama view may receive a result.
// Observe live state before dispatch and again immediately before accepting a
// reply. The caller checks ownership, geometry and the field binding, and reads
// the current source from the current panel at both points.
function createViewGuard() {
    "use strict";
    var generation = 0;
    var eligible = false;
    var previous = null;
    var tokenScope = {};
    var confirmed = null;
    var lastSelection = "";
    var lastDetail = "";
    var carriedDetail = "";
    var pendingSelections = 0;
    var activeReload = false;
    var pinnedReload = false, skipped = null, firstAutomatic = null, replacedRow = "";
    var handoff = null, relisted = null;

    function sameAutomatic(view, first) {
        return !view.loading && view.ready && !view.moving && !view.paired && !!view.selected &&
            view.equipped === first.equipped && view.rowTitle === first.rowTitle && view.detail === first.detail;
    }

    // On reload the old detail can outlive the equipped row or appear
    // behind the first public title. Keep both automatic panels blocked.
    // Recovery is only for a third distinct row after the redraw settles.
    function followRedraw(v, prior, unchanged) {
        if (!activeReload || !pinnedReload || !confirmed || skipped !== null || replacedRow ||
                v.loading || v.moving || v.paired || v.rowConflict || !v.selected || !v.rowTitle ||
                v.equipped !== confirmed.detail || v.equipped !== confirmed.equipped ||
                v.selected === confirmed.selected || v.rowTitle === confirmed.rowTitle) return null;
        if (pendingSelections === 1 && prior && !prior.paired &&
                !prior.loading && !prior.moving && prior.selected &&
                prior.selected !== confirmed.selected && prior.selected !== v.selected &&
                prior.detail === v.equipped && prior.equipped === v.equipped &&
                /^[1-9][0-9]*\/(0|[1-9][0-9]*)$/.test(v.equipped) &&
                v.ready && distinctPublished(v.detail, v.equipped)) {
            var equippedRedraw = prior.activePreview && prior.ready && !v.activePreview &&
                prior.rowTitle && prior.rowTitle === confirmed.rowTitle;
            var badgeRedraw = prior.carriesEquipped && !prior.ready && !prior.activePreview &&
                v.activePreview && prior.rowTitle === v.rowTitle && !!confirmed.rowTitle &&
                (!prior.rowSummary || prior.rowSummary === v.rowSummary);
            if (equippedRedraw || badgeRedraw) return {redrawn:prior.selected, automatic:v};
        }
        if (!handoff || v.selected === handoff.redrawn) return null;
        // Do not treat the disappearance of contradictory metadata as
        // confirmation. Keep the summary local to the live observation.
        if (prior && prior.selected === v.selected && prior.rowSummary &&
                prior.rowSummary !== v.rowSummary) return null;
        var auto = handoff.automatic;
        if (pendingSelections === 2 && v.selected === auto.selected) {
            if (!unchanged) return null;
            handoff.settled = true;
        } else if (v.activePreview) return null;
        else if (pendingSelections === 2 && handoff.settled && v.rowTitle !== auto.rowTitle) {
            // A badge rebuild has already shown the same new title on
            // two panels, then settled with its own published detail.
            // As with skipped, accept a direct change only to a different
            // published ID. Ordinary redraws still need the old detail.
            if (v.ready) {
                if (!auto.activePreview || !distinctPublished(v.detail, auto.detail) ||
                        !distinctPublished(v.detail, v.equipped)) return null;
                handoff.detail = v.detail;
            } else if (v.detail !== auto.detail) return null;
            handoff.next = v;
        } else if (pendingSelections === 3 && handoff.next &&
                handoff.next.selected === v.selected && handoff.next.rowTitle === v.rowTitle) {
            if (!v.ready) return !handoff.detail && v.detail === auto.detail ? handoff : null;
            if (!distinctPublished(v.detail, auto.detail) || !distinctPublished(v.detail, v.equipped) ||
                    (handoff.detail && handoff.detail !== v.detail)) return null;
            handoff.detail = v.detail;
        } else return null;
        return handoff;
    }

    function observe(sample) {
        sample = sample || {};
        var view = {
            open: sample.open === true,
            loading: sample.loading !== false,
            selected: typeof sample.selected === "string" ? sample.selected : "",
            detail: typeof sample.detail === "string" ? sample.detail : "",
            paired: sample.paired === true,
            rowConflict: sample.rowConflict === true,
            activePreview: sample.activePreview === true,
            carriesEquipped: sample.carriesEquipped === true && !!previous &&
                previous.loading && !previous.selected && !previous.detail &&
                previous.equipped === sample.equipped,
            equipped: typeof sample.equipped === "string" ? sample.equipped : "",
            rowTitle: typeof sample.rowTitle === "string" ? sample.rowTitle : "",
            rowSummary: typeof sample.rowSummary === "string" ? sample.rowSummary : "",
            ready: sample.ready === true,
            moving: sample.moving !== false,
            owner: sample.owner === "preview" || sample.owner === "active" ? sample.owner : ""
        };
        var unchanged = previous && view.open === previous.open && view.loading === previous.loading &&
            view.selected === previous.selected && view.detail === previous.detail && view.paired === previous.paired &&
            view.equipped === previous.equipped && view.activePreview === previous.activePreview &&
            view.rowTitle === previous.rowTitle &&
            view.ready === previous.ready && view.moving === previous.moving && view.owner === previous.owner;
        if (!unchanged) generation++;
        handoff = view.open && view.owner === "preview" ? followRedraw(view, previous, unchanged) : null;
        previous = view;

        if (!view.open || view.owner !== "preview") activeReload = pinnedReload = false;
        if (!activeReload || view.loading) replacedRow = "";
        if (!view.open || view.owner !== "preview" || view.loading) firstAutomatic = null;
        if (!view.open || view.owner === "active") {
            confirmed = relisted = null;
            lastSelection = "";
            lastDetail = "";
            carriedDetail = "";
            pendingSelections = 0;
        } else if (view.owner === "preview") {
            if (view.loading && !view.selected && !view.detail) {
                if (eligible && confirmed && confirmed.activePreview) {
                    activeReload = true;
                    pinnedReload = false;
                }
                // The first selection counts even if its panel is recycled.
                // Retain lastDetail so the first sample is still pending.
                if (activeReload) lastSelection = "";
            }
            // The public tab can replace the first ready row as the active
            // badge appears. Keep both panel identities quarantined. Count the
            // unchanged published detail once, never grant the replacement.
            // The first row may already have settled. Keep the tab's origin
            // only while every sample still describes that exact same row.
            var adjacent = firstAutomatic && sameAutomatic(view, firstAutomatic.row);
            var replacement = adjacent && view.activePreview && view.selected !== lastSelection &&
                view.selected !== firstAutomatic.origin.selected;
            if (replacement) {
                confirmed = firstAutomatic.origin;
                activeReload = true;
                pendingSelections = 1;
                carriedDetail = confirmed.detail;
                // Pin the replacement immediately, even before the second
                // sample. A late change on this panel invalidates recovery.
                skipped = view;
            }
            if (!adjacent || view.activePreview || view.selected !== lastSelection) firstAutomatic = null;
            if (activeReload && view.selected && (view.activePreview || view.detail === confirmed.detail)) {
                pinnedReload = true;
            }
            if (view.selected && view.selected !== lastSelection) {
                // My Builds can rebuild the public row and give it an active
                // badge while the exact same published preview stays open.
                // Keep that replacement out of the normal work/response path.
                if (eligible && confirmed && !activeReload && sample.samePane && !confirmed.activePreview &&
                        view.activePreview && !view.paired && view.ready && view.rowTitle &&
                        view.rowTitle === confirmed.rowTitle && view.rowSummary === confirmed.rowSummary &&
                        view.detail === confirmed.detail && view.equipped === confirmed.equipped &&
                        /^[1-9][0-9]*\/(0|[1-9][0-9]*)$/.test(view.equipped) &&
                        distinctPublished(view.detail, view.equipped)) {
                    relisted = {row:view, settled:false, invalid:false};
                }
                if (activeReload && !pinnedReload && !lastSelection && !pendingSelections &&
                        !view.loading && !view.activePreview && view.ready && !view.moving && !view.paired &&
                        view.selected !== confirmed.selected && view.rowTitle && confirmed.rowTitle &&
                        view.rowTitle !== confirmed.rowTitle && lastDetail === confirmed.detail &&
                        view.equipped === confirmed.equipped && view.equipped === confirmed.detail &&
                        /^[1-9][0-9]*\/(0|[1-9][0-9]*)$/.test(view.equipped) &&
                        distinctPublished(view.detail, confirmed.detail)) firstAutomatic = {origin:confirmed, row:view};
                // Include a detail seen during loading even if it was never eligible.
                if (replacement) replacedRow = lastSelection;
                else {
                    if (lastSelection || lastDetail) pendingSelections++;
                    carriedDetail = lastDetail;
                }
                lastSelection = view.selected;
            }
            if (view.detail) lastDetail = view.detail;
        }

        if (relisted) {
            var copy = relisted.row;
            if (!sample.samePane || view.loading || view.rowConflict || !view.selected ||
                    view.equipped !== copy.equipped) relisted.invalid = true;
            if (view.selected === copy.selected) {
                if (pendingSelections !== 1 || !view.ready || !view.activePreview || view.detail !== copy.detail ||
                        view.rowTitle !== copy.rowTitle || view.rowSummary !== copy.rowSummary) relisted.invalid = true;
                else if (unchanged && !view.moving) relisted.settled = true;
            } else {
                // A late detail cannot erase a contradictory selection
                // simply because the new row has lost some metadata.
                var prior = relisted.next;
                if (prior && (prior.selected !== view.selected || prior.rowTitle !== view.rowTitle ||
                        prior.rowSummary && prior.rowSummary !== view.rowSummary ||
                        prior.ready && prior.detail !== view.detail || prior.paired && !view.paired))
                    relisted.invalid = true;
                relisted.next = view;
            }
        }

        // A second load or inconsistent evidence invalidates the automatic row.
        // false prevents another candidate from arming the same recovery.
        if (!activeReload || view.loading) skipped = null;
        else if (skipped && (view.equipped !== skipped.equipped || !view.selected ||
                (view.selected === skipped.selected && (!view.activePreview ||
                    view.rowTitle !== skipped.rowTitle || view.detail !== skipped.detail)))) skipped = false;

        eligible = !!(unchanged && view.open && !view.loading && view.ready && !view.moving &&
            view.selected && view.detail && view.owner &&
            (view.owner === "active" || previewDetailIsCurrent(view)));
        if (eligible && view.owner === "preview") {
            relisted = null;
            activeReload = pinnedReload = false;
            confirmed = view;
            pendingSelections = 0;
        }
        // A settled, quarantined automatic row can explain why the control
        // is absent. This is display-only and grants no field or tooltip.
        var automatic = skipped && skipped.selected === view.selected ||
            handoff && handoff.settled && handoff.automatic.selected === view.selected;
        var selectAnother = !eligible && activeReload && pinnedReload && confirmed &&
            unchanged && view.ready && !view.loading && !view.moving && !view.paired &&
            !view.rowConflict && view.equipped === confirmed.equipped && !!automatic;
        var replay = relisted && !relisted.invalid && relisted.settled && unchanged &&
            !view.paired && !view.moving && view.selected === relisted.row.selected;
        return { generation: generation, eligible: eligible, replay: !!replay,
            selectAnother: !!selectAnother,
            reload: activeReload ? (pinnedReload ? "equipped" : "pending") : undefined };
    }

    function distinctPublished(pair, prior) {
        return /^[1-9][0-9]*\/[1-9][0-9]*$/.test(pair) && pair.split("/")[0] !== prior.split("/")[0];
    }

    function previewDetailIsCurrent(view) {
        if (relisted) {
            if (view.selected === confirmed.selected && view.detail === confirmed.detail)
                return !view.rowConflict && view.equipped === confirmed.equipped &&
                    view.rowTitle === confirmed.rowTitle && view.rowSummary === confirmed.rowSummary;
            if (view.paired && !relisted.invalid && view.detail === confirmed.detail &&
                    view.rowTitle === confirmed.rowTitle) return true;
            // Do not count a settled relist as two unresolved clicks. Only
            // a separate, unmarked selection with its own detail can resume.
            return !relisted.invalid && relisted.settled && pendingSelections === 2 &&
                !view.activePreview && view.selected !== relisted.row.selected &&
                view.selected !== confirmed.selected && view.rowTitle && view.rowTitle !== confirmed.rowTitle &&
                distinctPublished(view.detail, confirmed.detail) && distinctPublished(view.detail, view.equipped);
        }
        // A tab can rebuild the equipped row or recycle its panel for the
        // first public entry. Never discard selection history based on size.
        // After seeing the old pair (even during motion), a late detail on
        // that row cannot masquerade as a fresh public selection.
        if (activeReload && !view.paired) {
            if (handoff && handoff.detail && pendingSelections === 3) return true;
            // The public tab can mark an unrelated row active even with a
            // published build equipped. Quarantine that row. Only a distinct
            // selection may recover fields, with the same verified build still
            // equipped. This supplies no evidence for tooltip ownership.
            if (pendingSelections === 1 && pinnedReload && skipped === null && view.activePreview &&
                    view.rowTitle && confirmed.rowTitle && /^[1-9][0-9]*\/(0|[1-9][0-9]*)$/.test(view.equipped) &&
                    view.equipped === confirmed.equipped && view.equipped === confirmed.detail &&
                    view.detail !== carriedDetail && distinctPublished(view.detail, confirmed.detail)) {
                skipped = view;
            }
            if (pendingSelections === 2 && skipped && !view.activePreview &&
                    view.selected !== confirmed.selected && view.selected !== skipped.selected &&
                    view.selected !== replacedRow &&
                    view.equipped === skipped.equipped && view.detail !== carriedDetail &&
                    view.rowTitle && view.rowTitle !== confirmed.rowTitle && view.rowTitle !== skipped.rowTitle &&
                    distinctPublished(view.detail, confirmed.detail) && distinctPublished(view.detail, skipped.detail)) {
                return true;
            }
            if (pendingSelections > 1) return view.activePreview &&
                view.selected === confirmed.selected && view.detail === confirmed.detail;
            if (pinnedReload) return view.activePreview && view.detail === confirmed.detail;
            return !view.activePreview && !!confirmed.rowTitle && !!view.rowTitle &&
                view.rowTitle !== confirmed.rowTitle && view.detail !== confirmed.detail &&
                view.detail !== carriedDetail;
        }
        if (confirmed && view.detail === confirmed.detail) return view.selected === confirmed.selected ||
            (view.paired && !view.rowConflict && !!view.rowTitle && view.rowTitle === confirmed.rowTitle &&
             !!view.equipped && view.equipped === confirmed.equipped && distinctPublished(view.detail, view.equipped));
        // After A -> B -> A, an unanswered B can replace the details while
        // the same A row stays selected. Require an independent matching pair
        // for a new detail on that row, even if the titles match.
        if (confirmed && view.selected === confirmed.selected && !view.paired) return false;
        // Two identical samples debounce a candidate. They cannot prove which
        // row supplied a changed detail after more than one unresolved switch.
        return pendingSelections === 0 || (pendingSelections === 1 && view.detail !== carriedDetail);
    }

    function livePanel(panel) {
        if (!panel || typeof panel !== "object") return false;
        try {
            return typeof panel.IsValid !== "function" || panel.IsValid() === true;
        } catch (_) {
            return false;
        }
    }

    function issue(panel, source) {
        if (!eligible || !livePanel(panel) || typeof source !== "string" || !source.trim()) return null;
        return Object.freeze({ scope: tokenScope, generation: generation, panel: panel, source: source });
    }

    function accept(token, panel, source) {
        return !!(eligible && token && token.scope === tokenScope && token.generation === generation &&
            token.panel === panel && token.source === source && livePanel(panel));
    }

    // A preview needs a unique row key and coherent live metadata. A changed
    // detail key is heuristic evidence because the stock row exposes no verified
    // row-to-detail binding. After overlapping changes recover on the last
    // confirmed pair or a new view. Transitions between samples, field reuse
    // with identical source and active-build changes hidden by the placeholder
    // keys require evidence from the caller.
    return { observe: observe, issue: issue, accept: accept };
}
