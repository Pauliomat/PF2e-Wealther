/**
 * One-shot handoff for "open this actor's inventory at this item".
 *
 * Requests wait briefly for the sheet to settle, then retry against the live
 * element until the row is actually visible. The map is capped and requests
 * expire, so nothing accumulates.
 */

import { glowElement } from "./scroll.mjs";

const pending = new Map();
const MAX_PENDING = 20;
const TTL_MS = 10_000;
const MAX_ATTEMPTS = 40;
const SETTLE_MS = 250;

/**
 * Ask the next render of an actor sheet to focus an item.
 * @param {ActorPF2e} actor
 * @param {string} itemId
 */
export function requestItemFocus(actor, itemId) {
    if (!actor?.uuid || !itemId) return;
    const now = Date.now();
    for (const [key, value] of pending) {
        if (value.expires < now) pending.delete(key);
    }
    pending.set(actor.uuid, {
        itemId,
        expires: now + TTL_MS,
        scheduled: false,
        retrying: false,
    });
    if (pending.size > MAX_PENDING) pending.delete(pending.keys().next().value);
}

/**
 * @param {unknown} html
 * @returns {HTMLElement|null}
 */
function toElement(html) {
    if (!html) return null;
    if (html instanceof HTMLElement) return html;
    if (html[0] instanceof HTMLElement) return html[0]; // jQuery-like
    return null;
}

/**
 * The primary sheet navigation controller.
 * @param {ActorSheetPF2e} app
 * @returns {object|null}
 */
function primaryTabController(app) {
    const tabs = app._tabs ?? [];
    return tabs.find((entry) => entry._nav?.classList?.contains("sheet-navigation")) ?? tabs[0] ?? null;
}

/**
 * Nearest vertically scrollable ancestor.
 * @param {HTMLElement} element
 * @returns {HTMLElement|null}
 */
function scrollContainerFor(element) {
    let container = element.parentElement;
    while (container && container !== document.body) {
        const style = typeof getComputedStyle === "function" ? getComputedStyle(container) : null;
        if (
            style &&
            /(auto|scroll|overlay)/.test(style.overflowY) &&
            container.scrollHeight > container.clientHeight + 1
        ) {
            return container;
        }
        container = container.parentElement;
    }
    return null;
}

/**
 * Try to bring the row into view; retry while the sheet is still settling.
 * @param {ActorSheetPF2e} app
 * @param {object} request
 * @param {number} attempt
 */
function applyFocus(app, request, attempt) {
    const actor = app.actor ?? app.document;
    if (!actor || pending.get(actor.uuid) !== request) return;
    if (request.expires < Date.now() || attempt > MAX_ATTEMPTS) {
        pending.delete(actor.uuid);
        return;
    }

    const root = toElement(app.element);
    if (!root || !root.isConnected) {
        retry(app, request, attempt);
        return;
    }

    const primary = primaryTabController(app);
    if (primary?.activate && primary.active !== "inventory") primary.activate("inventory");

    const id = CSS.escape(request.itemId);
    const row =
        root.querySelector(`li[data-item-id="${id}"]`) ??
        root.querySelector(`[data-item-id="${id}"]`);
    if (!(row instanceof HTMLElement)) {
        retry(app, request, attempt);
        return;
    }
    if (typeof row.checkVisibility === "function" && !row.checkVisibility()) {
        retry(app, request, attempt);
        return;
    }

    const container = scrollContainerFor(row);
    if (container) {
        const rowRect = row.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const top =
            container.scrollTop +
            rowRect.top -
            containerRect.top -
            container.clientHeight / 2 +
            rowRect.height / 2;
        if (typeof container.scrollTo === "function") {
            container.scrollTo({ top, behavior: "auto" });
        } else {
            container.scrollTop = top;
        }

        const afterRow = row.getBoundingClientRect();
        const afterContainer = container.getBoundingClientRect();
        const visible = afterRow.bottom > afterContainer.top && afterRow.top < afterContainer.bottom;
        if (!visible) {
            retry(app, request, attempt);
            return;
        }
    } else {
        row.scrollIntoView?.({ block: "center", behavior: "auto" });
    }

    pending.delete(actor.uuid);
    glowElement(row);
}

/**
 * @param {ActorSheetPF2e} app
 * @param {object} request
 * @param {number} attempt
 */
function retry(app, request, attempt) {
    if (request.retrying) return;
    request.retrying = true;
    setTimeout(() => {
        request.retrying = false;
        applyFocus(app, request, attempt + 1);
    }, 60);
}

/**
 * `renderActorSheet` hook: apply a pending item focus request.
 * @param {ActorSheetPF2e} app
 */
export function onRenderItemFocus(app) {
    const actor = app.actor ?? app.document;
    if (!actor?.uuid) return;
    const request = pending.get(actor.uuid);
    if (!request) return;
    if (request.expires < Date.now()) {
        pending.delete(actor.uuid);
        return;
    }
    if (request.scheduled) return;
    request.scheduled = true;
    setTimeout(() => {
        request.scheduled = false;
        applyFocus(app, request, 0);
    }, SETTLE_MS);
}
