/**
 * Wealth computation engine.
 *
 * Reads PF2e actor inventories (physical items + currency) and aggregates them
 * into party-level wealth statistics, categorized by item type, and compares
 * the result against the GM Core "Party Treasure by Level" guideline.
 */

import { expectedPartyWealth, treasureRow } from "./treasure-table.mjs";
import { displayUnitsPerGp, WEALTH_CATEGORIES } from "./constants.mjs";
import { MODULE_ID, setting, SETTING } from "./settings.mjs";
import { getConsumedLog, getTrackedConsumedCopper, sumTrackedConsumedCopper } from "./consumable-tracking.mjs";

/** Flag scope used to persist per-party GM options on the party actor. */
export const FLAG_SCOPE = MODULE_ID;

/** Default per-party options. */
export const DEFAULT_OPTIONS = Object.freeze({
    levelOverride: null, // number | null — null means "use the party's level"
    targetOverride: null, // number (gp) | null — null means "derive from the treasure table"
    includeStash: true, // boolean — count the party stash toward party wealth
    colorBasis: "mean", // "mean" | "expected"
    excludedMembers: [], // string[] — legacy UUIDs forced out of the calculation
    memberOverrides: new Map(), // Map<uuid, "include"|"exclude"> — manual inclusion choices
    guidelineMode: null, // "paizo" | "scaled" | "formula" | "table"
    guidelineBoost: 1, // multiplier for Paizo/scaled guidelines
    guidelineFormula: "", // custom arithmetic formula
    guidelineTable: "", // custom per-level gp values
    usedUpWealth: 0, // number (gp) — wealth the party has already consumed/sold
    usedUpCountsTowardGuideline: true, // add used-up wealth when comparing to the guideline
    attributeUsedUpToMembers: true, // show each member's consumed wealth on their row
    attributeCompanionWealth: true, // add companion wealth to their master
});

/**
 * Map a PF2e item onto one of the wealth categories.
 * @param {import("@item").PhysicalItemPF2e} item
 * @returns {string} one of WEALTH_CATEGORIES
 */
export function categorizeItem(item) {
    switch (item.type) {
        case "weapon":
            return "weapons";
        case "armor":
            return "armor";
        case "shield":
            return "shields";
        case "consumable":
            return "consumables";
        case "treasure":
            return item.isCurrency ? "currency" : "valuables";
        case "equipment":
            return "equipment";
        case "backpack":
            return "containers";
        case "ammo":
            return "ammo";
        case "book":
            return "books";
        default:
            return "other";
    }
}

/**
 * Whether this client is allowed to count an item toward wealth. Mirrors the
 * PF2e system behavior (actor.inventory.totalWealth): GMs see everything,
 * players only see identified items.
 * @param {import("@item").PhysicalItemPF2e} item
 * @returns {boolean}
 */
export function isItemCountable(item) {
    return game.user.isGM || item.isIdentified;
}

/**
 * Convert a PF2e price object into copper. Starfinder 2e prices may also carry
 * credits and UPBs, each worth one silver piece.
 * @param {{ value?: { pp?: number, gp?: number, sp?: number, cp?: number, credits?: number, upb?: number } }|{ pp?: number, gp?: number, sp?: number, cp?: number, credits?: number, upb?: number }|null} price
 * @returns {number}
 */
export function priceToCopper(price) {
    const value = price?.value ?? price ?? {};
    return (
        (Number(value.pp) || 0) * 1000 +
        (Number(value.gp) || 0) * 100 +
        (Number(value.sp) || 0) * 10 +
        (Number(value.credits) || 0) * 10 +
        (Number(value.upb) || 0) * 10 +
        (Number(value.cp) || 0)
    );
}

/**
 * Value of a temporary item derived from its *source* price. The PF2e system
 * zeroes the prepared price of temporary items (infused/crafted/spell-created),
 * which used to make them silently worthless in the wealth total. Their source
 * data still carries the original price, so use that as a fallback.
 * @param {import("@item").PhysicalItemPF2e} item
 * @returns {number} copper
 */
function temporaryItemCopper(item) {
    const source = item._source?.system ?? {};
    const quantity = Number(source.quantity ?? item.quantity ?? 1) || 1;
    let copper = priceToCopper(source.price) * quantity;
    for (const subitem of source.subitems ?? []) {
        const subQuantity = Number(subitem?.system?.quantity ?? 1) || 1;
        copper += priceToCopper(subitem?.system?.price) * subQuantity;
    }
    return copper;
}

/**
 * Reason why an actor is considered a companion (and thus not counted by
 * default), or null for regular party members.
 *
 * Covers PF2e familiars/pets and Companion Compendia eidolons (which may be
 * `character` actors whose ancestry, heritage, class or traits mark them as an
 * eidolon).
 *
 * @param {ActorPF2e} actor
 * @returns {"familiar"|"pet"|"eidolon"|"minion"|null}
 */
export function companionExclusionReason(actor) {
    if (!actor) return null;
    const traits = actor.system?.traits?.value ?? [];
    if (actor.type === "familiar") return "familiar";
    if (traits.includes("eidolon")) return "eidolon";
    if (traits.includes("minion")) return actor.type === "npc" ? "pet" : "minion";

    const abc = [actor.ancestry, actor.heritage, actor.class].filter((item) => item);
    for (const item of abc) {
        const text = `${item.slug ?? ""} ${item.name ?? ""}`.toLowerCase();
        if (text.includes("eidolon")) return "eidolon";
    }
    return null;
}

/**
 * Resolve whether a member counts toward party wealth, honouring manual
 * overrides from the Members tab and the automatic companion exclusion.
 *
 * @param {ActorPF2e} actor
 * @param {ReturnType<typeof getWealtherOptions>} options
 * @returns {{ included: boolean, reason: string|null, automatic: boolean }}
 */
export function memberInclusion(actor, options) {
    const overrides = options.memberOverrides;
    const override =
        overrides instanceof Map ? overrides.get(actor.uuid) : overrides?.[actor.uuid];
    if (override === "include") return { included: true, reason: null, automatic: false };
    if (override === "exclude") return { included: false, reason: "manual", automatic: false };

    // Automatic companion reasons win over the legacy excludedMembers list,
    // so unticking a familiar shows "familiar" again instead of "manual".
    const companion = options.autoExcludeCompanions ? companionExclusionReason(actor) : null;
    if (companion) return { included: false, reason: companion, automatic: true };
    if (options.excludedMembers?.has(actor.uuid)) return { included: false, reason: "manual", automatic: false };
    return { included: true, reason: null, automatic: false };
}

/**
 * Find the party member a companion belongs to: an explicit
 * `companionMaster` flag first, then PF2e's native familiar master, then an
 * ownership heuristic (one unambiguous owning character).
 * @param {ActorPF2e} actor
 * @param {Array<{ actor: ActorPF2e }>} members Included party members
 * @returns {object|null}
 */
function resolveCompanionMaster(actor, members) {
    const byUuid = new Map(members.map((entry) => [entry.actor.uuid, entry]));
    const manual = actor.flags?.[FLAG_SCOPE]?.companionMaster;
    if (typeof manual === "string" && byUuid.has(manual)) return byUuid.get(manual);

    const native = actor.master;
    if (native?.uuid && byUuid.has(native.uuid)) return byUuid.get(native.uuid);

    // Familiars whose master getter fails (e.g. a non-character master) and
    // companions linked by other modules can still have a usable actor id.
    for (const masterId of [
        actor.system?.master?.id,
        actor.flags?.["pf2e-toolbelt"]?.shareData?.data?.master,
    ]) {
        if (!masterId) continue;
        const master = game.actors?.get?.(masterId);
        if (master && byUuid.has(master.uuid)) return byUuid.get(master.uuid);
    }

    const ownerLevel = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
    const ownerIds = Object.entries(actor.ownership ?? {})
        .filter(([, level]) => Number(level) >= ownerLevel)
        .map(([id]) => id);
    if (ownerIds.length === 0) return null;

    const users = [...(game.users ?? [])].filter((user) => ownerIds.includes(user.id));
    const owned = members.filter(
        (entry) =>
            entry.actor !== actor &&
            users.some((user) => entry.actor.testUserPermission?.(user, "OWNER")),
    );
    const characters = owned.filter((entry) => entry.actor.type === "character");
    return characters.length === 1 ? characters[0] : owned.length === 1 ? owned[0] : null;
}

/**
 * Compute the wealth of a single actor (character, NPC, or the party stash).
 *
 * Items can be excluded individually through the `wealther.excludedFromWealth`
 * item flag (set from the Items tab). Temporary items are valued from their
 * source price so they are not lost from the total.
 *
 * @param {ActorPF2e} actor
 * @param {{ includeUnidentified?: boolean, includeItems?: boolean }} [options]
 * @returns {{
 *  totalCopper: number,
 *  byCategory: Record<string, { copper: number, count: number }>,
 *  consumableSubcategories: Record<string, { copper: number, count: number }>,
 *  currencyCopper: number,
 *  itemCount: number,
 *  items: Array<{
 *   id: string, name: string, img: string, type: string, category: string,
 *   subcategory: string | null, level: number, rarity: string, quantity: number,
 *   copper: number, counted: boolean, temporary: boolean, identified: boolean,
 *   isCurrency: boolean, containerId: string | null
 *  }>
 * }}
 */
export function computeActorWealth(actor, { includeUnidentified = false, includeItems = true } = {}) {
    /** @type {Record<string, { copper: number, count: number }>} */
    const byCategory = Object.fromEntries(WEALTH_CATEGORIES.map((key) => [key, { copper: 0, count: 0 }]));
    /** @type {Record<string, { copper: number, count: number }>} */
    const consumableSubcategories = {};
    const items = [];
    let itemCount = 0;
    let totalCopper = 0;
    let currencyCopper = 0;
    // Read the settings once per actor instead of once per item.
    const perItemExclusion = setting(SETTING.perItemExclusion);
    const countTemporaryItems = setting(SETTING.countTemporaryItems);

    for (const item of actor.inventory ?? []) {
        if (!includeUnidentified && !isItemCountable(item)) continue;

        const temporary = item.isTemporary === true;
        const excludedByFlag = perItemExclusion && item.getFlag?.(FLAG_SCOPE, "excludedFromWealth") === true;
        // Temporary items are not counted unless the GM explicitly enables it.
        const excludedByTemporary = temporary && !countTemporaryItems;
        const counted = !excludedByFlag && !excludedByTemporary;

        let copper = item.assetValue?.copperValue ?? 0;
        if (temporary && counted && copper === 0) {
            copper = temporaryItemCopper(item);
        }

        const category = categorizeItem(item);
        const subcategory = item.type === "consumable" ? (item.system.category ?? "other") : null;
        const isCurrency = item.type === "treasure" && !!item.isCurrency;

        if (counted) {
            totalCopper += copper;
            byCategory[category].copper += copper;
            byCategory[category].count += 1;
            if (isCurrency) currencyCopper += copper;
            if (subcategory) {
                consumableSubcategories[subcategory] ??= { copper: 0, count: 0 };
                consumableSubcategories[subcategory].copper += copper;
                consumableSubcategories[subcategory].count += 1;
            }
        }

        itemCount += 1;
        if (includeItems) {
            items.push({
                id: item.id,
                name: item.name,
                img: item.img,
                type: item.type,
                category,
                subcategory,
                level: item.level ?? 0,
                rarity: item.rarity ?? "common",
                quantity: item.quantity ?? 1,
                copper,
                counted,
                temporary,
                identified: item.isIdentified,
                isCurrency,
                containerId: item.system.containerId ?? null,
            });
        }
    }

    // The aggregated party list is sorted once; per-actor ordering is not
    // needed by any view.
    return { totalCopper, byCategory, consumableSubcategories, currencyCopper, itemCount, items };
}

/**
 * Flatten a legacy override object back into dotted UUID keys. Foundry's
 * `expandObject` splits dotted keys when they are saved in flags, so
 * `{ "Actor.abc": "include" }` was stored as `{ Actor: { abc: "include" } }`.
 * @param {object} value
 * @param {string} [prefix]
 * @param {Map<string, string>} [result]
 * @returns {Map<string, string>}
 */
function flattenOverrideObject(value, prefix = "", result = new Map()) {
    if (!value || typeof value !== "object") return result;
    for (const [key, entry] of Object.entries(value)) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (entry === "include" || entry === "exclude") result.set(path, entry);
        else if (entry && typeof entry === "object") flattenOverrideObject(entry, path, result);
    }
    return result;
}

/**
 * Parse the stored member overrides. New data is an array of
 * `"include:<uuid>"` / `"exclude:<uuid>"` strings (arrays survive Foundry's
 * dotted-key expansion); legacy nested objects are recovered by flattening.
 * @param {unknown} raw
 * @returns {Map<string, "include"|"exclude">}
 */
export function parseMemberOverrides(raw) {
    const result = new Map();
    if (Array.isArray(raw)) {
        for (const entry of raw) {
            if (typeof entry !== "string") continue;
            const index = entry.indexOf(":");
            const mode = entry.slice(0, index);
            const uuid = entry.slice(index + 1);
            if ((mode === "include" || mode === "exclude") && uuid) result.set(uuid, mode);
        }
    } else if (raw && typeof raw === "object") {
        flattenOverrideObject(raw, "", result);
    }
    return result;
}

/**
 * Read this party's Wealther options from its flags, merged over the defaults
 * and the module settings.
 * @param {ActorPF2e} party
 * @returns {typeof DEFAULT_OPTIONS & {
 *  excludedMembers: Set<string>,
 *  autoExcludeCompanions: boolean,
 * }}
 */
export function getWealtherOptions(party) {
    const flags = party?.flags?.[FLAG_SCOPE] ?? {};
    const levelOverride = Number(setting(SETTING.treasureLevel)) || 0;
    // Entered in credits in Starfinder 2e; Wealther works in gp.
    const unitsPerGp = displayUnitsPerGp();
    const targetOverride = (Number(setting(SETTING.targetWealthOverride)) || 0) / unitsPerGp;
    const guidelineMode = setting(SETTING.guidelineMode);
    return {
        levelOverride: levelOverride > 0 ? levelOverride : null,
        targetOverride: targetOverride > 0 ? targetOverride : null,
        includeStash: setting(SETTING.includeStashByDefault),
        colorBasis: setting(SETTING.colorBasisDefault) === "expected" ? "expected" : "mean",
        excludedMembers: new Set(Array.isArray(flags.excludedMembers) ? flags.excludedMembers : []),
        memberOverrides: parseMemberOverrides(flags.memberOverrides),
        guidelineMode: ["paizo", "scaled", "formula", "table"].includes(guidelineMode)
            ? guidelineMode
            : "paizo",
        guidelineBoost: Math.min(10, Math.max(0, Number(setting(SETTING.guidelineBoost)) || 1)),
        guidelineFormula: String(setting(SETTING.guidelineFormula) ?? ""),
        guidelineTable: String(setting(SETTING.guidelineTable) ?? ""),
        usedUpWealth: Math.max(0, Number(setting(SETTING.usedUpWealth)) || 0) / unitsPerGp,
        usedUpCountsTowardGuideline: setting(SETTING.usedUpCountsTowardGuideline) === true,
        autoExcludeCompanions: setting(SETTING.autoExcludeCompanions),
        attributeCompanionWealth: setting(SETTING.attributeCompanionWealth) === true,
        attributeUsedUpToMembers: setting(SETTING.attributeUsedUpToMembers) === true,
    };
}

/**
 * Aggregate PC XP into a fractional party level and interpolate the guideline.
 * XP lives on character actors; companions are ignored.
 * @param {Array<object>} memberEntries
 * @param {number} partySize
 * @param {{ mode: string, boost: number, formula: string, table: string }} guidelineOptions
 * @returns {object}
 */
function computeXpState(memberEntries, partySize, guidelineOptions) {
    const entries = [];
    for (const member of memberEntries) {
        if (member.actor.type !== "character") continue;
        const data = member.actor.system?.details?.xp;
        const max = Number(data?.max) || 0;
        if (max <= 0) continue;
        const value = Math.max(0, Number(data?.value) || 0);
        const progress = Math.min(0.999, Math.max(0, value / max));
        const fractional = Math.min(20, member.level + progress);
        entries.push({
            uuid: member.actor.uuid,
            name: member.actor.name,
            level: member.level,
            value,
            max,
            progress,
            fractional,
        });
    }

    if (entries.length === 0) return { tracked: false, entries: [] };
    const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const fractionalLevel = Math.min(20, average(entries.map((entry) => entry.fractional)));
    const whole = Math.floor(fractionalLevel);
    const progress = fractionalLevel - whole;
    const before = expectedPartyWealth(Math.max(0, whole - 1), partySize, guidelineOptions).expected;
    const at = expectedPartyWealth(whole, partySize, guidelineOptions).expected;
    const expectedGp = before + progress * (at - before);

    return {
        tracked: true,
        entries,
        fractionalLevel,
        value: average(entries.map((entry) => entry.value)),
        max: average(entries.map((entry) => entry.max)),
        percent: progress,
        spread:
            Math.max(...entries.map((entry) => entry.fractional)) -
            Math.min(...entries.map((entry) => entry.fractional)),
        expectedCopper: Math.round(expectedGp * 100),
    };
}

/**
 * Compute the full party wealth picture.
 *
 * @param {ActorPF2e} party A PF2e party actor
 * @param {{ options?: ReturnType<typeof getWealtherOptions>, includeItems?: boolean }} [context]
 */
export function computePartyWealth(party, { options, includeItems = true } = {}) {
    const opts = options ?? getWealtherOptions(party);
    // De-duplicate members by UUID and never count the party actor itself.
    const seenMembers = new Set([party.uuid]);
    const allMembers = [];
    for (const actor of party.members ?? []) {
        if (!actor?.uuid || seenMembers.has(actor.uuid)) continue;
        seenMembers.add(actor.uuid);
        allMembers.push(actor);
    }

    const members = [];
    const excludedMembers = [];
    const allEntries = [];
    /** @type {Map<string, string>} uuid -> exclusion reason */
    const exclusionReasons = new Map();
    /** @type {Map<string, ReturnType<typeof computeActorWealth>>} computed once per member */
    const wealthByUuid = new Map();
    for (const actor of allMembers) {
        const inclusion = memberInclusion(actor, opts);
        const wealth = computeActorWealth(actor, { includeItems });
        wealthByUuid.set(actor.uuid, wealth);
        const memberUsedUp = getTrackedConsumedCopper(actor);
        const attributedUsedUp = opts.attributeUsedUpToMembers ? memberUsedUp : 0;
        const entry = {
            actor,
            excluded: !inclusion.included,
            exclusionReason: inclusion.reason,
            automaticExclusion: inclusion.automatic,
            wealth,
            copper: wealth.totalCopper,
            usedUpCopper: memberUsedUp,
            attributedUsedUpCopper: attributedUsedUp,
            comparisonCopper:
                wealth.totalCopper + (opts.usedUpCountsTowardGuideline ? attributedUsedUp : 0),
            level: actor.system?.details?.level?.value ?? 0,
            share: 0,
            deviationT: 0,
        };
        allEntries.push(entry);
        if (entry.excluded) {
            excludedMembers.push(actor);
            if (inclusion.automatic && inclusion.reason) exclusionReasons.set(actor.uuid, inclusion.reason);
        } else {
            members.push(entry);
        }
    }

    // Attribute excluded companion wealth to their master.
    /** @type {Map<string, string>} companion uuid -> master uuid */
    const companionMasters = new Map();
    /** @type {Map<string, object>} master uuid -> combined companion wealth */
    const companionAttributions = new Map();
    if (opts.attributeCompanionWealth) {
        for (const entry of allEntries) {
            if (!entry.excluded || !entry.automaticExclusion) continue;
            if (!companionExclusionReason(entry.actor)) continue;
            const master = resolveCompanionMaster(entry.actor, members);
            if (!master) continue;

            companionMasters.set(entry.actor.uuid, master.actor.uuid);
            entry.attributedTo = master.actor.uuid;
            const aggregate = companionAttributions.get(master.actor.uuid) ?? {
                copper: 0,
                currency: 0,
                itemCount: 0,
                count: 0,
                names: [],
                byCategory: Object.fromEntries(
                    WEALTH_CATEGORIES.map((key) => [key, { copper: 0, count: 0 }]),
                ),
                consumableSubcategories: {},
                items: [],
            };
            const wealth = entry.wealth;
            aggregate.copper += wealth.totalCopper;
            aggregate.currency += wealth.currencyCopper;
            aggregate.itemCount += wealth.itemCount;
            aggregate.count += 1;
            aggregate.names.push(entry.actor.name);
            for (const [category, value] of Object.entries(wealth.byCategory)) {
                aggregate.byCategory[category].copper += value.copper;
                aggregate.byCategory[category].count += value.count;
            }
            for (const [subcategory, value] of Object.entries(wealth.consumableSubcategories)) {
                aggregate.consumableSubcategories[subcategory] ??= { copper: 0, count: 0 };
                aggregate.consumableSubcategories[subcategory].copper += value.copper;
                aggregate.consumableSubcategories[subcategory].count += value.count;
            }
            for (const item of wealth.items) {
                item.owner = entry.actor.name;
                item.ownerUuid = entry.actor.uuid;
                item.ownerType = entry.actor.type;
                item.viaCompanion = entry.actor.name;
                aggregate.items.push(item);
            }
            companionAttributions.set(master.actor.uuid, aggregate);
        }
    }
    for (const member of members) {
        const aggregate = companionAttributions.get(member.actor.uuid);
        member.companionCopper = aggregate?.copper ?? 0;
        member.companionByCategory = aggregate?.byCategory ?? null;
        member.companions = aggregate?.names ?? [];
    }

    // Party stash (the party actor's own inventory), if included
    const stash = opts.includeStash ? computeActorWealth(party, { includeItems }) : null;
    if (stash) wealthByUuid.set(party.uuid, stash);

    // Aggregate everything that counts
    const byCategory = Object.fromEntries(WEALTH_CATEGORIES.map((key) => [key, { copper: 0, count: 0 }]));
    const consumableSubcategories = {};
    const items = [];
    let totalCopper = 0;
    let currencyCopper = 0;
    let partyItemCount = 0;

    const absorb = (wealth, owner, ownerUuid, ownerType) => {
        totalCopper += wealth.totalCopper;
        currencyCopper += wealth.currencyCopper;
        partyItemCount += wealth.itemCount;
        for (const [category, entry] of Object.entries(wealth.byCategory)) {
            byCategory[category].copper += entry.copper;
            byCategory[category].count += entry.count;
        }
        for (const [subcategory, entry] of Object.entries(wealth.consumableSubcategories)) {
            consumableSubcategories[subcategory] ??= { copper: 0, count: 0 };
            consumableSubcategories[subcategory].copper += entry.copper;
            consumableSubcategories[subcategory].count += entry.count;
        }
        // Reuse the per-actor item objects: they are freshly created for this
        // computation, and this halves the number of item allocations.
        for (const item of wealth.items) {
            item.owner = owner;
            item.ownerUuid = ownerUuid;
            item.ownerType = ownerType;
            items.push(item);
        }
    };

    for (const member of members) {
        absorb(member.wealth, member.actor.name, member.actor.uuid, member.actor.type);
    }
    if (stash) absorb(stash, party.name, party.uuid, "party");

    // Companion wealth attributed to a master still belongs to the party total.
    for (const aggregate of companionAttributions.values()) {
        totalCopper += aggregate.copper;
        currencyCopper += aggregate.currency;
        partyItemCount += aggregate.itemCount;
        for (const [category, value] of Object.entries(aggregate.byCategory)) {
            byCategory[category].copper += value.copper;
            byCategory[category].count += value.count;
        }
        for (const [subcategory, value] of Object.entries(aggregate.consumableSubcategories)) {
            consumableSubcategories[subcategory] ??= { copper: 0, count: 0 };
            consumableSubcategories[subcategory].copper += value.copper;
            consumableSubcategories[subcategory].count += value.count;
        }
        items.push(...aggregate.items);
    }

    // Used-up wealth: a manual GM figure plus the value of consumables that
    // were actually consumed (temporary/alchemist items are not tracked).
    const manualUsedUpCopper = Math.max(0, Math.round((opts.usedUpWealth ?? 0) * 100));
    const trackedUsedUpCopper = sumTrackedConsumedCopper([...allMembers, party]);
    const usedUpCopper = manualUsedUpCopper + trackedUsedUpCopper;
    const usedUpEntries = [];
    for (const actor of [...allMembers, party]) {
        for (const entry of getConsumedLog(actor)) {
            usedUpEntries.push({
                ...entry,
                owner: actor.name,
                ownerUuid: actor.uuid,
                ownerType: actor.type,
            });
        }
    }
    usedUpEntries.sort((a, b) => b.t - a.t);

    // When enabled, used-up wealth is treated like any other party wealth.
    const countUsedUp = opts.usedUpCountsTowardGuideline === true;
    const currentCopper = totalCopper;
    if (countUsedUp && usedUpCopper > 0) {
        totalCopper += usedUpCopper;
        byCategory.consumables.copper += usedUpCopper;
        if (includeItems) {
            let loggedCopper = 0;
            for (const entry of usedUpEntries) {
                loggedCopper += entry.value;
                items.push({
                    id: `used-up-${entry.id}`,
                    name: entry.name,
                    img: "icons/commodities/currency/coins-assorted-mix-copper-silver-gold.webp",
                    type: entry.type || "consumable",
                    category: "consumables",
                    subcategory: "used-up",
                    level: 0,
                    rarity: "common",
                    quantity: 1,
                    copper: entry.value,
                    counted: true,
                    temporary: false,
                    identified: true,
                    isCurrency: false,
                    containerId: null,
                    owner: entry.owner,
                    ownerUuid: entry.ownerUuid,
                    ownerType: entry.ownerType,
                    usedUp: true,
                });
            }
            // Manual/untracked remainder (e.g. entries trimmed from the log).
            const residual = usedUpCopper - loggedCopper;
            if (residual > 0) {
                items.push({
                    id: "used-up-other",
                    name: "Used Up Wealth",
                    img: "icons/commodities/currency/coins-assorted-mix-copper-silver-gold.webp",
                    type: "consumable",
                    category: "consumables",
                    subcategory: "used-up",
                    level: 0,
                    rarity: "common",
                    quantity: 1,
                    copper: residual,
                    counted: true,
                    temporary: false,
                    identified: true,
                    isCurrency: false,
                    containerId: null,
                    owner: party.name,
                    ownerUuid: party.uuid,
                    ownerType: "party",
                    usedUp: true,
                    usedUpAggregate: true,
                });
            }
        }
    }
    if (includeItems) items.sort((a, b) => b.copper - a.copper);

    // Shares and per-member deviations. The average is over members only -
    // the party stash is not a member.
    const partySize = members.length;
    for (const member of members) {
        const attributedUsedUp =
            countUsedUp && opts.attributeUsedUpToMembers ? member.usedUpCopper : 0;
        member.effectiveCopper =
            member.copper + (member.companionCopper ?? 0) + attributedUsedUp;
        member.comparisonCopper = member.effectiveCopper;
    }
    const memberWealthTotal = members.reduce((sum, member) => sum + member.effectiveCopper, 0);
    const meanMemberCopper = partySize > 0 ? memberWealthTotal / partySize : 0;
    for (const member of members) {
        member.share = totalCopper > 0 ? member.effectiveCopper / totalCopper : 0;
    }

    // Guideline / expected wealth
    const autoLevel = party.system?.details?.level?.value ?? 1;
    const level = opts.levelOverride ?? autoLevel;
    const levelSource = opts.levelOverride === null ? "auto" : "manual";
    const guidelineMode = ["paizo", "scaled", "formula", "table"].includes(opts.guidelineMode)
        ? opts.guidelineMode
        : "paizo";
    const guidelineOptions = {
        mode: guidelineMode,
        boost: opts.guidelineBoost,
        formula: opts.guidelineFormula,
        table: opts.guidelineTable,
    };
    const guideline = expectedPartyWealth(level, partySize, guidelineOptions);
    const xp = computeXpState(members, partySize, guidelineOptions);
    const expectedCopper =
        opts.targetOverride !== null ? Math.round(opts.targetOverride * 100) : Math.round(guideline.expected * 100);
    const targetSource = opts.targetOverride !== null ? "manual" : "auto";
    const expectedPerMemberCopper = partySize > 0 ? expectedCopper / partySize : 0;

    const comparisonCopper = totalCopper;
    const ratio = expectedCopper > 0 ? comparisonCopper / expectedCopper : Number.NaN;

    // Member deviation colors
    if (opts.colorBasis === "expected") {
        for (const member of members) {
            const value = member.comparisonCopper ?? member.copper;
            member.deviationT =
                expectedPerMemberCopper > 0
                    ? Math.min(1, Math.max(-1, (value - expectedPerMemberCopper) / (expectedPerMemberCopper * 0.6)))
                    : 0;
        }
    } else {
        for (const member of members) {
            member.deviationT =
                meanMemberCopper > 0
                    ? Math.min(
                          1,
                          Math.max(
                              -1,
                              ((member.effectiveCopper ?? member.copper) - meanMemberCopper) /
                                  (meanMemberCopper * 0.5),
                          ),
                      )
                    : 0;
        }
    }

    return {
        party,
        options: opts,
        members,
        excludedMembers,
        exclusionReasons,
        companionMasters,
        wealthByUuid,
        stash,
        totalCopper,
        currentCopper,
        comparisonCopper,
        usedUpCopper,
        manualUsedUpCopper,
        trackedUsedUpCopper,
        usedUpEntries,
        byCategory,
        consumableSubcategories,
        currencyCopper,
        itemCount: partyItemCount,
        items,
        hasItems: includeItems,
        level,
        levelSource,
        partySize,
        xp,
        guideline,
        guidelineMode,
        expectedCopper,
        targetSource,
        ratio,
        meanMemberCopper,
        expectedPerMemberCopper,
    };
}

export { expectedPartyWealth, treasureRow };
