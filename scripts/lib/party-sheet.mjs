/**
 * Injects the Wealther tab into the PF2e party sheet (an appv1 ActorSheet).
 *
 * The party sheet uses Foundry's appv1 Tabs controller for its native tabs
 * (nav `form > nav`, content `.container`). To avoid interfering with that
 * controller, the injected tab link deliberately carries NO `data-tab`
 * attribute; a capture-phase click listener on the nav manages activation
 * manually and keeps `app._wealtherActive` in sync so the tab survives sheet
 * re-renders.
 */

import { buildDashboard } from "./dashboard.mjs";
import { escapeHtml, isSupportedSystem, L, partySheetTabIcon } from "./constants.mjs";
import { FLAG_SCOPE } from "./wealth.mjs";
import { registerView, unregisterView } from "./registry.mjs";
import { MODULE_ID, setting, SETTING } from "./settings.mjs";

/** @type {WeakMap<object, number>} Maps a sheet app to its registry view id. */
const viewRegistrations = new WeakMap();

/**
 * Hook handler for `renderActorSheet`.
 * @param {ActorSheetPF2e} app The party sheet being rendered
 * @param {HTMLElement|{ 0: HTMLElement }} html Rendered sheet (element or jQuery-like)
 */
export function onRenderActorSheet(app, html) {
    if (!isSupportedSystem()) return;
    const actor = app.actor ?? app.document;
    if (!actor || actor.type !== "party") return;
    // Mirror the party sheet's own overview-tab gating
    if (!(game.user.isGM || game.pf2e?.settings?.metagame?.partyStats)) return;

    const root = toElement(html);
    if (!root) return;
    const nav = root.querySelector("nav.sub-nav") ?? root.querySelector("nav");
    const container = root.querySelector("section.container") ?? root.querySelector(".container");
    if (!nav || !container) return;

    // One setting controls all party-sheet symbols: the Wealth tab's coin and
    // the matching icons on the system's own tabs. Off by default.
    const showIcons = setting(SETTING.partySheetTabIcons);
    if (!nav.querySelector("[data-wealther-link]")) {
        const link = document.createElement("a");
        link.className = "wealther-nav-link";
        link.dataset.wealtherLink = "";
        const icon = showIcons ? `<i class="fa-solid fa-coins"></i> ` : "";
        link.innerHTML = `${icon}${escapeHtml(L("Tab"))}`;
        nav.appendChild(link);
    }
    if (showIcons) {
        for (const link of nav.querySelectorAll("a[data-tab]")) {
            if (link.querySelector("i")) continue;
            const icon = partySheetTabIcon(link.dataset.tab, link.textContent);
            if (!icon) continue;
            link.insertAdjacentHTML("afterbegin", `<i class="${icon}"></i> `);
        }
    }

    // Inject the dashboard panel container
    let panel = container.querySelector("[data-wealther-panel]");
    if (!panel) {
        panel = document.createElement("div");
        panel.className = "tab wealther-tab-panel";
        panel.dataset.wealtherPanel = "";
        container.appendChild(panel);
    }

    // Track tab clicks once per rendered nav element
    if (!nav.dataset.wealtherBound) {
        nav.dataset.wealtherBound = "true";
        nav.addEventListener(
            "click",
            (event) => {
                const link = event.target instanceof Element ? event.target.closest("a") : null;
                if (!link || !nav.contains(link)) return;
                if (link.matches("[data-wealther-link]")) {
                    event.preventDefault();
                    event.stopPropagation();
                    app._wealtherActive = true;
                    applyTabState(root, MODULE_ID);
                    renderDashboard(app, root);
                } else if (link.dataset.tab) {
                    // A native tab was clicked: deactivate Wealther and force
                    // consistent DOM state regardless of controller internals.
                    app._wealtherActive = false;
                    applyTabState(root, link.dataset.tab);
                }
            },
            true,
        );
    }

    // Restore (or reset) the active state after this (re-)render
    if (app._wealtherActive) {
        applyTabState(root, MODULE_ID);
        renderDashboard(app, root);
    } else {
        const link = nav.querySelector("[data-wealther-link]");
        link?.classList.remove("active");
        panel.classList.remove("active");
    }
}

/**
 * Coerce a renderActorSheet `html` argument into an element.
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
 * Toggle `.active`/aria-selected across the sheet's nav links and tab panels.
 * @param {HTMLElement} root The sheet form element
 * @param {string} key The Wealther tab id or a native tab name
 */
function applyTabState(root, key) {
    const nav = root.querySelector("nav");
    if (nav) {
        for (const link of nav.querySelectorAll("a[data-tab], a[data-wealther-link]")) {
            const active =
                key === MODULE_ID ? link.matches("[data-wealther-link]") : link.dataset.tab === key;
            link.classList.toggle("active", active);
            if (link.getAttribute("role") === "tab") {
                link.setAttribute("aria-selected", String(active));
            }
        }
    }
    const container = root.querySelector("section.container") ?? root;
    for (const tab of container.querySelectorAll(":scope > .tab")) {
        const active =
            key === MODULE_ID ? tab.matches("[data-wealther-panel]") : tab.dataset.tab === key;
        tab.classList.toggle("active", active);
    }
}

/**
 * (Re-)build the dashboard inside the sheet's Wealther panel, handing over
 * the previous inner-tab and filter state.
 * @param {ActorSheetPF2e} app
 * @param {HTMLElement} root The sheet form element
 */
function renderDashboard(app, root) {
    const actor = app.actor ?? app.document;
    const panel = root.querySelector("[data-wealther-panel]");
    if (!actor || !panel) return;

    const previous = panel.querySelector(".wealther-dashboard");
    // If the dashboard DOM survived (partial render), refresh it instead of
    // rebuilding the whole tree.
    if (previous?.refresh) {
        app._wealtherState = previous.wealtherState;
        previous.refresh();
        registerRefresh(app);
        return;
    }
    const activeTab = previous?.dataset.activeTab ?? app._wealtherTab;
    if (activeTab) app._wealtherTab = activeTab;
    // Keep the whole inner view state across full party-sheet re-renders,
    // where the previous dashboard element no longer exists.
    const previousState = previous?.wealtherState ?? app._wealtherState;
    const dashboard = buildDashboard(actor, {
        isGM: game.user.isGM,
        initialState: {
            activeTab,
            hideCoins: previousState?.hideCoins,
            showUsedUp: previousState?.showUsedUp,
            countedFilter: previousState?.countedFilter,
            filterPanelOpen: previousState?.filterPanelOpen,
            search: previousState?.search,
            typeFilter: previousState?.typeFilter,
            ownerFilter: previousState?.ownerFilter,
            rarityFilter: previousState?.rarityFilter,
            drilldown: previousState?.drilldown,
            drilldownOwner: previousState?.drilldownOwner,
            drilldownStack: previousState?.drilldownStack,
            enabledHistorySeries: previousState?.enabledHistorySeries,
            sortKey: previousState?.sortKey,
            sortDir: previousState?.sortDir,
            page: previousState?.page,
            legendSort: previousState?.legendSort,
            legendSortDir: previousState?.legendSortDir,
            columnWidths: previousState?.columnWidths,
        },
        onTabChange: (tab) => {
            app._wealtherTab = tab;
        },
        updateFlag: (key, value) => actor.setFlag(FLAG_SCOPE, key, value),
    });
    panel.replaceChildren(dashboard);
    app._wealtherState = dashboard.wealtherState;
    registerRefresh(app);
}

/**
 * Register (or re-register) this sheet's view for in-place refreshes when
 * party or member data changes.
 * @param {ActorSheetPF2e} app
 */
function registerRefresh(app) {
    const actor = app.actor ?? app.document;
    if (!actor) return;
    const existing = viewRegistrations.get(app);
    if (existing !== undefined) unregisterView(existing);
    const id = registerView(
        actor,
        (data) => {
            if (!app._wealtherActive) return false;
            const element = toElement(app.element);
            if (!element?.isConnected) return false; // sheet was closed
            const panel = element.querySelector("[data-wealther-panel]");
            if (!panel) return false;
            const dashboard = panel.querySelector(".wealther-dashboard");
            if (dashboard?.refresh) {
                dashboard.refresh(data);
                return true;
            }
            renderDashboard(app, element);
            return true;
        },
        () => {
            const current = toElement(app.element)?.querySelector(
                "[data-wealther-panel] .wealther-dashboard",
            );
            const currentState = current?.wealtherState;
            return (
                currentState?.activeTab === "items" ||
                (currentState?.activeTab === "overview" && !!currentState?.drilldown)
            );
        },
    );
    viewRegistrations.set(app, id);
}
