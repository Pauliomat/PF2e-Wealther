/**
 * PF2e Wealther — module entry point.
 *
 * Adds a "Wealther" tab to the PF2e party sheet and a standalone window
 * (game.pf2eWealther.open) that compare the party's wealth against the GM Core
 * "Party Treasure by Level" guideline (Table 10-9, GM Core p. 59).
 */

import {
    copperToDenominations,
    formatCopper,
    formatCopperAsGp,
    formatCredits,
    formatGp,
    isSupportedSystem,
} from "./lib/constants.mjs";
import { onRenderActorSheet } from "./lib/party-sheet.mjs";
import { refreshPartyViews } from "./lib/registry.mjs";
import { WealtherApp } from "./apps/wealther-app.mjs";
import {
    invalidateSettingCache,
    isGMOnlySetting,
    MODULE_ID,
    registerSettings,
    setting,
    SETTING,
    SETTING_DEFAULTS,
} from "./lib/settings.mjs";
import { isRuneSharingItem, onRenderItemSheet, registerRuneCopyRuleElement } from "./lib/rune-sharing.mjs";
import {
    consumedLogLimit,
    deleteConsumedEntry,
    getConsumedLog,
    getTrackedConsumedCopper,
    onRenderChatMessage,
    registerConsumableTracking,
    resetTrackedConsumedWealth,
    undoConsumedEntry,
} from "./lib/consumable-tracking.mjs";
import { onRenderItemFocus } from "./lib/item-focus.mjs";
import {
    addSnapshot,
    buildSessions,
    clearHistory,
    historyLimit,
    historyOptions,
    readHistory,
    removeSnapshot,
    rewriteHistory,
    snapshotFromData,
    startHistoryAutoSnapshots,
    updateBaseline,
    updateSnapshotTimestamp,
} from "./lib/history.mjs";
import {
    copperToCoins,
    onClosePartyStash,
    onRenderPartyStash,
    onRenderSettingsConfig,
    refreshStashSelling,
    salePercentFor,
    sellStashItem,
    stashSellingEnabled,
} from "./lib/stash-selling.mjs";
import {
    computeActorWealth,
    computePartyWealth,
    expectedPartyWealth,
    getWealtherOptions,
    treasureRow,
} from "./lib/wealth.mjs";

/** Open WealtherApp windows, tracked for cleanup. @type {Set<WealtherApp>} */
const wealtherApps = new Set();

/** Throttled refresh machinery: one refresh per party, at most every 2 seconds. */
const pendingParties = new Set();
let refreshTimer = null;

function scheduleRefresh(partyUuid) {
    pendingParties.add(partyUuid);
    if (refreshTimer !== null) return;
    refreshTimer = setTimeout(() => {
        refreshTimer = null;
        const uuids = [...pendingParties];
        pendingParties.clear();
        for (const uuid of uuids) {
            const party = fromUuidSync(uuid);
            refreshPartyViews(
                uuid,
                party ? (needsItems) => computePartyWealth(party, { includeItems: needsItems }) : null,
            );
        }
    }, 2000);
}

/**
 * All parties affected by a change to `actor`: the actor itself if it is a
 * party, plus every party the actor belongs to.
 * @param {ActorPF2e} actor
 * @returns {ActorPF2e[]}
 */
function affectedParties(actor) {
    const result = [];
    if (actor?.type === "party") result.push(actor);
    for (const party of actor?.parties ?? []) {
        if (party?.type === "party") result.push(party);
    }
    return result;
}

/**
 * Resolve a party actor from a flexible target.
 * @param {ActorPF2e|string|null} [target] A party actor, its UUID, a member
 *   actor (uses its first party), or nothing (uses the world's first party)
 * @returns {ActorPF2e|null}
 */
function resolveParty(target = null) {
    if (typeof target === "string") target = fromUuidSync(target);
    if (target?.documentName === "Actor" && target.type === "party") return target;
    if (target?.documentName === "Actor") {
        for (const party of target.parties ?? []) {
            if (party?.type === "party") return party;
        }
    }
    return game.actors?.contents.find((actor) => actor.type === "party") ?? null;
}

/** Inner tabs accepted by the standalone window. */
const VALID_TABS = new Set(["overview", "members", "items", "history"]);

/**
 * Resolve an inner tab from a tab name or `{ tab }` options object.
 * @param {string|{ tab?: string }|null} [tab]
 * @returns {"overview"|"members"|"items"|"history"|null}
 */
function normalizeTab(tab = null) {
    const value = tab && typeof tab === "object" ? tab.tab : tab;
    return VALID_TABS.has(value) ? value : null;
}

/**
 * Resolve an actor from an actor or UUID.
 * @param {ActorPF2e|string|null} [target]
 * @returns {ActorPF2e|null}
 */
function resolveActor(target = null) {
    if (typeof target === "string") target = fromUuidSync(target);
    if (target?.documentName === "Actor") return target;
    return null;
}

/**
 * The party actor and all actors in its member list.
 * @param {ActorPF2e} party
 * @returns {ActorPF2e[]}
 */
function partyActors(party) {
    const seen = new Set();
    const result = [];
    for (const actor of [...(party.members ?? []), party]) {
        if (!actor?.uuid || seen.has(actor.uuid)) continue;
        seen.add(actor.uuid);
        result.push(actor);
    }
    return result;
}

/**
 * Find the actor owning a logged consumption entry.
 * @param {ActorPF2e} party
 * @param {string} entryId
 * @param {string|null} [actorUuid]
 * @returns {ActorPF2e|null}
 */
function findConsumedOwner(party, entryId, actorUuid = null) {
    const id = String(entryId ?? "");
    if (!id) return null;
    const actors = partyActors(party);
    const candidates = actorUuid
        ? [actors.find((actor) => actor.uuid === actorUuid) ?? fromUuidSync(actorUuid)].filter(Boolean)
        : actors;
    return candidates.find((actor) => getConsumedLog(actor).some((entry) => entry.id === id)) ?? null;
}

/**
 * Clear tracked consumables for a party (or one actor in it).
 * @param {ActorPF2e|string|null} [target]
 * @param {{ actorUuid?: string|null }|string} [options]
 * @returns {Promise<boolean>}
 */
async function resetConsumedWealthForTarget(target = null, options = {}) {
    const party = resolveParty(target);
    if (!party) return false;
    const actorUuid = typeof options === "string" ? options : (options?.actorUuid ?? null);
    if (actorUuid) {
        const actor =
            partyActors(party).find((entry) => entry.uuid === actorUuid) ?? fromUuidSync(actorUuid);
        if (!actor) return false;
        await resetTrackedConsumedWealth([actor]);
        return true;
    }
    await resetTrackedConsumedWealth(partyActors(party));
    return true;
}

/** Valid module setting keys for the API wrapper. */
const SETTING_KEYS = new Set(Object.values(SETTING));

/**
 * Validate a setting key before exposing it through the API.
 * @param {string} key
 * @returns {string}
 */
function requireSettingKey(key) {
    if (!SETTING_KEYS.has(key)) {
        throw new TypeError(`Unknown Wealther setting: ${String(key)}`);
    }
    return key;
}

/**
 * Open the standalone Wealther window, optionally on a specific inner tab.
 * @param {ActorPF2e|null} party
 * @param {"overview"|"members"|"items"|"history"|null} [tab]
 * @returns {WealtherApp|null}
 */
function openWealtherApp(party, tab = null) {
    if (!party) {
        ui.notifications?.warn(game.i18n.localize("WEALther.App.NoParty"));
        return null;
    }
    const app = new WealtherApp(party);
    if (tab) app._wtabActive = tab;
    wealtherApps.add(app);
    app.render(true);
    return app;
}

Hooks.once("init", () => {
    registerSettings();
    // game.pf2e is normally ready during init (systems load before modules);
    // retry on ready for safety.
    registerRuneCopyRuleElement();
    registerConsumableTracking();

    /** @type {object} Public module API */
    const api = {
        version: "2.24.1",
        apps: wealtherApps,

        /**
         * All party actors in the world.
         * @returns {ActorPF2e[]}
         */
        parties() {
            return [...(game.actors ?? [])].filter((actor) => actor.type === "party");
        },

        /**
         * Resolve a flexible target to its party actor without opening a window.
         * @param {ActorPF2e|string|null} [target]
         * @returns {ActorPF2e|null}
         */
        getParty(target = null) {
            return resolveParty(target);
        },

        /**
         * Resolve an actor or UUID directly (no party fallback).
         * @param {ActorPF2e|string|null} [target]
         * @returns {ActorPF2e|null}
         */
        getActor(target = null) {
            return resolveActor(target);
        },

        /**
         * Open the standalone Wealther window for a party.
         * @param {ActorPF2e|string|null} [target] Party, party UUID, member
         *   actor, or nothing (falls back to the world's first party)
         * @param {"overview"|"members"|"items"|"history"|{ tab?: string }|null} [tab]
         * @returns {WealtherApp|null} The opened app, or null if no party exists
         */
        open(target = null, tab = null) {
            return openWealtherApp(resolveParty(target), normalizeTab(tab));
        },

        /** @param {ActorPF2e|string|null} [target] @returns {WealtherApp|null} */
        openOverview(target = null) {
            return openWealtherApp(resolveParty(target), "overview");
        },

        /** @param {ActorPF2e|string|null} [target] @returns {WealtherApp|null} */
        openMembers(target = null) {
            return openWealtherApp(resolveParty(target), "members");
        },

        /** @param {ActorPF2e|string|null} [target] @returns {WealtherApp|null} */
        openItems(target = null) {
            return openWealtherApp(resolveParty(target), "items");
        },

        /** @param {ActorPF2e|string|null} [target] @returns {WealtherApp|null} */
        openHistory(target = null) {
            return openWealtherApp(resolveParty(target), "history");
        },

        /**
         * Close standalone Wealther windows for one party, or all windows.
         * @param {ActorPF2e|string|null} [target] Omit to close every window
         * @returns {Promise<number>} Number of windows closed
         */
        async closeAll(target = null) {
            let list;
            if (target === null || target === undefined) {
                list = [...wealtherApps];
            } else {
                const party = resolveParty(target);
                if (!party) return 0;
                list = [...wealtherApps].filter((app) => app.party?.uuid === party.uuid);
            }
            for (const app of list) {
                try {
                    await app.close();
                } catch (error) {
                    console.warn("Wealther | Could not close a Wealther window", error);
                }
            }
            return list.length;
        },

        /**
         * Compute the full wealth picture without opening a window.
         * @param {ActorPF2e|string|null} [target]
         * @param {{ includeItems?: boolean }} [options]
         * @returns {object|null} The `computePartyWealth` result, or null
         */
        compute(target = null, { includeItems = true } = {}) {
            const party = resolveParty(target);
            return party ? computePartyWealth(party, { includeItems }) : null;
        },

        /**
         * Compute the wealth of one actor (party, member, companion, …).
         * @param {ActorPF2e|string|null} target Actor or UUID
         * @param {{ includeItems?: boolean, includeUnidentified?: boolean }} [options]
         * @returns {object|null}
         */
        computeActor(target = null, { includeItems = true, includeUnidentified = false } = {}) {
            const actor = resolveActor(target);
            return actor
                ? computeActorWealth(actor, { includeItems, includeUnidentified })
                : null;
        },

        /**
         * Read the effective Wealther options for a party.
         * @param {ActorPF2e|string|null} [target]
         * @returns {object|null}
         */
        options(target = null) {
            const party = resolveParty(target);
            return party ? getWealtherOptions(party) : null;
        },

        /**
         * Compute the expected party wealth guideline in gp.
         * @param {number} level
         * @param {number} partySize
         * @param {{ mode?: string, boost?: number, formula?: string, table?: string|number[]|null }} [options]
         * @returns {object}
         */
        expected(level, partySize, options = {}) {
            return expectedPartyWealth(level, partySize, options);
        },

        /**
         * Read one row of the GM Core party treasure table.
         * @param {number} level
         * @returns {object}
         */
        treasure(level) {
            return treasureRow(level);
        },

        /**
         * Force every open Wealther view of a party to refresh now.
         * @param {ActorPF2e|string|null} [target]
         * @returns {boolean} Whether a party was found
         */
        refresh(target = null) {
            const party = resolveParty(target);
            if (!party) return false;
            refreshPartyViews(
                party.uuid,
                (needsItems) => computePartyWealth(party, { includeItems: needsItems }),
            );
            return true;
        },

        /**
         * Clear the automatically tracked consumable wealth of a party (or
         * one actor in it).
         * @param {ActorPF2e|string|null} [target]
         * @param {{ actorUuid?: string|null }|string} [options]
         * @returns {Promise<boolean>}
         */
        async resetConsumedWealth(target = null, options = {}) {
            return resetConsumedWealthForTarget(target, options);
        },

        /**
         * History storage, sessions and snapshot management.
         * Every target-taking method accepts a party, member actor, UUID, or
         * nothing (first party in the world).
         */
        history: {
            /**
             * Sanitized, capped history entries, oldest first.
             * @param {ActorPF2e|string|null} [target]
             * @returns {Array<object>}
             */
            get(target = null) {
                const party = resolveParty(target);
                return party ? readHistory(party) : [];
            },

            /** @returns {number} Configured snapshot limit */
            limit() {
                return historyLimit();
            },

            /**
             * Effective compression/baseline options for a party.
             * @param {ActorPF2e|string|null} [target]
             * @returns {{ compress: boolean, keepBaseline: boolean }|null}
             */
            options(target = null) {
                const party = resolveParty(target);
                return party ? historyOptions(party) : null;
            },

            /**
             * Group history into detected play sessions.
             * @param {ActorPF2e|string|null} [target]
             * @param {{ gapMs?: number, minPlayers?: number }} [options]
             * @returns {Array<{ start: number, end: number, entries: Array<object> }>}
             */
            sessions(target = null, options = {}) {
                const party = resolveParty(target);
                return party ? buildSessions(readHistory(party), options) : [];
            },

            /**
             * Build a snapshot object from the party's current wealth without saving it.
             * @param {ActorPF2e|string|null} [target]
             * @param {number} [timestamp]
             * @returns {object|null}
             */
            snapshot(target = null, timestamp = Date.now()) {
                const party = resolveParty(target);
                if (!party) return null;
                return snapshotFromData(
                    computePartyWealth(party, { includeItems: false }),
                    timestamp,
                );
            },

            /**
             * Save a snapshot of the current party (or a supplied snapshot object).
             * @param {ActorPF2e|string|null} [target]
             * @param {object|number|null} [snapshot] Snapshot object, timestamp, or null for now
             * @returns {Promise<Array<object>|null>}
             */
            async record(target = null, snapshot = null) {
                const party = resolveParty(target);
                if (!party) return null;
                let entry = snapshot;
                if (entry === null || entry === undefined || typeof entry === "number") {
                    const timestamp = typeof entry === "number" ? entry : Date.now();
                    entry = snapshotFromData(
                        computePartyWealth(party, { includeItems: false }),
                        timestamp,
                    );
                }
                return addSnapshot(party, entry);
            },

            /**
             * Create or refresh the level-1 baseline snapshot.
             * @param {ActorPF2e|string|null} [target]
             * @param {{ partySize?: number, memberUuids?: string[] }} [options]
             * @returns {Promise<Array<object>|null>}
             */
            async baseline(target = null, { partySize = null, memberUuids = null } = {}) {
                const party = resolveParty(target);
                if (!party) return null;
                let data = null;
                if (partySize === null || memberUuids === null) {
                    data = computePartyWealth(party, { includeItems: false });
                }
                const size = partySize ?? data?.partySize ?? party.members?.length ?? 0;
                const uuids =
                    memberUuids ?? (data?.members ?? []).map((member) => member.actor.uuid);
                return updateBaseline(party, size, uuids);
            },

            /**
             * Delete one snapshot by timestamp.
             * @param {ActorPF2e|string|null} [target]
             * @param {number} timestamp
             * @returns {Promise<Array<object>|null>}
             */
            async remove(target = null, timestamp) {
                const party = resolveParty(target);
                if (!party) return null;
                const time = Number(timestamp);
                if (!Number.isFinite(time)) return readHistory(party);
                return removeSnapshot(party, time);
            },

            /**
             * Move a snapshot to another timestamp (used by editable dates).
             * @param {ActorPF2e|string|null} [target]
             * @param {number} timestamp
             * @param {number} nextTimestamp
             * @returns {Promise<Array<object>|null>}
             */
            async move(target = null, timestamp, nextTimestamp) {
                const party = resolveParty(target);
                if (!party) return null;
                return updateSnapshotTimestamp(party, Number(timestamp), Number(nextTimestamp));
            },

            /**
             * Delete every snapshot of a party.
             * @param {ActorPF2e|string|null} [target]
             * @returns {Promise<boolean>}
             */
            async clear(target = null) {
                const party = resolveParty(target);
                if (!party) return false;
                await clearHistory(party);
                return true;
            },

            /**
             * Re-apply the current compression/baseline settings to stored history.
             * @param {ActorPF2e|string|null} [target]
             * @returns {Promise<Array<object>|null>}
             */
            async rewrite(target = null) {
                const party = resolveParty(target);
                if (!party) return null;
                return rewriteHistory(party);
            },
        },

        /**
         * Consumed-item tracking and used-up wealth log.
         */
        consumables: {
            /**
             * All logged consumption entries for the party, newest first,
             * including owner names/UUIDs.
             * @param {ActorPF2e|string|null} [target]
             * @returns {Array<object>}
             */
            log(target = null) {
                const party = resolveParty(target);
                if (!party) return [];
                return computePartyWealth(party, { includeItems: false }).usedUpEntries;
            },

            /**
             * Log entries of one exact actor.
             * @param {ActorPF2e|string|null} target Actor or UUID
             * @returns {Array<object>}
             */
            actorLog(target = null) {
                const actor = resolveActor(target);
                return actor ? getConsumedLog(actor) : [];
            },

            /**
             * Automatically tracked consumed copper for the party (without manual used-up wealth).
             * @param {ActorPF2e|string|null} [target]
             * @returns {number}
             */
            tracked(target = null) {
                const party = resolveParty(target);
                if (!party) return 0;
                return partyActors(party).reduce(
                    (sum, actor) => sum + getTrackedConsumedCopper(actor),
                    0,
                );
            },

            /**
             * Total used-up copper (manual setting plus tracked consumables).
             * @param {ActorPF2e|string|null} [target]
             * @returns {number}
             */
            total(target = null) {
                const party = resolveParty(target);
                if (!party) return 0;
                return computePartyWealth(party, { includeItems: false }).usedUpCopper;
            },

            /**
             * Remove/undo one logged consumption entry.
             * @param {ActorPF2e|string|null} [target]
             * @param {string} entryId
             * @param {string|null} [actorUuid] Owner UUID, if entry ids collide
             * @returns {Promise<boolean>}
             */
            async undo(target = null, entryId, actorUuid = null) {
                const party = resolveParty(target);
                if (!party) return false;
                const actor = findConsumedOwner(party, entryId, actorUuid);
                return actor ? undoConsumedEntry(actor, String(entryId)) : false;
            },

            /** Alias of `undo`, matching the internal deletion helper. */
            async delete(target = null, entryId, actorUuid = null) {
                const party = resolveParty(target);
                if (!party) return false;
                const actor = findConsumedOwner(party, entryId, actorUuid);
                return actor ? deleteConsumedEntry(actor, String(entryId)) : false;
            },

            /**
             * Clear tracked consumption for the party or one actor in it.
             * @param {ActorPF2e|string|null} [target]
             * @param {{ actorUuid?: string|null }|string} [options]
             * @returns {Promise<boolean>}
             */
            async reset(target = null, options = {}) {
                return resetConsumedWealthForTarget(target, options);
            },

            /** @returns {number} Configured per-actor log limit */
            limit() {
                return consumedLogLimit();
            },
        },

        /**
         * Party-stash selling helpers.
         */
        stash: {
            /** @returns {boolean} Whether Wealther's stash selling is active */
            enabled() {
                return stashSellingEnabled();
            },

            /**
             * Effective sale percentage for an item (100 for treasure).
             * @param {ItemPF2e} item
             * @returns {number}
             */
            salePercent(item) {
                return salePercentFor(item);
            },

            /**
             * Sell one or all pieces of a stash item on the party actor.
             * @param {ActorPF2e|string|null} [target]
             * @param {string} itemId
             * @param {boolean} [sellAll]
             * @returns {Promise<{ count: number, copper: number }|null>}
             */
            async sell(target = null, itemId, sellAll = false) {
                const party = resolveParty(target);
                return party ? sellStashItem(party, itemId, Boolean(sellAll)) : null;
            },

            /**
             * Split copper into gp/sp/cp or Starfinder credits.
             * @param {number} copper
             * @returns {{ gp: number, sp: number, cp: number }|{ credits: number }}
             */
            coins(copper) {
                return copperToCoins(copper);
            },
        },

        /**
         * Module settings access (Foundry still enforces GM/world scope).
         */
        settings: {
            /**
             * Read a module setting by key.
             * @param {string} key One of `SETTING` values, e.g. `"historyMaxEntries"`
             * @returns {any}
             */
            get(key) {
                return setting(requireSettingKey(key));
            },

            /**
             * Write a module setting and refresh open views.
             * @param {string} key
             * @param {any} value
             * @returns {Promise<boolean>}
             */
            async set(key, value) {
                const validKey = requireSettingKey(key);
                const result = await game.settings.set(MODULE_ID, validKey, value);
                invalidateSettingCache();
                refreshAfterSettingsChange();
                return result;
            },

            /**
             * Reset one setting to its module default.
             * @param {string} key
             * @returns {Promise<boolean>}
             */
            async reset(key) {
                const validKey = requireSettingKey(key);
                return api.settings.set(validKey, SETTING_DEFAULTS[validKey]);
            },

            /**
             * Snapshot of all module setting values.
             * @returns {Record<string, any>}
             */
            all() {
                return Object.fromEntries(
                    Object.values(SETTING).map((key) => [key, setting(key)]),
                );
            },

            /** @returns {any} Registered default for a setting key */
            default(key) {
                return SETTING_DEFAULTS[requireSettingKey(key)];
            },

            /** @returns {boolean} Whether a setting is GM-only (world scope) */
            isGMOnly(key) {
                return isGMOnlySetting(requireSettingKey(key));
            },
        },

        /**
         * Item helpers.
         */
        items: {
            /**
             * Whether an item replicates runes onto other items.
             * @param {ItemPF2e|string|null} item Item or UUID
             * @returns {boolean}
             */
            isRuneSharingItem(item) {
                if (typeof item === "string") item = fromUuidSync(item);
                return isRuneSharingItem(item);
            },
        },

        /**
         * Currency formatting helpers matching the module's displays.
         */
        format: {
            copper: formatCopper,
            copperAsGp: formatCopperAsGp,
            gp: formatGp,
            credits: formatCredits,
            denominations: copperToDenominations,
            coins: copperToCoins,
        },
    };
    game.pf2eWealther = api;
    const module = game.modules?.get?.(MODULE_ID);
    if (module) module.api = api;
});

Hooks.once("ready", () => {
    registerRuneCopyRuleElement();
    registerConsumableTracking();
    startHistoryAutoSnapshots();
});

Hooks.on("renderActorSheet", onRenderActorSheet);
Hooks.on("renderActorSheet", onRenderPartyStash);
Hooks.on("renderActorSheet", onRenderItemFocus);
Hooks.on("closeActorSheet", onClosePartyStash);
Hooks.on("renderItemSheet", onRenderItemSheet);
Hooks.on("renderChatMessageHTML", onRenderChatMessage);
Hooks.on("renderSettingsConfig", onRenderSettingsConfig);
// ApplicationV2 fallback for Foundry versions that only fire the generic hook.
Hooks.on("renderApplicationV2", (app, element) => {
    const SettingsConfig = foundry.applications?.settings?.SettingsConfig;
    if (SettingsConfig && app instanceof SettingsConfig) onRenderSettingsConfig(app, element);
});

// Refresh open dashboards when the party itself or any of its members change
Hooks.on("updateActor", (actor) => {
    if (!isSupportedSystem()) return;
    for (const party of affectedParties(actor)) scheduleRefresh(party.uuid);
});

// Item changes (including the per-item "not counted" flag) also affect wealth
const refreshForItem = (item) => {
    if (!isSupportedSystem()) return;
    const actor = item?.actor;
    if (!actor) return;
    for (const party of affectedParties(actor)) scheduleRefresh(party.uuid);
};
Hooks.on("updateItem", refreshForItem);
Hooks.on("createItem", refreshForItem);
Hooks.on("deleteItem", refreshForItem);

// Module setting changes affect every open party view and sell-button state.
// A short debounce coalesces the reset menu's many sequential writes and the
// duplicate updateSetting/onChange notifications.
let settingsRefreshTimer = null;
function refreshAfterSettingsChange() {
    if (settingsRefreshTimer !== null) clearTimeout(settingsRefreshTimer);
    settingsRefreshTimer = setTimeout(() => {
        settingsRefreshTimer = null;
        invalidateSettingCache();
        if (!isSupportedSystem()) return;
        for (const actor of game.actors ?? []) {
            if (actor.type === "party") scheduleRefresh(actor.uuid);
        }
        refreshStashSelling();
    }, 50);
}
Hooks.on("updateSetting", (settingChange) => {
    if (!String(settingChange?.key ?? "").startsWith(`${MODULE_ID}.`)) return;
    invalidateSettingCache();
    refreshAfterSettingsChange();
});
Hooks.on("wealtherSettingChanged", refreshAfterSettingsChange);
Hooks.on("clientSettingChanged", (key) => {
    if (!String(key ?? "").startsWith(`${MODULE_ID}.`)) return;
    invalidateSettingCache();
    refreshAfterSettingsChange();
});

// Clean up views and windows when a party (or a member) is deleted
Hooks.on("deleteActor", (actor) => {
    if (!isSupportedSystem()) return;
    for (const party of affectedParties(actor)) scheduleRefresh(party.uuid);
    if (actor?.type === "party") {
        for (const app of [...wealtherApps]) {
            if (app.party?.uuid === actor.uuid) app.close();
        }
    }
});
