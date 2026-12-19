/** Shared constants, color scales, and formatting helpers for Wealther. */

/** Game systems Wealther runs on. Starfinder 2e shares the PF2e codebase. */
export const SUPPORTED_SYSTEMS = Object.freeze(["pf2e", "sf2e"]);

/** Whether the active game system is one Wealther supports. */
export function isSupportedSystem() {
    return SUPPORTED_SYSTEMS.includes(game.system?.id);
}

/** Whether values are shown in credits (Starfinder 2e) instead of gp. One credit is worth one silver piece. */
export function usesCredits() {
    return globalThis.game?.system?.id === "sf2e";
}

/**
 * Amount of the shown currency per gp: 10 when values are shown and entered in
 * credits, else 1. Entered values are divided by this to get gp.
 * @returns {number}
 */
export function displayUnitsPerGp() {
    return usesCredits() ? 10 : 1;
}

/**
 * Full key of a Wealther string. In Starfinder 2e a `WEALther.SF2e.*` override
 * of the same key wins, for strings that name gp.
 * @param {string} key
 * @returns {string}
 */
export function langKey(key) {
    const override = `WEALther.SF2e.${key}`;
    if (usesCredits() && game.i18n.has?.(override, false)) return override;
    return `WEALther.${key}`;
}

/** Default maximum of the budget gauge, as a ratio of the guideline (250%). */
export const DEFAULT_GAUGE_MAX_RATIO = 2.5;

/** Ratio positions of the "typical Paizo adventure loot" markers on the gauge. */
export const LOOT_MARKERS = Object.freeze([1.5, 2]);

/**
 * Icons used for the PF2e party sheet tabs. Keyed by tab key (`data-tab`) or by
 * a normalized version of the tab's label, so new/renamed system tabs still get
 * a sensible symbol instead of nothing.
 */
export const PARTY_SHEET_TAB_ICONS = Object.freeze({
    main: "fa-solid fa-house",
    overview: "fa-solid fa-table-list",
    exploration: "fa-solid fa-compass",
    inventory: "fa-solid fa-box-open",
    stash: "fa-solid fa-box-open",
    orphaned: "fa-solid fa-suitcase",
    members: "fa-solid fa-users",
    party: "fa-solid fa-users",
    wealth: "fa-solid fa-coins",
    wealther: "fa-solid fa-coins",
    notes: "fa-solid fa-book",
    settings: "fa-solid fa-gear",
    default: "fa-solid fa-folder",
});

/**
 * Pick an icon for a party-sheet tab.
 * @param {string} [key] The tab key (`data-tab`)
 * @param {string} [label] The visible tab label, used as a fallback
 * @returns {string} A Font Awesome class string
 */
export function partySheetTabIcon(key = "", label = "") {
    const normalize = (value) =>
        String(value ?? "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "");
    const byKey = PARTY_SHEET_TAB_ICONS[normalize(key)];
    if (byKey) return byKey;
    const byLabel = PARTY_SHEET_TAB_ICONS[normalize(label)];
    return byLabel ?? PARTY_SHEET_TAB_ICONS.default;
}

/** Top-level wealth categories used for the pie chart and statistics. */
export const WEALTH_CATEGORIES = [
    "weapons",
    "armor",
    "shields",
    "consumables",
    "currency",
    "valuables",
    "equipment",
    "containers",
    "ammo",
    "books",
    "other",
];

/** Distinct, theme-friendly colors for each wealth category. */
export const CATEGORY_COLORS = {
    weapons: "hsl(8 62% 52%)",
    armor: "hsl(212 55% 52%)",
    shields: "hsl(187 48% 42%)",
    consumables: "hsl(130 42% 44%)",
    currency: "hsl(45 85% 50%)",
    valuables: "hsl(280 45% 58%)",
    equipment: "hsl(25 62% 50%)",
    containers: "hsl(33 40% 38%)",
    ammo: "hsl(0 0% 55%)",
    books: "hsl(320 40% 52%)",
    other: "hsl(0 0% 68%)",
};

/**
 * Color-vision-deficiency friendly palettes (11 entries each, matching the
 * wealth categories). Okabe-Ito inspired for red-green, a blue/yellow-safe set
 * for tritanopia, and a high-contrast greyscale set.
 */
const COLOR_BLIND_PALETTES = {
    redGreen: [
        "#E69F00",
        "#56B4E9",
        "#009E73",
        "#F0E442",
        "#0072B2",
        "#D55E00",
        "#CC79A7",
        "#999999",
        "#000000",
        "#8C564B",
        "#17BECF",
    ],
    blueYellow: [
        "#CC79A7",
        "#009E73",
        "#D55E00",
        "#000000",
        "#7F7F7F",
        "#8C564B",
        "#9467BD",
        "#E69F00",
        "#56B4E9",
        "#117733",
        "#882255",
    ],
    monochrome: [
        "#000000",
        "#262626",
        "#4D4D4D",
        "#737373",
        "#999999",
        "#BFBFBF",
        "#E0E0E0",
        "#1A1A1A",
        "#3D3D3D",
        "#666666",
        "#8C8C8C",
    ],
};

/** Diverging stops: below, neutral, above (RGB triples). */
const DIVERGING_STOPS = {
    redGreen: { below: [213, 94, 0], mid: [190, 190, 190], above: [0, 114, 178] },
    blueYellow: { below: [204, 121, 167], mid: [190, 190, 190], above: [0, 158, 115] },
    monochrome: { below: [90, 90, 90], mid: [210, 210, 210], above: [15, 15, 15] },
};

/**
 * Active per-user color-blind mode.
 * @returns {"off"|"redGreen"|"blueYellow"|"monochrome"}
 */
export function colorBlindMode() {
    try {
        const mode = game.settings.get("pf2e-wealther", "colorBlindMode");
        return ["redGreen", "blueYellow", "monochrome"].includes(mode) ? mode : "off";
    } catch {
        return "off";
    }
}

/**
 * Stable non-negative hash for a string.
 * @param {string} key
 * @returns {number}
 */
function hashKey(key) {
    let hash = 0;
    for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    return hash;
}

/**
 * Color for a wealth category, honoring the color-blind mode.
 * @param {string} key
 * @returns {string}
 */
export function categoryColor(key) {
    const mode = colorBlindMode();
    if (mode === "off") return CATEGORY_COLORS[key] ?? CATEGORY_COLORS.other;
    const palette = COLOR_BLIND_PALETTES[mode];
    const index = WEALTH_CATEGORIES.indexOf(key);
    return palette[(index >= 0 ? index : hashKey(key)) % palette.length];
}

/**
 * Distinct color for used-up wealth, adjusted for the active color mode.
 * @returns {string}
 */
export function usedUpColor() {
    const mode = colorBlindMode();
    return mode === "off"
        ? "hsl(8 62% 52%)"
        : mode === "redGreen"
          ? "#CC79A7"
          : mode === "blueYellow"
            ? "#D55E00"
            : "#4D4D4D";
}

/**
 * Assign a stable, distinguishable color to an arbitrary sub-key (e.g. a
 * consumable category such as "scroll" or "elixir") using the golden-angle
 * hue distribution.
 * @param {string} key
 * @returns {string}
 */
const SUBCATEGORY_COLORS = new Map();

export function subcategoryColor(key) {
    const mode = colorBlindMode();
    const cacheKey = `${mode}:${key}`;
    const cached = SUBCATEGORY_COLORS.get(cacheKey);
    if (cached) return cached;
    const hash = hashKey(key);
    const color =
        mode === "off"
            ? `hsl(${((hash * 137.508) % 360).toFixed(1)} 55% 48%)`
            : COLOR_BLIND_PALETTES[mode][hash % COLOR_BLIND_PALETTES[mode].length];
    SUBCATEGORY_COLORS.set(cacheKey, color);
    return color;
}

/**
 * Interpolate two RGB triples.
 * @param {number[]} a
 * @param {number[]} b
 * @param {number} t
 * @returns {number[]}
 */
function mixRgb(a, b, t) {
    return a.map((value, index) => Math.round(value + (b[index] - value) * t));
}

/**
 * Diverging color scale used all over the module:
 * t = -1 → far below, t = 0 → on target, t = +1 → far above.
 * The default palette is red-green-blue; the color-blind modes use
 * orange-grey-blue, magenta-grey-green or dark-grey-light-grey.
 * Values outside [-1, 1] are clamped.
 * @param {number} t
 * @param {{ saturation?: number, lightness?: number, alpha?: number }} [options]
 * @returns {string} CSS color
 */
export function divergingColor(t, { saturation = 62, lightness = 46, alpha = 1 } = {}) {
    const clamped = Math.min(1, Math.max(-1, Number.isFinite(t) ? t : 0));
    const mode = colorBlindMode();
    if (mode !== "off") {
        const stops = DIVERGING_STOPS[mode];
        let rgb =
            clamped <= 0
                ? mixRgb(stops.mid, stops.below, -clamped)
                : mixRgb(stops.mid, stops.above, clamped);
        // Callers use a lower lightness for solid chips; darken accordingly.
        const factor = Math.max(0.4, Math.min(1.3, lightness / 46));
        if (factor !== 1) rgb = rgb.map((value) => Math.min(255, Math.max(0, Math.round(value * factor))));
        const [r, g, b] = rgb;
        return alpha >= 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha})`;
    }
    const hue = 120 + clamped * 120;
    return alpha >= 1
        ? `hsl(${hue.toFixed(1)} ${saturation}% ${lightness}%)`
        : `hsl(${hue.toFixed(1)} ${saturation}% ${lightness}% / ${alpha})`;
}

/**
 * Map a "how far from target" ratio (actual / target) onto the diverging scale.
 * A ratio of 1 lands on green; 0.4 or 1.6 land on the extremes.
 * @param {number} ratio
 * @returns {number} t in [-1, 1]
 */
export function ratioToT(ratio) {
    if (!Number.isFinite(ratio)) return 0;
    return Math.min(1, Math.max(-1, (ratio - 1) / 0.6));
}

/**
 * Describe the party's standing relative to the guideline.
 * @param {number} ratio actual / expected
 * @returns {{ key: string, label: string }}
 */
export function budgetStatus(ratio) {
    const status = (key) => ({ key, label: game.i18n.localize(`WEALther.Overview.Status.${key}`) });
    if (!Number.isFinite(ratio)) return status("OnTrack");
    if (ratio < 0.5) return status("SeverelyUnder");
    if (ratio < 0.75) return status("Under");
    if (ratio < 0.9) return status("SlightlyUnder");
    if (ratio <= 1.25) return status("OnTrack");
    if (ratio <= 1.5) return status("SlightlyOver");
    if (ratio <= 1.8) return status("Over");
    return status("FarAbove");
}

/** @param {number} value @param {number} min @param {number} max */
export function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

/**
 * Format a copper total as a compact gp figure with thousands separators,
 * e.g. 123456 → "1,234.56 gp".
 * @param {number} copper
 * @returns {string}
 */
const NUMBER_FORMAT = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

/**
 * Localized currency abbreviation with an English fallback.
 * @param {"PP"|"GP"|"SP"|"CP"|"Credits"} key
 * @param {string} fallback
 * @returns {string}
 */
function currencyUnit(key, fallback) {
    try {
        return game.i18n.localize(`WEALther.Currency.${key}`) || fallback;
    } catch {
        return fallback;
    }
}

export function formatCopperAsGp(copper) {
    if (usesCredits()) return formatCredits(copper);
    const gp = (copper || 0) / 100;
    const rounded = Math.round(gp * 100) / 100;
    return `${NUMBER_FORMAT.format(rounded)} ${currencyUnit("GP", "gp")}`;
}

/**
 * Format a gold-piece value with thousands separators, e.g. 1181 → "1,181 gp".
 * @param {number} gp
 * @returns {string}
 */
export function formatGp(gp) {
    if (usesCredits()) return formatCredits((Number(gp) || 0) * 100);
    const value = Math.round((Number(gp) || 0) * 100) / 100;
    return `${NUMBER_FORMAT.format(value)} ${currencyUnit("GP", "gp")}`;
}

/**
 * Format a copper total as credits, e.g. 123456 → "12,345.6 credits".
 * @param {number} copper
 * @returns {string}
 */
export function formatCredits(copper) {
    const credits = Math.round(copper || 0) / 10;
    return `${NUMBER_FORMAT.format(credits)} ${currencyUnit("Credits", "credits")}`;
}

/**
 * Format a copper total as a full denomination breakdown, omitting zero
 * denominations (always showing at least "0 gp").
 * @param {number} copper
 * @returns {string}
 */
export function formatCopper(copper) {
    if (usesCredits()) return formatCredits(copper);
    const total = Math.max(0, Math.round(copper || 0));
    const pp = Math.floor(total / 1000);
    const gp = Math.floor((total % 1000) / 100);
    const sp = Math.floor((total % 100) / 10);
    const cp = total % 10;
    const parts = [];
    if (pp) parts.push(`${pp.toLocaleString()} ${currencyUnit("PP", "pp")}`);
    if (gp || parts.length === 0) parts.push(`${gp.toLocaleString()} ${currencyUnit("GP", "gp")}`);
    if (sp) parts.push(`${sp} ${currencyUnit("SP", "sp")}`);
    if (cp) parts.push(`${cp} ${currencyUnit("CP", "cp")}`);
    return parts.join(", ");
}

/**
 * Convert a copper total into its denomination components.
 * @param {number} copper
 * @returns {{ pp: number, gp: number, sp: number, cp: number }}
 */
export function copperToDenominations(copper) {
    const total = Math.max(0, Math.round(copper || 0));
    return {
        pp: Math.floor(total / 1000),
        gp: Math.floor((total % 1000) / 100),
        sp: Math.floor((total % 100) / 10),
        cp: total % 10,
    };
}

/**
 * Escape a string for safe inclusion in HTML.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

/** Localize a Wealther string. @param {string} key @returns {string} */
export function L(key) {
    return game.i18n.localize(langKey(key));
}

/** Format a Wealther string. @param {string} key @param {object} data @returns {string} */
export function F(key, data) {
    return game.i18n.format(langKey(key), data);
}

/**
 * Human label for a wealth category key.
 * @param {string} category
 * @returns {string}
 */
export function categoryLabel(category) {
    return L(`Categories.${category}`);
}

/**
 * Human label for a PF2e item type key.
 * @param {string} type
 * @returns {string}
 */
export function itemTypeLabel(type) {
    const label = game.i18n.localize(`WEALther.ItemTypes.${type}`);
    return label.startsWith("WEALther.") ? type : label;
}

/**
 * Human label for a consumable subcategory key (scroll, elixir, …).
 * @param {string} subcategory
 * @returns {string}
 */
export function consumableTypeLabel(subcategory) {
    const label = game.i18n.localize(`WEALther.ConsumableTypes.${subcategory}`);
    if (!label.startsWith("WEALther.")) return label;
    return subcategory.charAt(0).toUpperCase() + subcategory.slice(1).replaceAll("-", " ");
}
