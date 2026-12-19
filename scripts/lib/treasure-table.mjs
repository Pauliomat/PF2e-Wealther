/**
 * Table 10-9: Party Treasure by Level (GM Core p. 59)
 *
 * All monetary values are in gp and describe the treasure a party of four PCs
 * should receive over the course of one level. `permanents` and `consumables`
 * map item level -> number of items of that level.
 *
 * Sources:
 * - GM Core p. 59, "Treasure by Level" / Table 10-9
 * - "Different Party Sizes" (GM Core p. 61): each PC beyond four receives one
 *   permanent item of the party's level (or 1 level higher), two consumables
 *   (usually one of the party's level and one of 1 level higher), and the
 *   currency listed in the "Currency per Additional PC" column.
 */

import { displayUnitsPerGp } from "./constants.mjs";
import { evaluateFormula } from "./formula.mjs";

/** @typedef {{ level: number, total: number, currency: number, perAdditionalPc: number, permanents: Record<number, number>, consumables: Record<number, number> }} TreasureRow */

/** @type {TreasureRow[]} */
export const TREASURE_BY_LEVEL = [
    { level: 1, total: 175, currency: 40, perAdditionalPc: 10, permanents: { 1: 2, 2: 2 }, consumables: { 1: 3, 2: 2 } },
    { level: 2, total: 300, currency: 70, perAdditionalPc: 18, permanents: { 2: 2, 3: 2 }, consumables: { 1: 2, 2: 2, 3: 2 } },
    { level: 3, total: 500, currency: 120, perAdditionalPc: 30, permanents: { 3: 2, 4: 2 }, consumables: { 2: 2, 3: 2, 4: 2 } },
    { level: 4, total: 850, currency: 200, perAdditionalPc: 50, permanents: { 4: 2, 5: 2 }, consumables: { 3: 2, 4: 2, 5: 2 } },
    { level: 5, total: 1350, currency: 320, perAdditionalPc: 80, permanents: { 5: 2, 6: 2 }, consumables: { 4: 2, 5: 2, 6: 2 } },
    { level: 6, total: 2000, currency: 500, perAdditionalPc: 125, permanents: { 6: 2, 7: 2 }, consumables: { 5: 2, 6: 2, 7: 2 } },
    { level: 7, total: 2900, currency: 720, perAdditionalPc: 180, permanents: { 7: 2, 8: 2 }, consumables: { 6: 2, 7: 2, 8: 2 } },
    { level: 8, total: 4000, currency: 1000, perAdditionalPc: 250, permanents: { 8: 2, 9: 2 }, consumables: { 7: 2, 8: 2, 9: 2 } },
    { level: 9, total: 5700, currency: 1400, perAdditionalPc: 350, permanents: { 9: 2, 10: 2 }, consumables: { 8: 2, 9: 2, 10: 2 } },
    { level: 10, total: 8000, currency: 2000, perAdditionalPc: 500, permanents: { 10: 2, 11: 2 }, consumables: { 9: 2, 10: 2, 11: 2 } },
    { level: 11, total: 11500, currency: 2800, perAdditionalPc: 700, permanents: { 11: 2, 12: 2 }, consumables: { 10: 2, 11: 2, 12: 2 } },
    { level: 12, total: 16500, currency: 4000, perAdditionalPc: 1000, permanents: { 12: 2, 13: 2 }, consumables: { 11: 2, 12: 2, 13: 2 } },
    { level: 13, total: 25000, currency: 6000, perAdditionalPc: 1500, permanents: { 13: 2, 14: 2 }, consumables: { 12: 2, 13: 2, 14: 2 } },
    { level: 14, total: 36500, currency: 9000, perAdditionalPc: 2250, permanents: { 14: 2, 15: 2 }, consumables: { 13: 2, 14: 2, 15: 2 } },
    { level: 15, total: 54500, currency: 13000, perAdditionalPc: 3250, permanents: { 15: 2, 16: 2 }, consumables: { 14: 2, 15: 2, 16: 2 } },
    { level: 16, total: 82500, currency: 20000, perAdditionalPc: 5000, permanents: { 16: 2, 17: 2 }, consumables: { 15: 2, 16: 2, 17: 2 } },
    { level: 17, total: 128000, currency: 30000, perAdditionalPc: 7500, permanents: { 17: 2, 18: 2 }, consumables: { 16: 2, 17: 2, 18: 2 } },
    { level: 18, total: 208000, currency: 48000, perAdditionalPc: 12000, permanents: { 18: 2, 19: 2 }, consumables: { 17: 2, 18: 2, 19: 2 } },
    { level: 19, total: 355000, currency: 80000, perAdditionalPc: 20000, permanents: { 19: 2, 20: 2 }, consumables: { 18: 2, 19: 2, 20: 2 } },
    { level: 20, total: 490000, currency: 140000, perAdditionalPc: 35000, permanents: { 20: 4 }, consumables: { 19: 2, 20: 4 } },
];

/** Number of PCs the base table is written for. */
export const BASE_PARTY_SIZE = 4;

/**
 * Fetch the treasure table row for a level, clamped to the 1-20 range.
 * @param {number} level
 * @returns {TreasureRow}
 */
export function treasureRow(level) {
    const clamped = Math.min(20, Math.max(1, Math.round(level) || 1));
    return TREASURE_BY_LEVEL[clamped - 1];
}

/**
 * Guideline calculation modes:
 * - `paizo`: base table plus the "Different Party Sizes" adjustment.
 * - `scaled`: scales the 4-PC Total Value to the party size.
 * - `formula`: custom arithmetic formula (see formula.mjs).
 * - `table`: custom per-level gp values.
 */
export const GUIDELINE_MODES = Object.freeze(["paizo", "scaled", "formula", "table"]);

/** Starting wealth per PC at level 0, used as the base of the cumulative guideline. */
export const STARTING_WEALTH_PER_PC = 15;

/**
 * Parse a custom per-level table. Accepts an array or a string separated by
 * commas, semicolons or whitespace.
 * @param {string|number[]|null|undefined} value
 * @returns {number[]|null}
 */
export function parseGuidelineTable(value) {
    if (Array.isArray(value)) {
        const numbers = value.map(Number);
        return numbers.every((number) => Number.isFinite(number) && number >= 0) ? numbers : null;
    }
    const parts = String(value ?? "")
        .split(/[\s,;]+/)
        .filter(Boolean);
    if (parts.length === 0) return null;
    const numbers = parts.map(Number);
    return numbers.every((number) => Number.isFinite(number) && number >= 0) ? numbers : null;
}

/**
 * Compute the guideline ("expected") party wealth in gp for a given level and
 * party size.
 *
 * The guideline is cumulative: it starts with 15 gp per PC at level 0 and adds
 * the treasure of every level up to the current one.
 *
 * Per level, in the default `paizo` mode:
 *
 * - Base: the table's Total Value for a party of four (this already includes
 *   the permanent items, consumables and currency for those four PCs).
 * - Each PC beyond four adds only the table's Currency per Additional PC.
 *
 * `scaled` instead uses `total / 4 * partySize`. `boost` multiplies the Paizo
 * and scaled values. `formula` evaluates a custom expression and `table`
 * supplies custom per-level gp values (summed cumulatively like the others).
 *
 * @param {number} level Party level (1-20)
 * @param {number} partySize Number of PCs counted toward the guideline
 * @param {{
 *  mode?: "paizo"|"scaled"|"formula"|"table",
 *  boost?: number,
 *  formula?: string,
 *  table?: string|number[]|null,
 * }} [options]
 * @returns {{
 *  row: TreasureRow, level: number, partySize: number,
 *  mode: "paizo"|"scaled"|"formula"|"table", multiplier: number,
 *  startValue: number, base: number, itemCount: number, itemValue: number,
 *  avgItemValue: number, additionalPcs: number, perAdditionalPc: number,
 *  additionalTotal: number, levelValue: number, levelsValue: number,
 *  breakdown: Array<object>, expected: number
 * }}
 */
export function expectedPartyWealth(
    level,
    partySize,
    { mode = "paizo", boost = 1, formula = "", table = null } = {},
) {
    const requestedLevel = Math.min(20, Math.max(0, Math.round(Number(level) || 0)));
    // Level 0 has no treasure row of its own; keep the level-1 row for the
    // base-value display but only add treasure for levels 1..requestedLevel.
    const row = treasureRow(Math.max(1, requestedLevel));
    const size = Math.max(0, Number(partySize) || 0);
    const calculationMode = GUIDELINE_MODES.includes(mode) ? mode : "paizo";
    const multiplier = Math.min(10, Math.max(0, Number(boost) || 1));
    const startValue = STARTING_WEALTH_PER_PC * size;
    const tableValues = calculationMode === "table" ? parseGuidelineTable(table) : null;
    // Custom tables and formulas use the shown currency (credits in Starfinder 2e).
    const unitsPerGp = displayUnitsPerGp();

    /**
     * Value of one level's treasure for this party size.
     * @param {TreasureRow} treasure
     * @param {number} currentLevel
     * @returns {number}
     */
    const valueForLevel = (treasure, currentLevel) => {
        if (size <= 0) return 0;
        let value;
        switch (calculationMode) {
            case "scaled":
                value = (treasure.total / BASE_PARTY_SIZE) * size;
                break;
            case "formula": {
                const evaluated = evaluateFormula(formula, {
                    total: treasure.total * unitsPerGp,
                    partySize: size,
                    level: currentLevel,
                    currency: treasure.currency * unitsPerGp,
                    perAdditionalPc: treasure.perAdditionalPc * unitsPerGp,
                    paizo:
                        (treasure.total +
                            Math.max(0, size - BASE_PARTY_SIZE) * treasure.perAdditionalPc) *
                        unitsPerGp,
                    scaled: (treasure.total / BASE_PARTY_SIZE) * size * unitsPerGp,
                    base: treasure.total * unitsPerGp,
                });
                // Invalid/empty formulas fall back to the proportional value.
                value =
                    evaluated === null ? (treasure.total / BASE_PARTY_SIZE) * size : evaluated / unitsPerGp;
                break;
            }
            case "table":
                value = (tableValues?.[currentLevel - 1] ?? 0) / unitsPerGp;
                break;
            default:
                value = treasure.total + Math.max(0, size - BASE_PARTY_SIZE) * treasure.perAdditionalPc;
        }
        if (calculationMode === "paizo" || calculationMode === "scaled") value *= multiplier;
        return Math.max(0, value);
    };

    let levelsValue = 0;
    let running = startValue;
    const breakdown = [];
    for (let current = 1; current <= requestedLevel; current++) {
        const treasure = treasureRow(current);
        const value = valueForLevel(treasure, current);
        levelsValue += value;
        running += value;
        breakdown.push({
            level: current,
            total: treasure.total,
            currency: treasure.currency,
            perAdditionalPc: treasure.perAdditionalPc,
            value,
            cumulative: running,
        });
    }

    const sum = (record) => Object.values(record).reduce((total, count) => total + count, 0);
    const itemCount = sum(row.permanents) + sum(row.consumables);
    const itemValue = row.total - row.currency;
    const avgItemValue = itemCount > 0 ? itemValue / itemCount : 0;
    const additionalPcs = Math.max(0, size - BASE_PARTY_SIZE);

    return {
        row,
        level: requestedLevel,
        partySize: size,
        mode: calculationMode,
        multiplier: calculationMode === "paizo" || calculationMode === "scaled" ? multiplier : 1,
        startValue,
        base: requestedLevel === 0 ? 0 : row.total,
        itemCount,
        itemValue,
        avgItemValue,
        additionalPcs,
        perAdditionalPc: calculationMode === "paizo" && requestedLevel > 0 ? row.perAdditionalPc : 0,
        additionalTotal:
            calculationMode === "paizo" && requestedLevel > 0 ? additionalPcs * row.perAdditionalPc : 0,
        levelValue: requestedLevel === 0 ? 0 : valueForLevel(row, requestedLevel),
        levelsValue,
        breakdown,
        expected: startValue + levelsValue,
    };
}