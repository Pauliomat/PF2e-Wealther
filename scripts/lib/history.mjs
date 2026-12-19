/**
 * Wealth history: compact numeric snapshots stored on the party actor.
 *
 * Each entry is a handful of numbers, and the list is capped by a setting
 * (default 200), so memory growth is bounded. No items or actors are stored.
 */

import { computePartyWealth, FLAG_SCOPE } from "./wealth.mjs";
import { setting, SETTING } from "./settings.mjs";
import { STARTING_WEALTH_PER_PC } from "./treasure-table.mjs";
import { WEALTH_CATEGORIES } from "./constants.mjs";

const HISTORY_KEY = "wealthHistory";
const FALLBACK_LIMIT = 200;
const MAX_VALUE = 1_000_000_000_000_000;

/**
 * Configured maximum number of snapshots.
 * @returns {number}
 */
export function historyLimit() {
    const value = Number(setting(SETTING.historyMaxEntries));
    return Number.isFinite(value) && value > 0
        ? Math.min(1000, Math.round(value))
        : FALLBACK_LIMIT;
}

/**
 * Sanitize one number.
 * @param {unknown} value
 * @returns {number}
 */
function toNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? Math.min(MAX_VALUE, number) : 0;
}

/**
 * Signature of everything a snapshot documents except its timestamp.
 * @param {object} entry
 * @returns {string}
 */
function snapshotSignature(entry, keepBaseline = true) {
    const members = (entry.members ?? [])
        .map(([uuid, copper]) => `${uuid}:${copper}`)
        .sort()
        .join(",");
    const categories = Object.entries(entry.categories ?? {})
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, copper]) => `${key}:${copper}`)
        .join(",");
    return [
        entry.lvl,
        entry.size,
        entry.total,
        entry.expected,
        entry.used,
        entry.currency,
        members,
        categories,
        keepBaseline && entry.baseline ? "B" : "",
        entry.xp ? `${entry.xp.f}:${entry.xp.v}:${entry.xp.m}` : "",
        // Coarse player-count bucket: keeps no-loot sessions without churn.
        Math.min(entry.players ?? 0, 3),
    ].join("|");
}

/**
 * Collapse runs of identical snapshots to one entry (the latest of the run),
 * so an unchanged period never leaves two identical points in a row.
 * @param {Array<object>} entries Sorted oldest first
 * @returns {Array<object>}
 */
export function compressHistory(entries, { keepBaseline = true } = {}) {
    const result = [];
    for (const entry of entries) {
        const last = result.at(-1);
        if (last && snapshotSignature(last, keepBaseline) === snapshotSignature(entry, keepBaseline)) {
            // Replace the previous point so the run keeps its latest time.
            result[result.length - 1] = entry;
        } else {
            result.push(entry);
        }
    }
    return result;
}

/** Relative tolerance for considering two snapshots "sameish". */
const SAMEISH_TOLERANCE = 0.01; // 1%

/**
 * Whether two snapshots document roughly the same state (same level/size and
 * values within 1%, at least 1 gp).
 * @param {object} a
 * @param {object} b
 * @returns {boolean}
 */
function isSameish(a, b) {
    if (a.lvl !== b.lvl || a.size !== b.size) return false;
    const scale = Math.max(1, a.total, b.total, a.expected, b.expected);
    const tolerance = Math.max(100, scale * SAMEISH_TOLERANCE);
    return (
        Math.abs(a.total - b.total) <= tolerance &&
        Math.abs(a.expected - b.expected) <= tolerance &&
        Math.abs(a.used - b.used) <= tolerance &&
        Math.abs(a.currency - b.currency) <= tolerance
    );
}

/**
 * Enforce the history limit: first remove middle entries of near-identical
 * runs (keeping their endpoints), then drop the oldest entries.
 * @param {Array<object>} entries Sorted oldest first
 * @param {number} limit
 * @returns {{ entries: Array<object>, removedSameish: number, removedOldest: number }}
 */
export function trimHistory(entries, limit, { keepBaseline = true, sameish = true } = {}) {
    let list = [...entries];
    let removedSameish = 0;

    let changed = true;
    while (sameish && list.length > limit && changed) {
        changed = false;
        const next = [];
        for (let index = 0; index < list.length; index++) {
            const entry = list[index];
            const previous = next.at(-1);
            const following = list[index + 1];
            if (
                previous &&
                following &&
                isSameish(previous, entry) &&
                isSameish(entry, following) &&
                !(keepBaseline && entry.baseline)
            ) {
                removedSameish++;
                changed = true;
                continue;
            }
            next.push(entry);
        }
        list = next;
    }

    const beforeAgeTrim = list.length;
    while (list.length > limit) {
        // Keep the oldest entry and any baseline entries; remove the next
        // unprotected entry one at a time.
        let index = -1;
        for (let candidate = 1; candidate < list.length - 1; candidate++) {
            if (keepBaseline && list[candidate].baseline) continue;
            index = candidate;
            break;
        }
        if (index === -1) break;
        list.splice(index, 1);
    }
    if (list.length > limit) {
        // More protected entries than the limit allows: keep the newest.
        list = list.slice(-limit);
    }
    return { entries: list, removedSameish, removedOldest: beforeAgeTrim - list.length };
}

/** Last limit at which a party was warned, so the "reached" warning is once. */
const warnedAtLimit = new Map();

/**
 * Warn when the history limit is reached or entries were discarded.
 * @param {ActorPF2e} party
 * @param {number} limit
 * @param {{ removedSameish?: number, removedOldest?: number, reached?: boolean }} data
 */
function warnHistoryLimit(party, limit, { removedSameish = 0, removedOldest = 0, reached = false } = {}) {
    if (removedSameish + removedOldest > 0) {
        const text = game.i18n.format("WEALther.History.LimitDiscarded", {
            limit,
            similar: removedSameish,
            oldest: removedOldest,
        });
        console.warn(`Wealther | ${text}`);
        ui.notifications?.warn(text);
        warnedAtLimit.set(party.uuid, limit);
        return;
    }
    if (reached && warnedAtLimit.get(party.uuid) !== limit) {
        warnedAtLimit.set(party.uuid, limit);
        const text = game.i18n.format("WEALther.History.LimitReached", { limit });
        console.warn(`Wealther | ${text}`);
        ui.notifications?.warn(text);
    } else if (!reached) {
        warnedAtLimit.delete(party.uuid);
    }
}

/**
 * Read and sanitize a party's history without applying the limit, oldest first.
 * @param {ActorPF2e} party
 * @returns {Array<object>}
 */
function readHistoryUncapped(party) {
    const raw = party?.flags?.[FLAG_SCOPE]?.[HISTORY_KEY];
    if (!Array.isArray(raw)) return [];

    const seen = new Set();
    const entries = [];
    for (const entry of raw) {
        if (!entry || typeof entry !== "object") continue;
        const t = Number(entry.t);
        if (!Number.isFinite(t) || seen.has(t)) continue;
        seen.add(t);
        entries.push({
            t,
            // PF2e parties start at level 1; legacy level-0 baselines count as 1.
            lvl: Math.max(1, toNumber(entry.lvl)),
            size: toNumber(entry.size),
            total: toNumber(entry.total),
            expected: toNumber(entry.expected),
            used: toNumber(entry.used),
            currency: toNumber(entry.currency),
            // Bounded per-member and per-category values for extra chart lines.
            members: Array.isArray(entry.members)
                ? entry.members
                      .filter((member) => Array.isArray(member) && member[0])
                      .slice(0, 50)
                      .map(([uuid, copper]) => [String(uuid), toNumber(copper)])
                : [],
            categories:
                entry.categories && typeof entry.categories === "object"
                    ? Object.fromEntries(
                          Object.entries(entry.categories)
                              .slice(0, 30)
                              .map(([key, copper]) => [String(key), toNumber(copper)]),
                      )
                    : {},
            baseline: entry.baseline === true,
            players: toNumber(entry.players),
            xp:
                entry.xp && typeof entry.xp === "object"
                    ? {
                          f: toNumber(entry.xp.f),
                          v: toNumber(entry.xp.v),
                          m: toNumber(entry.xp.m),
                      }
                    : null,
        });
    }
    entries.sort((a, b) => a.t - b.t);
    return entries;
}

/**
 * Per-party history display/storage options from flags.
 * @param {ActorPF2e} party
 * @returns {{ compress: boolean, keepBaseline: boolean }}
 */
export function historyOptions(_party) {
    return {
        compress: setting(SETTING.historyCompress) === true,
        keepBaseline: setting(SETTING.historyKeepBaseline) !== false,
    };
}

/**
 * Read, sanitize and cap a party's history for display, oldest first.
 * @param {ActorPF2e} party
 * @returns {Array<object>}
 */
export function readHistory(party) {
    const { compress, keepBaseline } = historyOptions(party);
    let entries = readHistoryUncapped(party);
    if (compress) entries = compressHistory(entries, { keepBaseline });
    return trimHistory(entries, historyLimit(), { keepBaseline, sameish: compress }).entries;
}

/**
 * Re-apply the current compression/baseline options to stored history.
 * Turning compression off cannot restore already-merged entries.
 * @param {ActorPF2e} party
 * @returns {Promise<Array<object>>}
 */
export async function rewriteHistory(party) {
    const { compress, keepBaseline } = historyOptions(party);
    let entries = readHistoryUncapped(party);
    if (compress) entries = compressHistory(entries, { keepBaseline });
    const { entries: trimmed } = trimHistory(entries, historyLimit(), {
        keepBaseline,
        sameish: compress,
    });
    if (trimmed.length > 0) await party.setFlag(FLAG_SCOPE, HISTORY_KEY, trimmed);
    else await party.unsetFlag(FLAG_SCOPE, HISTORY_KEY);
    return trimmed;
}

/**
 * Group history into play sessions.
 *
 * A snapshot is "active" when party wealth changed or enough non-GM players
 * were online. Active snapshots more than `gapMs` apart start a new session;
 * inactive snapshots between them are kept in the session span. This means a
 * lone GM preparing without changing wealth is not a session, while a session
 * with several players but no loot still is.
 *
 * @param {Array<object>} history Sorted oldest first
 * @param {{ gapMs?: number, minPlayers?: number }} [options]
 * @returns {Array<{ start: number, end: number, entries: Array<object> }>}
 */
export function buildSessions(history, { gapMs = 12 * 3_600_000, minPlayers = 2 } = {}) {
    if (!Array.isArray(history) || history.length === 0) return [];
    const wealthChanged = (a, b) =>
        a.total !== b.total || a.used !== b.used || a.currency !== b.currency;

    const active = [];
    for (let index = 0; index < history.length; index++) {
        const entry = history[index];
        const previous = history[index - 1];
        const enoughPlayers = (entry.players ?? 0) >= minPlayers;
        // The baseline is the natural origin and always anchors a session,
        // even when nobody was online yet.
        const isBaseline = entry.baseline === true;
        if (isBaseline || enoughPlayers || (previous && wealthChanged(previous, entry))) {
            active.push(index);
        }
    }
    if (active.length === 0) return [];

    const groups = [[active[0]]];
    for (let index = 1; index < active.length; index++) {
        const current = history[active[index]];
        const previous = history[active[index - 1]];
        if (current.t - previous.t > gapMs) groups.push([active[index]]);
        else groups.at(-1).push(active[index]);
    }

    return groups.map((indices) => {
        const start = history[indices[0]].t;
        const end = history[indices.at(-1)].t;
        return {
            start,
            end,
            entries: history.filter((entry) => entry.t >= start && entry.t <= end),
        };
    });
}

/**
 * Build a snapshot from a computed party dataset.
 * @param {object} data
 * @param {number} [timestamp]
 * @returns {{ t: number, lvl: number, size: number, total: number, expected: number, used: number, currency: number }}
 */
export function snapshotFromData(data, timestamp = Date.now()) {
    return {
        t: timestamp,
        lvl: toNumber(data.level),
        size: toNumber(data.partySize),
        total: toNumber(data.totalCopper),
        expected: toNumber(data.expectedCopper),
        used: toNumber(data.usedUpCopper),
        currency: toNumber(data.currencyCopper),
        players: Math.max(0, [...(game.users ?? [])].filter((user) => user.active && !user.isGM).length),
        xp: data.xp?.tracked
            ? {
                  f: toNumber(data.xp.fractionalLevel),
                  v: toNumber(data.xp.value),
                  m: toNumber(data.xp.max),
              }
            : null,
        members: (data.members ?? [])
            .filter((member) => member.actor?.uuid)
            .map((member) => [
                String(member.actor.uuid),
                toNumber(member.effectiveCopper ?? member.copper),
            ]),
        categories: Object.fromEntries(
            Object.entries(data.byCategory ?? {})
                .map(([key, entry]) => [key, toNumber(entry?.copper)])
                .filter(([, copper]) => copper > 0),
        ),
    };
}

/**
 * Level-1 starting snapshot for a party size. Starting wealth is split evenly
 * across the provided member UUIDs and recorded as currency, so the baseline
 * also shows up on member and category lines.
 * @param {number} partySize
 * @param {number} [timestamp]
 * @param {string[]} [memberUuids]
 * @returns {ReturnType<typeof snapshotFromData>}
 */
export function baselineSnapshot(partySize, timestamp = Date.now(), memberUuids = []) {
    const size = Math.max(0, Number(partySize) || 0);
    const copper = STARTING_WEALTH_PER_PC * size * 100;
    const uuids = [...new Set((memberUuids ?? []).filter(Boolean))];
    const members = [];
    if (uuids.length > 0 && copper > 0) {
        const each = Math.floor(copper / uuids.length);
        let remainder = copper - each * uuids.length;
        for (const uuid of uuids) {
            const value = each + (remainder > 0 ? 1 : 0);
            if (remainder > 0) remainder--;
            members.push([uuid, value]);
        }
    }
    return {
        t: timestamp,
        lvl: 1,
        size,
        total: copper,
        expected: copper,
        used: 0,
        currency: copper,
        players: 0,
        members,
        // Include every category (even empty ones) so all category lines
        // start at the baseline.
        categories: Object.fromEntries(
            WEALTH_CATEGORIES.map((key) => [key, key === "currency" ? copper : 0]),
        ),
        baseline: true,
    };
}

/**
 * Append a snapshot, trimming the oldest entries beyond the limit.
 * The first real snapshot automatically gets a level-0 baseline before it.
 * @param {ActorPF2e} party
 * @param {ReturnType<typeof snapshotFromData>} snapshot
 * @returns {Promise<Array<object>>}
 */
export async function addSnapshot(party, snapshot) {
    const limit = historyLimit();
    const { compress, keepBaseline } = historyOptions(party);
    const history = readHistoryUncapped(party);
    if (history.length === 0 && snapshot.baseline !== true) {
        history.push(
            baselineSnapshot(
                snapshot.size,
                snapshot.t - 3_600_000,
                (snapshot.members ?? []).map(([uuid]) => uuid),
            ),
        );
    }
    const last = history.at(-1);
    if (last && last.t === snapshot.t) history[history.length - 1] = snapshot;
    else history.push(snapshot);

    const sorted = history.sort((a, b) => a.t - b.t);
    const beforeCompression = sorted.length;
    const compressed = compress ? compressHistory(sorted, { keepBaseline }) : sorted;
    if (compress && compressed.length < beforeCompression) {
        ui.notifications?.info(
            game.i18n.format("WEALther.History.CompressedToast", {
                before: beforeCompression,
                after: compressed.length,
            }),
        );
    }
    const { entries, removedSameish, removedOldest } = trimHistory(compressed, limit, {
        keepBaseline,
        sameish: compress,
    });
    warnHistoryLimit(party, limit, {
        removedSameish,
        removedOldest,
        reached: entries.length >= limit,
    });
    await party.setFlag(FLAG_SCOPE, HISTORY_KEY, entries);
    return entries;
}

/**
 * Create or update the baseline snapshot. Updating keeps its date but
 * refreshes members, party size and categories (e.g. after membership changes).
 * @param {ActorPF2e} party
 * @param {number} partySize
 * @param {string[]} memberUuids
 * @returns {Promise<Array<object>>}
 */
export async function updateBaseline(party, partySize, memberUuids) {
    const { compress, keepBaseline } = historyOptions(party);
    let history = readHistoryUncapped(party);
    const existing = history.find((entry) => entry.baseline);
    const timestamp =
        existing?.t ?? (history.length > 0 ? Math.min(Date.now(), history[0].t - 3_600_000) : Date.now());
    const baseline = baselineSnapshot(partySize, timestamp, memberUuids);
    if (existing) history[history.indexOf(existing)] = baseline;
    else history.push(baseline);

    history.sort((a, b) => a.t - b.t);
    if (compress) history = compressHistory(history, { keepBaseline });
    const { entries } = trimHistory(history, historyLimit(), { keepBaseline, sameish: compress });
    await party.setFlag(FLAG_SCOPE, HISTORY_KEY, entries);
    return entries;
}

/**
 * Delete one snapshot by timestamp.
 * @param {ActorPF2e} party
 * @param {number} timestamp
 * @returns {Promise<Array<object>>}
 */
export async function removeSnapshot(party, timestamp) {
    const history = readHistory(party).filter((entry) => entry.t !== timestamp);
    if (history.length > 0) await party.setFlag(FLAG_SCOPE, HISTORY_KEY, history);
    else await party.unsetFlag(FLAG_SCOPE, HISTORY_KEY);
    return history;
}

/**
 * Change one snapshot's timestamp (used by the editable baseline date).
 * @param {ActorPF2e} party
 * @param {number} timestamp Current timestamp
 * @param {number} nextTimestamp New timestamp
 * @returns {Promise<Array<object>>}
 */
export async function updateSnapshotTimestamp(party, timestamp, nextTimestamp) {
    const { compress, keepBaseline } = historyOptions(party);
    let history = readHistoryUncapped(party);
    const entry = history.find((item) => item.t === timestamp);
    let target = Number(nextTimestamp);
    if (!entry || !Number.isFinite(target)) return history;

    // Keep timestamps unique: nudge forward on a collision.
    const used = new Set(history.filter((item) => item !== entry).map((item) => item.t));
    while (used.has(target)) target += 1;
    entry.t = target;

    history.sort((a, b) => a.t - b.t);
    if (compress) history = compressHistory(history, { keepBaseline });
    const { entries } = trimHistory(history, historyLimit(), { keepBaseline, sameish: compress });
    await party.setFlag(FLAG_SCOPE, HISTORY_KEY, entries);
    return entries;
}

/**
 * Delete all snapshots.
 * @param {ActorPF2e} party
 * @returns {Promise<void>}
 */
export async function clearHistory(party) {
    await party.unsetFlag(FLAG_SCOPE, HISTORY_KEY);
}

/** How often the auto-snapshot check runs (it only writes when due). */
const AUTO_CHECK_MS = 60_000;
let autoTimer = null;
let autoRunning = false;

/**
 * Configured auto-snapshot interval in milliseconds (minimum 15 minutes).
 * @returns {number}
 */
export function autoSnapshotIntervalMs() {
    const hours = Number(setting(SETTING.historyAutoInterval));
    const valid = Number.isFinite(hours) && hours > 0 ? hours : 1;
    return Math.max(15 * 60_000, valid * 3_600_000);
}

/**
 * Record snapshots for parties whose interval has elapsed.
 *
 * Only the active GM client writes, and the check itself is a no-op when
 * disabled, so multiple GMs or players cannot duplicate entries.
 * @param {number} [now]
 * @returns {Promise<void>}
 */
export async function maybeAutoSnapshot(now = Date.now()) {
    if (autoRunning) return;
    if (!setting(SETTING.historyAutoSnapshot)) return;
    if (!game.users?.activeGM?.isSelf) return;

    autoRunning = true;
    try {
        for (const actor of game.actors ?? []) {
            if (actor.type !== "party" || (actor.members ?? []).length === 0) continue;
            const history = readHistory(actor);
            const last = history.at(-1);
            if (last && now - last.t < autoSnapshotIntervalMs()) continue;
            try {
                const data = computePartyWealth(actor, { includeItems: false });
                await addSnapshot(actor, snapshotFromData(data, now));
            } catch (error) {
                console.warn("Wealther | Failed to record an automatic wealth snapshot", error);
            }
        }
    } finally {
        autoRunning = false;
    }
}

/** Start the single auto-snapshot timer (idempotent). */
export function startHistoryAutoSnapshots() {
    if (autoTimer !== null) return;
    autoTimer = setInterval(() => void maybeAutoSnapshot(), AUTO_CHECK_MS);
    // Catch up an overdue party shortly after the world opens.
    setTimeout(() => void maybeAutoSnapshot(), 5000);
    window.addEventListener("beforeunload", stopHistoryAutoSnapshots, { once: true });
}

/** Stop the auto-snapshot timer. */
export function stopHistoryAutoSnapshots() {
    if (autoTimer !== null) clearInterval(autoTimer);
    autoTimer = null;
}
