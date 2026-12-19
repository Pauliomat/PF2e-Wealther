/**
 * Tracks the value of consumables that were actually used, so it can be added
 * to the "used up wealth" category.
 *
 * PF2e consumes items through `ConsumablePF2e#consume`, which is wrapped once.
 * This deliberately ignores sales, transfers and item deletion by other means,
 * and skips temporary/infused items (alchemist daily preparations and similar
 * freely generated items).
 *
 * The total is one capped number per actor. A bounded log of the most recent
 * entries is kept alongside it so individual consumptions can be inspected or
 * deleted; older entries are discarded. There are no observers or timers.
 */

import { MODULE_ID, setting, SETTING } from "./settings.mjs";
import { escapeHtml, formatCopperAsGp } from "./constants.mjs";

/** Same flag scope as the rest of the module. */
const FLAG_SCOPE = MODULE_ID;

/** Hard cap: one trillion gp in copper, far beyond any real campaign. */
const MAX_TRACKED_COPPER = 100_000_000_000_000;

/** Only the most recent consumptions are kept for the inspection/delete UI. */
const MAX_LOG_ENTRIES = 50;

const LOG_FLAG = "consumedWealthLog";

/** Tracks the limit at which an actor was last warned, so it warns once each. */
const warnedAtLimit = new WeakMap();

/**
 * Configured maximum number of itemized consumption entries per actor.
 * @returns {number}
 */
export function consumedLogLimit() {
    const value = Number(setting(SETTING.consumedLogMaxEntries));
    return Number.isFinite(value) && value > 0
        ? Math.min(500, Math.round(value))
        : MAX_LOG_ENTRIES;
}

/** Marks the prototype as already wrapped (survives module re-evaluation). */
const WRAPPED = Symbol.for("wealther.consumableConsumeWrapped");

let registered = false;

/**
 * Warn once per actor/limit when old consumption entries are discarded.
 * @param {ActorPF2e} actor
 * @param {number} limit
 * @param {number} discarded
 * @returns {Promise<void>}
 */
async function warnLogLimit(actor, limit, discarded) {
    const previous = warnedAtLimit.get(actor) ?? 0;
    if (previous >= limit) return;
    warnedAtLimit.set(actor, limit);

    const text = game.i18n.format("WEALther.ConsumedLog.Full", {
        actor: actor.name,
        limit,
        discarded,
    });
    console.warn(`Wealther | ${text}`);
    ui.notifications?.warn(text);

    if (game.user?.isGM) return;
    try {
        const gmIds = [...(game.users ?? [])].filter((user) => user.isGM).map((user) => user.id);
        if (gmIds.length > 0) {
            await ChatMessage.create({
                content: text,
                whisper: gmIds,
                speaker: ChatMessage.getSpeaker({ actor }),
            });
        }
    } catch (error) {
        console.warn("Wealther | Could not send the consumable-log warning", error);
    }
}

/**
 * Tracked consumed wealth of one actor, in copper.
 * @param {ActorPF2e} actor
 * @returns {number}
 */
export function getTrackedConsumedCopper(actor) {
    const value = Number(actor?.flags?.[FLAG_SCOPE]?.consumedWealth);
    return Number.isFinite(value) && value > 0 ? Math.min(MAX_TRACKED_COPPER, value) : 0;
}

/**
 * Sum tracked consumed wealth, in copper.
 * @param {Iterable<ActorPF2e>} actors
 * @returns {number}
 */
export function sumTrackedConsumedCopper(actors) {
    let total = 0;
    for (const actor of actors ?? []) total += getTrackedConsumedCopper(actor);
    return Math.min(MAX_TRACKED_COPPER, total);
}

/**
 * The bounded log of recent consumptions for one actor, newest last.
 * @param {ActorPF2e} actor
 * @returns {Array<{ id: string, t: number, name: string, value: number, type: string }>}
 */
export function getConsumedLog(actor) {
    const raw = actor?.flags?.[FLAG_SCOPE]?.[LOG_FLAG];
    if (!Array.isArray(raw)) return [];
    return raw
        .filter((entry) => entry && typeof entry === "object" && entry.id)
        .slice(-consumedLogLimit())
        .map((entry) => ({
            id: String(entry.id),
            t: Number.isFinite(Number(entry.t)) ? Number(entry.t) : 0,
            name: String(entry.name ?? "?"),
            value: Math.max(0, Math.min(MAX_TRACKED_COPPER, Number(entry.value) || 0)),
            type: String(entry.type ?? ""),
        }));
}

/**
 * Delete one logged consumption and subtract its value from the actor total.
 * @param {ActorPF2e} actor
 * @param {string} id
 * @returns {Promise<boolean>}
 */
export async function deleteConsumedEntry(actor, id) {
    const log = getConsumedLog(actor);
    const entry = log.find((item) => item.id === id);
    if (!entry) return false;
    const nextLog = log.filter((item) => item.id !== id);
    const total = Math.max(0, getTrackedConsumedCopper(actor) - entry.value);
    await actor.update({
        [`flags.${FLAG_SCOPE}.consumedWealth`]: total,
        [`flags.${FLAG_SCOPE}.${LOG_FLAG}`]: nextLog,
    });
    return true;
}

/**
 * Wrap PF2e's consumable `consume` method once.
 * Safe to call repeatedly; it is a no-op until the PF2e item class exists.
 */
export function registerConsumableTracking() {
    if (registered) return;
    const ConsumableClass = CONFIG?.PF2E?.Item?.documentClasses?.consumable;
    const prototype = ConsumableClass?.prototype;
    if (!prototype || typeof prototype.consume !== "function") return;
    if (prototype[WRAPPED]) {
        registered = true;
        return;
    }

    const original = prototype.consume;
    prototype.consume = async function (...args) {
        const actor = this.actor;
        const beforeQuantity = Number(this.quantity) || 0;
        const unitCopper =
            beforeQuantity > 0 ? (this.assetValue?.copperValue ?? 0) / beforeQuantity : 0;
        const temporary =
            this.isTemporary === true || this.system?.traits?.value?.includes("infused");

        const result = await original.apply(this, args);

        try {
            if (
                !actor ||
                temporary ||
                unitCopper <= 0 ||
                !setting(SETTING.trackConsumableUse)
            ) {
                return result;
            }
            // Only count quantities that actually left the actor. Uses-based
            // consumption (a wand charge) leaves the item in place and is not
            // counted until the item is destroyed.
            const current = actor.items.get(this.id);
            const afterQuantity = current ? Number(current.quantity) || 0 : 0;
            const consumed = Math.max(0, beforeQuantity - afterQuantity);
            if (consumed === 0) return result;

            const added = Math.round(unitCopper * consumed);
            if (added <= 0) return result;
            const total = Math.min(MAX_TRACKED_COPPER, getTrackedConsumedCopper(actor) + added);
            const limit = consumedLogLimit();
            const log = getConsumedLog(actor);
            const entry = {
                id:
                    globalThis.foundry?.utils?.randomID?.() ??
                    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
                t: Date.now(),
                name: this.name,
                value: added,
                type: this.type,
            };
            log.push(entry);
            const trimmedLog = log.slice(-limit);
            const discarded = Math.max(0, log.length - trimmedLog.length);
            await actor.update({
                [`flags.${FLAG_SCOPE}.consumedWealth`]: total,
                [`flags.${FLAG_SCOPE}.${LOG_FLAG}`]: trimmedLog,
            });
            if (discarded > 0) await warnLogLimit(actor, limit, discarded);

            if (setting(SETTING.notifyConsumableUse)) {
                const gmIds = [...(game.users ?? [])].filter((user) => user.isGM).map((user) => user.id);
                if (gmIds.length > 0) {
                    const undoLabel = game.i18n.localize("WEALther.ConsumableUsed.Undo");
                    const content = `${game.i18n.format("WEALther.ConsumableUsed.Chat", {
                        actor: actor.name,
                        item: this.name,
                        value: formatCopperAsGp(added),
                        total: formatCopperAsGp(total),
                    })} <button type="button" class="wealther-undo-consumed"
                        data-wealther-undo-consumed
                        data-actor-uuid="${escapeHtml(actor.uuid)}"
                        data-entry-id="${escapeHtml(entry.id)}"
                        title="${escapeHtml(game.i18n.localize("WEALther.ConsumableUsed.UndoHint"))}">
                        ${escapeHtml(undoLabel)}</button>`;
                    await ChatMessage.create({
                        content,
                        whisper: gmIds,
                        speaker: ChatMessage.getSpeaker({ actor }),
                    });
                }
            }
        } catch (error) {
            console.warn("Wealther | Failed to track a consumed item", error);
        }

        return result;
    };

    Object.defineProperty(prototype, WRAPPED, { value: true, configurable: false });
    registered = true;
}

/**
 * Undo one logged consumption, subtracting its value from the actor total.
 * @param {ActorPF2e} actor
 * @param {string} entryId
 * @returns {Promise<boolean>} False if the entry no longer exists
 */
export async function undoConsumedEntry(actor, entryId) {
    const log = getConsumedLog(actor);
    const entry = log.find((item) => item.id === entryId);
    if (!entry) return false;
    const nextLog = log.filter((item) => item.id !== entryId);
    const total = Math.max(0, getTrackedConsumedCopper(actor) - entry.value);
    await actor.update({
        [`flags.${FLAG_SCOPE}.consumedWealth`]: total,
        [`flags.${FLAG_SCOPE}.${LOG_FLAG}`]: nextLog,
    });
    return true;
}

/**
 * `renderChatMessageHTML` hook: wire the undo button in consumption messages.
 * @param {ChatMessage} _message
 * @param {HTMLElement|{ 0: HTMLElement }} html
 */
export function onRenderChatMessage(_message, html) {
    const root = html instanceof HTMLElement ? html : html?.[0];
    if (!(root instanceof HTMLElement)) return;
    for (const button of root.querySelectorAll("[data-wealther-undo-consumed]")) {
        if (button.dataset.wealtherBound) continue;
        button.dataset.wealtherBound = "true";
        button.addEventListener("click", async (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!game.user?.isGM || button.disabled) return;
            const actor = fromUuidSync(button.dataset.actorUuid ?? "");
            if (!actor) return;
            button.disabled = true;
            try {
                const undone = await undoConsumedEntry(actor, button.dataset.entryId ?? "");
                button.textContent = game.i18n.localize(
                    undone
                        ? "WEALther.ConsumableUsed.Undone"
                        : "WEALther.ConsumableUsed.AlreadyRemoved",
                );
            } catch (error) {
                console.error("Wealther | Failed to undo a consumed item", error);
                button.disabled = false;
            }
        });
    }
}

/**
 * Clear tracked consumption on the given actors.
 * @param {Iterable<ActorPF2e>} actors
 * @returns {Promise<void>}
 */
export async function resetTrackedConsumedWealth(actors) {
    for (const actor of actors ?? []) {
        if (getTrackedConsumedCopper(actor) === 0 && getConsumedLog(actor).length === 0) continue;
        await actor.update({
            [`flags.${FLAG_SCOPE}.-=consumedWealth`]: null,
            [`flags.${FLAG_SCOPE}.-=${LOG_FLAG}`]: null,
        });
    }
}
