/**
 * Registry of open Wealther views (party-sheet tabs and standalone app windows)
 * so that actor updates can refresh them in place without a full re-render.
 */

/** @type {Map<number, { partyUuid: string, refresh: () => void }>} */
const views = new Map();
let nextId = 1;

/**
 * Register a view for a party.
 * @param {ActorPF2e} party The party the view displays
 * @param {() => boolean|void} refresh Callback that re-renders the view in
 *   place; return `false` when the view is gone (closed/detached) so it gets
 *   unregistered.
 * @param {boolean|(() => boolean)} [needsItems] Whether the view currently
 *   needs the full item list (a function is evaluated per refresh).
 * @returns {number} Registration id, pass it to unregisterView when done
 */
export function registerView(party, refresh, needsItems = false) {
    const id = nextId++;
    views.set(id, { partyUuid: party.uuid, refresh, needsItems });
    return id;
}

/**
 * Remove a view from the registry.
 * @param {number} id
 */
export function unregisterView(id) {
    views.delete(id);
}

/**
 * Refresh every registered view that displays the given party. Views whose
 * party no longer exist are pruned.
 *
 * When several views show the same party, `compute` is called only once and
 * its result is handed to every view, avoiding duplicate wealth calculations.
 *
 * @param {string} partyUuid
 * @param {(() => object)|null} [compute] Optional shared data computation
 */
export function refreshPartyViews(partyUuid, compute = null) {
    const party = fromUuidSync(partyUuid);
    if (!party) {
        for (const [id, view] of views) {
            if (view.partyUuid === partyUuid) views.delete(id);
        }
        return;
    }

    const matching = [...views].filter(([, view]) => view.partyUuid === partyUuid);
    if (matching.length === 0) return;
    const needsItems = matching.some(([, view]) =>
        typeof view.needsItems === "function" ? view.needsItems() : view.needsItems,
    );
    let data = null;
    if (compute) {
        try {
            data = compute(needsItems);
        } catch (error) {
            console.error("Wealther | Failed to compute shared wealth data", { partyUuid, error });
        }
    }

    for (const [id, view] of matching) {
        try {
            if (view.refresh(data) === false) views.delete(id);
        } catch (error) {
            console.error("Wealther | Failed to refresh a wealth view", { id, error });
            views.delete(id);
        }
    }
}
