/**
 * The Wealther dashboard: a tabbed UI (Overview / Members / Items)
 * embedded into the PF2e party sheet and the standalone Wealther window.
 *
 * The dashboard is a plain DOM tree using event delegation, so the host only
 * has to embed the returned element. Internal state (active tab, item filter)
 * lives in a closure and survives in-place refreshes via `element.refresh()`.
 */

import {
    categoryColor,
    LOOT_MARKERS,
    WEALTH_CATEGORIES,
    budgetStatus,
    categoryLabel,
    colorBlindMode,
    consumableTypeLabel,
    displayUnitsPerGp,
    divergingColor,
    escapeHtml,
    F,
    formatCopper,
    formatCopperAsGp,
    formatGp,
    itemTypeLabel,
    L,
    ratioToT,
    subcategoryColor,
    usedUpColor,
} from "./constants.mjs";
import { budgetGauge, donutChart, lineChart, stackedBar } from "./charts.mjs";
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
    updateBaseline,
    updateSnapshotTimestamp,
} from "./history.mjs";
import {
    deleteConsumedEntry,
    getTrackedConsumedCopper,
    resetTrackedConsumedWealth,
} from "./consumable-tracking.mjs";
import { requestItemFocus } from "./item-focus.mjs";
import { glowElement, scrollElementIntoView } from "./scroll.mjs";
import {
    companionExclusionReason,
    computeActorWealth,
    computePartyWealth,
    expectedPartyWealth,
    FLAG_SCOPE,
    getWealtherOptions,
} from "./wealth.mjs";
import {
    confirmHistoryCompression,
    MODULE_ID,
    requestSettingHighlight,
    setting,
    SETTING,
} from "./settings.mjs";

/** Fallback maximum number of rows shown in the item ranking table. */
const MAX_RANKED_ITEMS = 30;

/** Maximum number of rows listed in a pie-chart drill-down. */
const MAX_DRILLDOWN_ROWS = 9;

/** History lines shown before the user toggles anything. */
const DEFAULT_HISTORY_SERIES = Object.freeze(["total", "used"]);

/**
 * Columns are sized by CSS from their natural content width; the item name
 * column absorbs the remaining table width. Only user-resized widths are
 * stored here.
 */

/** rAF with a timeout fallback for non-browser contexts. */
const scheduleFrame =
    typeof requestAnimationFrame === "function" ? (fn) => requestAnimationFrame(fn) : (fn) => setTimeout(fn, 0);
const cancelFrame =
    typeof cancelAnimationFrame === "function" ? (id) => cancelAnimationFrame(id) : (id) => clearTimeout(id);

/** Source for the "typical Paizo adventure loot" claim in the gauge hint. */
const GAUGE_REFERENCE_URL =
    "https://www.reddit.com/r/Pathfinder2e/comments/1ahwa7p/is_it_me_or_aps_put_way_too_much_loot/kot1mmp/";

/** Valid inner tabs of the dashboard, in display order. */
const TABS = ["overview", "members", "items", "history"];

/**
 * Build the Wealther dashboard for a party.
 *
 * @param {ActorPF2e} party A PF2e party actor
 * @param {{
 *  isGM?: boolean,
 *  activeTab?: string,
 *  initialState?: { activeTab?: string, filter?: string },
 *  onTabChange?: (tab: string) => void,
 *  updateFlag?: (key: string, value: unknown) => Promise<unknown> | unknown,
 *  resetFlags?: () => Promise<unknown> | unknown,
 * }} [context]
 * @returns {HTMLElement} The dashboard element; carries `.refresh()` and
 *   `.wealtherState` for in-place updates and state handover.
 */
export function buildDashboard(party, context = {}) {
    const isGM = context.isGM ?? game.user?.isGM ?? false;
    const initial = context.initialState ?? {};
    const requested = context.activeTab ?? initial.activeTab ?? "overview";

    const state = {
        activeTab: TABS.includes(requested) ? requested : "overview",
        // "Show coins" is off by default.
        hideCoins: initial.hideCoins !== false,
        // Ignore used-up entries by default.
        showUsedUp: initial.showUsedUp === true,
        countedFilter: ["all", "counted", "uncounted"].includes(initial.countedFilter)
            ? initial.countedFilter
            : "all",
        search: typeof initial.search === "string" ? initial.search : "",
        typeFilter: Array.isArray(initial.typeFilter) ? [...initial.typeFilter] : [],
        ownerFilter: Array.isArray(initial.ownerFilter) ? [...initial.ownerFilter] : [],
        rarityFilter: Array.isArray(initial.rarityFilter) ? [...initial.rarityFilter] : [],
        filterPanelOpen: initial.filterPanelOpen === true,
        drilldown:
            initial.drilldown && typeof initial.drilldown === "object"
                ? { kind: initial.drilldown.kind, key: initial.drilldown.key }
                : null,
        drilldownOwner: typeof initial.drilldownOwner === "string" ? initial.drilldownOwner : null,
        drilldownStack: Array.isArray(initial.drilldownStack)
            ? initial.drilldownStack
                  .filter((entry) => entry && typeof entry === "object")
                  .map((entry) => ({
                      kind: entry.kind,
                      key: entry.key,
                      owner: typeof entry.owner === "string" ? entry.owner : null,
                  }))
            : [],
        enabledHistorySeries: Array.isArray(initial.enabledHistorySeries)
            ? [...initial.enabledHistorySeries]
            : null,
        sortKey: typeof initial.sortKey === "string" ? initial.sortKey : "share",
        sortDir: initial.sortDir === "asc" ? "asc" : "desc",
        page: Math.max(1, Number(initial.page) || 1),
        legendSort: ["share", "alpha", "length", "width"].includes(initial.legendSort)
            ? initial.legendSort
            : "share",
        legendSortDir:
            initial.legendSortDir === "asc" || initial.legendSortDir === "desc"
                ? initial.legendSortDir
                : initial.legendSort && initial.legendSort !== "share"
                  ? "asc"
                  : "desc",
        columnWidths: { ...(initial.columnWidths ?? {}) },
    };

    const root = document.createElement("div");
    root.className = "wealther-dashboard";

    root.addEventListener("click", onRootClick);
    root.addEventListener("change", onRootChange);
    root.addEventListener("input", onRootInput);
    root.addEventListener("toggle", onRootToggle, true);
    root.addEventListener("pointerdown", onRootPointerDown);
    root.addEventListener("dblclick", onRootDoubleClick);

    /** Last computed dataset, reused for cheap tab/sort/page switches. */
    let lastData = null;
    /** Timestamp of the last column resize, used to swallow the follow-up click. */
    let lastColumnResize = 0;

    /** Items-tab caches, invalidated automatically when the dataset changes. */
    const itemViewCaches = new WeakMap();
    function itemViewCache(data) {
        let cache = itemViewCaches.get(data);
        if (!cache) {
            cache = { filterOptions: null, sorted: new Map() };
            itemViewCaches.set(data, cache);
        }
        return cache;
    }

    /**
     * Unique type/owner/rarity options for the filter panel, computed once per
     * dataset instead of on every Items-tab render.
     * @param {object} data
     * @returns {{ types: string[], owners: Array<[string,string]>, rarities: string[] }}
     */
    function getFilterOptions(data) {
        const cache = itemViewCache(data);
        if (cache.filterOptions) return cache.filterOptions;

        const types = [...new Set(data.items.map((item) => item.type))].sort((a, b) =>
            itemTypeLabel(a).localeCompare(itemTypeLabel(b)),
        );
        // Every member (even one with no items) and the stash can be filtered.
        const owners = new Map();
        for (const member of data.members) owners.set(member.actor.uuid, member.actor.name);
        if (data.stash) owners.set(party.uuid, L("Items.Filter.Stash"));
        for (const item of data.items) {
            if (item.ownerUuid) owners.set(item.ownerUuid, item.owner ?? item.ownerUuid);
        }
        const rarities = [...new Set(data.items.map((item) => item.rarity).filter(Boolean))].sort();
        cache.filterOptions = {
            types,
            owners: [...owners].sort((a, b) => a[1].localeCompare(b[1])),
            rarities,
        };
        return cache.filterOptions;
    }

    /**
     * Filtered and sorted item rows, memoized per filter/sort combination so
     * changing only the page does not re-sort the whole table.
     * @param {object} data
     * @returns {object[]}
     */
    function getSortedItems(data) {
        const cache = itemViewCache(data);
        const key = JSON.stringify([
            state.typeFilter,
            state.ownerFilter,
            state.rarityFilter,
            state.hideCoins,
            state.showUsedUp,
            state.countedFilter,
            state.search,
            state.sortKey,
            state.sortDir,
        ]);
        if (cache.sorted.has(key)) return cache.sorted.get(key);
        const sorted = sortItems(applyItemFilters(data), data);
        cache.sorted.set(key, sorted);
        if (cache.sorted.size > 12) cache.sorted.delete(cache.sorted.keys().next().value);
        return sorted;
    }

    /**
     * Rebuild the DOM, keeping closure state.
     * @param {{ recompute?: boolean }} [options] Set `recompute: false` for
     *   interactions that only change the view (tab, sort, page, filters).
     */
    function render({ recompute = true } = {}) {
        // Keep the scroll position when a background refresh rebuilds the
        // same tab; switching tabs starts at the top again.
        const previousTab = root.dataset.activeTab;
        const previousPanels = root.querySelector(".wealther-panels");
        const previousScrollTop = previousPanels?.scrollTop ?? 0;
        const keepScroll = previousTab === state.activeTab;

        // Tear down an open formula tooltip before its anchor disappears.
        root._formulaCleanup?.();
        root._formulaCleanup = null;

        const wantsItems =
            state.activeTab === "items" || (state.activeTab === "overview" && !!state.drilldown);
        const data =
            recompute || !lastData
                ? computePartyWealth(party, { includeItems: wantsItems })
                : lastData;
        lastData = data;
        root.dataset.activeTab = state.activeTab;

        const builders = {
            overview: buildOverview,
            members: buildMembers,
            items: buildItems,
            history: buildHistory,
        };
        const panels = document.createElement("div");
        panels.className = "wealther-panels";
        for (const key of TABS) {
            const section = document.createElement("section");
            section.className = `wealther-panel${state.activeTab === key ? " active" : ""}`;
            section.dataset.wtab = key;
            section.setAttribute("role", "tabpanel");
            // Only build the visible tab; the others are built when opened.
            if (state.activeTab === key) {
                const content = builders[key](data);
                if (content) section.appendChild(content);
            }
            panels.appendChild(section);
        }

        const wrap = document.createElement("div");
        wrap.className = "wealther-panels-wrap";
        const topHint = el("div", "wealther-scroll-hint is-top");
        topHint.innerHTML = `<i class="fa-solid fa-chevron-up"></i>`;
        const bottomHint = el("div", "wealther-scroll-hint is-bottom");
        bottomHint.innerHTML = `<i class="fa-solid fa-chevron-down"></i>`;
        wrap.append(panels, topHint, bottomHint);
        root.replaceChildren(buildNav(), wrap);
        if (keepScroll && previousScrollTop > 0) {
            panels.scrollTop = Math.min(previousScrollTop, Math.max(0, panels.scrollHeight - panels.clientHeight));
        }

        if (setting(SETTING.scrollIndicators)) {
            const updateHints = () => {
                const canScroll = panels.scrollHeight > panels.clientHeight + 4;
                topHint.classList.toggle("visible", canScroll && panels.scrollTop > 4);
                bottomHint.classList.toggle(
                    "visible",
                    canScroll && panels.scrollTop + panels.clientHeight < panels.scrollHeight - 4,
                );
            };
            let hintFrame = null;
            const scheduleHints = () => {
                if (hintFrame !== null) return;
                hintFrame = scheduleFrame(() => {
                    hintFrame = null;
                    updateHints();
                });
            };
            panels.addEventListener("scroll", scheduleHints, { passive: true });
            updateHints();
            scheduleHints();
        }
    }

    /**
     * Enter a drill-down, remembering the current one for the Back button.
     * @param {{ kind: string, key: string }} next
     */
    function pushDrilldown(next) {
        if (state.drilldown) {
            state.drilldownStack.push({ ...state.drilldown, owner: state.drilldownOwner });
        }
        state.drilldown = next;
        state.drilldownOwner = null;
    }

    /** Go one drill-down level back (owner filter first, then the stack). */
    function goBackDrilldown() {
        if (state.drilldownOwner) {
            state.drilldownOwner = null;
            return;
        }
        const previous = state.drilldownStack.pop();
        if (previous) {
            state.drilldown = { kind: previous.kind, key: previous.key };
            state.drilldownOwner = previous.owner ?? null;
        } else {
            state.drilldown = null;
        }
    }

    function buildNav() {
        const nav = document.createElement("nav");
        nav.className = "wealther-nav";
        nav.setAttribute("role", "tablist");
        const tabs = [
            ["overview", L("Tabs.Overview")],
            ["members", L("Tabs.Members")],
            ["items", L("Tabs.Items")],
            ["history", L("Tabs.History")],
        ];
        for (const [key, label] of tabs) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = `wealther-nav-link${state.activeTab === key ? " active" : ""}`;
            button.dataset.wtab = key;
            button.setAttribute("role", "tab");
            button.setAttribute("aria-selected", String(state.activeTab === key));
            button.textContent = label;
            nav.appendChild(button);
        }
        return nav;
    }

    // ------------------------------------------------------------------
    // Overview
    // ------------------------------------------------------------------

    function buildOverview(data) {
        const wrapper = el("div", "wealther-overview");

        const ratio = data.ratio;
        const t = ratioToT(ratio);
        const status = budgetStatus(ratio);
        const difference = data.comparisonCopper - data.expectedCopper;
        const maxPercent = Math.max(100, Number(setting(SETTING.gaugeMaxPercent)) || 250);
        const maxRatio = maxPercent / 100;
        const showGuideline = isGM || !setting(SETTING.hideGuidelineFromPlayers);
        const showXp =
            showGuideline &&
            setting(SETTING.historyXAxisMode) === "xp" &&
            data.xp?.tracked === true &&
            Number.isFinite(data.xp.expectedCopper);

        // Gauge + status chip
        if (showGuideline) {
            const statusRow = el("div", "wealther-status-row");
            const markers = setting(SETTING.gaugeLootMarkers)
                ? LOOT_MARKERS.filter((marker) => marker <= maxRatio).map((marker) => ({
                      ratio: marker,
                      label: `${Math.round(marker * 100)}%`,
                      className: "is-loot",
                      title:
                          marker === 1.5
                              ? L("Overview.Gauge.Loot150")
                              : L("Overview.Gauge.Loot200"),
                  }))
                : [];
            if (showXp && data.expectedCopper > 0) {
                const xpRatio = data.xp.expectedCopper / data.expectedCopper;
                if (xpRatio <= maxRatio) {
                    markers.push({
                        ratio: xpRatio,
                        label: L("Overview.XpMarker"),
                        className: "is-xp",
                        title: F("Overview.XpMarkerTitle", {
                            level: data.xp.fractionalLevel.toFixed(1),
                            value: formatCopperAsGp(data.xp.expectedCopper),
                        }),
                    });
                }
            }
            const gauge = budgetGauge({
                ratio,
                color: divergingColor(t),
                maxRatio,
                markers,
            });
            gauge.appendChild(buildGaugeHint());
            statusRow.appendChild(gauge);
            wrapper.appendChild(statusRow);
        }

        // Headline figures
        const ratioLabel = Number.isFinite(ratio) ? `(${Math.round(ratio * 100)}%)` : "";
        const headline = el("div", "wealther-headline");
        const guidelineHeadline = showGuideline
            ? `<div class="wealther-headline-item${isGM ? " is-clickable" : ""}" data-guideline-info${
                  isGM ? " data-open-guideline-settings" : ""
              }>
                    <span class="wealther-headline-label">${escapeHtml(L("Overview.Guideline"))}</span>
                    <span class="wealther-headline-value">${escapeHtml(formatCopperAsGp(data.expectedCopper))}</span>
                </div>
                <div class="wealther-headline-item">
                    <span class="wealther-headline-label">${escapeHtml(L("Overview.Difference"))}</span>
                    <span class="wealther-headline-value" style="color: ${divergingColor(t)}">
                        ${difference >= 0 ? "+" : "-"}${escapeHtml(formatCopperAsGp(Math.abs(difference)))}
                        ${ratioLabel ? `<small>${ratioLabel}</small>` : ""}
                    </span>
                </div>`
            : "";
        headline.innerHTML = `
            <div class="wealther-headline-item" title="${titleAttr(partyWealthTooltip(data))}">
                <span class="wealther-headline-label">${escapeHtml(L("Overview.PartyWealth"))}</span>
                <span class="wealther-headline-value">${escapeHtml(formatCopperAsGp(data.totalCopper))}</span>
            </div>${guidelineHeadline}`;
        if (showGuideline) {
            // Status info follows the difference line.
            const chip = el("span", "wealther-status-chip");
            chip.style.background = divergingColor(t, { lightness: 40 });
            chip.textContent = status.label;
            headline.appendChild(chip);
        }
        wrapper.appendChild(headline);
        const guidelineInfo = headline.querySelector("[data-guideline-info]");
        if (guidelineInfo) root._formulaCleanup = attachFormulaTooltip(guidelineInfo, data);

        // On-guideline note. The remaining-budget and over-guideline lines are
        // intentionally not shown; the Difference headline already covers them.
        if (showGuideline && Math.abs(difference) <= 100) {
            wrapper.appendChild(el("p", "wealther-budget-line", escapeHtml(L("Overview.OnGuideline"))));
        }

        if (showXp) {
            const xpDelta = data.totalCopper - data.xp.expectedCopper;
            const xpItem = el("div", "wealther-headline-item wealther-xp-headline");
            xpItem.innerHTML = `
                <span class="wealther-headline-label">${escapeHtml(L("Overview.XpExpected"))}</span>
                <span class="wealther-headline-value" style="color: ${divergingColor(
                    ratioToT(data.xp.expectedCopper > 0 ? data.totalCopper / data.xp.expectedCopper : 1),
                )}">
                    ${escapeHtml(formatCopperAsGp(data.xp.expectedCopper))}
                    <small>${escapeHtml(
                        F("Overview.XpProgress", {
                            percent: Math.round(data.xp.percent * 100),
                            level: data.xp.fractionalLevel.toFixed(1),
                        }),
                    )}</small>
                </span>`;
            xpItem.title = [
                F("Overview.XpHint", {
                    value: Math.round(data.xp.value),
                    max: Math.round(data.xp.max),
                }),
                data.xp.spread > 0.001
                    ? F("Overview.XpHintSpread", { spread: data.xp.spread.toFixed(2) })
                    : "",
                `${L("Overview.Difference")}: ${xpDelta >= 0 ? "+" : "-"}${formatCopperAsGp(
                    Math.abs(xpDelta),
                )}`,
            ]
                .filter(Boolean)
                .join("\n");
            // Directly right of the status chip.
            headline.appendChild(xpItem);
        }

        // Statistics: a muted meta group plus the wealth facts.
        const autoLevel = party.system?.details?.level?.value ?? 1;
        const stats = el("div", "wealther-stats-grid");

        const meta = el("div", "wealther-facts-group wealther-facts-meta");
        meta.innerHTML = [
            fact(
                L("Overview.Stats.Level"),
                String(data.level),
                data.levelSource === "manual"
                    ? L("Overview.Stats.LevelManual")
                    : F("Settings.Level.Auto", { level: autoLevel }),
            ),
            fact(
                L("Overview.Stats.PartySize"),
                String(data.partySize),
                data.excludedMembers.length > 0
                    ? F("Overview.Stats.PartySizeNoteExcluded", {
                          count: data.partySize,
                          excluded: data.excludedMembers.length,
                      })
                    : F("Overview.Stats.PartySizeNote", { count: data.partySize }),
            ),
        ].join("");
        stats.appendChild(meta);

        const wealthFacts = el("div", "wealther-facts-group wealther-facts-wealth");
        wealthFacts.innerHTML = [
            showGuideline
                ? factPair(
                      L("Overview.Stats.AveragePerMember"),
                      formatCopperAsGp(data.meanMemberCopper),
                      L("Overview.Stats.AverageHint"),
                      L("Overview.Stats.ExpectedPerMember"),
                      formatCopperAsGp(data.expectedPerMemberCopper),
                      L("Overview.Stats.ExpectedHint"),
                      showXp
                          ? {
                                label: L("Overview.Stats.ExpectedAtXp"),
                                value: formatCopperAsGp(
                                    data.xp.expectedCopper / Math.max(1, data.partySize),
                                ),
                                hint: L("Overview.Stats.ExpectedAtXpHint"),
                            }
                          : null,
                  )
                : fact(
                      L("Overview.Stats.AveragePerMember"),
                      formatCopperAsGp(data.meanMemberCopper),
                      L("Overview.Stats.AverageHint"),
                  ),
            fact(
                L("Overview.Stats.Currency"),
                setting(SETTING.currencyInGp) ? formatCopperAsGp(data.currencyCopper) : formatCopper(data.currencyCopper),
                currencyTooltip(data),
            ),
            fact(L("Overview.Stats.ItemCount"), String(data.itemCount), itemsTooltip(data)),
        ].join("");
        stats.appendChild(wealthFacts);
        wrapper.appendChild(stats);

        // Chart area: normal chart + categories + consumables, or the
        // drill-down that replaces just this area.
        const chartArea = el("div", "wealther-chart-area");
        if (state.drilldown) {
            chartArea.appendChild(buildDrilldown(data));
        } else {
            const chartSection = el("div", "wealther-chart-section");
            const slices = sortedCategoryEntries(data).map((entry) => ({
                key: entry.key,
                label: entry.label,
                value: entry.copper,
                color: categoryColor(entry.key),
            }));
            const donut = donutChart(slices, {
                centerTitle: formatCopperAsGp(data.totalCopper),
                centerSubtitle: L("Overview.PartyWealth"),
            });
            chartSection.appendChild(donut);
            chartSection.appendChild(buildCategoryLegend(data));
            if (setting(SETTING.pieChartHover)) wireChartHover(chartSection, donut);
            chartArea.appendChild(chartSection);
            chartArea.appendChild(buildLegendSortControls());

            if (data.totalCopper <= 0) {
                chartArea.appendChild(el("p", "wealther-empty-note", escapeHtml(L("Overview.NoWealth"))));
            }
            chartArea.appendChild(buildConsumablesBreakdown(data));
        }
        wrapper.appendChild(chartArea);

        // Rules note (contains intentional <em> markup)
        if (showGuideline) wrapper.appendChild(el("p", "wealther-note", L("Overview.Note")));
        return wrapper;
    }

    /**
     * Formula rows for the guideline tooltip. The compact form only names the
     * level sum; the expanded form (after a 2 s hover) lists every level.
     * @param {object} data
     * @param {boolean} expanded
     * @returns {string[]}
     */
    function formulaRows(data, expanded) {
        if (data.targetSource === "manual") {
            return [
                F("Overview.Formula.Manual", { value: formatCopperAsGp(data.expectedCopper) }),
            ];
        }
        const guideline = data.guideline;
        const size = data.partySize;
        const mode = guideline.mode ?? data.guidelineMode ?? "paizo";
        const headerLabel =
            mode === "scaled"
                ? L("Overview.Formula.Homebrew")
                : mode === "formula"
                  ? L("Overview.Formula.Formula")
                  : mode === "table"
                    ? L("Overview.Formula.Table")
                    : L("Overview.Formula.Paizo");
        const header =
            guideline.multiplier && guideline.multiplier !== 1
                ? `${headerLabel} ×${guideline.multiplier}`
                : headerLabel;
        const base = F("Overview.Formula.Base", { size });
        const sum = F("Overview.Formula.Sum", { level: guideline.level });
        const compact = F("Overview.Formula.Compact", {
            base,
            sum,
            total: formatGp(guideline.expected),
        });

        if (!expanded) return [header, compact];

        // Keep the first line identical to the compact tooltip, then append
        // the per-level details below it.
        const rows = [header, compact];
        // The rows show raw gp figures; Starfinder 2e shows them in credits.
        const unitsPerGp = displayUnitsPerGp();
        for (const entry of guideline.breakdown ?? []) {
            if (mode === "scaled") {
                rows.push(
                    F("Overview.Formula.HomebrewRow", {
                        level: entry.level,
                        total: entry.total * unitsPerGp,
                        size,
                        value: entry.value * unitsPerGp,
                    }),
                );
            } else if (mode === "formula" || mode === "table") {
                rows.push(F("Overview.Formula.CustomRow", { level: entry.level, value: entry.value * unitsPerGp }));
            } else {
                rows.push(
                    F("Overview.Formula.PaizoRow", {
                        level: entry.level,
                        total: entry.total * unitsPerGp,
                        size,
                        extra: entry.perAdditionalPc * unitsPerGp,
                        value: entry.value * unitsPerGp,
                    }),
                );
            }
        }
        rows.push(
            F("Overview.Formula.LevelsResult", {
                level: guideline.level,
                value: formatGp(guideline.levelsValue),
            }),
        );
        // Final line: = 15×size + (level 1 + level 2 + …) = total
        const levelSum = (guideline.breakdown ?? []).map((entry) => formatGp(entry.value)).join(" + ");
        rows.push(
            F("Overview.Formula.TotalLine", {
                start: formatGp(guideline.startValue),
                levels: levelSum || formatGp(0),
                total: formatGp(guideline.expected),
            }),
        );
        return rows;
    }

    /**
     * Show the compact formula on hover and expand it after two seconds.
     * @param {HTMLElement} container
     * @param {object} data
     * @returns {() => void} Cleanup callback
     */
    function attachFormulaTooltip(container, data) {
        let tooltip = null;
        let timer = null;
        const clear = () => {
            if (timer !== null) clearTimeout(timer);
            timer = null;
            tooltip?.remove();
            tooltip = null;
        };
        container.addEventListener("mouseenter", () => {
            clear();
            tooltip = document.createElement("div");
            tooltip.className = "wealther-formula-tooltip";
            const paint = (expanded) => {
                if (!tooltip) return;
                tooltip.replaceChildren(
                    ...formulaRows(data, expanded).map((text) => {
                        const row = document.createElement("div");
                        row.className = "wealther-formula-row";
                        row.textContent = text;
                        return row;
                    }),
                );
            };
            paint(false);
            document.body.appendChild(tooltip);
            const rect = container.getBoundingClientRect();
            const width = Math.min(430, window.innerWidth - 16);
            tooltip.style.width = `${width}px`;
            tooltip.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
            tooltip.style.top = `${rect.bottom + 6}px`;
            timer = setTimeout(() => {
                paint(true);
                timer = null;
            }, 2000);
        });
        container.addEventListener("mouseleave", clear);
        return clear;
    }

    /**
     * Drill-down view for one wealth category or consumable subtype: a pie of
     * its items plus the item list, with a back button.
     * @param {object} data
     * @returns {HTMLElement}
     */
    function buildDrilldown(data) {
        const { kind, key } = state.drilldown;
        const wrapper = el("div", "wealther-drilldown");

        if (kind === "consumable" && key === "used-up") return buildUsedUpDrilldown(data);

        const label = kind === "consumable" ? consumableTypeLabel(key) : categoryLabel(key);

        const items = data.items.filter((item) =>
            kind === "consumable" ? item.subcategory === key : item.category === key,
        );
        if (items.length === 0) {
            wrapper.appendChild(el("p", "wealther-empty-note", escapeHtml(L("Items.NoItems"))));
            return wrapper;
        }

        const colorFor = (item) => (item.usedUp ? usedUpColor() : subcategoryColor(item.id));
        const sortedItems = [...items].sort(compareByLegendSort);
        const total = items.reduce((sum, item) => sum + (item.counted ? item.copper : 0), 0);
        const slices = sortedItems
            .filter((item) => item.copper > 0)
            .map((item) => ({
                key: item.id,
                label: item.name,
                value: item.copper,
                color: colorFor(item),
            }));
        const donut = donutChart(slices, {
            centerTitle: formatCopperAsGp(total),
            centerSubtitle: label,
        });

        const chartSection = el("div", "wealther-chart-section");
        chartSection.appendChild(donut);

        const legend = el("ul", "wealther-legend");
        for (const item of sortedItems.slice(0, MAX_DRILLDOWN_ROWS)) {
            const share = total > 0 && item.counted ? (item.copper / total) * 100 : 0;
            const displayName = item.usedUpAggregate ? L("Items.UsedUpOther") : item.name;
            const itemUuid =
                !item.usedUp && item.ownerUuid ? `${item.ownerUuid}.Item.${item.id}` : null;
            const nameHtml = itemUuid
                ? `<button type="button" class="wealther-item-link" data-item-uuid="${escapeHtml(
                      itemUuid,
                  )}">${escapeHtml(displayName)}</button>`
                : escapeHtml(displayName);
            const ownerHtml = item.ownerUuid
                ? `<button type="button" class="wealther-owner-link" data-actor-uuid="${escapeHtml(
                      item.ownerUuid,
                  )}" data-open-inventory${
                      item.usedUp ? "" : ` data-item-id="${escapeHtml(item.id)}"`
                  } title="${escapeHtml(`${L("Members.OpenActor")}: ${item.owner ?? ""}`)}">${escapeHtml(
                      item.owner ?? "",
                  )}</button>`
                : escapeHtml(item.owner ?? "");
            const row = document.createElement("li");
            row.dataset.category = item.id;
            row.innerHTML = `
                <span class="wealther-legend-dot" style="background: ${colorFor(item)}"></span>
                <span class="wealther-legend-label">${nameHtml}${
                    item.quantity > 1 ? ` ×${item.quantity}` : ""
                }${
                    item.counted
                        ? ""
                        : ` <span class="wealther-chip wealther-chip-muted">${escapeHtml(L("Items.Excluded"))}</span>`
                }</span>
                <span class="wealther-legend-value">${escapeHtml(formatCopperAsGp(item.copper))}</span>
                <span class="wealther-legend-share">${share.toFixed(1)}%</span>
                <span class="wealther-legend-owner">${ownerHtml}</span>`;
            legend.appendChild(row);
        }
        chartSection.appendChild(legend);
        wireChartHover(chartSection, donut);
        wrapper.appendChild(chartSection);
        wrapper.appendChild(buildLegendSortControls({ withBack: true }));
        if (sortedItems.length > MAX_DRILLDOWN_ROWS) {
            wrapper.appendChild(
                el(
                    "p",
                    "wealther-note wealther-muted",
                    escapeHtml(
                        F("Items.ShowingTop", { shown: MAX_DRILLDOWN_ROWS, total: sortedItems.length }),
                    ),
                ),
            );
        }
        return wrapper;
    }

    /**
     * Gauge hint with the source permalink attached to the word "typical".
     * @returns {HTMLElement}
     */
    function buildGaugeHint() {
        const hint = el("div", "wealther-gauge-hint");
        const template = L("Overview.Gauge.Hint");
        const marker = "{typical}";
        const index = template.indexOf(marker);
        if (index < 0) {
            hint.textContent = template;
            return hint;
        }

        const reference = document.createElement("a");
        reference.className = "wealther-term";
        reference.href = GAUGE_REFERENCE_URL;
        reference.target = "_blank";
        reference.rel = "nofollow noopener noreferrer";
        reference.textContent = L("Overview.Gauge.Typical");
        reference.title = GAUGE_REFERENCE_URL;

        hint.append(template.slice(0, index), reference, template.slice(index + marker.length));
        return hint;
    }

    /**
     * Detailed view of used-up wealth: a pie by owner, the itemized log with
     * per-entry delete, and a clear-all action for tracked consumption.
     * @param {object} data
     * @returns {HTMLElement}
     */
    function buildUsedUpDrilldown(data) {
        const wrapper = el("div", "wealther-drilldown");
        const entries = data.usedUpEntries ?? [];
        const tracked = data.trackedUsedUpCopper ?? 0;
        const manual = data.manualUsedUpCopper ?? 0;
        const logSum = entries.reduce((sum, entry) => sum + entry.value, 0);
        const ownerFilter = state.drilldownOwner;
        const visibleEntries = ownerFilter
            ? entries.filter((entry) => (entry.ownerUuid ?? entry.owner) === ownerFilter)
            : entries;
        const visibleSum = visibleEntries.reduce((sum, entry) => sum + entry.value, 0);

        const actorByUuid = new Map();
        for (const member of data.members ?? []) actorByUuid.set(member.actor.uuid, member.actor);
        for (const actor of data.excludedMembers ?? []) actorByUuid.set(actor.uuid, actor);
        actorByUuid.set(party.uuid, party);
        const ownerKeys = [
            ...new Set(entries.map((entry) => entry.ownerUuid ?? entry.owner ?? "unknown")),
        ];
        const ownerColors = distinctMemberColors(ownerKeys, actorByUuid);

        const groups = new Map();
        const addGroup = (key, label, copper, color) => {
            const group = groups.get(key) ?? { key, label, copper: 0, color };
            group.copper += copper;
            groups.set(key, group);
        };
        if (ownerFilter) {
            // Second level: this owner's consumed items by name.
            for (const entry of visibleEntries) {
                addGroup(entry.name, entry.name, entry.value, subcategoryColor(entry.name));
            }
        } else {
            for (const entry of entries) {
                const key = entry.ownerUuid ?? entry.owner ?? "unknown";
                addGroup(
                    key,
                    entry.owner ?? key,
                    entry.value,
                    ownerColors.get(key) ?? subcategoryColor(key),
                );
            }
            if (manual > 0) {
                addGroup("manual", L("Overview.UsedUpDrilldown.Manual"), manual, "hsl(45 85% 50%)");
            }
        }
        const sortedGroups = [...groups.values()].sort(compareByLegendSort);
        const ownerLabel = ownerFilter
            ? (actorByUuid.get(ownerFilter)?.name ?? visibleEntries[0]?.owner ?? ownerFilter)
            : null;
        const displayTotal = ownerFilter ? visibleSum : data.usedUpCopper;

        if (displayTotal <= 0 && visibleEntries.length === 0) {
            wrapper.appendChild(el("p", "wealther-empty-note", escapeHtml(L("Overview.UsedUpDrilldown.Empty"))));
            wrapper.appendChild(buildLegendSortControls({ withBack: true }));
            return wrapper;
        }

        const donut = donutChart(
            sortedGroups.map((group) => ({
                key: group.key,
                label: group.label,
                value: group.copper,
                color: group.color,
            })),
            {
                centerTitle: formatCopperAsGp(displayTotal),
                centerSubtitle: ownerLabel ?? L("Overview.UsedUpLine"),
            },
        );
        const chartSection = el("div", "wealther-chart-section");
        chartSection.appendChild(donut);
        const legend = el("ul", "wealther-legend");
        for (const group of sortedGroups) {
            const share = displayTotal > 0 ? (group.copper / displayTotal) * 100 : 0;
            const row = document.createElement("li");
            row.dataset.category = group.key;
            if (!ownerFilter && group.key !== "manual") {
                row.dataset.usedUpOwner = group.key;
                row.classList.add("is-clickable");
            }
            row.innerHTML = `
                <span class="wealther-legend-dot" style="background: ${group.color}"></span>
                <span class="wealther-legend-label">${escapeHtml(group.label)}</span>
                <span class="wealther-legend-value">${escapeHtml(formatCopperAsGp(group.copper))}</span>
                <span class="wealther-legend-share">${share.toFixed(1)}%</span>`;
            legend.appendChild(row);
        }
        chartSection.appendChild(legend);
        wireChartHover(chartSection, donut);
        wrapper.appendChild(chartSection);
        wrapper.appendChild(buildLegendSortControls({ withBack: true }));

        if (tracked > logSum + 1) {
            wrapper.appendChild(
                el(
                    "p",
                    "wealther-note wealther-muted",
                    escapeHtml(
                        F("Overview.UsedUpDrilldown.Older", { value: formatCopperAsGp(tracked - logSum) }),
                    ),
                ),
            );
        }

        const table = el("table", "wealther-history-table wealther-used-up-table");
        table.innerHTML = `
            <thead>
                <tr>
                    <th scope="col">${escapeHtml(L("Overview.UsedUpDrilldown.Date"))}</th>
                    <th scope="col">${escapeHtml(L("Overview.UsedUpDrilldown.Item"))}</th>
                    <th scope="col">${escapeHtml(L("Overview.UsedUpDrilldown.Owner"))}</th>
                    <th scope="col" class="wealther-right">${escapeHtml(
                        L("Overview.UsedUpDrilldown.Value"),
                    )}</th>
                    ${isGM ? "<th scope=\"col\"></th>" : ""}
                </tr>
            </thead>`;
        const shownEntries = visibleEntries.slice(0, 50);
        const tbody = document.createElement("tbody");
        tbody.innerHTML = shownEntries
            .map(
                (entry) => `<tr>
                    <td>${escapeHtml(historyDate(entry.t))}</td>
                    <td>${escapeHtml(entry.name)}</td>
                    <td>${
                        entry.ownerUuid
                            ? `<button type="button" class="wealther-owner-link"
                                  data-actor-uuid="${escapeHtml(entry.ownerUuid)}" data-open-inventory
                                  title="${escapeHtml(`${L("Members.OpenActor")}: ${entry.owner ?? ""}`)}">
                                  ${escapeHtml(entry.owner ?? "")}</button>`
                            : escapeHtml(entry.owner ?? "")
                    }</td>
                    <td class="wealther-right">${escapeHtml(formatCopperAsGp(entry.value))}</td>
                    ${
                        isGM
                            ? `<td class="wealther-center"><button type="button" class="wealther-history-delete"
                                  data-used-up-delete="${escapeHtml(entry.id)}"
                                  data-owner-uuid="${escapeHtml(entry.ownerUuid ?? "")}"
                                  title="${escapeHtml(L("Overview.UsedUpDrilldown.Delete"))}">
                                  <i class="fa-solid fa-trash"></i></button></td>`
                            : ""
                    }
                </tr>`,
            )
            .join("");
        table.appendChild(tbody);
        wrapper.appendChild(table);
        if (visibleEntries.length > shownEntries.length) {
            wrapper.appendChild(
                el(
                    "p",
                    "wealther-note wealther-muted",
                    escapeHtml(
                        F("Items.ShowingTop", {
                            shown: shownEntries.length,
                            total: visibleEntries.length,
                        }),
                    ),
                ),
            );
        }

        if (isGM && tracked > 0) {
            const clear = document.createElement("button");
            clear.type = "button";
            clear.className = "wealther-button";
            clear.dataset.usedUpClear = "";
            clear.innerHTML = `<i class="fa-solid fa-trash"></i> ${escapeHtml(
                L("Overview.UsedUpDrilldown.Clear"),
            )}`;
            wrapper.appendChild(clear);
        }
        if (manual > 0) {
            wrapper.appendChild(
                el("p", "wealther-note wealther-muted", escapeHtml(L("Overview.UsedUpDrilldown.ManualHint"))),
            );
        }
        return wrapper;
    }

    /**
     * Escape a string for use in a title attribute, keeping line breaks.
     * @param {string} text
     * @returns {string}
     */
    function titleAttr(text) {
        return escapeHtml(text ?? "").replaceAll("\n", "&#10;");
    }

    /**
     * One compact fact: label + value, with optional hover information.
     * @param {string} label
     * @param {string} value
     * @param {string} [hint]
     * @returns {string}
     */
    function fact(label, value, hint = "") {
        return `<span class="wealther-stat"${hint ? ` title="${titleAttr(hint)}"` : ""}>
            <span class="wealther-stat-label">${escapeHtml(label)}</span>
            <span class="wealther-stat-value">${escapeHtml(value)}</span>
        </span>`;
    }

    /**
     * Two facts stacked vertically (for comparing average vs expected).
     * @returns {string}
     */
    function factPair(labelA, valueA, hintA, labelB, valueB, hintB, third = null) {
        // The pair is a two-column grid: every label shares the first column
        // and every value shares the second one.
        const cells = (label, value, hint) => {
            const title = hint ? ` title="${titleAttr(hint)}"` : "";
            return `<span class="wealther-stat-label"${title}>${escapeHtml(label)}</span>
                <span class="wealther-stat-value"${title}>${escapeHtml(value)}</span>`;
        };
        return `<span class="wealther-stat wealther-stat-pair">${cells(labelA, valueA, hintA)}${cells(
            labelB,
            valueB,
            hintB,
        )}${third ? cells(third.label, third.value, third.hint) : ""}</span>`;
    }

    /**
     * Hover text for currency on hand: the total and where it comes from.
     * @param {object} data
     * @returns {string}
     */
    function currencyTooltip(data) {
        const lines = [`${L("Overview.Stats.CurrencyTotal")}: ${formatCopperAsGp(data.currencyCopper)}`];
        for (const member of data.members) {
            lines.push(`${member.actor.name}: ${formatCopperAsGp(member.wealth.currencyCopper)}`);
        }
        if (data.stash) lines.push(`${party.name}: ${formatCopperAsGp(data.stash.currencyCopper)}`);
        return lines.join("\n");
    }

    /**
     * Hover text for used-up wealth: manual entry, tracked consumables and
     * whether it counts toward the guideline.
     * @param {object} data
     * @returns {string}
     */
    function usedUpTooltip(data) {
        return [
            `${L("Overview.Stats.UsedUpManual")}: ${formatCopperAsGp(data.manualUsedUpCopper)}`,
            `${L("Overview.Stats.UsedUpTracked")}: ${formatCopperAsGp(data.trackedUsedUpCopper)}`,
            data.options.usedUpCountsTowardGuideline
                ? L("Overview.Stats.UsedUpIncluded")
                : L("Overview.Stats.UsedUpExcluded"),
        ].join("\n");
    }

    /**
     * Hover text for items held: the total and how many each holder has.
     * @param {object} data
     * @returns {string}
     */
    function itemsTooltip(data) {
        const lines = [`${L("Overview.Stats.ItemCount")}: ${data.itemCount}`];
        for (const member of data.members) lines.push(`${member.actor.name}: ${member.wealth.itemCount}`);
        if (data.stash) lines.push(`${party.name}: ${data.stash.itemCount}`);
        return lines.join("\n");
    }

    /**
     * Hover text for party wealth: percentage of the guideline and every
     * member's value and share.
     * @param {object} data
     * @returns {string}
     */
    function partyWealthTooltip(data) {
        const percent = data.expectedCopper > 0 ? Math.round((data.totalCopper / data.expectedCopper) * 100) : null;
        const lines = [
            `${formatCopperAsGp(data.totalCopper)}${
                percent !== null ? ` (${percent}% ${L("Overview.OfGuideline")})` : ""
            }`,
        ];
        for (const member of data.members) {
            const value = member.effectiveCopper ?? member.copper;
            lines.push(`${member.actor.name}: ${formatCopperAsGp(value)} (${(member.share * 100).toFixed(1)}%)`);
        }
        if (data.stash) {
            const share = data.totalCopper > 0 ? data.stash.totalCopper / data.totalCopper : 0;
            lines.push(`${party.name}: ${formatCopperAsGp(data.stash.totalCopper)} (${(share * 100).toFixed(1)}%)`);
        }
        if (data.usedUpCopper > 0) {
            lines.push(`${L("Overview.UsedUpLine")}: ${formatCopperAsGp(data.usedUpCopper)}`);
        }
        return lines.join("\n");
    }

    /** Canvas context for measuring rendered text width. */
    let measureContext;
    const textWidthCache = new Map();

    /**
     * Actual rendered width of a label, cached. Falls back to character
     * count when canvas measurement is unavailable (e.g. in tests).
     * @param {string} text
     * @returns {number}
     */
    function textWidth(text) {
        const key = String(text ?? "");
        const cached = textWidthCache.get(key);
        if (cached !== undefined) return cached;

        let width = key.length;
        try {
            if (measureContext === undefined) {
                const canvas = document.createElement("canvas");
                measureContext = canvas.getContext("2d");
                if (measureContext) {
                    const style = getComputedStyle(document.body);
                    measureContext.font =
                        style.font || `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
                }
            }
            if (measureContext) width = measureContext.measureText(key).width;
        } catch {
            // keep the character-count fallback
        }
        if (textWidthCache.size > 500) textWidthCache.clear();
        textWidthCache.set(key, width);
        return width;
    }

    /**
     * Comparator used by the pie chart, its legend and the consumables
     * breakdown, following the active sort mode and direction.
     * @param {{ label: string, copper: number }} a
     * @param {{ label: string, copper: number }} b
     * @returns {number}
     */
    function compareByLegendSort(a, b) {
        const labelA = a.label ?? a.name ?? "";
        const labelB = b.label ?? b.name ?? "";
        const base =
            state.legendSort === "alpha"
                ? labelA.localeCompare(labelB)
                : state.legendSort === "length"
                  ? labelA.length - labelB.length || labelA.localeCompare(labelB)
                  : state.legendSort === "width"
                    ? textWidth(labelA) - textWidth(labelB) || labelA.localeCompare(labelB)
                    : (a.copper ?? 0) - (b.copper ?? 0);
        return state.legendSortDir === "asc" ? base : -base;
    }

    /**
     * Categories that have content, in the active sort order.
     * @param {object} data
     * @returns {Array<{ key: string, label: string, copper: number, count: number }>}
     */
    function sortedCategoryEntries(data) {
        return WEALTH_CATEGORIES.map((key) => ({
            key,
            label: categoryLabel(key),
            ...data.byCategory[key],
        }))
            .filter((entry) => entry.copper > 0 || entry.count > 0)
            .sort(compareByLegendSort);
    }

    /**
     * Direction toggle + sort-mode dropdown for legend and consumables.
     * @param {{ withBack?: boolean }} [options] Add a drill-down back button.
     */
    function buildLegendSortControls({ withBack = false } = {}) {
        const controls = el("div", "wealther-sort-controls");

        const direction = document.createElement("button");
        direction.type = "button";
        direction.className = "wealther-sort-button wealther-sort-direction";
        direction.dataset.legendSortDir = "";
        direction.title =
            state.legendSortDir === "asc" ? L("Overview.Sort.Ascending") : L("Overview.Sort.Descending");
        direction.innerHTML = `<i class="fa-solid fa-sort${state.legendSortDir === "asc" ? " is-asc" : ""}"></i>`;

        const select = document.createElement("select");
        select.dataset.legendSort = "";
        select.title = L("Overview.Sort.Title");
        const labels = {
            share: "Overview.Sort.Share",
            alpha: "Overview.Sort.Alpha",
            length: "Overview.Sort.Length",
            width: "Overview.Sort.Width",
        };
        for (const mode of ["share", "alpha", "length", "width"]) {
            const option = document.createElement("option");
            option.value = mode;
            option.textContent = L(labels[mode]);
            select.appendChild(option);
        }
        select.value = state.legendSort;

        controls.append(select, direction);
        if (withBack) {
            const back = document.createElement("button");
            back.type = "button";
            back.className = "wealther-back-button";
            back.dataset.drilldownBack = "";
            back.innerHTML = `<i class="fa-solid fa-circle-arrow-left"></i> ${escapeHtml(
                L("Overview.Drilldown.Back"),
            )}`;
            controls.appendChild(back);
        }
        return controls;
    }

    function buildCategoryLegend(data) {
        const legend = el("ul", "wealther-legend");
        const entries = sortedCategoryEntries(data);

        for (const entry of entries) {
            const share = data.totalCopper > 0 ? (entry.copper / data.totalCopper) * 100 : 0;
            const row = document.createElement("li");
            row.dataset.category = entry.key;
            row.innerHTML = `
                <span class="wealther-legend-dot" style="background: ${categoryColor(entry.key)}"></span>
                <span class="wealther-legend-label">${escapeHtml(entry.label)}</span>
                <span class="wealther-legend-value">${escapeHtml(formatCopperAsGp(entry.copper))}</span>
                <span class="wealther-legend-share">${share.toFixed(1)}%</span>
                <span class="wealther-legend-count">&times;${entry.count}</span>`;
            legend.appendChild(row);
        }
        return legend;
    }

    /**
     * Link donut slices and legend rows: hovering either one highlights the
     * other and shows the category name in the donut center.
     * @param {HTMLElement} section
     * @param {HTMLElement} donut
     */
    function wireChartHover(section, donut) {
        const subtitle = donut.querySelector(".wealther-donut-subtitle");
        const originalSubtitle = subtitle?.textContent ?? "";
        const slices = section.querySelectorAll(".wealther-donut-slice[data-category]");
        const rows = section.querySelectorAll(".wealther-legend li[data-category]");

        const setHighlight = (category, active) => {
            for (const element of section.querySelectorAll(`[data-category="${CSS.escape(category)}"]`)) {
                element.classList.toggle("is-highlighted", active);
            }
            if (subtitle) {
                subtitle.textContent = active
                    ? (section.querySelector(
                          `.wealther-legend li[data-category="${CSS.escape(category)}"] .wealther-legend-label`,
                      )?.textContent ?? originalSubtitle)
                    : originalSubtitle;
            }
        };

        for (const element of [...slices, ...rows]) {
            element.addEventListener("mouseenter", () => setHighlight(element.dataset.category, true));
            element.addEventListener("mouseleave", () => setHighlight(element.dataset.category, false));
        }
    }

    function buildConsumablesBreakdown(data) {
        const section = el("div", "wealther-consumables");
        section.appendChild(el("h4", "wealther-section-title", escapeHtml(L("Overview.ConsumablesBreakdown"))));

        const entries = Object.entries(data.consumableSubcategories).map(([key, entry]) => ({
            key,
            label: consumableTypeLabel(key),
            copper: entry.copper,
            count: entry.count,
        }));

        // Used-up wealth is part of the consumable picture, not a separate
        // top-level category.
        if (data.usedUpCopper > 0) {
            entries.push({
                key: "used-up",
                label: L("Overview.UsedUpLine"),
                copper: data.usedUpCopper,
                count: null,
                usedUp: true,
                color: usedUpColor(),
            });
        }
        entries.sort(compareByLegendSort);

        if (entries.length === 0) {
            section.appendChild(el("p", "wealther-empty-note", escapeHtml(L("Overview.NoConsumables"))));
            return section;
        }

        const total = entries.reduce((sum, entry) => sum + entry.copper, 0);
        const colorFor = (entry) => entry.color ?? subcategoryColor(entry.key);
        section.appendChild(
            stackedBar(
                entries.map((entry) => ({ label: entry.label, value: entry.copper, color: colorFor(entry) })),
                { height: 14 },
            ),
        );

        const rows = el("div", "wealther-consumable-rows");
        rows.innerHTML = entries
            .map((entry) => {
                const share = total > 0 ? (entry.copper / total) * 100 : 0;
                const attributes = entry.usedUp
                    ? ` class="wealther-consumable-row is-clickable is-used-up" data-consumable="used-up"
                        title="${titleAttr(`${usedUpTooltip(data)}\n${L("Overview.UsedUpHint")}`)}"`
                    : ` class="wealther-consumable-row is-clickable" data-consumable="${escapeHtml(entry.key)}"`;
                return `
                    <div${attributes}>
                        <span class="wealther-legend-dot" style="background: ${colorFor(entry)}"></span>
                        <span class="wealther-legend-label">${escapeHtml(entry.label)}</span>
                        <span class="wealther-legend-value">${escapeHtml(formatCopperAsGp(entry.copper))}</span>
                        <span class="wealther-legend-share">${share.toFixed(1)}%</span>
                        <span class="wealther-legend-count">${
                            entry.count === null ? "–" : `&times;${entry.count}`
                        }</span>
                    </div>`;
            })
            .join("");
        section.appendChild(rows);
        return section;
    }

    // ------------------------------------------------------------------
    // Members
    // ------------------------------------------------------------------

    function buildMembers(data) {
        const wrapper = el("div", "wealther-members");

        if (data.members.length === 0 && data.excludedMembers.length === 0) {
            wrapper.appendChild(el("p", "wealther-empty-note", escapeHtml(L("Members.NoMembers"))));
            return wrapper;
        }

        // Header row
        const header = el("div", "wealther-member-row wealther-member-header");
        header.innerHTML = `
            <span class="wealther-member-rank"></span>
            <span></span>
            <span class="wealther-member-identity">${escapeHtml(L("Members.Header.Member"))}</span>
            <span class="wealther-member-level">${escapeHtml(L("Members.Header.Level"))}</span>
            <span class="wealther-member-wealth">${escapeHtml(L("Members.Header.Wealth"))}</span>
            <span class="wealther-member-share">${escapeHtml(L("Members.Header.Share"))}</span>
            <span class="wealther-member-dist">${escapeHtml(L("Members.Header.Distribution"))}</span>
            <span class="wealther-member-avg" title="${escapeHtml(
                F("Members.Tooltip.AverageHeader", { value: formatCopperAsGp(data.meanMemberCopper) }),
            )}">${escapeHtml(L("Members.Header.VsAverage"))}</span>
            <span class="wealther-member-dev" title="${escapeHtml(
                F("Members.Tooltip.GuidelineHeader", { value: formatCopperAsGp(data.expectedPerMemberCopper) }),
            )}">${escapeHtml(L("Members.Header.VsGuideline"))}</span>
            ${
                isGM
                    ? `<span class="wealther-member-include" title="${escapeHtml(
                          L("Members.Header.Include"),
                      )}"><i class="fa-solid fa-check"></i></span>`
                    : ""
            }`;
        wrapper.appendChild(header);

        // Ranked members (most wealthy first), then excluded members
        // Rank by the same effective wealth shown in the row (includes
        // attributed used-up), not just current item wealth.
        const ranked = [...data.members].sort(
            (a, b) => (b.comparisonCopper ?? b.copper) - (a.comparisonCopper ?? a.copper),
        );
        ranked.forEach((member, index) => {
            wrapper.appendChild(
                buildMemberRow({ ...member, rank: index + 1, excluded: false }, data),
            );
        });
        for (const actor of data.excludedMembers) {
            const wealth = data.wealthByUuid?.get(actor.uuid) ?? computeActorWealth(actor);
            const companionMasterUuid = data.companionMasters?.get(actor.uuid) ?? null;
            const companionMaster = companionMasterUuid
                ? data.members.find((member) => member.actor.uuid === companionMasterUuid)
                : null;
            wrapper.appendChild(
                buildMemberRow(
                    {
                        actor,
                        wealth,
                        copper: wealth.totalCopper,
                        usedUpCopper: getTrackedConsumedCopper(actor),
                        comparisonCopper: wealth.totalCopper,
                        companionMasterUuid,
                        companionMasterName: companionMaster?.actor.name ?? null,
                        level: actor.system?.details?.level?.value ?? 0,
                        share: 0,
                        deviationT: 0,
                        rank: null,
                        excluded: true,
                        exclusionReason: data.exclusionReasons.get(actor.uuid) ?? "manual",
                        automaticExclusion: data.exclusionReasons.has(actor.uuid),
                    },
                    data,
                ),
            );
        }

        // Summary footer
        const basis =
            data.options.colorBasis === "expected" ? L("Members.ColorBasis.Expected") : L("Members.ColorBasis.Mean");
        const footer = el("div", "wealther-members-footer");
        footer.innerHTML = `
            <span>${escapeHtml(L("Members.Average"))}: <strong>${escapeHtml(formatCopperAsGp(data.meanMemberCopper))}</strong></span>
            <span>${escapeHtml(L("Members.Expected"))}: <strong>${escapeHtml(formatCopperAsGp(data.expectedPerMemberCopper))}</strong></span>
            <span class="wealther-muted">${escapeHtml(basis)}</span>`;
        wrapper.appendChild(footer);
        return wrapper;
    }

    function buildMemberRow(
        {
            actor,
            wealth,
            copper,
            usedUpCopper = 0,
            comparisonCopper,
            companionCopper = 0,
            companionByCategory = null,
            companions = [],
            companionMasterUuid = null,
            companionMasterName = null,
            level,
            share,
            deviationT,
            rank,
            excluded,
            exclusionReason,
            automaticExclusion,
        },
        data,
    ) {
        const row = el("div", `wealther-member-row${excluded ? " is-excluded" : ""}`);
        if (!excluded) {
            row.style.background = divergingColor(deviationT, { alpha: 0.08 });
            row.style.borderLeft = `3px solid ${divergingColor(deviationT)}`;
        }

        row.appendChild(el("span", "wealther-member-rank", rank === null ? "–" : String(rank)));

        const img = document.createElement("img");
        img.className = "wealther-member-img";
        img.src = actor.img ?? "icons/svg/mystery-man.svg";
        img.alt = "";
        row.appendChild(img);

        const typeKey = actor.type === "npc" ? "Members.TypeNPC" : "Members.TypePC";
        const companionReason = ["familiar", "pet", "eidolon", "minion"].includes(exclusionReason);
        const canAssignMaster =
            isGM && excluded && automaticExclusion && companionReason && setting(SETTING.attributeCompanionWealth);
        const masterOptions = canAssignMaster
            ? [
                  `<option value="">${escapeHtml(L("Members.NoMaster"))}</option>`,
                  ...(data.members ?? []).map(
                      (member) =>
                          `<option value="${escapeHtml(member.actor.uuid)}"${
                              companionMasterUuid === member.actor.uuid ? " selected" : ""
                          }>${escapeHtml(member.actor.name)}</option>`,
                  ),
              ].join("")
            : "";
        const companionChip =
            companionCopper > 0
                ? `<span class="wealther-chip wealther-chip-muted" title="${escapeHtml(
                      F("Members.CompanionWealthHint", { names: companions.join(", ") }),
                  )}">${escapeHtml(
                      F("Members.CompanionWealthChip", { value: formatCopperAsGp(companionCopper) }),
                  )}</span>`
                : "";
        // When the GM can change the master, the dropdown is the only element.
        const attributedChip =
            !canAssignMaster && companionMasterName
                ? `<span class="wealther-chip wealther-chip-muted" title="${escapeHtml(
                      L("Members.AttributedHint"),
                  )}">${escapeHtml(F("Members.AttributedTo", { name: companionMasterName }))}</span>`
                : "";

        const identity = el("span", "wealther-member-identity");
        identity.innerHTML = `
            <button type="button" class="wealther-member-name" data-actor-uuid="${escapeHtml(actor.uuid)}"
                title="${escapeHtml(L("Members.OpenActor"))}">${escapeHtml(actor.name)}</button>
            <span class="wealther-chip">${escapeHtml(L(typeKey))}</span>
            ${companionChip}
            ${attributedChip}
            ${
                usedUpCopper > 0 && setting(SETTING.attributeUsedUpToMembers)
                    ? `<span class="wealther-chip wealther-chip-muted" title="${escapeHtml(
                          L("Members.UsedUpHint"),
                      )}">${escapeHtml(F("Members.UsedUpChip", { value: formatCopperAsGp(usedUpCopper) }))}</span>`
                    : ""
            }
            ${
                excluded
                    ? `<span class="wealther-chip wealther-chip-muted" title="${escapeHtml(
                          automaticExclusion ? L("Members.AutoExcludedHint") : L("Members.ManualExcludedHint"),
                      )}">${escapeHtml(exclusionReasonLabel(exclusionReason))}</span>`
                    : ""
            }
            ${
                canAssignMaster
                    ? `<select class="wealther-companion-master" data-companion-master
                          data-companion-uuid="${escapeHtml(actor.uuid)}"
                          title="${escapeHtml(L("Members.MasterHint"))}">${masterOptions}</select>`
                    : ""
            }`;
        row.appendChild(identity);

        row.appendChild(el("span", "wealther-member-level", String(level)));

        const shownCopper = comparisonCopper ?? copper;
        const wealthSpan = el("span", "wealther-member-wealth", escapeHtml(formatCopperAsGp(shownCopper)));
        if (!excluded) {
            // Tint the value by how far the member's share is from a fair share.
            const fairShare = data.partySize > 0 ? 1 / data.partySize : 0;
            const shareRatio = fairShare > 0 ? share / fairShare : 1;
            wealthSpan.style.color = divergingColor(ratioToT(shareRatio), { saturation: 55, lightness: 48 });
            const delta = shownCopper - data.meanMemberCopper;
            const showUsedUp = usedUpCopper > 0 && setting(SETTING.attributeUsedUpToMembers);
            wealthSpan.title = [
                `${formatCopperAsGp(shownCopper)} (${(share * 100).toFixed(1)}%)`,
                shownCopper !== copper ? `${L("Members.Tooltip.Current")}: ${formatCopperAsGp(copper)}` : "",
                companionCopper > 0
                    ? `${L("Members.Tooltip.Companions")}: ${formatCopperAsGp(companionCopper)} (${companions.join(", ")})`
                    : "",
                showUsedUp ? `${L("Members.Tooltip.UsedUp")}: ${formatCopperAsGp(usedUpCopper)}` : "",
                `${L("Members.Tooltip.Average")}: ${formatCopperAsGp(data.meanMemberCopper)}`,
                `${delta >= 0 ? "+" : "-"}${formatCopperAsGp(Math.abs(delta))} ${L("Members.Tooltip.VsAverage")}`,
                rank !== null ? F("Members.Tooltip.Rank", { rank, total: data.partySize }) : "",
            ]
                .filter(Boolean)
                .join("\n");
        }
        row.appendChild(wealthSpan);

        row.appendChild(
            el("span", "wealther-member-share", excluded ? "–" : `${(share * 100).toFixed(1)}%`),
        );

        const dist = el("span", "wealther-member-dist");
        const segments = WEALTH_CATEGORIES.map((key) => ({
            label: categoryLabel(key),
            value:
                (wealth.byCategory[key]?.copper ?? 0) +
                (companionByCategory?.[key]?.copper ?? 0),
            color: categoryColor(key),
        })).filter((segment) => segment.value > 0);
        if (usedUpCopper > 0 && shownCopper > copper) {
            segments.push({
                label: L("Overview.UsedUpLine"),
                value: usedUpCopper,
                color: usedUpColor(),
            });
        }
        dist.appendChild(stackedBar(segments, { height: 10 }));
        row.appendChild(dist);

        const avg = el("span", "wealther-member-avg");
        if (excluded) {
            avg.textContent = "–";
        } else {
            const meanT =
                data.meanMemberCopper > 0
                    ? Math.min(
                          1,
                          Math.max(-1, (shownCopper - data.meanMemberCopper) / (data.meanMemberCopper * 0.5)),
                      )
                    : 0;
            const delta = shownCopper - data.meanMemberCopper;
            avg.textContent = `${delta >= 0 ? "+" : "-"}${formatCopperAsGp(Math.abs(delta))}`;
            avg.style.color = divergingColor(meanT);
            avg.title = `${L("Members.Tooltip.Average")}: ${formatCopperAsGp(data.meanMemberCopper)}`;
        }
        row.appendChild(avg);

        const dev = el("span", "wealther-member-dev");
        if (excluded) {
            dev.textContent = "–";
        } else {
            const delta = (comparisonCopper ?? copper) - data.expectedPerMemberCopper;
            const xpPerPc = data.xp?.tracked
                ? data.xp.expectedCopper / Math.max(1, data.partySize)
                : null;
            const showXp = setting(SETTING.historyXAxisMode) === "xp" && xpPerPc !== null;
            const xpDelta = xpPerPc === null ? 0 : shownCopper - xpPerPc;
            const xpDeltaLabel = `${xpDelta >= 0 ? "+" : "-"}${formatCopperAsGp(
                Math.abs(xpDelta),
            )}`;
            dev.innerHTML = `<span class="wealther-member-dev-main" style="color: ${divergingColor(
                deviationT,
            )}">${delta >= 0 ? "+" : "-"}${escapeHtml(formatCopperAsGp(Math.abs(delta)))}</span>${
                showXp
                    ? `<small class="wealther-member-dev-xp" title="${escapeHtml(
                          F("Members.Tooltip.ExpectedAtXp", { value: formatCopperAsGp(xpPerPc) }),
                      )}">${escapeHtml(
                          F("Members.XpExpected", { value: xpDeltaLabel }),
                      )}</small>`
                    : ""
            }`;
            dev.title = F("Members.Tooltip.GuidelineCell", {
                member: formatCopperAsGp(data.expectedPerMemberCopper),
                party: formatCopperAsGp(data.expectedCopper),
            });
        }
        row.appendChild(dev);

        if (isGM) {
            const include = el("label", "wealther-member-include");
            include.title = L("Members.Header.Include");
            include.innerHTML = `<input type="checkbox" ${excluded ? "" : "checked"}
                data-member-include data-member-uuid="${escapeHtml(actor.uuid)}"
                aria-label="${escapeHtml(L("Members.Header.Include"))}" />`;
            row.appendChild(include);
        }
        return row;
    }

    // ------------------------------------------------------------------
    // Items
    // ------------------------------------------------------------------

    function buildItems(data) {
        const wrapper = el("div", "wealther-items");

        wrapper.appendChild(buildItemFilterBar(data));

        // Ranking table
        const sorted = getSortedItems(data);
        const limit = Math.max(1, Number(setting(SETTING.maxRankedItems)) || MAX_RANKED_ITEMS);
        const totalPages = Math.max(1, Math.ceil(sorted.length / limit));
        state.page = Math.min(Math.max(1, state.page), totalPages);
        const start = (state.page - 1) * limit;
        const shown = sorted.slice(start, start + limit);
        const showExclude = isGM && setting(SETTING.perItemExclusion);
        if (shown.length === 0) {
            wrapper.appendChild(el("p", "wealther-empty-note", escapeHtml(L("Items.NoItems"))));
        } else {
            const table = el("table", "wealther-items-table");
            const sortable = setting(SETTING.sortableItemHeaders);
            const hideRarity = setting(SETTING.hideRarityColumn);
            if (hideRarity) table.classList.add("is-rarity-hidden");
            if (hideRarity && state.sortKey === "rarity") {
                state.sortKey = "share";
                state.sortDir = "desc";
            }
            const columns = [
                { id: "rank", label: "Items.Rank" },
                { id: "name", key: "name", label: "Items.Item" },
                { id: "owner", key: "owner", label: "Items.Owner" },
                { id: "type", key: "type", label: "Items.Type" },
                { id: "level", key: "level", label: "Items.Level" },
                ...(hideRarity ? [] : [{ id: "rarity", key: "rarity", label: "Items.Rarity" }]),
                { id: "quantity", key: "quantity", label: "Items.Qty" },
                { id: "copper", key: "copper", label: "Items.Value", className: "wealther-right wealther-value-cell" },
                { id: "share", key: "share", label: "Items.ShareOfParty", className: "wealther-right" },
            ];
            if (showExclude) {
                columns.push({ id: "count", key: "counted", label: "Items.Count", className: "wealther-center" });
            }
            const headerCells = columns
                .map((column) => {
                    const classes = [column.className ?? ""].filter(Boolean).join(" ");
                    const canSort = sortable && !!column.key;
                    const isSorted = canSort && state.sortKey === column.key;
                    const ariaSort = isSorted
                        ? state.sortDir === "asc"
                            ? "ascending"
                            : "descending"
                        : "none";
                    const label =
                        column.id === "count"
                            ? `<i class="fa-solid fa-check" title="${escapeHtml(
                                  L("Items.CountHint"),
                              )}"></i>`
                            : escapeHtml(L(column.label));
                    const icon = !canSort
                        ? ""
                        : isSorted
                          ? `<i class="fa-solid fa-caret-${state.sortDir === "asc" ? "up" : "down"}"></i>`
                          : `<i class="fa-solid fa-sort"></i>`;
                    const content = canSort
                        ? `<button type="button" class="wealther-th-button" data-sort-key="${column.key}">
                               <span class="wealther-th-label">${label}</span>${icon}
                           </button>`
                        : `<span class="wealther-th-static"><span class="wealther-th-label">${label}</span></span>`;
                    return `<th scope="col" class="${classes}" data-col="${column.id}"${
                        canSort ? ` aria-sort="${ariaSort}"` : ""
                    }>${content}<span class="wealther-col-resize" data-col-resize="${column.id}"
                        role="separator" aria-orientation="vertical"
                        title="${escapeHtml(L("Items.ResizeColumn"))}"></span></th>`;
                })
                .join("");
            table.innerHTML = `
                <colgroup>${columns
                    .map((column) => {
                        const width = state.columnWidths[column.id];
                        return `<col data-col="${column.id}"${width ? ` style="width: ${Number(width)}px"` : ""}>`;
                    })
                    .join("")}</colgroup>
                <thead>
                    <tr>${headerCells}</tr>
                </thead>`;
            const tbody = document.createElement("tbody");
            tbody.innerHTML = shown
                .map((item, index) => buildItemRow(item, start + index + 1, data, showExclude))
                .join("");
            table.appendChild(tbody);
            wrapper.appendChild(table);
            wrapper.appendChild(buildPagination(sorted.length, start, shown.length, totalPages));
        }

        return wrapper;
    }

    // ------------------------------------------------------------------
    // History
    // ------------------------------------------------------------------

    /**
     * Format a snapshot timestamp.
     * @param {number} timestamp
     * @param {{ dateOnly?: boolean }} [options]
     * @returns {string}
     */
    function historyDate(timestamp, { dateOnly = false } = {}) {
        const date = new Date(timestamp);
        return dateOnly ? date.toLocaleDateString() : date.toLocaleString();
    }

    /**
     * Format a timestamp for an <input type="datetime-local">.
     * @param {number} timestamp
     * @returns {string}
     */
    function toDateTimeLocal(timestamp) {
        const date = new Date(timestamp);
        const pad = (value) => String(value).padStart(2, "0");
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
            date.getHours(),
        )}:${pad(date.getMinutes())}`;
    }

    /**
     * All history lines: party totals plus optional per-member and
     * per-category series. Old snapshots without the extra data simply
     * contribute no points to those lines.
     * @param {Array<object>} history
     * @returns {Array<object>}
     */
    function buildHistorySeries(history, xValue = (entry) => entry.t, pointLabel = null) {
        const makePoint = (entry, value) => ({
            x: xValue(entry),
            y: value,
            ...(pointLabel ? { label: pointLabel(entry) } : {}),
        });
        const series = [
            {
                // The party line lives in the Members group as its first,
                // default-disabled entry.
                key: "total",
                group: "member",
                defaultEnabled: false,
                label: L("History.Series.Total"),
                color: "#111111",
                points: history.map((entry) => makePoint(entry, entry.total)),
            },
            {
                // Used-up wealth is a consumables/category concept.
                key: "used",
                group: "category",
                label: L("History.Series.UsedUp"),
                color: usedUpColor(),
                points: history.map((entry) => makePoint(entry, entry.used)),
            },
        ];

        const memberActors = new Map((party.members ?? []).map((actor) => [actor.uuid, actor]));
        const memberIds = new Set();
        for (const entry of history) {
            for (const [uuid] of entry.members ?? []) memberIds.add(uuid);
        }
        const memberIdList = [...memberIds];
        const memberColors = distinctMemberColors(memberIdList, memberActors);
        for (const uuid of memberIdList) {
            const points = [];
            for (const entry of history) {
                const found = (entry.members ?? []).find(([id]) => id === uuid);
                if (found) points.push(makePoint(entry, found[1]));
            }
            if (points.length === 0) continue;
            const actor = memberActors.get(uuid);
            series.push({
                key: `member:${uuid}`,
                group: "member",
                label: actor?.name ?? uuid.split(".").at(-1) ?? uuid,
                color: memberColors.get(uuid) ?? subcategoryColor(uuid),
                points,
            });
        }

        const categoryKeys = new Set();
        for (const entry of history) {
            for (const key of Object.keys(entry.categories ?? {})) categoryKeys.add(key);
        }
        for (const key of categoryKeys) {
            const points = [];
            for (const entry of history) {
                const value = entry.categories?.[key];
                if (value !== undefined) points.push(makePoint(entry, value));
            }
            if (points.length === 0) continue;
            // The baseline zero-fills every known category; don't clutter the
            // legend with categories that never held any wealth.
            if (points.every((point) => point.y === 0)) continue;
            series.push({
                key: `category:${key}`,
                group: "category",
                label: categoryLabel(key),
                color: categoryColor(key),
                points,
            });
        }
        return series;
    }

    /**
     * Grouped, clickable history legend.
     * @param {Array<object>} allSeries
     * @param {Set<string>} enabled
     * @returns {HTMLElement}
     */
    function buildHistoryLegend(allSeries, enabled) {
        const legend = el("div", "wealther-history-legend");
        const groups = [
            ["member", "History.Legend.Members"],
            ["guideline", "History.Legend.Guideline"],
            ["category", "History.Legend.Categories"],
        ];
        for (const [group, labelKey] of groups) {
            const entries = allSeries.filter((entry) => entry.group === group);
            if (entries.length === 0) continue;
            const row = el("div", "wealther-history-legend-group");
            const groupButton = document.createElement("button");
            groupButton.type = "button";
            groupButton.className = "wealther-history-legend-label";
            groupButton.dataset.historySeriesGroup = group;
            groupButton.dataset.historyGroupKeys = entries.map((entry) => entry.key).join("\u0000");
            groupButton.textContent = L(labelKey);
            groupButton.title = L("History.Legend.ToggleGroup");
            row.appendChild(groupButton);
            for (const entry of entries) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = `wealther-history-series-toggle${
                    enabled.has(entry.key) ? " is-active" : ""
                }`;
                button.dataset.historySeries = entry.key;
                button.title = entry.label;
                button.innerHTML = `<span class="wealther-legend-dot" style="background: ${
                    entry.color
                }"></span>${escapeHtml(entry.label)}`;
                row.appendChild(button);
            }
            legend.appendChild(row);
        }
        return legend;
    }

    function buildHistory(data) {
        const wrapper = el("div", "wealther-history");
        const history = readHistory(party);
        const historyPrefs = historyOptions(party);
        const xpAxisAvailable = history.some((entry) => entry.xp?.m > 0);
        const storedMode = setting(SETTING.historyXAxisMode);
        const axisMode = ["date", "session", "xp"].includes(storedMode) ? storedMode : "session";
        // The continuous XP guideline needs the XP axis, so it implies it.
        const xpRequested = axisMode === "xp";
        const useXpAxis = xpRequested && xpAxisAvailable;

        // Sessions compress week-long idle gaps into one slot. Inactive
        // snapshots (lone GM prep, no wealth change) don't start a session.
        const sessions = !useXpAxis && axisMode === "session" ? buildSessions(history) : [];
        const useSessionAxis = sessions.length > 0;
        const sessionX = new Map();
        if (useSessionAxis) {
            sessions.forEach((session, index) => {
                const span = session.end - session.start;
                for (const entry of session.entries) {
                    const fraction = span > 0 ? (entry.t - session.start) / span : 0.5;
                    sessionX.set(entry.t, index + 0.05 + fraction * 0.9);
                }
            });
        }

        // XP axis counts completed levels: L0 is the start of level 1.
        const xValue = (entry) =>
            useXpAxis
                ? Math.max(0, (entry.xp?.f ?? entry.lvl) - 1)
                : useSessionAxis
                  ? (sessionX.get(entry.t) ?? 0)
                  : entry.t;

        // One point per x value keeps XP-mode lines from zig-zagging.
        const chartHistory = useSessionAxis
            ? history.filter((entry) => sessionX.has(entry.t))
            : useXpAxis
              ? (() => {
                    const byX = new Map();
                    for (const entry of history) byX.set(xValue(entry), entry);
                    return [...byX.values()].sort((a, b) => xValue(a) - xValue(b));
                })()
              : history;

        const header = el("div", "wealther-history-header");
        header.appendChild(el("h3", "wealther-section-title", escapeHtml(L("History.Title"))));
        const actions = el("div", "wealther-history-actions");
        if (isGM) {
            const record = document.createElement("button");
            record.type = "button";
            record.className = "wealther-button";
            record.dataset.historyRecord = "";
            record.innerHTML = `<i class="fa-solid fa-camera"></i> ${escapeHtml(L("History.Record"))}`;
            actions.appendChild(record);

            const hasBaseline = history.some((entry) => entry.baseline);
            const baseline = document.createElement("button");
            baseline.type = "button";
            baseline.className = "wealther-button";
            baseline.dataset.historyBaseline = "";
            baseline.innerHTML = `<i class="fa-solid fa-flag"></i> ${escapeHtml(
                hasBaseline ? L("History.UpdateBaseline") : L("History.AddBaseline"),
            )}`;
            actions.appendChild(baseline);

            const clear = document.createElement("button");
            clear.type = "button";
            clear.className = "wealther-button";
            clear.dataset.historyClear = "";
            clear.disabled = history.length === 0;
            clear.innerHTML = `<i class="fa-solid fa-trash"></i> ${escapeHtml(L("History.Clear"))}`;
            actions.appendChild(clear);
        }
        header.appendChild(actions);
        wrapper.appendChild(header);

        if (history.length === 0) {
            wrapper.appendChild(el("p", "wealther-empty-note", escapeHtml(L("History.Empty"))));
            return wrapper;
        }

        const allSeries = buildHistorySeries(
            chartHistory,
            xValue,
            // Session positions are compressed, so keep each snapshot's real
            // date in its hover info instead of the session-start date.
            useSessionAxis ? (entry) => historyDate(entry.t) : null,
        );
        // Default: only the actual member lines (the party line is disabled).
        // With no members at all, fall back to the party line so the chart is
        // not empty.
        const memberLines = allSeries
            .filter((entry) => entry.group === "member" && entry.defaultEnabled !== false)
            .map((entry) => entry.key);
        const defaultEnabled = memberLines.length > 0 ? memberLines : ["total"];
        root._historyDefaultSeries = defaultEnabled;
        const enabled = new Set(state.enabledHistorySeries ?? defaultEnabled);
        const visibleSeries = allSeries.filter((entry) => enabled.has(entry.key));

        // The guideline is static per level, so show it as background bands
        // instead of pretending it changes over time. Consecutive snapshots
        // of the same level are merged into one labelled band.
        const guidelineOptions = {
            mode: data.guidelineMode,
            boost: data.options.guidelineBoost,
            formula: data.options.guidelineFormula,
            table: data.options.guidelineTable,
        };

        // Static reference lines: the guideline for every party level at the
        // current party size. These are unrelated to the stored snapshots.
        const referenceLines = [];
        for (let lvl = 1; lvl <= 20; lvl++) {
            const raw = expectedPartyWealth(lvl, data.partySize, guidelineOptions).expected;
            // Keep the exact guideline value for the level reference lines.
            referenceLines.push({
                y: raw * 100,
                label: `L${lvl}`,
                title: F("History.BandTitle", { level: lvl, value: formatGp(raw) }),
                emphasis: lvl === data.level,
            });
        }

        // Continuous guideline interpolated by XP, only on the XP axis and
        // only when both XP display settings are enabled.
        const showXpGuidelineLine = useXpAxis;
        let xpGuideline = null;
        let memberGuideline = null;
        if (showXpGuidelineLine) {
            const values = chartHistory.map(xValue);
            // Stop at the current XP progress: never extend the axis into the
            // next level just because the guideline line continues there.
            const max = Math.min(20, Math.max(0, Math.max(...values)));
            const points = [];
            const memberPoints = [];
            const divisor = Math.max(1, data.partySize);
            const pushPoint = (progress) => {
                const whole = Math.floor(progress);
                const fraction = progress - whole;
                const before = expectedPartyWealth(whole, data.partySize, guidelineOptions).expected;
                const at = expectedPartyWealth(
                    Math.min(20, whole + 1),
                    data.partySize,
                    guidelineOptions,
                ).expected;
                const value = before + fraction * (at - before);
                points.push({
                    x: progress,
                    y: value * 100,
                    label: F("History.XpGuidelinePoint", {
                        xp: Math.round(fraction * (data.xp.max || 0)),
                        max: Math.round(data.xp.max || 0),
                        value: formatGp(value),
                        level: `L${progress.toFixed(1)}`,
                    }),
                });
                // Member share is simply the party guideline divided by size.
                memberPoints.push({ x: progress, y: (value / divisor) * 100 });
            };
            for (let progress = 0; progress < max; progress += 0.1) pushPoint(progress);
            pushPoint(max);
            xpGuideline = {
                key: "xp-guideline",
                group: "guideline",
                label: L("History.Series.XpGuideline"),
                color: "#009E73",
                points,
                dashed: true,
                strokeWidth: 1.4,
                excludeOverlap: true,
            };
            memberGuideline = {
                key: "xp-member-guideline",
                group: "guideline",
                label: L("History.Series.XpMemberGuideline"),
                color: "#CC79A7",
                points: memberPoints,
                dashed: true,
                strokeWidth: 1.4,
                excludeOverlap: true,
            };
        }

        // Both are normal legend lines, but start disabled.
        if (xpGuideline || memberGuideline) {
            allSeries.unshift(...[xpGuideline, memberGuideline].filter(Boolean));
        }
        const chartSeries = allSeries.filter((entry) => enabled.has(entry.key));

        wrapper.appendChild(
            lineChart(chartSeries, {
                formatX: useXpAxis
                    ? (value) => `L${Number(value).toFixed(1).replace(/\.0$/, "")}`
                    : useSessionAxis
                      ? (value) => {
                            const session = sessions[Math.floor(value)];
                            return session ? historyDate(session.start, { dateOnly: true }) : "";
                        }
                      : (timestamp) => historyDate(timestamp, { dateOnly: true }),
                xTicks: useSessionAxis ? sessions.map((_, index) => index + 0.5) : null,
                // Only the helper labels snap to 100 gp; the guideline and
                // wealth lines keep their exact values and positions.
                formatY: (copper) => formatCopperAsGp(Math.round(copper / 10_000) * 10_000),
                // Point hovers keep the exact value; only axis labels snap.
                formatPointY: (copper) => formatCopperAsGp(copper),
                referenceLines,
            }),
        );
        wrapper.appendChild(buildHistoryLegend(allSeries, enabled));
        const hintRow = el("div", "wealther-history-hint-row");
        hintRow.appendChild(el("p", "wealther-note wealther-muted", escapeHtml(L("History.GuidelineBands"))));
        const axisHint = useXpAxis
            ? L("History.XpAxisActive")
            : useSessionAxis
              ? L("History.SessionAxisActive")
              : xpRequested
                ? L("History.XpAxisUnavailable")
                : axisMode === "session"
                  ? L("History.SessionAxisUnavailable")
                  : "";
        if (axisHint) {
            hintRow.appendChild(el("p", "wealther-note wealther-muted", escapeHtml(axisHint)));
        }

        const hintOptions = el("div", "wealther-history-hint-options");
        if (isGM) {
            const compressionToggle = document.createElement("label");
            compressionToggle.className = "wealther-history-option";
            compressionToggle.title = L("History.CompressHint");
            compressionToggle.innerHTML = `<input type="checkbox" data-history-compress ${
                historyPrefs.compress ? "checked" : ""
            } /> <span>${escapeHtml(L("History.Compress"))}</span>`;
            hintOptions.appendChild(compressionToggle);
        }
        const snapshotInfo = el(
            "span",
            "wealther-note wealther-muted wealther-history-snapshots",
            escapeHtml(F("History.SnapshotsOf", { count: history.length, limit: historyLimit() })),
        );
        snapshotInfo.title = L("History.SnapshotsHint");
        hintOptions.appendChild(snapshotInfo);
        // Info first, then the compression/snapshot row directly above the table.
        wrapper.appendChild(hintRow);
        wrapper.appendChild(hintOptions);

        const hasXp = history.some((entry) => entry.xp?.m > 0);
        const table = el("table", "wealther-history-table");
        table.innerHTML = `
            <thead>
                <tr>
                    <th scope="col">${escapeHtml(L("History.Table.Date"))}</th>
                    <th scope="col">${escapeHtml(L("History.Table.Level"))}</th>
                    ${hasXp ? `<th scope="col">${escapeHtml(L("History.Table.Xp"))}</th>` : ""}
                    <th scope="col">${escapeHtml(L("History.Table.Size"))}</th>
                    <th scope="col" class="wealther-right">${escapeHtml(L("History.Table.Wealth"))}</th>
                    <th scope="col" class="wealther-right">${escapeHtml(L("History.Table.Guideline"))}</th>
                    <th scope="col" class="wealther-right">${escapeHtml(L("History.Table.Ratio"))}</th>
                    <th scope="col" class="wealther-right">${escapeHtml(L("History.Table.UsedUp"))}</th>
                    ${isGM ? "<th scope=\"col\"></th>" : ""}
                </tr>
            </thead>`;
        const tbody = document.createElement("tbody");
        tbody.innerHTML = [...history]
            .reverse()
            .map((entry) => {
                const ratio =
                    entry.expected > 0
                        ? `${Math.round((entry.total / entry.expected) * 100)}%`
                        : "–";
                const dateCell = entry.baseline
                    ? `<td><input type="datetime-local" class="wealther-history-date-input"
                          data-history-date="${entry.t}" value="${toDateTimeLocal(entry.t)}" /></td>`
                    : `<td>${escapeHtml(historyDate(entry.t))}</td>`;
                return `<tr>
                    ${dateCell}
                    <td>${entry.lvl}</td>
                    ${
                        hasXp
                            ? `<td>${entry.xp ? `${Math.round(entry.xp.v)} / ${Math.round(entry.xp.m)}` : "–"}</td>`
                            : ""
                    }
                    <td>${entry.size}</td>
                    <td class="wealther-right">${escapeHtml(formatCopperAsGp(entry.total))}</td>
                    <td class="wealther-right">${escapeHtml(formatCopperAsGp(entry.expected))}</td>
                    <td class="wealther-right">${ratio}</td>
                    <td class="wealther-right">${escapeHtml(formatCopperAsGp(entry.used))}</td>
                    ${
                        isGM
                            ? `<td class="wealther-center"><button type="button" class="wealther-history-delete"
                                  data-history-delete="${entry.t}" title="${escapeHtml(L("History.Delete"))}">
                                  <i class="fa-solid fa-trash"></i></button></td>`
                            : ""
                    }
                </tr>`;
            })
            .join("");
        table.appendChild(tbody);
        wrapper.appendChild(table);
        return wrapper;
    }

    /**
     * Page controls for the item table.
     * @param {number} total Total number of rows
     * @param {number} start Index of the first shown row
     * @param {number} shownCount Number of rows on this page
     * @param {number} totalPages
     * @returns {HTMLElement}
     */
    function buildPagination(total, start, shownCount, totalPages) {
        const container = el("div", "wealther-pagination");
        const button = (action, icon, label, disabled) => `
            <button type="button" class="wealther-page-button" data-page="${action}"
                ${disabled ? "disabled" : ""} title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">
                <i class="fa-solid ${icon}"></i>
            </button>`;
        container.innerHTML = `
            ${button("first", "fa-angles-left", L("Items.Page.First"), state.page <= 1)}
            ${button("prev", "fa-angle-left", L("Items.Page.Previous"), state.page <= 1)}
            <span class="wealther-page-indicator">${escapeHtml(
                F("Items.PageOf", { page: state.page, pages: totalPages }),
            )}</span>
            ${button("next", "fa-angle-right", L("Items.Page.Next"), state.page >= totalPages)}
            ${button("last", "fa-angles-right", L("Items.Page.Last"), state.page >= totalPages)}
            <span class="wealther-muted wealther-page-range">${escapeHtml(
                F("Items.PageRange", { start: start + 1, end: start + shownCount, total }),
            )}</span>`;
        return container;
    }

    /**
     * Whether a chip of the given kind is active.
     * @param {"type"|"owner"|"rarity"} kind
     * @param {string} value
     * @returns {boolean}
     */
    function isItemFilterActive(kind, value) {
        const list =
            kind === "type" ? state.typeFilter : kind === "owner" ? state.ownerFilter : state.rarityFilter;
        return list.includes(value);
    }

    /**
     * The Items-tab toolbar: search, one filter panel and a clear button.
     * @param {object} data
     * @returns {HTMLElement}
     */
    function buildItemFilterBar(data) {
        const bar = el("div", "wealther-items-filter");

        // Search with a leading icon and an inline clear button.
        const searchWrap = el("div", "wealther-search");
        const searchIcon = document.createElement("i");
        searchIcon.className = "fa-solid fa-magnifying-glass";
        const search = document.createElement("input");
        // Plain text input: no browser-provided search "X" inside the box.
        search.type = "text";
        search.inputMode = "search";
        search.dataset.itemSearch = "";
        search.placeholder = L("Items.SearchPlaceholder");
        search.value = state.search;
        searchWrap.append(searchIcon, search);
        bar.appendChild(searchWrap);

        // Ignore used-up, counted status and coins stay outside the filter popover.
        const ignoreToggle = document.createElement("label");
        ignoreToggle.className = `wealther-quick-toggle${state.showUsedUp ? " is-active" : ""}`;
        ignoreToggle.title = L("Items.ShowUsedUpHint");
        ignoreToggle.innerHTML = `<input type="checkbox" data-show-used-up ${
            state.showUsedUp ? "checked" : ""
        } />
            <span>${escapeHtml(L("Items.ShowUsedUp"))}</span>`;
        bar.appendChild(ignoreToggle);

        const countedGroup = el("div", "wealther-counted-toggle");
        countedGroup.title = L("Items.Counted");
        for (const mode of ["all", "counted", "uncounted"]) {
            const option = document.createElement("button");
            option.type = "button";
            option.className = `wealther-option-chip${state.countedFilter === mode ? " is-active" : ""}`;
            option.dataset.countedOption = mode;
            const label = L(
                mode === "counted"
                    ? "Items.CountedFilter.CountedShort"
                    : mode === "uncounted"
                      ? "Items.CountedFilter.UncountedShort"
                      : "Items.CountedFilter.AllShort",
            );
            option.title = label;
            option.setAttribute("aria-label", label);
            option.textContent = label;
            countedGroup.appendChild(option);
        }
        bar.appendChild(countedGroup);

        const coinToggle = document.createElement("label");
        coinToggle.className = `wealther-quick-toggle${state.hideCoins ? "" : " is-active"}`;
        coinToggle.title = L("Items.ShowCoins");
        coinToggle.innerHTML = `<input type="checkbox" data-show-coins ${state.hideCoins ? "" : "checked"} />
            <span>${escapeHtml(L("Items.ShowCoins"))}</span>
            <i class="fa-solid fa-coins"></i>`;
        bar.appendChild(coinToggle);

        const { types, owners, rarities } = getFilterOptions(data);
        // Hiding coins is the default, so it only counts as a filter when the
        // user changes that default (i.e. shows coins).
        const activeCount =
            state.typeFilter.length +
            state.ownerFilter.length +
            state.rarityFilter.length +
            (state.hideCoins ? 0 : 1) +
            (state.showUsedUp ? 1 : 0) +
            (state.countedFilter !== "all" ? 1 : 0) +
            (state.search ? 1 : 0);

        const panel = document.createElement("details");
        panel.className = "wealther-filter-panel";
        panel.dataset.filterPanel = "";
        panel.open = state.filterPanelOpen;
        const summary = document.createElement("summary");
        summary.className = "wealther-filter-toggle";
        summary.innerHTML = `<i class="fa-solid fa-filter"></i> ${escapeHtml(L("Items.Filters"))}${
            activeCount > 0 ? ` <span class="wealther-filter-badge">${activeCount}</span>` : ""
        }`;
        panel.appendChild(summary);

        const body = el("div", "wealther-filter-panel-body");
        const section = (label, kind, entries) => {
            if (entries.length === 0) return;
            const field = el("section", "wealther-filter-section");
            field.dataset.filterSection = kind;
            field.appendChild(el("h4", "wealther-filter-heading", escapeHtml(label)));
            const chips = el("div", "wealther-filter-chips");
            for (const [value, text] of entries) {
                const chip = document.createElement("button");
                chip.type = "button";
                chip.className = `wealther-filter-chip${isItemFilterActive(kind, value) ? " is-active" : ""}`;
                chip.dataset.filterKind = kind;
                chip.dataset.filterValue = value;
                chip.textContent = text;
                chips.appendChild(chip);
            }
            field.appendChild(chips);
            body.appendChild(field);
        };
        section(L("Items.Filter.Type"), "type", types.map((type) => [type, itemTypeLabel(type)]));
        section(L("Items.Filter.Owner"), "owner", owners);
        section(
            L("Items.Filter.Rarity"),
            "rarity",
            rarities.map((rarity) => [rarity, rarity.charAt(0).toUpperCase() + rarity.slice(1)]),
        );

        panel.appendChild(body);
        bar.appendChild(panel);

        // Small clear button between the search field and the filter toggle.
        const clear = document.createElement("button");
        clear.type = "button";
        clear.className = "wealther-filter-clear";
        clear.dataset.clearItemFilters = "";
        clear.title = L("Items.ClearFilters");
        clear.innerHTML = `<i class="fa-solid fa-xmark"></i>`;
        clear.disabled = activeCount === 0;
        bar.insertBefore(clear, panel);
        return bar;
    }

    /**
     * All item table filters combined.
     * @param {object} data
     * @returns {object[]}
     */
    function applyItemFilters(data) {
        let result = data.items;
        if (state.hideCoins) result = result.filter((item) => !item.isCurrency);
        if (!state.showUsedUp) result = result.filter((item) => !item.usedUp);
        if (state.countedFilter === "counted") result = result.filter((item) => item.counted);
        else if (state.countedFilter === "uncounted") result = result.filter((item) => !item.counted);
        if (state.typeFilter.length > 0) {
            result = result.filter((item) => state.typeFilter.includes(item.type));
        }
        if (state.ownerFilter.length > 0) {
            result = result.filter((item) => state.ownerFilter.includes(item.ownerUuid));
        }
        if (state.rarityFilter.length > 0) {
            result = result.filter((item) => state.rarityFilter.includes(item.rarity));
        }
        const query = state.search.trim().toLowerCase();
        if (query) result = result.filter((item) => String(item.name).toLowerCase().includes(query));
        return result;
    }

    /**
     * Sort item rows by the active header. Text columns sort alphabetically,
     * numeric columns numerically; the direction toggles on header click.
     * @param {object[]} items
     * @param {object} data
     * @returns {object[]}
     */
    function sortItems(items, data) {
        const direction = state.sortDir === "asc" ? 1 : -1;
        const total = data.totalCopper;
        const value = (item) => {
            switch (state.sortKey) {
                case "name":
                    return (item.name ?? "").toLocaleLowerCase();
                case "owner":
                    return `${item.ownerType ?? ""} ${item.owner ?? ""}`.toLocaleLowerCase();
                case "ownerType":
                    return item.ownerType ?? "";
                case "type":
                    return itemTypeLabel(item.type).toLocaleLowerCase();
                case "level":
                    return item.level ?? 0;
                case "rarity":
                    return item.rarity ?? "";
                case "quantity":
                    return item.quantity ?? 0;
                case "counted":
                    return item.counted ? 1 : 0;
                case "share":
                    return item.counted && total > 0 ? item.copper / total : 0;
                case "copper":
                default:
                    return item.copper ?? 0;
            }
        };
        return [...items].sort((a, b) => {
            const aValue = value(a);
            const bValue = value(b);
            if (typeof aValue === "string" || typeof bValue === "string") {
                return String(aValue).localeCompare(String(bValue)) * direction;
            }
            return (aValue - bValue) * direction;
        });
    }

    function buildItemRow(item, rank, data, showExclude) {
        const typeLabel = itemTypeLabel(item.type);
        const subLabel = item.subcategory
            ? ` &middot; ${escapeHtml(consumableTypeLabel(item.subcategory))}`
            : "";
        const chips = [];
        if (!item.identified && game.user?.isGM) chips.push(L("Items.Unidentified"));
        if (item.temporary) chips.push(L("Items.Temporary"));
        if (!item.counted) chips.push(L("Items.Excluded"));
        const chipHtml = chips
            .map((chip) => ` <span class="wealther-chip wealther-chip-muted">${escapeHtml(chip)}</span>`)
            .join("");
        const share = item.counted && data.totalCopper > 0 ? (item.copper / data.totalCopper) * 100 : 0;
        const rarity = item.usedUp
            ? "—"
            : item.rarity
              ? item.rarity.charAt(0).toUpperCase() + item.rarity.slice(1)
              : "—";
        const excludeCell =
            showExclude && !item.usedUp
                ? `<td class="wealther-center">
                    <input type="checkbox" data-item-exclude data-owner-uuid="${escapeHtml(item.ownerUuid ?? "")}"
                        data-item-id="${escapeHtml(item.id)}" ${item.counted ? "checked" : ""}
                        title="${escapeHtml(L("Items.CountHint"))}" />
                </td>`
                : showExclude
                  ? `<td></td>`
                  : "";
        const ownerName = item.owner ?? "—";
        const typeFull = `${typeLabel}${item.subcategory ? ` · ${consumableTypeLabel(item.subcategory)}` : ""}`;
        const hideRarity = setting(SETTING.hideRarityColumn);
        const rarityClass = hideRarity
            ? ` rarity-${String(item.rarity ?? "common").replace(/[^a-z0-9-]/gi, "")}`
            : "";
        const rarityCell = hideRarity
            ? ""
            : `<td class="wealther-rarity-cell" title="${escapeHtml(rarity)}">${escapeHtml(rarity)}</td>`;
        const itemUuid = !item.usedUp && item.ownerUuid ? `${item.ownerUuid}.Item.${item.id}` : null;
        const owner = item.ownerUuid
            ? `<button type="button" class="wealther-owner-link" data-actor-uuid="${escapeHtml(
                  item.ownerUuid,
              )}" data-open-inventory${
                  item.usedUp ? "" : ` data-item-id="${escapeHtml(item.id)}"`
              } title="${escapeHtml(`${L("Members.OpenActor")}: ${ownerName}`)}">${escapeHtml(ownerName)}</button>`
            : escapeHtml(ownerName);
        const displayName = item.usedUpAggregate ? L("Items.UsedUpOther") : item.name;
        return `<tr class="${item.counted ? "" : "is-excluded"}">
            <td>${rank}</td>
            <td class="wealther-item-td${itemUuid ? " is-clickable" : ""}"${
                itemUuid ? ` data-item-uuid="${escapeHtml(itemUuid)}"` : ""
            }>
                <div class="wealther-item-cell">
                    <img class="wealther-item-img" src="${escapeHtml(item.img)}" alt="" />
                    <span class="wealther-item-name${rarityClass}" title="${escapeHtml(displayName)}">${escapeHtml(
                        displayName,
                    )}</span>${chipHtml}
                </div>
            </td>
            <td class="wealther-owner-cell">${owner}</td>
            <td class="wealther-type-cell"><span class="wealther-chip wealther-table-filter"
                data-filter-kind="type" data-filter-value="${escapeHtml(item.type)}"
                title="${escapeHtml(typeFull)}">${escapeHtml(typeLabel)}${subLabel}</span></td>
            <td>${item.level || "—"}</td>
            ${rarityCell}
            <td class="wealther-qty-cell">${item.quantity}</td>

            <td class="wealther-right wealther-value-cell" title="${escapeHtml(
                formatCopperAsGp(item.copper),
            )}">${escapeHtml(formatCopperAsGp(item.copper))}</td>
            <td class="wealther-right">${share.toFixed(1)}%</td>
            ${excludeCell}
        </tr>`;
    }

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    async function onRootClick(event) {
        // A resize handle lives inside a sortable header: don't sort on click.
        if (event.target instanceof Element && event.target.closest("[data-col-resize]")) return;
        // The click that follows a drag may land on the header itself.
        if (Date.now() - lastColumnResize < 250) return;

        const guidelineSettings =
            event.target instanceof Element ? event.target.closest("[data-open-guideline-settings]") : null;
        if (guidelineSettings) {
            event.preventDefault();
            event.stopPropagation();
            if (!isGM) return;
            requestSettingHighlight(SETTING.guidelineMode);
            game.settings?.sheet?.render(true);
            return;
        }

        // Only nav buttons carry .wealther-nav-link; panels also have
        // data-wtab, so scoping prevents inner clicks from matching the tab
        // switch and short-circuiting the handlers below.
        const tabButton =
            event.target instanceof Element ? event.target.closest(".wealther-nav-link[data-wtab]") : null;
        if (tabButton && root.contains(tabButton)) {
            const tab = tabButton.dataset.wtab;
            if (tab !== state.activeTab) {
                state.activeTab = tab;
                const needsItems = tab === "items" || (tab === "overview" && !!state.drilldown);
                render({ recompute: needsItems && lastData?.hasItems === false });
                context.onTabChange?.(tab);
            }
            return;
        }

        const drilldownBack =
            event.target instanceof Element ? event.target.closest("[data-drilldown-back]") : null;
        if (drilldownBack) {
            goBackDrilldown();
            render({ recompute: false });
            return;
        }

        // Inside the consumables drill-down, the used-up slice opens the
        // per-player used-up view.
        const usedUpSlice =
            event.target instanceof Element ? event.target.closest('[data-category^="used-up-"]') : null;
        if (
            usedUpSlice &&
            state.drilldown?.kind === "category" &&
            state.drilldown?.key === "consumables"
        ) {
            pushDrilldown({ kind: "consumable", key: "used-up" });
            render({ recompute: false });
            return;
        }

        // In the used-up view, clicking an owner narrows to that owner's
        // consumed items.
        const usedUpOwner =
            event.target instanceof Element ? event.target.closest("[data-used-up-owner]") : null;
        if (
            usedUpOwner &&
            state.drilldown?.kind === "consumable" &&
            state.drilldown?.key === "used-up"
        ) {
            state.drilldownOwner = usedUpOwner.dataset.usedUpOwner;
            render({ recompute: false });
            return;
        }

        const consumableTarget =
            event.target instanceof Element ? event.target.closest("[data-consumable]") : null;
        if (consumableTarget && !state.drilldown) {
            pushDrilldown({ kind: "consumable", key: consumableTarget.dataset.consumable });
            render({ recompute: lastData?.hasItems === false });
            return;
        }

        const categoryTarget = event.target instanceof Element ? event.target.closest("[data-category]") : null;
        if (categoryTarget && !state.drilldown) {
            pushDrilldown({ kind: "category", key: categoryTarget.dataset.category });
            render({ recompute: lastData?.hasItems === false });
            return;
        }

        const legendSortDirection =
            event.target instanceof Element ? event.target.closest("[data-legend-sort-dir]") : null;
        if (legendSortDirection) {
            state.legendSortDir = state.legendSortDir === "asc" ? "desc" : "asc";
            render({ recompute: false });
            return;
        }

        const usedUpDelete =
            event.target instanceof Element ? event.target.closest("[data-used-up-delete]") : null;
        if (usedUpDelete) {
            event.stopPropagation();
            if (!isGM) return;
            const ownerUuid = usedUpDelete.dataset.ownerUuid ?? "";
            const actor =
                [...(party.members ?? []), party].find((entry) => entry.uuid === ownerUuid) ??
                fromUuidSync(ownerUuid);
            if (!actor) return;
            try {
                await deleteConsumedEntry(actor, usedUpDelete.dataset.usedUpDelete);
                render();
            } catch (error) {
                console.error("Wealther | Failed to delete a consumed item", error);
                ui.notifications?.error(L("Overview.UsedUpDrilldown.SaveError"));
            }
            return;
        }

        const usedUpClear =
            event.target instanceof Element ? event.target.closest("[data-used-up-clear]") : null;
        if (usedUpClear) {
            event.stopPropagation();
            if (!isGM) return;
            const confirmed = foundry.applications?.api?.DialogV2?.confirm
                ? await foundry.applications.api.DialogV2.confirm({
                      window: { title: L("Overview.UsedUpDrilldown.ClearTitle") },
                      content: `<p>${escapeHtml(L("Overview.UsedUpDrilldown.ClearConfirm"))}</p>`,
                  })
                : window.confirm(L("Overview.UsedUpDrilldown.ClearConfirm"));
            if (!confirmed) return;
            try {
                await resetTrackedConsumedWealth([...(party.members ?? []), party]);
                render();
            } catch (error) {
                console.error("Wealther | Failed to clear tracked consumption", error);
                ui.notifications?.error(L("Overview.UsedUpDrilldown.SaveError"));
            }
            return;
        }

        const historyGroupToggle =
            event.target instanceof Element ? event.target.closest("[data-history-series-group]") : null;
        if (historyGroupToggle) {
            event.stopPropagation();
            const keys = String(historyGroupToggle.dataset.historyGroupKeys ?? "")
                .split("\u0000")
                .filter(Boolean);
            const enabled = new Set(
                state.enabledHistorySeries ?? root._historyDefaultSeries ?? DEFAULT_HISTORY_SERIES,
            );
            const allEnabled = keys.length > 0 && keys.every((key) => enabled.has(key));
            for (const key of keys) {
                if (allEnabled) enabled.delete(key);
                else enabled.add(key);
            }
            state.enabledHistorySeries = [...enabled];
            render({ recompute: false });
            return;
        }

        const historySeriesToggle =
            event.target instanceof Element ? event.target.closest("[data-history-series]") : null;
        if (historySeriesToggle) {
            event.stopPropagation();
            const key = historySeriesToggle.dataset.historySeries;
            const enabled = new Set(
                state.enabledHistorySeries ?? root._historyDefaultSeries ?? DEFAULT_HISTORY_SERIES,
            );
            if (enabled.has(key)) enabled.delete(key);
            else enabled.add(key);
            state.enabledHistorySeries = [...enabled];
            render({ recompute: false });
            return;
        }

        const historyBaseline =
            event.target instanceof Element ? event.target.closest("[data-history-baseline]") : null;
        if (historyBaseline) {
            event.stopPropagation();
            if (!isGM) return;
            try {
                await updateBaseline(
                    party,
                    lastData?.partySize ?? party.members?.length ?? 0,
                    (lastData?.members ?? []).map((member) => member.actor.uuid),
                );
                render({ recompute: false });
            } catch (error) {
                console.error("Wealther | Failed to update the baseline snapshot", error);
                ui.notifications?.error(L("History.SaveError"));
            }
            return;
        }

        const historyRecord =
            event.target instanceof Element ? event.target.closest("[data-history-record]") : null;
        if (historyRecord) {
            event.stopPropagation();
            if (!isGM || !lastData) return;
            historyRecord.disabled = true;
            try {
                await addSnapshot(party, snapshotFromData(lastData));
                render({ recompute: false });
            } catch (error) {
                console.error("Wealther | Failed to record a wealth snapshot", error);
                ui.notifications?.error(L("History.SaveError"));
            } finally {
                historyRecord.disabled = false;
            }
            return;
        }

        const historyDelete =
            event.target instanceof Element ? event.target.closest("[data-history-delete]") : null;
        if (historyDelete) {
            event.stopPropagation();
            if (!isGM) return;
            try {
                await removeSnapshot(party, Number(historyDelete.dataset.historyDelete));
                render({ recompute: false });
            } catch (error) {
                console.error("Wealther | Failed to delete a wealth snapshot", error);
                ui.notifications?.error(L("History.SaveError"));
            }
            return;
        }

        const historyClear =
            event.target instanceof Element ? event.target.closest("[data-history-clear]") : null;
        if (historyClear) {
            event.stopPropagation();
            if (!isGM) return;
            const confirmed = foundry.applications?.api?.DialogV2?.confirm
                ? await foundry.applications.api.DialogV2.confirm({
                      window: { title: L("History.ClearTitle") },
                      content: `<p>${escapeHtml(L("History.ClearConfirm"))}</p>`,
                  })
                : window.confirm(L("History.ClearConfirm"));
            if (!confirmed) return;
            try {
                await clearHistory(party);
                render({ recompute: false });
            } catch (error) {
                console.error("Wealther | Failed to clear wealth history", error);
                ui.notifications?.error(L("History.SaveError"));
            }
            return;
        }

        const filterChip = event.target instanceof Element ? event.target.closest("[data-filter-kind]") : null;
        if (filterChip) {
            const kind = filterChip.dataset.filterKind;
            const value = filterChip.dataset.filterValue;
            const list =
                kind === "type" ? state.typeFilter : kind === "owner" ? state.ownerFilter : state.rarityFilter;
            const index = list.indexOf(value);
            if (index >= 0) list.splice(index, 1);
            else list.push(value);
            state.page = 1;
            // Keep the filter panel exactly as it was: clicking a type chip in
            // the table must not force the panel open.
            render({ recompute: false });
            return;
        }

        const countedOption =
            event.target instanceof Element ? event.target.closest("[data-counted-option]") : null;
        if (countedOption) {
            state.countedFilter = countedOption.dataset.countedOption;
            state.page = 1;
            render({ recompute: false });
            return;
        }

        const clearFilters =
            event.target instanceof Element ? event.target.closest("[data-clear-item-filters]") : null;
        if (clearFilters) {
            state.typeFilter = [];
            state.ownerFilter = [];
            state.rarityFilter = [];
            state.search = "";
            state.hideCoins = true;
            state.showUsedUp = false;
            state.countedFilter = "all";
            state.page = 1;
            render({ recompute: false });
            return;
        }

        const sortHeader = event.target instanceof Element ? event.target.closest("[data-sort-key]") : null;
        if (sortHeader) {
            const key = sortHeader.dataset.sortKey;
            if (state.sortKey === key) {
                state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
            } else {
                state.sortKey = key;
                state.sortDir = ["name", "owner", "ownerType", "type", "rarity"].includes(key) ? "asc" : "desc";
            }
            state.page = 1;
            render({ recompute: false });
            return;
        }

        const pageButton = event.target instanceof Element ? event.target.closest("[data-page]") : null;
        if (pageButton && !pageButton.disabled) {
            const action = pageButton.dataset.page;
            if (action === "first") state.page = 1;
            else if (action === "prev") state.page = Math.max(1, state.page - 1);
            else if (action === "next") state.page += 1;
            else if (action === "last") state.page = Number.MAX_SAFE_INTEGER;
            render({ recompute: false });
            return;
        }

        const itemLink = event.target instanceof Element ? event.target.closest("[data-item-uuid]") : null;
        if (itemLink) {
            event.preventDefault();
            event.stopPropagation();
            const item = fromUuidSync(itemLink.dataset.itemUuid);
            item?.sheet?.render(true);
            return;
        }

        const actorLink = event.target instanceof Element ? event.target.closest("[data-actor-uuid]") : null;
        if (actorLink) {
            event.preventDefault();
            event.stopPropagation();
            const actor = fromUuidSync(actorLink.dataset.actorUuid);
            if (actorLink.hasAttribute("data-open-inventory")) {
                // Party-owned items live in this sheet's Stash tab. Switch the
                // existing sheet instead of force-rendering it onto itself.
                const host = root.closest("form");
                const stashTab = host?.querySelector(
                    'nav.sub-nav a[data-tab="inventory"], nav a[data-tab="inventory"]',
                );
                if (actor?.uuid === party.uuid && stashTab) {
                    stashTab.click();
                    const itemId = actorLink.dataset.itemId;
                    if (itemId) {
                        scheduleFrame(() => {
                            const row = host.querySelector(`li[data-item-id="${CSS.escape(itemId)}"]`);
                            if (row) {
                                scrollElementIntoView(row);
                                glowElement(row);
                            }
                        });
                    }
                    return;
                }

                if (actorLink.dataset.itemId) requestItemFocus(actor, actorLink.dataset.itemId);
                actor?.sheet?.render(true, { tab: "inventory" });
            } else {
                actor?.sheet?.render(true);
            }
            return;
        }
    }

    /**
     * Double-clicking a resize handle restores that column's default width.
     * @param {MouseEvent} event
     */
    function onRootDoubleClick(event) {
        const handle = event.target instanceof Element ? event.target.closest("[data-col-resize]") : null;
        if (!handle) return;
        event.preventDefault();
        event.stopPropagation();
        delete state.columnWidths[handle.dataset.colResize];
        render({ recompute: false });
    }

    /**
     * Start dragging a column resize handle. Widths live in the dashboard
     * state so they survive re-renders.
     * @param {PointerEvent} event
     */
    function onRootPointerDown(event) {
        if (event.button !== 0) return;
        const handle = event.target instanceof Element ? event.target.closest("[data-col-resize]") : null;
        if (!handle) return;
        event.preventDefault();
        event.stopPropagation();

        const colId = handle.dataset.colResize;
        const th = handle.closest("th");
        const table = handle.closest("table");
        const col = table?.querySelector(`col[data-col="${CSS.escape(colId)}"]`);
        if (!colId || !th || !col) return;

        const startX = event.clientX;
        const startWidth =
            th.getBoundingClientRect().width || Number.parseFloat(col.style.width) || th.offsetWidth || 80;
        // Measure the table once; only the dragged column changes during the drag.
        const tableWidth = table.getBoundingClientRect().width;
        const otherWidth = [...table.querySelectorAll("th")].reduce(
            (sum, header) => (header === th ? sum : sum + header.getBoundingClientRect().width),
            0,
        );
        const maxWidth = Math.max(40, tableWidth - otherWidth);
        let pendingX = null;
        let frame = null;
        document.body.classList.add("wealther-col-resizing");

        const applyWidth = (clientX) => {
            const width = Math.max(40, Math.min(maxWidth, Math.round(startWidth + clientX - startX)));
            state.columnWidths[colId] = width;
            col.style.width = `${width}px`;
        };
        const onMove = (moveEvent) => {
            if (moveEvent.buttons === 0) {
                onEnd();
                return;
            }
            pendingX = moveEvent.clientX;
            if (frame !== null) return;
            frame = scheduleFrame(() => {
                frame = null;
                if (pendingX !== null) applyWidth(pendingX);
            });
        };
        const onEnd = () => {
            if (frame !== null) cancelFrame(frame);
            frame = null;
            if (pendingX !== null) applyWidth(pendingX);
            pendingX = null;
            lastColumnResize = Date.now();
            document.removeEventListener("pointermove", onMove);
            document.removeEventListener("pointerup", onEnd);
            document.removeEventListener("pointercancel", onEnd);
            window.removeEventListener("blur", onEnd);
            document.body.classList.remove("wealther-col-resizing");
        };
        document.addEventListener("pointermove", onMove);
        document.addEventListener("pointerup", onEnd);
        document.addEventListener("pointercancel", onEnd);
        window.addEventListener("blur", onEnd);
    }

    /**
     * Remember which compact filter menu is open across re-renders.
     * @param {Event} event
     */
    function onRootToggle(event) {
        const details = event.target;
        if (!(details instanceof HTMLElement) || !details.matches("details[data-filter-panel]")) return;
        state.filterPanelOpen = details.open;

        const panel = details.querySelector(".wealther-filter-panel-body");
        if (!panel) return;
        panel.style.left = "0";
        if (!details.open) return;

        // Keep the panel inside the party-sheet window.
        scheduleFrame(() => {
            if (!panel.isConnected) return;
            const panelRect = panel.getBoundingClientRect();
            const bounds = (root.closest(".window-content") ?? root).getBoundingClientRect();
            let shift = 0;
            if (panelRect.right > bounds.right - 4) shift = bounds.right - 4 - panelRect.right;
            if (panelRect.left + shift < bounds.left + 4) shift = bounds.left + 4 - panelRect.left;
            if (shift !== 0) panel.style.left = `${Math.round(shift)}px`;
        });
    }

    /**
     * Live text search for the item table, keeping focus after the rebuild.
     * @param {InputEvent} event
     */
    function onRootInput(event) {
        const target = event.target;
        if (!(target instanceof HTMLElement) || !target.matches("[data-item-search]")) return;
        event.stopPropagation();
        state.search = target.value;
        state.page = 1;
        render({ recompute: false });
        const input = root.querySelector("[data-item-search]");
        if (input) {
            input.focus();
            input.setSelectionRange?.(input.value.length, input.value.length);
        }
    }

    function onRootChange(event) {
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        // Keep our controls from bubbling into the host sheet's form handling,
        // which would re-render the DOM and reset the checkbox mid-update.
        if (
            target.matches(
                "[data-show-coins], [data-show-used-up], [data-item-exclude], [data-member-include], [data-history-date], [data-companion-master], [data-history-compress]",
            )
        ) {
            event.stopPropagation();
        }

        if (target.matches("[data-companion-master]")) {
            const companion = fromUuidSync(target.dataset.companionUuid ?? "");
            if (!companion) return;
            const value = target.value;
            Promise.resolve()
                .then(() =>
                    value
                        ? companion.setFlag(FLAG_SCOPE, "companionMaster", value)
                        : companion.unsetFlag(FLAG_SCOPE, "companionMaster"),
                )
                .then(() => render())
                .catch((error) => {
                    console.error("Wealther | Failed to set the companion master", error);
                    ui.notifications?.error(L("Settings.SaveError"));
                });
            return;
        }
        if (target.matches("[data-history-compress]")) {
            const checked = target.checked;
            const before = readHistory(party).length;
            Promise.resolve()
                .then(async () => {
                    if (checked && !(await confirmHistoryCompression())) return;
                    await game.settings.set(MODULE_ID, SETTING.historyCompress, checked);
                    await rewriteHistory(party);
                    const after = readHistory(party).length;
                    ui.notifications?.info(
                        before === after
                            ? L("History.OptionSavedNoChange")
                            : F("History.OptionSaved", { before, after }),
                    );
                })
                .catch((error) => {
                    console.error("Wealther | Failed to save the history compression setting", error);
                    ui.notifications?.error(L("History.SaveError"));
                })
                .finally(() => render({ recompute: false }));
            return;
        }
        if (target.matches("[data-history-date]")) {
            const timestamp = Number(target.dataset.historyDate);
            const nextTimestamp = new Date(target.value).getTime();
            if (!Number.isFinite(timestamp) || !Number.isFinite(nextTimestamp)) return;
            updateSnapshotTimestamp(party, timestamp, nextTimestamp)
                .then(() => render({ recompute: false }))
                .catch((error) => {
                    console.error("Wealther | Failed to change the snapshot date", error);
                    ui.notifications?.error(L("History.SaveError"));
                });
            return;
        }
        if (target.matches("[data-show-coins]")) {
            state.hideCoins = !target.checked;
            state.page = 1;
            render({ recompute: false });
            return;
        }
        if (target.matches("[data-show-used-up]")) {
            state.showUsedUp = target.checked;
            state.page = 1;
            render({ recompute: false });
            return;
        }
        if (target.matches("[data-legend-sort]")) {
            state.legendSort = target.value;
            state.legendSortDir = target.value === "share" ? "desc" : "asc";
            render({ recompute: false });
            return;
        }
        if (target.matches("[data-item-exclude]")) {
            const actor = fromUuidSync(target.dataset.ownerUuid ?? "");
            const item = actor?.items?.get(target.dataset.itemId ?? "");
            if (!item) return;
            lastData = null;
            Promise.resolve()
                .then(() => item.setFlag(FLAG_SCOPE, "excludedFromWealth", !target.checked))
                .catch((error) => {
                    console.error("Wealther | Failed to update the item", error);
                    ui.notifications?.error(L("Items.SaveError"));
                })
                .finally(() => render());
            return;
        }
        if (target.matches("[data-member-include]")) {
            const uuid = target.dataset.memberUuid;
            const actor = (party.members ?? []).find((member) => member.uuid === uuid);
            const options = lastData?.options ?? getWealtherOptions(party);
            const next =
                options.memberOverrides instanceof Map
                    ? new Map(options.memberOverrides)
                    : new Map(Object.entries(options.memberOverrides ?? {}));
            const autoExcluded = setting(SETTING.autoExcludeCompanions) && companionExclusionReason(actor);
            if (target.checked) {
                if (autoExcluded || options.excludedMembers.has(uuid)) next.set(uuid, "include");
                else next.delete(uuid);
            } else if (autoExcluded) {
                // Unticking a companion returns it to its automatic exclusion.
                next.delete(uuid);
            } else {
                next.set(uuid, "exclude");
            }
            // Arrays survive Foundry's dotted-key expansion in flags.
            applyFlag(
                "memberOverrides",
                [...next].map(([id, mode]) => `${mode}:${id}`),
            );
        }
    }

    function applyFlag(key, value) {
        lastData = null;
        Promise.resolve()
            .then(() => context.updateFlag?.(key, value))
            .catch((error) => {
                console.error("Wealther | Failed to save a setting", { key, error });
                ui.notifications?.error(L("Settings.SaveError"));
            })
            .finally(() => render());
    }

    // Expose in-place refresh + state for hosts (party sheet, standalone app).
    // A shared dataset may be passed in when several views refresh together.
    root.refresh = (data = null) => {
        lastData = data ?? null;
        render({ recompute: !data });
    };
    root.wealtherState = state;

    render();
    return root;
}

/**
 * The color of the user most associated with an actor (their player color).
 * Mirrors PF2e's own helper, with a safe fallback.
 * @param {ActorPF2e|null|undefined} actor
 * @returns {string|null}
 */
function userColorForActor(actor) {
    if (!actor) return null;
    const users = [...(game.users ?? [])];
    const user =
        users.find((entry) => entry.character === actor) ??
        users.filter((entry) => !entry.isGM).find((entry) => actor.testUserPermission?.(entry, "OWNER")) ??
        actor.primaryUpdater;
    return user?.color?.css ?? user?.color?.toString?.() ?? null;
}

/**
 * Assign a unique color to every actor. Preferred user colors are kept, but
 * duplicates (or missing users) fall back to a deterministic generated color.
 * @param {string[]} uuids
 * @param {Map<string, ActorPF2e>} actorByUuid
 * @returns {Map<string, string>}
 */
function distinctMemberColors(uuids, actorByUuid) {
    const used = new Set();
    const colors = new Map();
    // Optionally replace raw user colors with the color-blind-safe palette.
    const safeUserColors =
        setting(SETTING.colorBlindUserColors) && colorBlindMode() !== "off";
    for (const uuid of uuids) {
        let color = safeUserColors
            ? subcategoryColor(uuid)
            : userColorForActor(actorByUuid.get(uuid));
        let attempt = 0;
        while (!color || used.has(color)) {
            color = subcategoryColor(`${uuid}:${attempt}`);
            attempt++;
        }
        used.add(color);
        colors.set(uuid, color);
    }
    return colors;
}

/**
 * Human label for a member exclusion reason.
 * @param {string|null|undefined} reason
 * @returns {string}
 */
function exclusionReasonLabel(reason) {
    const keys = {
        familiar: "Members.Reason.Familiar",
        pet: "Members.Reason.Pet",
        eidolon: "Members.Reason.Eidolon",
        minion: "Members.Reason.Minion",
        manual: "Members.Reason.Manual",
    };
    return L(keys[reason] ?? "Members.Excluded");
}

/**
 * Create an element with an optional class and inner HTML.
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [html]
 * @returns {HTMLElement}
 */
function el(tag, className, html) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (html !== undefined) node.innerHTML = html;
    return node;
}


