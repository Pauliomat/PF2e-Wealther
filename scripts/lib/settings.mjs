/**
 * Module settings registered in Foundry's "Game Settings → Configure Settings"
 * under the Wealther module, plus a safe accessor used throughout the code.
 *
 * Every optional feature of the module is gated by one of these settings so
 * groups can tailor Wealther to their table without touching the code.
 */

import { escapeHtml, usesCredits } from "./constants.mjs";
import { createGuidelineComparison } from "./guideline-help.mjs";

/** The module id, as declared in module.json. */
export const MODULE_ID = "pf2e-wealther";

/** History x-axis modes, with the session-aware view as the default. */
export const DEFAULT_HISTORY_XAXIS_MODE = "session";
export const HISTORY_XAXIS_MODES = Object.freeze(["session", "date", "xp"]);

/** Setting keys (kept in one place so typos surface immediately). */
export const SETTING = Object.freeze({
    autoExcludeCompanions: "autoExcludeCompanions",
    attributeCompanionWealth: "attributeCompanionWealth",
    attributeUsedUpToMembers: "attributeUsedUpToMembers",
    countTemporaryItems: "countTemporaryItems",
    perItemExclusion: "perItemExclusion",
    hideGuidelineFromPlayers: "hideGuidelineFromPlayers",
    guidelineMode: "guidelineMode",
    guidelineBoost: "guidelineBoost",
    guidelineFormula: "guidelineFormula",
    guidelineTable: "guidelineTable",
    treasureLevel: "treasureLevel",
    targetWealthOverride: "targetWealthOverride",
    gaugeMaxPercent: "gaugeMaxPercent",
    gaugeLootMarkers: "gaugeLootMarkers",
    scrollIndicators: "scrollIndicators",
    sortableItemHeaders: "sortableItemHeaders",
    hideRarityColumn: "hideRarityColumn",
    colorBlindMode: "colorBlindMode",
    colorBlindUserColors: "colorBlindUserColors",

    historyXAxisMode: "historyXAxisMode",
    historyKeepBaseline: "historyKeepBaseline",
    historyCompress: "historyCompress",

    currencyInGp: "currencyInGp",
    usedUpWealth: "usedUpWealth",
    usedUpCountsTowardGuideline: "usedUpCountsTowardGuideline",
    trackConsumableUse: "trackConsumableUse",
    notifyConsumableUse: "notifyConsumableUse",
    consumedLogMaxEntries: "consumedLogMaxEntries",
    historyMaxEntries: "historyMaxEntries",
    historyAutoSnapshot: "historyAutoSnapshot",
    historyAutoInterval: "historyAutoInterval",
    runeSharingNotes: "runeSharingNotes",
    runeCopyRuleElement: "runeCopyRuleElement",
    sellFromPartyStash: "sellFromPartyStash",
    sellValuePercent: "sellValuePercent",
    partySheetTabIcons: "partySheetTabIcons",
    pieChartHover: "pieChartHover",
    includeStashByDefault: "includeStashByDefault",
    colorBasisDefault: "colorBasisDefault",
    maxRankedItems: "maxRankedItems",
});

/** Defaults, also used as a fallback before settings are registered. */
export const SETTING_DEFAULTS = Object.freeze({
    autoExcludeCompanions: true,
    attributeCompanionWealth: true,
    attributeUsedUpToMembers: true,
    countTemporaryItems: false,
    perItemExclusion: true,
    hideGuidelineFromPlayers: false,
    guidelineMode: "paizo",
    guidelineBoost: "1",
    guidelineFormula: "",
    guidelineTable: "",
    treasureLevel: 0, // 0 = use the party's level
    targetWealthOverride: 0, // 0 = derive from the treasure table
    gaugeMaxPercent: 250,
    gaugeLootMarkers: true,
    scrollIndicators: true,
    sortableItemHeaders: true,
    hideRarityColumn: true,
    colorBlindMode: "off",
    colorBlindUserColors: false,

    historyXAxisMode: DEFAULT_HISTORY_XAXIS_MODE,
    historyKeepBaseline: true,
    historyCompress: false,

    currencyInGp: true,
    usedUpWealth: 0, // gp already consumed/sold by the party
    usedUpCountsTowardGuideline: true,
    trackConsumableUse: true,
    notifyConsumableUse: true,
    consumedLogMaxEntries: 50,
    historyMaxEntries: 200,
    historyAutoSnapshot: true,
    historyAutoInterval: "1",
    runeSharingNotes: false,
    runeCopyRuleElement: false,
    sellFromPartyStash: true,
    sellValuePercent: 50,
    partySheetTabIcons: false,
    pieChartHover: true,
    includeStashByDefault: true,
    colorBasisDefault: "mean",
    maxRankedItems: 30,
});

/** Cached setting values; cleared whenever Foundry reports a change. */
const settingCache = new Map();

/** Setting to scroll to and flash the next time the settings app renders. */
let pendingHighlight = null;

/**
 * Request that a setting be highlighted in Foundry's settings page.
 * @param {string} key
 */
export function requestSettingHighlight(key) {
    pendingHighlight = key;
}

/**
 * Take (and clear) the pending highlight request.
 * @returns {string|null}
 */
export function consumeSettingHighlight() {
    const key = pendingHighlight;
    pendingHighlight = null;
    return key;
}

/** Clear the setting cache (call after any setting change). */
export function invalidateSettingCache() {
    settingCache.clear();
}

/**
 * Read a module setting, falling back to its default when settings are not
 * available (for example during early module load or in a non-Foundry test).
 * @param {string} key
 * @returns {any}
 */
export function setting(key) {
    if (settingCache.has(key)) return settingCache.get(key);
    let value;
    try {
        value = game.settings.get(MODULE_ID, key);
    } catch {
        value = undefined;
    }
    if (value === undefined) value = SETTING_DEFAULTS[key];
    settingCache.set(key, value);
    return value;
}

/**
 * Normalize a history x-axis mode, falling back to session-aware.
 * @param {unknown} value
 * @returns {"session"|"date"|"xp"}
 */
export function normalizeHistoryXAxisMode(value) {
    return HISTORY_XAXIS_MODES.includes(value) ? value : DEFAULT_HISTORY_XAXIS_MODE;
}

/**
 * Effective History tab x-axis mode for this user.
 * @returns {"session"|"date"|"xp"}
 */
export function historyXAxisMode() {
    return normalizeHistoryXAxisMode(setting(SETTING.historyXAxisMode));
}

/**
 * Settings that change party-wide data or wealth calculations and are
 * therefore restricted to the GM (`world` scope). Every other setting is a
 * per-user preference (`client` scope) that players can change themselves.
 */
const GM_ONLY_SETTINGS = new Set([
    SETTING.autoExcludeCompanions,
    SETTING.attributeCompanionWealth,
    SETTING.attributeUsedUpToMembers,
    SETTING.countTemporaryItems,
    SETTING.perItemExclusion,
    SETTING.hideGuidelineFromPlayers,
    SETTING.guidelineMode,
    SETTING.guidelineBoost,
    SETTING.guidelineFormula,
    SETTING.guidelineTable,
    SETTING.treasureLevel,
    SETTING.targetWealthOverride,
    SETTING.usedUpWealth,
    SETTING.usedUpCountsTowardGuideline,
    SETTING.trackConsumableUse,
    SETTING.notifyConsumableUse,
    SETTING.consumedLogMaxEntries,
    SETTING.historyMaxEntries,
    SETTING.historyAutoSnapshot,
    SETTING.historyAutoInterval,
    SETTING.historyKeepBaseline,
    SETTING.historyCompress,
    SETTING.runeCopyRuleElement,
    SETTING.includeStashByDefault,
    SETTING.sellFromPartyStash,
    SETTING.sellValuePercent,
]);

/** Settings whose name or hint names gp, with `WEALther.SF2e.*` versions in credits. */
const CREDIT_LABEL_SETTINGS = new Set([
    SETTING.guidelineTable,
    SETTING.targetWealthOverride,
    SETTING.usedUpWealth,
]);

/**
 * Whether a setting is restricted to the GM.
 * @param {string} key
 * @returns {boolean}
 */
export function isGMOnlySetting(key) {
    return GM_ONLY_SETTINGS.has(key);
}

/**
 * Insert visible group headings into Foundry's rendered settings page.
 * Foundry lists settings flat, so this turns the registration order into
 * actual sections.
 * @param {HTMLElement} root
 */
export function injectSettingsGroupHeaders(root) {
    if (!(root instanceof HTMLElement)) return;

    if (!root.querySelector("[data-wealther-group-header]")) {
        for (const group of SETTING_GROUP_ORDER) {
            let anchor = null;
            for (const key of SETTING_GROUPS[group]) {
                const input = root.querySelector(`[name="${MODULE_ID}.${key}"]`);
                anchor =
                    input?.closest(".form-group, .setting, [data-setting-id]") ??
                    [...root.querySelectorAll("[data-setting-id]")].find((element) =>
                        element.dataset.settingId?.endsWith(key),
                    ) ??
                    null;
                if (anchor) break;
            }
            if (!anchor) continue;

            const heading = document.createElement("h3");
            heading.className = "wealther-settings-group-header";
            heading.dataset.wealtherGroupHeader = group;
            heading.textContent = game.i18n.localize(`WEALther.Settings.Groups.${group}`);
            anchor.before(heading);
        }
    }

    // Submenu buttons are rendered after the settings list; move the guideline
    // comparison button into the guideline group.
    const helpLabel = game.i18n.localize("WEALther.Settings.GuidelineHelp.Label");
    const helpButton = [...root.querySelectorAll("button")].find((button) =>
        button.textContent.trim().includes(helpLabel),
    );
    const helpRow = helpButton?.closest(".form-group, .setting, [data-setting-id], li") ?? helpButton;
    const guidelineHeader = root.querySelector('[data-wealther-group-header="guideline"]');
    const nextHeader = root.querySelector('[data-wealther-group-header="usedUp"]');
    if (helpRow && guidelineHeader) {
        if (nextHeader) nextHeader.before(helpRow);
        else guidelineHeader.after(helpRow);
    }

    sortGroupContents(root);
    injectGuidelineComparison(root);

    // Object keys that look like integers ("1", "2") are ordered first by
    // JavaScript, so sort the rendered boost dropdown numerically.
    const boostSelect = root.querySelector(`select[name="${MODULE_ID}.guidelineBoost"]`);
    if (boostSelect) {
        const options = [...boostSelect.options];
        const sorted = [...options].sort((a, b) => Number(a.value) - Number(b.value));
        if (sorted.some((option, index) => option !== options[index])) {
            // Re-appending options can reset the select to its last option, so
            // keep the current value across the reorder.
            const selected = boostSelect.value;
            boostSelect.replaceChildren(...sorted);
            boostSelect.value = selected;
        }
    }
}

/**
 * Place the inline guideline comparison directly under the guideline setting.
 * @param {HTMLElement} root
 */
function injectGuidelineComparison(root) {
    const anchor = root
        .querySelector(`[name="${MODULE_ID}.guidelineMode"]`)
        ?.closest(".form-group, .setting, [data-setting-id]");
    if (!anchor) return;

    let block = root.querySelector("[data-wealther-guideline-comparison]");
    if (!block) {
        block = createGuidelineComparison();
        block.classList.add("wealther-guideline-comparison");
        block.dataset.wealtherGuidelineComparison = "";
    }
    if (anchor.nextElementSibling !== block) anchor.after(block);
}

/**
 * Ask before enabling history compression, explaining what it changes.
 * @returns {Promise<boolean>}
 */
export async function confirmHistoryCompression() {
    const DialogV2 = foundry.applications?.api?.DialogV2;
    if (!DialogV2?.confirm) return true;
    return DialogV2.confirm({
        window: { title: game.i18n.localize("WEALther.Settings.Module.HistoryCompress.ConfirmTitle") },
        content: `<p>${game.i18n.localize("WEALther.Settings.Module.HistoryCompress.ConfirmBody")}</p>`,
    });
}

/**
 * Sort each group's rows alphabetically by their visible text.
 * @param {HTMLElement} root
 */
function sortGroupContents(root) {
    for (const header of root.querySelectorAll("[data-wealther-group-header]")) {
        const elements = [];
        let node = header.nextElementSibling;
        while (node && !node.hasAttribute("data-wealther-group-header")) {
            elements.push(node);
            node = node.nextElementSibling;
        }
        if (elements.length < 2) continue;

        const label = (element) =>
            (element.querySelector("label")?.textContent ?? element.textContent ?? "").trim();
        const sorted = [...elements].sort((a, b) =>
            label(a).localeCompare(label(b), undefined, { sensitivity: "base" }),
        );
        if (sorted.every((element, index) => element === elements[index])) continue;

        let anchor = header;
        for (const element of sorted) {
            anchor.after(element);
            anchor = element;
        }
    }
}

/** Small settings menu with a single "reset to defaults" button. */
class ResetSettingsApp extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = {
        id: "wealther-reset-settings",
        classes: ["wealther", "settings-menu"],
        window: {
            title: "WEALther.Settings.ResetMenu.Title",
            icon: "fa-solid fa-rotate-left",
        },
        position: { width: 460, height: "auto" },
    };

    /** @override */
    async _renderHTML() {
        const container = document.createElement("div");
        container.className = "wealther-reset-settings";
        container.innerHTML = `
            <p>${game.i18n.localize("WEALther.Settings.ResetMenu.Body")}</p>
            <button type="button" class="wealther-button" data-reset-all>
                <i class="fa-solid fa-rotate-left"></i> ${game.i18n.localize("WEALther.Settings.ResetMenu.Button")}
            </button>
            <p class="wealther-muted">${game.i18n.localize("WEALther.Settings.ResetMenu.Hint")}</p>
            <div class="wealther-reset-result" data-reset-result></div>`;

        const labelFor = (key) => {
            const config = game.settings?.settings?.get?.(`${MODULE_ID}.${key}`);
            return config?.name ? game.i18n.localize(config.name) : key;
        };
        const formatValue = (value) => {
            if (typeof value === "boolean") {
                return game.i18n.localize(value ? "WEALther.Common.On" : "WEALther.Common.Off");
            }
            if (value === null || value === undefined || value === "") return "–";
            const text = String(value);
            return text.length > 48 ? `${text.slice(0, 48)}…` : text;
        };
        const renderResult = (changed, skipped) => {
            const target = container.querySelector("[data-reset-result]");
            if (!target) return;
            const sections = [
                `<p class="wealther-reset-count">${escapeHtml(
                    game.i18n.format("WEALther.Settings.ResetMenu.ChangedCount", {
                        count: changed.length,
                    }),
                )}</p>`,
            ];
            if (changed.length > 0) {
                sections.push(`<ul class="wealther-reset-list">${changed
                    .map(
                        (entry) =>
                            `<li><strong>${escapeHtml(labelFor(entry.key))}</strong>: ${escapeHtml(
                                formatValue(entry.from),
                            )} → ${escapeHtml(formatValue(entry.to))}</li>`,
                    )
                    .join("")}</ul>`);
            }
            if (skipped.length > 0) {
                sections.push(
                    `<p class="wealther-muted">${escapeHtml(
                        game.i18n.format("WEALther.Settings.ResetMenu.SkippedCount", {
                            count: skipped.length,
                        }),
                    )}</p>`,
                    `<ul class="wealther-reset-list is-skipped">${skipped
                        .map((entry) => `<li>${escapeHtml(labelFor(entry.key))}</li>`)
                        .join("")}</ul>`,
                );
            }
            if (changed.length === 0 && skipped.length === 0) {
                sections.push(
                    `<p class="wealther-muted">${escapeHtml(
                        game.i18n.localize("WEALther.Settings.ResetMenu.NothingChanged"),
                    )}</p>`,
                );
            }
            target.innerHTML = sections.join("");
        };

        container.querySelector("[data-reset-all]")?.addEventListener("click", async () => {
            const changed = [];
            const skipped = [];
            const button = container.querySelector("[data-reset-all]");
            if (button) button.disabled = true;
            try {
                for (const key of Object.values(SETTING)) {
                    const from = game.settings.get(MODULE_ID, key);
                    const to = SETTING_DEFAULTS[key];
                    if (Object.is(from, to)) continue;
                    try {
                        await game.settings.set(MODULE_ID, key, to);
                        changed.push({ key, from, to });
                    } catch {
                        skipped.push({ key, from, to }); // world setting the user may not change
                    }
                }
            } finally {
                // Clear the cache even if a hook is delayed or missing, so open
                // views immediately pick up the reset defaults.
                invalidateSettingCache();
                if (button) button.disabled = false;
            }
            renderResult(changed, skipped);
            ui.notifications?.info(
                game.i18n.format("WEALther.Settings.ResetMenu.Done", {
                    reset: changed.length,
                    skipped: skipped.length,
                }),
            );
            // Close the reset menu and the settings window behind it so the
            // old values are not left on screen.
            this.close?.();
            try {
                game.settings?.sheet?.close?.();
            } catch (error) {
                console.warn("Wealther | Could not close the settings window", error);
            }
        });
        return container;
    }

    /** @override */
    _replaceHTML(result, content) {
        content.replaceChildren(result);
    }
}

/**
 * Logical groups for Foundry's native settings page, in display order.
 * Settings inside a group are sorted alphabetically by key.
 */
const SETTING_GROUPS_BASE = {
    wealth: [
        "attributeCompanionWealth",
        "attributeUsedUpToMembers",
        "autoExcludeCompanions",
        "colorBasisDefault",
        "includeStashByDefault",
    ],
    guideline: [
        "guidelineBoost",
        "guidelineFormula",
        "guidelineMode",
        "guidelineTable",
        "hideGuidelineFromPlayers",
        "targetWealthOverride",
        "treasureLevel",
    ],
    usedUp: [
        "consumedLogMaxEntries",
        "notifyConsumableUse",
        "trackConsumableUse",
        "usedUpCountsTowardGuideline",
        "usedUpWealth",
    ],
    history: [
        "historyAutoInterval",
        "historyAutoSnapshot",
        "historyCompress",
        "historyKeepBaseline",
        "historyMaxEntries",
        "historyXAxisMode",
    ],
    items: ["countTemporaryItems", "perItemExclusion", "sellFromPartyStash", "sellValuePercent"],
    display: [
        "colorBlindMode",
        "colorBlindUserColors",
        "currencyInGp",
        "gaugeLootMarkers",
        "gaugeMaxPercent",
        "hideRarityColumn",
        "maxRankedItems",
        "partySheetTabIcons",
        "pieChartHover",
        "scrollIndicators",
        "sortableItemHeaders",
    ],
    runes: ["runeCopyRuleElement", "runeSharingNotes"],
};
// Anything not assigned above lands in the final Misc group.
const GROUPED_SETTING_KEYS = new Set(Object.values(SETTING_GROUPS_BASE).flat());
const SETTING_GROUPS = Object.freeze({
    ...SETTING_GROUPS_BASE,
    misc: Object.values(SETTING).filter((key) => !GROUPED_SETTING_KEYS.has(key)),
});
/** Guideline boost choices from ×1 to ×2 in 0.1 steps, sorted, plus ×2.5. */
const GUIDELINE_BOOST_CHOICES = (() => {
    const choices = {};
    for (let step = 10; step <= 20; step++) {
        const value = step / 10;
        choices[String(value)] = `×${value}`;
    }
    choices["2.5"] = "×2.5";
    return choices;
})();

const SETTING_GROUP_ORDER = Object.keys(SETTING_GROUPS);
const SETTING_GROUP_INDEX = new Map();
SETTING_GROUP_ORDER.forEach((group, index) => {
    for (const key of SETTING_GROUPS[group]) SETTING_GROUP_INDEX.set(key, index);
});

/** Register every module setting. Must be called during Foundry's init hook. */
export function registerSettings() {
    const pending = [];
    const register = (key, data) => {
        pending.push({
            key,
            data,
            group:
                SETTING_GROUP_INDEX.get(key) ??
                SETTING_GROUP_INDEX.get("misc") ??
                SETTING_GROUP_ORDER.length,
        });
    };

    register(SETTING.autoExcludeCompanions, {
        name: "WEALther.Settings.Module.AutoExcludeCompanions.Name",
        hint: "WEALther.Settings.Module.AutoExcludeCompanions.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.autoExcludeCompanions,
    });

    register(SETTING.attributeCompanionWealth, {
        name: "WEALther.Settings.Module.AttributeCompanionWealth.Name",
        hint: "WEALther.Settings.Module.AttributeCompanionWealth.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.attributeCompanionWealth,
    });

    register(SETTING.attributeUsedUpToMembers, {
        name: "WEALther.Settings.Module.AttributeUsedUpToMembers.Name",
        hint: "WEALther.Settings.Module.AttributeUsedUpToMembers.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.attributeUsedUpToMembers,
    });

    register(SETTING.countTemporaryItems, {
        name: "WEALther.Settings.Module.CountTemporaryItems.Name",
        hint: "WEALther.Settings.Module.CountTemporaryItems.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.countTemporaryItems,
    });

    register(SETTING.perItemExclusion, {
        name: "WEALther.Settings.Module.PerItemExclusion.Name",
        hint: "WEALther.Settings.Module.PerItemExclusion.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.perItemExclusion,
    });

    register(SETTING.hideGuidelineFromPlayers, {
        name: "WEALther.Settings.Module.HideGuidelineFromPlayers.Name",
        hint: "WEALther.Settings.Module.HideGuidelineFromPlayers.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.hideGuidelineFromPlayers,
    });

    register(SETTING.guidelineMode, {
        name: "WEALther.Settings.Module.GuidelineMode.Name",
        hint: "WEALther.Settings.Module.GuidelineMode.Hint",
        type: String,
        default: SETTING_DEFAULTS.guidelineMode,
        choices: {
            paizo: "WEALther.Settings.Module.GuidelineMode.Paizo",
            scaled: "WEALther.Settings.Module.GuidelineMode.Scaled",
            formula: "WEALther.Settings.Module.GuidelineMode.Formula",
            table: "WEALther.Settings.Module.GuidelineMode.Table",
        },
    });

    register(SETTING.guidelineBoost, {
        name: "WEALther.Settings.Module.GuidelineBoost.Name",
        hint: "WEALther.Settings.Module.GuidelineBoost.Hint",
        type: String,
        default: SETTING_DEFAULTS.guidelineBoost,
        choices: GUIDELINE_BOOST_CHOICES,
    });

    register(SETTING.guidelineFormula, {
        name: "WEALther.Settings.Module.GuidelineFormula.Name",
        hint: "WEALther.Settings.Module.GuidelineFormula.Hint",
        type: String,
        default: SETTING_DEFAULTS.guidelineFormula,
    });

    register(SETTING.guidelineTable, {
        name: "WEALther.Settings.Module.GuidelineTable.Name",
        hint: "WEALther.Settings.Module.GuidelineTable.Hint",
        type: String,
        default: SETTING_DEFAULTS.guidelineTable,
    });

    register(SETTING.treasureLevel, {
        name: "WEALther.Settings.Module.TreasureLevel.Name",
        hint: "WEALther.Settings.Module.TreasureLevel.Hint",
        type: Number,
        default: SETTING_DEFAULTS.treasureLevel,
        range: { min: 0, max: 20, step: 1 },
    });

    register(SETTING.targetWealthOverride, {
        name: "WEALther.Settings.Module.TargetWealthOverride.Name",
        hint: "WEALther.Settings.Module.TargetWealthOverride.Hint",
        type: Number,
        default: SETTING_DEFAULTS.targetWealthOverride,
    });

    register(SETTING.gaugeMaxPercent, {
        name: "WEALther.Settings.Module.GaugeMaxPercent.Name",
        hint: "WEALther.Settings.Module.GaugeMaxPercent.Hint",
        type: Number,
        default: SETTING_DEFAULTS.gaugeMaxPercent,
        range: { min: 100, max: 500, step: 10 },
    });

    register(SETTING.gaugeLootMarkers, {
        name: "WEALther.Settings.Module.GaugeLootMarkers.Name",
        hint: "WEALther.Settings.Module.GaugeLootMarkers.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.gaugeLootMarkers,
    });

    register(SETTING.scrollIndicators, {
        name: "WEALther.Settings.Module.ScrollIndicators.Name",
        hint: "WEALther.Settings.Module.ScrollIndicators.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.scrollIndicators,
    });

    register(SETTING.sortableItemHeaders, {
        name: "WEALther.Settings.Module.SortableItemHeaders.Name",
        hint: "WEALther.Settings.Module.SortableItemHeaders.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.sortableItemHeaders,
    });

    register(SETTING.colorBlindMode, {
        name: "WEALther.Settings.Module.ColorBlindMode.Name",
        hint: "WEALther.Settings.Module.ColorBlindMode.Hint",
        type: String,
        default: SETTING_DEFAULTS.colorBlindMode,
        choices: {
            off: "WEALther.Settings.Module.ColorBlindMode.Off",
            redGreen: "WEALther.Settings.Module.ColorBlindMode.RedGreen",
            blueYellow: "WEALther.Settings.Module.ColorBlindMode.BlueYellow",
            monochrome: "WEALther.Settings.Module.ColorBlindMode.Monochrome",
        },
    });

    register(SETTING.colorBlindUserColors, {
        name: "WEALther.Settings.Module.ColorBlindUserColors.Name",
        hint: "WEALther.Settings.Module.ColorBlindUserColors.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.colorBlindUserColors,
    });

    register(SETTING.historyKeepBaseline, {
        name: "WEALther.Settings.Module.HistoryKeepBaseline.Name",
        hint: "WEALther.Settings.Module.HistoryKeepBaseline.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.historyKeepBaseline,
    });

    register(SETTING.historyCompress, {
        name: "WEALther.Settings.Module.HistoryCompress.Name",
        hint: "WEALther.Settings.Module.HistoryCompress.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.historyCompress,
    });

    register(SETTING.historyXAxisMode, {
        name: "WEALther.Settings.Module.HistoryXAxisMode.Name",
        hint: "WEALther.Settings.Module.HistoryXAxisMode.Hint",
        type: String,
        default: SETTING_DEFAULTS.historyXAxisMode,
        choices: {
            session: "WEALther.Settings.Module.HistoryXAxisMode.Session",
            date: "WEALther.Settings.Module.HistoryXAxisMode.Date",
            xp: "WEALther.Settings.Module.HistoryXAxisMode.Xp",
        },
    });

    register(SETTING.hideRarityColumn, {
        name: "WEALther.Settings.Module.HideRarityColumn.Name",
        hint: "WEALther.Settings.Module.HideRarityColumn.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.hideRarityColumn,
    });

    register(SETTING.currencyInGp, {
        name: "WEALther.Settings.Module.CurrencyInGp.Name",
        hint: "WEALther.Settings.Module.CurrencyInGp.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.currencyInGp,
    });

    register(SETTING.usedUpWealth, {
        name: "WEALther.Settings.Module.UsedUpWealth.Name",
        hint: "WEALther.Settings.Module.UsedUpWealth.Hint",
        type: Number,
        default: SETTING_DEFAULTS.usedUpWealth,
    });

    register(SETTING.usedUpCountsTowardGuideline, {
        name: "WEALther.Settings.Module.UsedUpCountsTowardGuideline.Name",
        hint: "WEALther.Settings.Module.UsedUpCountsTowardGuideline.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.usedUpCountsTowardGuideline,
    });

    register(SETTING.trackConsumableUse, {
        name: "WEALther.Settings.Module.TrackConsumableUse.Name",
        hint: "WEALther.Settings.Module.TrackConsumableUse.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.trackConsumableUse,
    });

    register(SETTING.notifyConsumableUse, {
        name: "WEALther.Settings.Module.NotifyConsumableUse.Name",
        hint: "WEALther.Settings.Module.NotifyConsumableUse.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.notifyConsumableUse,
    });

    register(SETTING.consumedLogMaxEntries, {
        name: "WEALther.Settings.Module.ConsumedLogMaxEntries.Name",
        hint: "WEALther.Settings.Module.ConsumedLogMaxEntries.Hint",
        type: Number,
        default: SETTING_DEFAULTS.consumedLogMaxEntries,
        range: { min: 10, max: 500, step: 10 },
    });

    register(SETTING.historyMaxEntries, {
        name: "WEALther.Settings.Module.HistoryMaxEntries.Name",
        hint: "WEALther.Settings.Module.HistoryMaxEntries.Hint",
        type: Number,
        default: SETTING_DEFAULTS.historyMaxEntries,
        range: { min: 20, max: 1000, step: 20 },
    });

    register(SETTING.historyAutoSnapshot, {
        name: "WEALther.Settings.Module.HistoryAutoSnapshot.Name",
        hint: "WEALther.Settings.Module.HistoryAutoSnapshot.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.historyAutoSnapshot,
    });

    register(SETTING.historyAutoInterval, {
        name: "WEALther.Settings.Module.HistoryAutoInterval.Name",
        hint: "WEALther.Settings.Module.HistoryAutoInterval.Hint",
        type: String,
        default: SETTING_DEFAULTS.historyAutoInterval,
        choices: {
            "0.25": "WEALther.Settings.Module.HistoryAutoInterval.Choices.15m",
            "0.5": "WEALther.Settings.Module.HistoryAutoInterval.Choices.30m",
            "1": "WEALther.Settings.Module.HistoryAutoInterval.Choices.1h",
            "2": "WEALther.Settings.Module.HistoryAutoInterval.Choices.2h",
            "4": "WEALther.Settings.Module.HistoryAutoInterval.Choices.4h",
            "8": "WEALther.Settings.Module.HistoryAutoInterval.Choices.8h",
            "12": "WEALther.Settings.Module.HistoryAutoInterval.Choices.12h",
            "24": "WEALther.Settings.Module.HistoryAutoInterval.Choices.24h",
        },
    });

    register(SETTING.runeSharingNotes, {
        name: "WEALther.Settings.Module.RuneSharingNotes.Name",
        hint: "WEALther.Settings.Module.RuneSharingNotes.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.runeSharingNotes,
    });

    register(SETTING.runeCopyRuleElement, {
        name: "WEALther.Settings.Module.RuneCopyRuleElement.Name",
        hint: "WEALther.Settings.Module.RuneCopyRuleElement.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.runeCopyRuleElement,
        requiresReload: true,
    });

    register(SETTING.partySheetTabIcons, {
        name: "WEALther.Settings.Module.PartySheetTabIcons.Name",
        hint: "WEALther.Settings.Module.PartySheetTabIcons.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.partySheetTabIcons,
    });

    register(SETTING.pieChartHover, {
        name: "WEALther.Settings.Module.PieChartHover.Name",
        hint: "WEALther.Settings.Module.PieChartHover.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.pieChartHover,
    });

    register(SETTING.includeStashByDefault, {
        name: "WEALther.Settings.Module.IncludeStashByDefault.Name",
        hint: "WEALther.Settings.Module.IncludeStashByDefault.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.includeStashByDefault,
    });

    register(SETTING.colorBasisDefault, {
        name: "WEALther.Settings.Module.ColorBasisDefault.Name",
        hint: "WEALther.Settings.Module.ColorBasisDefault.Hint",
        type: String,
        default: SETTING_DEFAULTS.colorBasisDefault,
        choices: {
            mean: "WEALther.Settings.ColorBasis.Mean",
            expected: "WEALther.Settings.ColorBasis.Expected",
        },
    });

    register(SETTING.maxRankedItems, {
        name: "WEALther.Settings.Module.MaxRankedItems.Name",
        hint: "WEALther.Settings.Module.MaxRankedItems.Hint",
        type: Number,
        default: SETTING_DEFAULTS.maxRankedItems,
        range: { min: 5, max: 200, step: 5 },
    });

    register(SETTING.sellFromPartyStash, {
        name: "WEALther.Settings.Module.SellFromPartyStash.Name",
        hint: "WEALther.Settings.Module.SellFromPartyStash.Hint",
        type: Boolean,
        default: SETTING_DEFAULTS.sellFromPartyStash,
    });

    register(SETTING.sellValuePercent, {
        name: "WEALther.Settings.Module.SellValuePercent.Name",
        hint: "WEALther.Settings.Module.SellValuePercent.Hint",
        type: Number,
        default: SETTING_DEFAULTS.sellValuePercent,
        range: { min: 0, max: 100, step: 5 },
    });

    // Register in logical group order, alphabetically inside each group.
    pending.sort((a, b) => a.group - b.group || a.key.localeCompare(b.key));
    for (const { key, data } of pending) {
        const userOnChange = data.onChange;
        // These labels name gp; Starfinder 2e uses its credits versions.
        const labels =
            usesCredits() && CREDIT_LABEL_SETTINGS.has(key)
                ? {
                      name: data.name.replace("WEALther.", "WEALther.SF2e."),
                      hint: data.hint.replace("WEALther.", "WEALther.SF2e."),
                  }
                : {};
        game.settings.register(MODULE_ID, key, {
            scope: GM_ONLY_SETTINGS.has(key) ? "world" : "client",
            config: true,
            ...data,
            ...labels,
            // Currency is always credits in Starfinder 2e, so the gp toggle has nothing to do.
            ...(usesCredits() && key === SETTING.currencyInGp ? { config: false } : {}),
            onChange: (value) => {
                invalidateSettingCache();
                Hooks.callAll("wealtherSettingChanged", key, value);
                userOnChange?.(value);
            },
        });
    }

    game.settings.registerMenu(MODULE_ID, "resetSettings", {
        name: "WEALther.Settings.ResetMenu.Name",
        label: "WEALther.Settings.ResetMenu.Label",
        hint: "WEALther.Settings.ResetMenu.MenuHint",
        icon: "fa-solid fa-rotate-left",
        type: ResetSettingsApp,
        restricted: false,
    });
}
