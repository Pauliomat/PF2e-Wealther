/**
 * Standalone Wealther window (ApplicationV2): shows the same dashboard as the
 * party-sheet tab, for any party, without opening the party sheet.
 */

import { buildDashboard } from "../lib/dashboard.mjs";
import { FLAG_SCOPE } from "../lib/wealth.mjs";
import { registerView, unregisterView } from "../lib/registry.mjs";

export class WealtherApp extends foundry.applications.api.ApplicationV2 {
    /**
     * @param {ActorPF2e} party The party to display
     * @param {object} [options] ApplicationV2 options
     */
    constructor(party, options = {}) {
        super({
            ...options,
            window: {
                title: game.i18n.format("WEALther.App.Title", { party: party.name }),
                ...options.window,
            },
        });
        this.party = party;
        /** @type {string|null} Last active inner tab, survives re-renders */
        this._wtabActive = null;
        /** @type {HTMLElement|null} */
        this._dashboard = null;
        /** @type {number|null} */
        this._viewId = null;
    }

    static DEFAULT_OPTIONS = {
        classes: ["wealther", "app"],
        window: {
            icon: "fa-solid fa-coins",
            resizable: true,
        },
        position: {
            width: 1000,
            height: 760,
        },
    };

    /** @returns {{ party: ActorPF2e, isGM: boolean }} */
    _prepareContext() {
        return {
            party: this.party,
            isGM: game.user.isGM,
        };
    }

    /**
     * @param {{ isGM: boolean }} context
     * @returns {HTMLElement}
     */
    async _renderHTML(context) {
        const dashboard = buildDashboard(this.party, {
            isGM: context.isGM,
            activeTab: this._wtabActive ?? "overview",
            initialState: this._wstate ?? {},
            onTabChange: (tab) => {
                this._wtabActive = tab;
            },
            updateFlag: (key, value) => this.party.setFlag(FLAG_SCOPE, key, value),
        });
        this._dashboard = dashboard;
        this._wstate = dashboard.wealtherState;
        this._registerView();
        return dashboard;
    }

    /**
     * @param {HTMLElement} result The rendered dashboard
     * @param {HTMLElement} content The app's content element
     */
    _replaceHTML(result, content) {
        content.replaceChildren(result);
    }

    /** Register this window for in-place refreshes on actor updates. */
    _registerView() {
        if (this._viewId !== null) return;
        this._viewId = registerView(
            this.party,
            (data) => {
                const dashboard = this._dashboard;
                if (dashboard?.isConnected && dashboard.refresh) {
                    dashboard.refresh(data);
                    return true;
                }
                return false; // window closed or detached
            },
            () => {
                const current = this._dashboard?.wealtherState;
                return (
                    current?.activeTab === "items" ||
                    (current?.activeTab === "overview" && !!current?.drilldown)
                );
            },
        );
    }

    /** @override */
    async close(options = {}) {
        if (this._viewId !== null) {
            unregisterView(this._viewId);
            this._viewId = null;
        }
        game.pf2eWealther?.apps?.delete(this);
        return super.close(options);
    }
}
