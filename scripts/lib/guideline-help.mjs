/**
 * Inline Paizo-vs-homebrew guideline comparison for Foundry's settings page:
 * a 4-PC and 6-PC chart with a level-range zoom, legend toggles and support
 * for the user's custom formula/table.
 */

import { lineChart } from "./charts.mjs";
import { escapeHtml, F, formatGp, L } from "./constants.mjs";
import { expectedPartyWealth } from "./treasure-table.mjs";

/**
 * Read one of our settings without importing settings.mjs (avoids a cycle).
 * @param {string} key
 * @returns {unknown}
 */
function readSetting(key) {
    try {
        return game.settings.get("pf2e-wealther", key);
    } catch {
        return undefined;
    }
}

/**
 * Build the inline comparison chart and legend.
 * @returns {HTMLElement}
 */
export function createGuidelineComparison() {
    const container = document.createElement("div");
    container.className = "wealther-guideline-help";
    container.innerHTML = `
        <p>${L("Settings.GuidelineHelp.Intro")}</p>
        <div class="wealther-guideline-help-controls">
            <label class="wealther-guideline-help-zoom">
                ${L("Settings.GuidelineHelp.LevelRange")}
                <select data-level-range>
                    <option value="1-10" selected>L1–10</option>
                    <option value="1-20">L1–20</option>
                    <option value="1-5">L1–5</option>
                    <option value="6-10">L6–10</option>
                    <option value="11-15">L11–15</option>
                    <option value="16-20">L16–20</option>
                </select>
            </label>
            <label class="wealther-guideline-help-zoom">
                ${L("Settings.GuidelineHelp.CompareSize")}
                <select data-compare-size>
                    ${[3, 4, 5, 6, 7, 8, 9, 10]
                        .map((size) => `<option value="${size}"${size === 6 ? " selected" : ""}>${size}</option>`)
                        .join("")}
                </select>
            </label>
        </div>
        <div class="wealther-guideline-help-legend" data-legend></div>
        <div data-chart></div>
        <p class="wealther-note wealther-muted" data-note></p>`;

    const customTable = String(readSetting("guidelineTable") ?? "").trim();
    const customFormula = String(readSetting("guidelineFormula") ?? "").trim();
    const boost = Math.min(10, Math.max(0, Number(readSetting("guidelineBoost")) || 1));
    const customMode = customTable
        ? { mode: "table", table: customTable }
        : customFormula
          ? { mode: "formula", formula: customFormula }
          : null;
    const colors = ["#0072B2", "#D55E00", "#56B4E9", "#E69F00", "#CC79A7", "#7F7F7F"];
    // Unset keys default to visible, so a newly selected comparison size shows
    // its lines immediately.
    const visibility = new Map();
    const isEnabled = (key) => visibility.get(key) ?? true;
    let compareSize = 6;

    const draw = (rangeValue) => {
        const [min, max] = String(rangeValue).split("-").map(Number);
        const levels = Array.from({ length: Math.max(0, max - min + 1) }, (_, index) => min + index);
        const series = [];
        let colorIndex = 0;
        for (const size of [4, compareSize]) {
            series.push({
                key: `paizo-${size}`,
                label: F("Settings.GuidelineHelp.PaizoSize", { size }),
                color: colors[colorIndex++],
                points: levels.map((level) => ({
                    x: level,
                    y: expectedPartyWealth(level, size, { mode: "paizo" }).expected,
                })),
            });
            series.push({
                key: `homebrew-${size}`,
                label: F("Settings.GuidelineHelp.HomebrewSize", { size }),
                color: colors[colorIndex++],
                points: levels.map((level) => ({
                    x: level,
                    y: expectedPartyWealth(level, size, { mode: "scaled", boost }).expected,
                })),
            });
            if (customMode) {
                series.push({
                    key: `custom-${size}`,
                    label: F("Settings.GuidelineHelp.CustomSize", { size }),
                    color: colors[colorIndex++],
                    points: levels.map((level) => ({
                        x: level,
                        y: expectedPartyWealth(level, size, customMode).expected,
                    })),
                });
            }
        }

        container.querySelector("[data-legend]").innerHTML = series
            .map(
                (entry) => `<button type="button" data-series-key="${entry.key}" class="${
                    isEnabled(entry.key) ? "is-active" : ""
                }"><span class="wealther-legend-dot" style="background: ${
                    entry.color
                }"></span>${escapeHtml(entry.label)}</button>`,
            )
            .join("");

        container.querySelector("[data-chart]").replaceChildren(
            lineChart(
                series.filter((entry) => isEnabled(entry.key)),
                {
                    formatX: (value) => `L${Math.round(value)}`,
                    // Helper-line labels snap to 100 gp steps.
                    formatY: (value) => formatGp(Math.round(value / 100) * 100),
                },
            ),
        );

        const byKey = new Map(series.map((entry) => [entry.key, entry]));
        const difference =
            byKey.get(`homebrew-${compareSize}`).points.at(-1).y -
            byKey.get(`paizo-${compareSize}`).points.at(-1).y;
        const notes = [L("Settings.GuidelineHelp.NoteEqual")];
        if (max > 4) {
            notes.push(
                F("Settings.GuidelineHelp.NoteDifference", {
                    size: compareSize,
                    value: formatGp(Math.abs(difference)),
                    direction:
                        difference >= 0
                            ? L("Settings.GuidelineHelp.More")
                            : L("Settings.GuidelineHelp.Less"),
                    level: max,
                }),
            );
        }
        if (customMode) notes.push(L("Settings.GuidelineHelp.CustomNote"));
        container.querySelector("[data-note]").textContent = notes.join(" ");
    };

    container
        .querySelector("[data-level-range]")
        .addEventListener("change", (event) => draw(event.target.value));
    container.querySelector("[data-compare-size]").addEventListener("change", (event) => {
        compareSize = Number(event.target.value) || 6;
        draw(container.querySelector("[data-level-range]").value);
    });
    container.addEventListener("click", (event) => {
        const button = event.target.closest("[data-series-key]");
        if (!button) return;
        const key = button.dataset.seriesKey;
        visibility.set(key, !isEnabled(key));
        draw(container.querySelector("[data-level-range]").value);
    });
    draw("1-10");
    return container;
}
