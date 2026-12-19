/**
 * PF2e Wealther — module entry point.
 *
 * Adds a "Wealther" tab to the PF2e party sheet and a standalone window
 * (game.pf2eWealther.open) that compare the party's wealth against the GM Core
 * "Party Treasure by Level" guideline (Table 10-9, GM Core p. 59).
 */

import { isSupportedSystem } from "./lib/constants.mjs";
import { onRenderActorSheet } from "./lib/party-sheet.mjs";
import { refreshPartyViews } from "./lib/registry.mjs";
import { WealtherApp } from "./apps/wealther-app.mjs";
import {
    invalidateSettingCache,
    MODULE_ID,
    registerSettings,
} from "./lib/settings.mjs";
import { onRenderItemSheet, registerRuneCopyRuleElement } from "./lib/rune-sharing.mjs";
import {
    onRenderChatMessage,
    registerConsumableTracking,
    resetTrackedConsumedWealth,
} from "./lib/consumable-tracking.mjs";
import { onRenderItemFocus } from "./lib/item-focus.mjs";
import { startHistoryAutoSnapshots } from "./lib/history.mjs";
import {
    onClosePartyStash,
    onRenderPartyStash,
    onRenderSettingsConfig,
    refreshStashSelling,
} from "./lib/stash-selling.mjs";
import { computePartyWealth } from "./lib/wealth.mjs";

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

/**
 * Open the standalone Wealther window, optionally on a specific inner tab.
 * @param {ActorPF2e|null} party
 * @param {"overview"|"members"|"items"|null} [tab]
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
        version: "2.23.0",
        apps: wealtherApps,

        /**
         * Open the standalone Wealther window for a party.
         * @param {ActorPF2e|string|null} [target] Party, party UUID, member
         *   actor, or nothing (falls back to the world's first party)
         * @returns {WealtherApp|null} The opened app, or null if no party exists
         */
        open(target = null) {
            return openWealtherApp(resolveParty(target));
        },

        /**
         * Open the standalone window directly on the Items tab.
         * @param {ActorPF2e|string|null} [target]
         * @returns {WealtherApp|null}
         */
        openItems(target = null) {
            return openWealtherApp(resolveParty(target), "items");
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
         * Clear the automatically tracked consumable wealth of a party.
         * @param {ActorPF2e|string|null} [target]
         * @returns {Promise<boolean>}
         */
        async resetConsumedWealth(target = null) {
            const party = resolveParty(target);
            if (!party) return false;
            await resetTrackedConsumedWealth([...(party.members ?? []), party]);
            return true;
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
        if (!isSupportedSystem()) return;
        for (const actor of game.actors ?? []) {
            if (actor.type === "party") scheduleRefresh(actor.uuid);
        }
        refreshStashSelling();
    }, 50);
}
Hooks.on("updateSetting", (setting) => {
    if (!String(setting?.key ?? "").startsWith("wealther.")) return;
    invalidateSettingCache();
    refreshAfterSettingsChange();
});
Hooks.on("wealtherSettingChanged", refreshAfterSettingsChange);
Hooks.on("clientSettingChanged", (key) => {
    if (!String(key ?? "").startsWith("wealther.")) return;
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
