/**
 * One-click selling from the PF2e party sheet's Stash tab.
 *
 * Each stash item gets a small coin button. A normal click sells one piece of
 * the stack; Alt+click sells the whole stack. Non-treasure items sell for the
 * configured percentage (default 50%), treasure always for 100%. The proceeds
 * are added as gp/sp/cp only (never platinum).
 *
 * If the Marks Mod module is active and its own "Sell from party stash"
 * setting is enabled, this feature steps aside and its setting is shown
 * disabled in Foundry's settings.
 */

import { F, formatCopperAsGp, isSupportedSystem, L, usesCredits } from "./constants.mjs";
import {
    confirmHistoryCompression,
    consumeSettingHighlight,
    injectSettingsGroupHeaders,
    MODULE_ID,
    setting,
    SETTING,
} from "./settings.mjs";
import { scrollElementIntoView } from "./scroll.mjs";

/** rAF with a timeout fallback for non-browser contexts. */
const scheduleFrame =
    typeof requestAnimationFrame === "function" ? (fn) => requestAnimationFrame(fn) : (fn) => setTimeout(fn, 0);

/** Module id of the third-party Marks Mod. */
export const MARKS_MODULE_ID = "marks-mods";

/**
 * Whether Marks Mod is active and its own stash-selling setting is on.
 * The setting key is discovered from the registered settings so it keeps
 * working if the module renames it.
 * @returns {boolean}
 */
export function marksSellFromStashEnabled() {
    const module = game.modules?.get?.(MARKS_MODULE_ID);
    if (!module?.active) return false;
    try {
        const settings = game.settings?.settings;
        if (!(settings instanceof Map)) return false;
        const candidates = [];
        for (const [fullKey, config] of settings) {
            if (!fullKey.startsWith(`${MARKS_MODULE_ID}.`)) continue;
            const key = fullKey.slice(MARKS_MODULE_ID.length + 1);
            const name = typeof config?.name === "string" ? game.i18n.localize(config.name) : "";
            const haystack = `${key} ${name}`.toLowerCase();
            if (haystack.includes("sell") && haystack.includes("stash")) candidates.push(key);
        }
        return candidates.some((key) => game.settings.get(MARKS_MODULE_ID, key) === true);
    } catch (error) {
        console.warn("Wealther | Could not read Marks Mod's stash-selling setting", error);
        return false;
    }
}

/**
 * Whether Wealther's own stash selling should run.
 * @returns {boolean}
 */
export function stashSellingEnabled() {
    return setting(SETTING.sellFromPartyStash) === true && !marksSellFromStashEnabled();
}

/**
 * Effective sale percentage for an item.
 * @param {ItemPF2e} item
 * @returns {number} 0-100
 */
export function salePercentFor(item) {
    if (item?.isOfType?.("treasure")) return 100;
    const configured = Number(setting(SETTING.sellValuePercent));
    return Math.min(100, Math.max(0, Number.isFinite(configured) ? configured : 50));
}

/**
 * Split a copper amount into gp/sp/cp (never platinum), or whole credits in
 * Starfinder 2e.
 * @param {number} copper
 * @returns {{ gp: number, sp: number, cp: number }|{ credits: number }}
 */
export function copperToCoins(copper) {
    const total = Math.max(0, Math.round(copper) || 0);
    if (usesCredits()) return { credits: Math.floor(total / 10) };
    return {
        gp: Math.floor(total / 100),
        sp: Math.floor((total % 100) / 10),
        cp: total % 10,
    };
}

/**
 * Sell one or all pieces of a stash item.
 * @param {ActorPF2e} actor The party actor owning the item
 * @param {string} itemId
 * @param {boolean} [sellAll] Sell the whole stack
 * @returns {Promise<{ count: number, copper: number }|null>}
 */
export async function sellStashItem(actor, itemId, sellAll = false) {
    const item = actor.items.get(itemId);
    if (!item || !item.isOfType?.("physical")) return null;
    // Players must not infer the value of items they cannot identify.
    if (!game.user?.isGM && !item.isIdentified) return null;

    const quantity = Math.max(1, Number(item.quantity) || 1);
    const count = sellAll ? quantity : 1;
    const stackCopper = item.assetValue?.copperValue ?? 0;
    const unitCopper = stackCopper / quantity;
    const percent = salePercentFor(item);
    const copper = Math.floor(unitCopper * count * (percent / 100));
    const coins = copperToCoins(copper);
    const hasCoins = Object.values(coins).some((value) => value > 0);

    const inventory = actor.inventory;
    // PF2e 8.x calls it addCurrency; 7.x used addCoins.
    const addCurrency = inventory.addCurrency?.bind(inventory) ?? inventory.addCoins?.bind(inventory);
    const removeCurrency = inventory.removeCurrency?.bind(inventory) ?? inventory.removeCoins?.bind(inventory);
    if (hasCoins && !addCurrency) throw new Error("This PF2e version cannot add currency.");

    const removePieces = async () => {
        if (count >= quantity) await item.delete();
        else await item.update({ "system.quantity": quantity - count });
    };
    const isCurrency = item.isOfType?.("treasure") && item.isCurrency;

    if (!isCurrency) {
        // Pay first so a failed coin update cannot lose the item; roll the
        // payment back if removing the item fails.
        if (hasCoins) await addCurrency(coins);
        try {
            await removePieces();
        } catch (error) {
            if (hasCoins && removeCurrency) {
                try {
                    await removeCurrency(coins, { byValue: true });
                } catch (rollbackError) {
                    console.error("Wealther | Could not roll back the sale payment", rollbackError);
                }
            }
            throw error;
        }
    } else {
        // Currency stacks: remove first, since paying into the same stack
        // would otherwise be undone by the deletion.
        await removePieces();
        try {
            if (hasCoins) await addCurrency(coins);
        } catch (error) {
            const current = actor.items.get(itemId);
            if (current) await current.update({ "system.quantity": (Number(current.quantity) || 0) + count });
            throw error;
        }
    }

    return { count, copper };
}

/**
 * Append the sell button to every stash item row.
 * @param {ActorSheetPF2e} app
 * @param {HTMLElement} root
 */
export function injectStashSellButtons(app, root) {
    if (!stashSellingEnabled()) {
        for (const button of root.querySelectorAll("[data-wealther-sell]")) button.remove();
        return;
    }
    const actor = app.actor ?? app.document;
    if (!actor || actor.type !== "party") return;

    const stash = root.querySelector('.tab[data-tab="inventory"]') ?? root.querySelector('[data-tab="inventory"]');
    if (!stash) return;

    for (const row of stash.querySelectorAll("li[data-item-id]")) {
        if (row.querySelector("[data-wealther-sell]")) continue;
        const controls = row.querySelector(".item-controls");
        if (!controls) continue;
        const itemId = row.dataset.itemId;
        const item = actor.items.get(itemId);
        if (!item || !item.isOfType?.("physical")) continue;
        if (!game.user?.isGM && !item.isIdentified) continue;

        const quantity = Math.max(1, Number(item.quantity) || 1);
        const unitCopper = (item.assetValue?.copperValue ?? 0) / quantity;
        const percent = salePercentFor(item);
        const unitValue = Math.floor(unitCopper * (percent / 100));
        const isTreasure = item.isOfType?.("treasure");
        const tooltip = isTreasure
            ? F("Sell.TooltipTreasure", {
                  name: item.name,
                  value: formatCopperAsGp(unitValue),
                  count: quantity,
              })
            : F("Sell.TooltipPercent", {
                  name: item.name,
                  value: formatCopperAsGp(unitValue),
                  original: formatCopperAsGp(unitCopper),
                  percent,
                  count: quantity,
              });

        const button = document.createElement("a");
        button.className = "wealther-sell-item";
        button.dataset.wealtherSell = "";
        button.dataset.itemId = itemId;
        button.dataset.tooltip = tooltip;
        button.setAttribute("aria-label", tooltip);
        button.innerHTML = `<i class="fa-solid fa-coins fa-fw"></i>`;
        // Put it first so it sits directly after the bulk column.
        controls.prepend(button);
    }
}

/** Roots that already have a mutation observer watching for stash re-renders. */
const observedRoots = new WeakSet();

/** Currently connected party-sheet roots, for live setting changes. */
const activeRoots = new Set();

/**
 * Re-evaluate the sell buttons on open party sheets (after a setting change).
 */
export function refreshStashSelling() {
    for (const root of activeRoots) {
        if (!root.isConnected) {
            activeRoots.delete(root);
            continue;
        }
        const app = root._wealtherApp;
        if (app) injectStashSellButtons(app, root);
    }
}

/**
 * Drop a party sheet's root when the sheet closes, so detached DOM is not
 * retained by the active-roots set.
 * @param {ActorSheetPF2e} app
 */
export function onClosePartyStash(app) {
    for (const root of activeRoots) {
        if (root._wealtherApp === app) activeRoots.delete(root);
    }
}

/**
 * Keep the stash buttons alive when PF2e re-renders only parts of the party
 * sheet (which does not fire the renderActorSheet hook again).
 * @param {ActorSheetPF2e} app
 * @param {HTMLElement} root
 */
function observeStashRerenders(app, root) {
    if (observedRoots.has(root)) return;
    const target = root.querySelector('.tab[data-tab="inventory"]');
    if (!target) return;
    observedRoots.add(root);
    let scheduled = false;
    const observer = new MutationObserver((records) => {
        // Ignore unrelated mutations (including our own button insertions).
        const hasNewItemRow = records.some((record) =>
            [...record.addedNodes].some(
                (node) =>
                    node instanceof HTMLElement &&
                    (node.matches?.("li[data-item-id]") || node.querySelector?.("li[data-item-id]")),
            ),
        );
        if (!hasNewItemRow || scheduled) return;
        scheduled = true;
        scheduleFrame(() => {
            scheduled = false;
            if (!root.isConnected) {
                observer.disconnect();
                return;
            }
            injectStashSellButtons(app, root);
        });
    });
    observer.observe(target, { childList: true, subtree: true });
}

/**
 * `renderActorSheet` hook handler for the stash buttons.
 * @param {ActorSheetPF2e} app
 * @param {HTMLElement|{ 0: HTMLElement }} html
 */
export function onRenderPartyStash(app, html) {
    if (!isSupportedSystem()) return;
    const actor = app.actor ?? app.document;
    if (!actor || actor.type !== "party") return;
    const root = html instanceof HTMLElement ? html : html?.[0];
    if (!(root instanceof HTMLElement)) return;

    for (const existing of activeRoots) {
        if (!existing.isConnected) activeRoots.delete(existing);
    }
    activeRoots.add(root);
    root._wealtherApp = app;
    injectStashSellButtons(app, root);
    observeStashRerenders(app, root);

    if (root.dataset.wealtherSellBound) return;
    root.dataset.wealtherSellBound = "true";
    root.addEventListener(
        "click",
        async (event) => {
            const button = event.target instanceof Element ? event.target.closest("[data-wealther-sell]") : null;
            if (!button || !root.contains(button)) return;
            event.preventDefault();
            event.stopPropagation();
            if (!stashSellingEnabled()) {
                button.remove();
                return;
            }
            if (button.classList.contains("is-busy")) return;
            button.classList.add("is-busy");
            try {
                await sellStashItem(actor, button.dataset.itemId, event.altKey);
            } catch (error) {
                console.error("Wealther | Failed to sell a stash item", error);
                ui.notifications?.error(L("Sell.Error"));
            } finally {
                button.classList.remove("is-busy");
            }
        },
        true,
    );
}

/**
 * `renderSettingsConfig` hook handler: disable the stash-selling setting while
 * Marks Mod handles it, with a hint explaining why.
 * @param {object} _app
 * @param {HTMLElement|{ 0: HTMLElement }} html
 */
export function onRenderSettingsConfig(_app, html) {
    const root = html instanceof HTMLElement ? html : html?.[0];
    if (!(root instanceof HTMLElement)) return;

    const highlight = consumeSettingHighlight();
    const tabButton = root.querySelector(
        `button[data-action="tab"][data-tab="${MODULE_ID}"]`,
    );
    const findSettingInput = (key) =>
        root.querySelector(`[name="${MODULE_ID}.${key}"]`) ??
        [...root.querySelectorAll("input, select, textarea")].find((element) =>
            element.name?.endsWith(key),
        );

    // Ask before enabling history compression from the settings page.
    const applyCompressionConfirmation = () => {
        const input = findSettingInput("historyCompress");
        if (!input || input.dataset.wealtherConfirmBound) return;
        input.dataset.wealtherConfirmBound = "true";
        input.addEventListener("change", async () => {
            if (!input.checked) return;
            if (!(await confirmHistoryCompression())) input.checked = false;
        });
    };

    // The settings window is a category browser: the Wealther controls only
    // exist after its category tab is selected.
    const applyHeadersAndHighlight = (attempt = 0) => {
        injectSettingsGroupHeaders(root);
        applyCompressionConfirmation();
        if (highlight) {
            const input = findSettingInput(highlight);
            const group = input?.closest(".form-group, .setting, [data-setting-id]");
            if (group) {
                scrollElementIntoView(group);
                group.classList.add("wealther-setting-highlight");
                setTimeout(() => group.classList.remove("wealther-setting-highlight"), 2500);
                return;
            }
        } else if (root.querySelector("[data-wealther-group-header]")) {
            return;
        }
        if (attempt < 40) scheduleFrame(() => applyHeadersAndHighlight(attempt + 1));
    };

    if (tabButton && !tabButton.classList.contains("active")) tabButton.click();
    if (tabButton && !tabButton.dataset.wealtherBound) {
        tabButton.dataset.wealtherBound = "true";
        tabButton.addEventListener("click", () => applyHeadersAndHighlight());
    }
    scheduleFrame(() => applyHeadersAndHighlight());

    if (marksSellFromStashEnabled()) {
        const input =
            root.querySelector(`input[name="${MODULE_ID}.sellFromPartyStash"]`) ??
            root.querySelector('[data-setting-id="pf2e-wealther.sellFromPartyStash"] input') ??
            [...root.querySelectorAll("input")].find((element) =>
                element.name?.endsWith("sellFromPartyStash"),
            );
        if (input) {
            input.checked = false;
            input.disabled = true;
            const group = input.closest(".form-group, .setting, [data-setting-id]") ?? input.parentElement;
            group?.classList.add("wealther-setting-disabled");
            if (group && !group.querySelector(".wealther-marks-hint")) {
                const hint = document.createElement("p");
                hint.className = "notes wealther-marks-hint";
                hint.textContent = game.i18n.localize(
                    "WEALther.Settings.Module.SellFromPartyStash.DisabledByMarks",
                );
                group.appendChild(hint);
            }
        }
    }

}
