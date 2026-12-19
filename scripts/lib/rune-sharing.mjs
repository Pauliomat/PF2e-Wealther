/**
 * Helpers for rune-sharing items (Doubling Rings, bandoliers, …):
 *
 * - a GM note injected into the item sheet with ready-to-paste
 *   `ItemAlteration` rule-element examples,
 * - an optional `WealtherRuneCopy` rule element that copies the runes of one
 *   owned item onto another at runtime.
 */

import { escapeHtml, isSupportedSystem, L } from "./constants.mjs";
import { setting, SETTING } from "./settings.mjs";

/** Known rune-sharing items, by slug. */
const RUNE_SHARING_SLUGS = new Set([
    "doubling-rings",
    "doubling-rings-greater",
    "throwers-bandolier",
    "shootist-bandolier",
    "gunners-bandolier",
    "lucky-draw-bandolier",
    "lucky-draw-bandolier-greater",
    "repeater-bandolier",
]);

/** Description heuristic for other items that replicate runes. */
const RUNE_SHARING_PATTERN = /(?:replicat\w*[^.]{0,140}rune|rune[^.]{0,140}replicat)/i;

/**
 * Simple slug fallback for items whose system slug is empty.
 * @param {string} value
 * @returns {string}
 */
function slugify(value) {
    return String(value ?? "")
        .toLowerCase()
        .replace(/['’]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
}

/**
 * Whether an item shares/replicates runes onto other items.
 * @param {ItemPF2e} item
 * @returns {boolean}
 */
export function isRuneSharingItem(item) {
    if (!item) return false;
    const slug = item.slug ?? item.system?.slug ?? slugify(item.name);
    if (RUNE_SHARING_SLUGS.has(slug)) return true;
    const description = item.system?.description?.value ?? item.description ?? "";
    return RUNE_SHARING_PATTERN.test(description);
}

/**
 * Coerce a render hook's `html` argument into an element.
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
 * `renderItemSheet` hook handler: append a GM-only rune-sharing note to the
 * item's description tab.
 * @param {ItemSheetPF2e} app
 * @param {HTMLElement|{ 0: HTMLElement }} html
 */
export function onRenderItemSheet(app, html) {
    try {
        if (!isSupportedSystem()) return;
        if (!game.user?.isGM) return;
        if (!setting(SETTING.runeSharingNotes)) return;
        const item = app.item ?? app.document;
        if (!item || !isRuneSharingItem(item)) return;

        const root = toElement(html);
        if (!root || root.querySelector("[data-wealther-rune-note]")) return;
        const tab =
            root.querySelector('.tab.description[data-tab="description"]') ??
            root.querySelector('.tab[data-tab="description"]');
        if (!tab) return;

        // PF2e 8+ renamed the ItemAlteration rune properties to runes-*.
        const systemMajor = Number(String(game.system?.version ?? "8").split(".")[0]) || 8;
        const runePrefix = systemMajor >= 8 ? "runes-" : "";
        const note = document.createElement("section");
        note.className = "wealther-rune-note";
        note.dataset.wealtherRuneNote = "";
        note.innerHTML = `
            <h3><i class="fa-solid fa-coins"></i> ${escapeHtml(L("RuneNote.Title"))}</h3>
            <p>${L("RuneNote.Intro")}</p>
            <pre><code>{"key":"ItemAlteration","itemId":"TARGET_ITEM_ID","mode":"upgrade","property":"${runePrefix}potency","value":1}
{"key":"ItemAlteration","itemId":"TARGET_ITEM_ID","mode":"upgrade","property":"${runePrefix}striking","value":1}
{"key":"WealtherRuneCopy","sourceItemId":"SOURCE_ITEM_ID","targetItemId":"TARGET_ITEM_ID"}</code></pre>
            <p class="wealther-muted">${L("RuneNote.Hint")}</p>`;

        const anchor = tab.querySelector(".gm-notes") ?? tab.querySelector(".main") ?? tab.lastElementChild;
        if (anchor) anchor.insertAdjacentElement("afterend", note);
        else tab.appendChild(note);
    } catch (error) {
        console.warn("Wealther | Failed to add the rune-sharing note", error);
    }
}

let registered = false;

/**
 * Register the `WealtherRuneCopy` rule element with the PF2e system.
 * Safe to call multiple times; it is a no-op until `game.pf2e` is ready.
 */
export function registerRuneCopyRuleElement() {
    if (registered) return;
    if (!setting(SETTING.runeCopyRuleElement)) return;
    const pf2e = game.pf2e;
    const BaseRuleElement = pf2e?.RuleElement;
    const RuleElements = pf2e?.RuleElements;
    if (!BaseRuleElement || !RuleElements?.custom || !RuleElements?.builtin) return;

    const fields = foundry.data.fields;

    /**
     * Copies the fundamental runes of `sourceItemId` onto `targetItemId`.
     * Both ids may use injected properties such as `{item|id}`.
     */
    class WealtherRuneCopyRuleElement extends BaseRuleElement {
        static defineSchema() {
            return {
                ...super.defineSchema(),
                sourceItemId: new fields.StringField({ required: true, nullable: false, blank: false }),
                targetItemId: new fields.StringField({ required: true, nullable: false, blank: false }),
                properties: new fields.ArrayField(
                    new fields.StringField({ required: true, nullable: false, blank: false }),
                ),
            };
        }

        /** @override */
        onApplyActiveEffects() {
            try {
                if (this.ignored || !this.test()) return;
                const actor = this.actor;
                const sourceId = String(this.resolveInjectedProperties(this.sourceItemId) ?? "");
                const targetId = String(this.resolveInjectedProperties(this.targetItemId) ?? "");
                if (!sourceId || !targetId) return;

                const findItem = (id) =>
                    actor.items.get(id) ??
                    [...(actor.inventory ?? [])]
                        .flatMap((entry) => entry.subitems?.contents ?? [])
                        .find((entry) => entry.id === id);
                const source = findItem(sourceId);
                const target = findItem(targetId);
                if (!source || !target) return;

                const AlterationRuleElement = RuleElements.builtin.ItemAlteration;
                if (!AlterationRuleElement) return;

                const requested =
                    Array.isArray(this.properties) && this.properties.length > 0
                        ? this.properties
                        : ["potency", "striking", "resilient"];
                const applicable =
                    target.type === "weapon"
                        ? new Set(["potency", "striking"])
                        : target.type === "armor"
                          ? new Set(["potency", "resilient"])
                          : new Set();
                // PF2e 8+ uses runes-*; 7.x used the bare property names.
                const propertyNames = {
                    potency: ["runes-potency", "potency"],
                    striking: ["runes-striking", "striking"],
                    resilient: ["runes-resilient", "resilient"],
                };
                const sourceRunes = source.system?.runes ?? {};

                for (const property of requested) {
                    if (!applicable.has(property)) continue;
                    const value = Number(sourceRunes[property] ?? 0);
                    if (!value) continue;

                    let alteration = null;
                    for (const propertyName of propertyNames[property] ?? []) {
                        try {
                            alteration = new AlterationRuleElement(
                                {
                                    key: "ItemAlteration",
                                    itemId: targetId,
                                    mode: "upgrade",
                                    property: propertyName,
                                    value,
                                },
                                {
                                    parent: this.item,
                                    sourceIndex: this.sourceIndex ?? 0,
                                    suppressWarnings: true,
                                },
                            );
                            break;
                        } catch {
                            // Property not supported by this PF2e version; try the next name.
                        }
                    }
                    alteration?.onApplyActiveEffects();
                }
            } catch (error) {
                console.warn("Wealther | WealtherRuneCopy failed", error);
            }
        }
    }

    RuleElements.custom.WealtherRuneCopy = WealtherRuneCopyRuleElement;
    registered = true;
}
