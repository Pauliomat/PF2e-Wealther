# PF2e Wealther

A Foundry VTT **v14** module for the **Pathfinder Second Edition**(PF2e) system that tracks, explains and compares party wealth against the PF2e treasure guidelines.

Wealther adds a **Wealth** tab to the PF2e party sheet (and a standalone window via `game.pf2eWealther.open()`). It shows where every copper is, who holds it, how the party compares to the guideline for its level, and what the party can still be given before it runs over budget.

## Installation

1. Install it from the manifest URL in Foundry's Add-on Modules → Install Module, paste the manifest URL:    

```text
https://github.com/Pauliomat/PF2e-Wealther/releases/latest/download/module.json
```    

2. Enable **PF2e Wealther** in your world.

Requires Foundry VTT **v14** (verified on 14.371) and the **PF2e system**.

## Problems this module aims to solve

### For GMs

- **Visualization instead of spreadsheets.** Party wealth and the treasure guideline are tracked from the actual actor inventories automatically and compiled for easy viewing.
- **Know the budget at a glance.** See whether the party is under, on or far above the guideline, and how much loot is still reasonable for the level.
- **Reference to the guideline, aka what "above 100%" means.** Gauge markers and hints show that 150–200% is normal for published adventures.
- **See where the money actually is.** Per-member shares, item rankings and category breakdowns make it obvious who is carrying the party's fortune.
- **Handle loot quickly.** Sell from the stash without setting permission for players, record used-up wealth, and keep the guideline comparison honest.
- **Semi-automated rune sharing.** (Experimental) Copy runes between items without creating dozens of rule elements from scratch.
- **No hidden information leaks.** Players only see value for identified items, matching the PF2e system's own behavior.
- **Configure once, not per sheet.** All options live in Foundry's module settings.

### For players

- **Transparent wealth.** See each character's share, distribution and how it your own and each others compares to the rest of the party.
- **No surprises wondering where wealth went.** Items and owners are visually displayed in one place, and clicking a name opens the right sheet.
- **Find the macguffin directly.** Save time finding items using the party wide items table. No more having too look through each inventory just click the owners name after typing its name.   
- **Fair-loot conversations.** The Members tab makes imbalance obvious instead of having to look it up manually. Encouraging low wealth players to spend more.
- **Understand the target.** The overview explains the guideline and the formula behind it on hover.
- **Personal display preferences.** Individual settings for sorting, gauge size, currency display and other per-user settings without touching the GM's configuration.

## How party wealth is calculated

1. Take every member of the party actor, de-duplicated and excluding the party itself.
2. Skip companions (familiars, pets, eidolons) unless the GM includes them manually.
3. For each included member, sum physical item values:
   - unidentified items only count for GMs,
   - items with the per-item exclusion flag are skipped,
   - temporary items are skipped by default,
   - container contents and attached subitems are part of their item's value.
4. Add the party stash if enabled(default is enabled).
5. The result is the party wealth used for shares, rankings and the guideline comparison.

## How the guideline is calculated

The guideline is **cumulative**. It starts at **15 gp per included PC at level 0** and adds every level up to the party's current level.

Per level:

- **Paizo (default):** `cumulative Total Value + max(0, party size − 4) × Currency per Additional PC`
- **Homebrew (scales more fairly with more players):** `cumulative Total Value ÷ 4 × party size`
- **Boost:** multiplies the Paizo or homebrew value (×1.1, ×1.2, …)
- **Custom formula:** any arithmetic expression using `total`, `partySize`, `level`, `currency`, `perAdditionalPc`, `paizo`, `scaled` or `base`, e.g. `total / 4 * partySize * 1.2`
- **Custom table:** comma-separated gp per level (level 1 first), summed cumulatively like the other modes

Then:

`guideline = 15 gp × party size + Σ (each level's value)`

The Paizo table's Total Value already includes the four base PCs' permanent items, consumables and currency, so only the listed extra currency is added per additional PC. The homebrew option counts every PC as an equal share and scales the whole total. Invalid formulas fall back to the proportional value.

![Guideline comparison](pics/Guideline-Comparison.png)

The party's ratio is `(party wealth [+ used-up wealth if enabled]) ÷ guideline`. The gauge maps that ratio onto 0–250%.

## Feature list

### Party sheet integration

- Adds a **Wealth** tab to the PF2e party sheet (GMs always; players when *Metagame → Party Stats* is enabled).
- Optional coin icon on the Wealth tab and matching icons on the system's own tabs (Overview, Exploration, Stash, …).
- Uses the party sheet's native tab styling.
- Standalone window and macro API: windows/tabs, wealth and guideline helpers, history management, consumable tracking, stash selling, settings access and formatting helpers (`game.pf2eWealther`).

### Wealth tracking

- Aggregates every party member's physical items and currency, plus the party stash (optional).
- Uses PF2e item values (`item.assetValue`), including container contents and attached subitems.
- Players only see identified items; GMs see everything (unidentified items are marked).
- Counts temporary items only when explicitly enabled; when enabled they are valued from their source price.
- Individual items can be left out of the wealth total with a per-item Count checkbox.
- Tracks **used-up wealth** as a subcategory of the consumables breakdown: the GM's manual entry plus the consumables that were actually consumed (temporary/alchemist-generated items are ignored). By default it is counted like normal party/member wealth (configurable).
- The used-up entry is clickable: it opens a per-owner pie and the itemized consumption log, where the GM can delete single entries or clear tracked consumption. Clicking an owner narrows the pie to that owner's consumed items, and drill-downs stack with a Back button at each level.
- A GM-only setting (on by default) attributes each member's tracked used-up wealth to their Members row and guideline comparison.
- Shows currency on hand as a single gp value (or the full pp/gp/sp/cp breakdown if preferred).

### Overview tab

![Overview tab](pics/Overview-Tab.png)

- Budget gauge from 0–250% with a marker at 100% and optional markers at 150% and 200% (typical Paizo adventure loot).
- Seven-step status scale from *severely under budget* to *far above budget*.
- Party wealth, guideline and difference headline figures.
- Hovering the guideline shows the formula in use: compact first, then a per-level breakdown after two seconds. GMs can click it to jump to the guideline setting.
- Compact statistics row: party level, party size, average and expected wealth per member, currency and items held, with hover details for currency holders, item holders and member wealth shares.
- Donut chart of wealth by item type, with hover highlighting between slices and legend rows.
- Clicking a category, pie slice or consumable subtype opens a drill-down pie chart with the matching items listed and a back button.
- Consumables breakdown (scrolls, potions, elixirs, …) including used-up wealth as its own subcategory.
- Category legend sortable by share of wealth, alphabetically, or by word length, with an ascending/descending toggle.
- GM option to hide the guideline, difference, gauge and status from players.
- XP x-axis mode adds an XP-adjusted expected headline figure and gauge marker, interpolated between the previous and current level from average PC XP progress, plus an expected-at-XP member statistic.

### Members tab

![Members tab](pics/Member-Tab.png)

- Wealth ranking of every party member, richest first.
- Diverging color coding (red = below, green = on target, blue = above) relative to the party average or expected wealth per member.
- Per-member wealth distribution bar, share of party wealth, color-coded difference to the party average and difference to the expected wealth per member, with the XP-adjusted expectation underneath when available.
- Companion handling: familiars, pets and Companion Compendia eidolons are excluded automatically; their wealth can be attributed to their master (setting on by default), resolved from PF2e’s familiar link, a stored master id, PF2e Toolbelt’s link or ownership, with a single manual master dropdown in the Members tab.
- GM can include/exclude any member with a Count checkbox; manual inclusion overrides automatic exclusion.
- Exclusion reasons are shown (familiar, eidolon, manual, …).

### Items tab

![Items tab](pics/Item-Table.png)

- Paged table of all items with one compact filter panel: combinable type, owner and rarity filters, plus counted-status options.
- Name search field.
- Show-used-up filter (off by default); enabling it shows used-up wealth as normal sortable rows, one per consumed entry plus a residual row.
- Hide-coins toggle.
- Sortable headers: wealth share (default), item, owner, type, level, rarity, quantity, value and counted status.
- Draggable column widths, persisted across re-renders while the sheet is open.
- Clickable item names and owners; owner links open that actor's inventory tab, scroll to the item and glow it briefly.
- Per-item Count checkbox to exclude an item from the wealth total.

### History tab

![History tab](pics/History-Tab.png)

- Records compact wealth snapshots on the party actor (total wealth, guideline, used-up wealth, currency, level and party size).
- Multi-series line chart plus a snapshot table with ratio and per-entry delete. Static grey reference lines show the guideline for each party level at the current party size, independent of the stored snapshots; hovering a line or label shows its value.
- Per-member lines are shown by default; per-category lines are optional. Every line, or a whole group via its title, can be toggled from the grouped legend.
- GMs can record, delete or clear snapshots. The first snapshot automatically gets a baseline entry (counted as level 1) with its date editable; the baseline button is always available to re-add or refresh it after member changes.
- Automatic snapshots are on by default: while the world is running, the active GM records one per party every hour (configurable from 15 minutes to 24 hours).
- History x-axis modes: date-based, session-aware (default; compresses idle gaps while keeping each snapshot's real hover date) and XP-based (completed levels, when XP is tracked).
- XP mode also makes continuous party and member XP guideline lines available as legend toggles (both off by default).
- The history is capped by a GM-only setting (default 200 entries, oldest discarded first), so it cannot grow without bound. A warning is shown when the limit discards data. Optional compression (off by default, with a confirmation) collapses unchanged periods to one latest entry; baseline retention is a separate GM setting kept on by default.

### Stash selling

- Coin button on every item in the party sheet's Stash tab.
- Click sells one piece; **Alt+click** sells the whole stack.
- Non-treasure items sell for a configurable percentage (default 50%, GM-only slider); treasure always sells at 100%.
- Proceeds are paid in gp/sp/cp only (never platinum).
- Tooltips show the sale value, the original value and the percentage for non-treasure items.
- Integrates with **Marks Mod**: if its own *Sell from party stash* setting is enabled, Wealther's setting is disabled and explained instead of selling twice.

### Rune sharing (Experimental)

- Optional GM note on rune-sharing items (Doubling Rings, bandoliers, …) with ready-to-paste `ItemAlteration` examples.
- Optional `WealtherRuneCopy` rule element that copies potency/striking (weapons) or potency/resilient (armor) from one item to another at runtime.
- Both rune-sharing options are experimental and off by default.
- Works with both PF2e 7.x and 8.x rule-element property names.

### Configuration

- Nearly every feature is configurable in *Game Settings → Configure Settings → PF2e Wealther*, grouped into labelled sections.
- Party-affecting settings are GM-only (`world`) and marked **(GM only)**; display preferences are per-user (`client`).
- Per-user color-blind support modes for red-green, blue-yellow and monochrome/high-contrast palettes.
- Guideline options include Paizo rules, proportional homebrew, boost presets, a custom formula and a custom level-by-level table, plus a live Paizo-vs-homebrew comparison graph in its settings submenu.
- A settings menu can reset all Wealther settings to their defaults and lists every setting that changed.

## Companion handling

Familiars, pets and eidolons are not counted automatically. Detection covers the familiar actor type, minion/eidolon traits, and ancestry/heritage/class items that mark an actor as an eidolon (Companion Compendia). The Count checkbox in the Members tab always allows a manual override.

## Selling from the party stash

The Stash tab gets a coin button per item. A normal click sells one piece; Alt+click sells all. Treasure sells at 100%, other items at the configured percentage. The GM-only percentage setting is a slider (default 50%). If Marks Mod is installed, active and has its own stash-selling option enabled, Wealther's option is disabled with an explanation.

## Performance

- No polling: data comes from Foundry documents in memory.
- Updates are event-driven (`updateActor`, `create/update/deleteItem`, `deleteActor`, setting changes) and throttled to at most one refresh every **2 seconds**.
- Only the active inner tab is built.
- View-only actions (tab, sort, filter, page, hide coins) reuse the last dataset.
- Member wealth is computed once and reused.
- Multiple open views of the same party share one calculation per refresh.
- The item table is paginated, so the DOM stays small.

## Rune-sharing items

When the GM note option is enabled, opening a rune-sharing item shows a compact note with `ItemAlteration` examples. The optional `WealtherRuneCopy` rule element copies runes at runtime:

```json
{"key":"WealtherRuneCopy","sourceItemId":"SOURCE_ITEM_ID","targetItemId":"TARGET_ITEM_ID"}
```

Optional: `"properties":["potency","striking"]`.

## Future plans
- Add a buyers suggestion based on the rules of PF2e, (Fundamental items like rune upgrades for armor and weapons,... and other kinds of items depending on class, free character/party wealth/wealth distribution)
- Add a (gm only) Loot generator based on the aforementioned item suggestion feature to be able sprinkle loot into containers throughout the campaigns level progression.

## Opening Wealther

- **Party sheet:** open a party actor and click the **Wealth** tab.
- **Standalone window:**

```js
game.pf2eWealther.open();                    // first party in the world
game.pf2eWealther.open(partyActor);          // a specific party
game.pf2eWealther.open("Actor.World.some");  // by UUID
game.pf2eWealther.open(someCharacter);       // that character's party
game.pf2eWealther.openItems(partyActor);     // open directly on the Items tab
```

### Macro API

Module features are available under `game.pf2eWealther` (also `game.modules.get("pf2e-wealther").api`). Party-target methods accept a party actor, a member actor, a UUID, or nothing (first party in the world); actor-target methods accept an actor or UUID.

```js
// Parties and standalone windows
game.pf2eWealther.parties();                 // all party actors
game.pf2eWealther.getParty(partyActor);      // resolve a flexible target to its party
game.pf2eWealther.getActor(characterActor);  // resolve an actor or UUID
game.pf2eWealther.open(partyActor);          // overview tab
game.pf2eWealther.open(partyActor, "history");
game.pf2eWealther.openOverview(partyActor);
game.pf2eWealther.openMembers(partyActor);
game.pf2eWealther.openItems(partyActor);
game.pf2eWealther.openHistory(partyActor);
await game.pf2eWealther.closeAll(partyActor); // omit target to close every window

// Wealth, options and guideline tables
const data = game.pf2eWealther.compute(partyActor);
const summary = game.pf2eWealther.compute(partyActor, { includeItems: false });
const actorWealth = game.pf2eWealther.computeActor(characterActor);
const options = game.pf2eWealther.options(partyActor);
const expected = game.pf2eWealther.expected(5, 4, { mode: "paizo" });
const row = game.pf2eWealther.treasure(5);
game.pf2eWealther.refresh(partyActor);

// History snapshots and sessions
const entries = game.pf2eWealther.history.get(partyActor);
const sessions = game.pf2eWealther.history.sessions(partyActor);
const snapshot = game.pf2eWealther.history.snapshot(partyActor); // build, do not save
await game.pf2eWealther.history.record(partyActor);              // save current snapshot
await game.pf2eWealther.history.baseline(partyActor, { partySize: 4 });
await game.pf2eWealther.history.move(partyActor, oldTimestamp, newTimestamp);
await game.pf2eWealther.history.remove(partyActor, timestamp);
await game.pf2eWealther.history.rewrite(partyActor); // apply compression/baseline settings
await game.pf2eWealther.history.clear(partyActor);
game.pf2eWealther.history.limit();
game.pf2eWealther.history.options(partyActor);

// Used-up wealth and consumable log
const log = game.pf2eWealther.consumables.log(partyActor); // entries include ownerUuid
const actorLog = game.pf2eWealther.consumables.actorLog(characterActor);
const trackedCopper = game.pf2eWealther.consumables.tracked(partyActor);
const usedUpCopper = game.pf2eWealther.consumables.total(partyActor);
await game.pf2eWealther.consumables.undo(partyActor, log[0].id, log[0].ownerUuid);
await game.pf2eWealther.consumables.delete(partyActor, log[0].id, log[0].ownerUuid);
await game.pf2eWealther.consumables.reset(partyActor);
await game.pf2eWealther.resetConsumedWealth(partyActor);
await game.pf2eWealther.resetConsumedWealth(partyActor, { actorUuid: characterActor.uuid });
game.pf2eWealther.consumables.limit();

// Party stash selling
game.pf2eWealther.stash.enabled();
game.pf2eWealther.stash.salePercent(item);
await game.pf2eWealther.stash.sell(partyActor, itemId, true); // true sells the whole stack

// Module settings (Foundry still enforces world/GM permission)
game.pf2eWealther.settings.all();
game.pf2eWealther.settings.get("historyMaxEntries");
await game.pf2eWealther.settings.set("historyMaxEntries", 300);
await game.pf2eWealther.settings.reset("historyMaxEntries");
game.pf2eWealther.settings.default("historyMaxEntries");
game.pf2eWealther.settings.isGMOnly("historyMaxEntries");

// Items and currency formatting
game.pf2eWealther.items.isRuneSharingItem(item);
game.pf2eWealther.format.copperAsGp(123456);
game.pf2eWealther.format.copper(123456);
game.pf2eWealther.format.coins(123456);
```

## Compatibility

- Foundry VTT **v14** (verified 14.371)
- Pathfinder Second Edition system **v7+** (rune-property names are handled for 7.x and 8.x)
- Starfinder Second Edition system (verified 1.7.2): values are shown and entered in credits; rune sharing has no effect there
- Languages: English and German
- Optional integration with **Marks Mod** (`marks-mods`) since one feature (stash selling) overlaps

## Credits

- Created by [Paulomat](https://github.com/Pauliomat), who wrote the module and nearly all of its features.
- Starfinder 2e support by [0utrider](https://github.com/0utrider/outpost).
- Treasure tables: *Pathfinder Roleplaying Game GM Core*, p. 59 (Table 10-9) and p. 61.
- Starfinder treasure tables: *Starfinder GM Core*, p. 58 (Party Treasure by Level).
- Built against the open-source PF2e system APIs (`actor.inventory`, `item.assetValue`, party actors, rule elements).

## License

MIT — see [LICENSE](LICENSE).
