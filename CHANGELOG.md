# Changelog

## 2.52.0

- Removed the XP settings group and its two toggles. XP mode in the History tab x-axis setting now also enables the XP guideline lines and XP figures; the setting is labelled “History tab x-axis mode”.

## 2.51.0

- History compression is more aggressive: an identical run now keeps only its latest snapshot, so two identical snapshots can never sit next to each other.

## 2.50.0

- Members: the extra XP value now shows the difference to the expected wealth per PC at the party's current XP instead of the expected value itself.

## 2.49.0

- History point hover info now shows exact wealth values; only the y-axis helper labels snap to 100 gp, so the XP adjusted member guideline hover is no longer rounded.

## 2.48.0

- The XP adjusted member guideline is now a continuous line with 0.1-level dots, calculated simply as the XP adjusted party guideline divided by party size.
- Reverted the per-member XP storage added for the previous approach (the Members vs-Guideline cell remains party-average based).

## 2.47.0

- Added the “XP adjusted member guideline” as a second toggleable History line under the same setting as the party guideline.
- Reverted the Members vs-Guideline cell to the party-average XP value.
- Moved the compression/snapshot row directly above the snapshot table, with the snapshot count right-aligned.

## 2.46.0

- The History XP guideline line now starts disabled in the legend (the setting can still add it as a toggleable line).
- Renamed the party XP line to “XP adjusted party guideline”.
- Added a per-PC “XP adjusted member guideline” in the Members vs-Guideline cells, using each PC’s own XP progress.

## 2.45.0

- The sort-direction button keeps its content width in both the normal and drill-down views.

## 2.44.0

- Reverted the sort-row refactor: the Back to party wealth button is inside the sort controls again, to the right of the sort button.
- Fixed the vertical jump between normal and drill-down views by removing the chart area's flex gap (which applied only outside drill-downs) and stabilizing the chart section height.

## 2.43.0

- Added a “word width” sort option to the Overview legend, sorting by measured rendered text width instead of character count (with a cached canvas measurement and a length fallback).

## 2.42.0

- The sort-direction and sort-by controls no longer shift when a drill-down adds the Back button: Back now sits outside the sort controls in a shared sort row.

## 2.41.0

- In the Overview headline, only the status hint scales down now, so all other headline text fits without shrinking.
- The sort-direction and sort-by controls always use the compact, content-width style previously seen in drill-down views.

## 2.40.0

- Reverted the forced Overview box scaling/equal-height change that created large empty areas. Boxes now size to their content again, with the original typography.

## 2.39.0

- History compression is now a native GM setting, off by default. Enabling it - from settings or the History tab - first explains what it changes and requires confirmation.
- The session-aware x-axis is independent of history compression; its idle-gap wording no longer depends on the compression toggle.
- The snapshot count is right-aligned in the History info row.
- Overview layout scaling: the headline stays on one row and scales with the window, the member statistics are more compact, and the first three boxes share a minimum height with a smaller gauge hint.

## 2.38.0

- The reset-settings menu now closes after resetting, so stale values are no longer left on screen.

## 2.37.0

- History: renamed the compression checkbox to “History compression”, added its hover info, moved the x-axis info directly under the grey-lines info, and placed the compression toggle left of the snapshot count.
- The “idle gaps compressed” wording now only appears when history compression is on.
- Removed the baseline checkbox from the History tab; baseline protection is now a native GM setting (on by default) with an explanatory hint.
- Added a toast when a recorded snapshot is compressed.

## 2.36.0

- The continuous XP guideline now stops at the party's current XP progress and no longer extends the History x-axis into the next level.

## 2.35.0

- History now has one x-axis mode setting with three choices: date-based, session-aware (default) and XP-based.
- Session-aware mode only compresses the axis layout; each snapshot's hover info keeps its real date and time.
- Replaced the separate session/XP axis checkboxes. The continuous XP guideline still implies XP mode.
- Kept the Compress and Keep baseline options: they remain GM-only storage controls in the History tab and now rewrite stored history with before/after feedback.

## 2.34.0

- Baseline snapshots now anchor the session-aware History x-axis, so the baseline always appears as the origin even when no players were online at that moment.

## 2.33.0

- Fixed the consumed item log limit appearing under Rune Sharing; every setting now belongs to an explicit group. The companion/used-up attribution settings remain in Party & Members.

## 2.32.0

- History: the x-axis info now sits directly after the grey-lines info in the same row.
- History compression and baseline toggles now rewrite the stored snapshots and report whether anything changed; turning compression off cannot restore already-merged entries.

## 2.31.0

- Overview: the XP-adjusted expectation is now a headline item right of the status chip with explanatory hover text, plus an expected-at-XP row in the member statistics. The level-spread sentence only appears when there is an actual spread.
- Members: each vs-Guideline cell shows the expected per-PC value at current XP underneath, with hover text; companion attribution is a single master dropdown instead of a dropdown plus a separate chip.
- Companion master resolution now also uses PF2e's stored master id and PF2e Toolbelt's shared master link when the native familiar getter is unavailable.
- History: the x-axis hint sits in the same row as the other info, the dashed-line note is gone, XP guideline point hover shows `x/max XP` and its level, and enabling the continuous XP guideline also ticks the XP-axis setting.
- Settings: attribute-companion and attribute-used-up moved to Party & Members; guideline boost gained 0.1 steps from ×1 to ×2.

## 2.30.0

- The baseline snapshot is exempt from compression and trimming by default, with a toggle in the History tab.
- History compression itself is now toggleable in the History tab.
- Tightened the spacing in the History info row.

## 2.29.0

- Added a session-aware History x-axis, on by default: sessions are detected from wealth changes or enough active players, and long idle gaps are compressed. Lone-GM prep with no wealth change is not a session; a no-loot session with several players is.
- Snapshots now store the number of active non-GM players to support that detection.

## 2.28.0

- The continuous XP guideline is now independent: enabling it automatically uses the XP axis when XP data is available, without requiring the other XP settings.

## 2.27.0

- The continuous XP guideline now counts completed levels (L0 = start of level 1), so its hover starts at L0 and advances in 0.1 steps.
- History legend groups are laid out inline and wrap, so the Guideline group sits to the right of Members when there is room.

## 2.26.0

- The continuous XP guideline line is now a normal toggleable entry in the History legend when its setting is enabled.

## 2.25.0

- Added an optional continuous XP guideline line to the History graph, interpolated by XP across fractional levels. It only renders when both the XP-adjusted guideline and History XP x-axis settings are enabled, and its setting is disabled otherwise.

## 2.24.0

- Moved the XP-adjusted guideline and History XP-axis settings into their own “XP & Progress” settings group.

## 2.23.0

- Added an optional XP-adjusted guideline line and gauge marker, interpolated between the previous and current level from average PC XP progress (off by default).
- Added an optional XP x-axis for the History graph; snapshots now store XP progress (off by default).

## 2.22.0

- Added an Undo button to the GM whisper that reports a consumed item; it removes that entry from Used Up Wealth as if it was never added.
- Removed the remaining-budget element from the Overview (the Difference headline already shows the amount).
- Added support for SF2e, thanks to [Outriders PR](https://github.com/Pauliomat/PF2e-Wealther/pull/1).

## 2.21.0

- Added a GM-only “Attribute companion wealth” setting (on by default): excluded familiars, pets, eidolons and other companions contribute their wealth to their master and the party total.
- Masters are resolved from PF2e's familiar link, a manual `companionMaster` flag, or an unambiguous ownership match; the Members tab offers a master selector for excluded companions.

## 2.20.0

- Added a German localization (`lang/de.json`), registered in the manifest. History interval labels and currency units are localized too.

## 2.19.0

- Added a per-user option to apply the selected color-blind palette to user/member colors in the History graph and used-up owner pies.

## 2.18.0

- History: only the y-axis helper labels snap to 100 gp; the L1–L20 guideline reference lines keep their exact values and hover titles.
- The guideline comparison graph keeps exact helper labels as well.

## 2.17.0

- Member colors are now guaranteed distinct: assigned user colors are kept, but duplicates or missing users fall back to a deterministic per-actor color instead of one shared color.

## 2.16.0

- Fixed the guideline boost dropdown jumping to ×2.5 when its options were sorted; the current selection is preserved, so ×1 stays the default and changes save normally.

## 2.15.0

- The guideline comparison graph's second party size is now selectable (default 6 PCs) instead of fixed.

## 2.14.0

- A configured custom guideline formula/table is now added as extra graph lines instead of replacing the homebrew lines and legend entries.

## 2.13.0

- Graph x-axes now show more distinctions: every level for ranges up to 10, every 2 levels up to 20, and a width-based tick count for time axes.

## 2.12.0

- Guideline boost now offers every 0.1 step from ×1 to ×2 (plus ×2.5), and the dropdown is sorted numerically.

## 2.11.0

- The guideline comparison graph and its legend now appear inline directly under the guideline calculation setting instead of behind a settings submenu button.

## 2.10.0

- Overlapping graph lines now use alternating dash patterns, so both colors stay visible instead of the last line hiding the others.

## 2.9.0

- Added a ×1.1 step to the guideline boost setting.
- Settings rows are now sorted alphabetically by their visible label inside every group.

## 2.8.0

- Moved the Guideline comparison submenu into the Guideline & Treasure group on the settings page.

## 2.7.0

- Removed the legacy data migration from the old `wealther` module id.

## 2.6.0

- Guideline comparison graph: level-range zoom (default L1–10), the configured custom formula/table is drawn as the second line, y-axis helper labels snap to 100 gp steps, and legend entries toggle their lines.

## 2.5.0

- Renamed the public macro API from `game.wealther` to `game.pf2eWealther`; it is also exposed as `game.modules.get("pf2e-wealther").api`.
- The party-sheet tab key now uses the `pf2e-wealther` module id. Legacy `wealther` strings remain only for data migration and CSS brand classes.

## 2.4.0

- Fixed settings group headers and guideline highlighting after the module id change: lookups now use the `pf2e-wealther` namespace with a legacy `wealther` fallback.

## 2.3.0

- Members: the “vs Guideline” heading shows the expected wealth per member on hover, and the whole table plus its Count checkbox are slightly smaller.

## 2.2.0

- Overview and consumables drill-down legends: item names open the item, owner names open the owner's inventory at that item, and used-up rows degrade safely (owner opens inventory, item is not a link).
- Widened the owner column and tightened the value/share spacing so owner names truncate later.

## 2.1.0

- The guideline hint now clarifies that homebrew only changes the party wealth baseline to scale more fairly with player count.
- The guideline comparison graph now shows both 4-PC and 6-PC lines for Paizo and homebrew.

## 2.0.0

- Module id changed from `wealther` to `pf2e-wealther`. Actor/item flags and module settings are migrated on first load; the `game.wealther` macro API name is unchanged.

## 1.35.0

- The guideline hint now recommends the homebrew option as usually a bit more lenient.
- Added a “Guideline comparison” settings submenu with a live Paizo-vs-homebrew chart and party-size selector (defaults to 4 PCs).

## 1.34.0

- Added a per-user color-blind support setting with red-green, blue-yellow and monochrome/high-contrast palettes for category, subcategory, used-up and diverging colors.

## 1.33.0

- Item focus now waits for the actor sheet to settle, re-queries the live DOM and verifies the row is visible before glowing it - fixing the scroll on player sheets.
- Clicking the Overview guideline now selects the Wealther category in Foundry's settings window before scrolling to and highlighting the guideline setting.
- Party-owned owner links switch the existing party sheet to its Stash tab, avoiding the overlaying Wealther tab bar.

## 1.32.0

- History: removed “Since first” and “Latest”; the snapshot count now sits next to the grey-lines hint as “Snapshots X out of Y” with a settings hint.
- History: category lines that never held any wealth (e.g. Books/Other from the zero-filled baseline) are no longer shown in the legend.
- Members: the vs Avg heading and each vs Guideline cell now have hover information showing the relevant guideline values.
- History guideline reference lines snap to the nearest 100 gp instead of showing fractional values.

## 1.31.0

- The baseline snapshot button is always available. If a baseline exists it updates that entry (members, party size, all category keys) while keeping its editable date.
- Baseline snapshots now include every wealth category, so all category lines start at the baseline.

## 1.30.0

- Members tab: added a color-coded “vs Average” column alongside “vs Guideline” (now abbreviated “vs Avg”). The average excludes the party stash, and member ranking now uses the same effective wealth shown in the row, including attributed used-up wealth.

## 1.29.0

- The baseline history snapshot now includes member and category values, so it appears on those lines too.
- The baseline snapshot's date is editable from the history table.

## 1.28.0

- Removed the level-count chips under the History chart.
- Guideline reference labels and lines now have hover titles with their value, and use larger invisible hover targets; graph point targets were enlarged too.

## 1.27.0

- Shared robust scrolling for item focus and settings highlight, with a manual scroll-container fallback and longer retries.
- Clicking the owner of a party-owned item now switches the existing party sheet to its Stash tab instead of force-rendering the sheet onto itself, which left the Wealther tab bar overlaying the sheet.

## 1.26.0

- The baseline wealth snapshot is counted as level 1 (PF2e's minimum level), including legacy level-0 entries. Static guideline reference lines now start at level 1.
- A real first snapshot still gets a baseline at level 1; only an explicitly added baseline avoids creating a duplicate.

## 1.25.0

- The native settings page now shows real section headings for each logical group (Party & Members, Guideline & Treasure, Used Up Wealth, History, Items & Selling, Display & Interface, Rune Sharing).

## 1.24.0

- Item-focus scrolling is now reliable: it activates the inventory tab, retries briefly until the row is ready, and scrolls the nearest scroll container with a manual fallback.

## 1.23.0

- GMs can click the Guideline label/value to open Foundry's settings page, scrolled to and highlighting the guideline setting.

## 1.22.0

- History guideline is now a set of static grey reference lines, one per party level, calculated from the current guideline settings and current party size. They are independent of the stored snapshots.
- Reverted the snapshot-level-based guideline band values; the snapshot table shows its recorded guideline again.

## 1.21.0

- Wealth history now starts with a level-0 baseline snapshot, and a button re-adds it if it was deleted.

## 1.20.0

- Owner names in the Items table now open that actor's inventory tab. When possible the matching item is scrolled into view and briefly highlighted.

## 1.19.0

- Items tab: added a “Show used-up” filter (off by default) to the left of the Any/Counted/Uncounted switch.
- Used-up wealth is represented as normal item rows when the filter is on: one row per consumed entry plus a residual row, so individual used items (e.g. a scroll) appear and disappear with the filter.

## 1.18.0

- “Count used up wealth” now counts used-up wealth like a normal item toward party wealth, member wealth/shares and the guideline comparison instead of only adjusting the ratio.
- History guideline bands are grouped by level, every level gets a label (horizontal or rotated), and member lines have their own hover titles instead of showing the guideline band's tooltip.

## 1.17.0

- Wealth history now warns when its limit is reached and whenever snapshots are discarded.
- Before dropping the oldest snapshots, near-identical records in the middle are removed first (keeping the endpoints of each run).

## 1.16.0

- Added a GM-only setting (on by default) to attribute each member's tracked used-up wealth to their Members row and guideline comparison.
- The reset-to-default settings menu now lists every changed setting (old → new) and counts changed/skipped entries.

## 1.15.0

- Drill-downs now stack, so the used-up slice in the consumables drill-down opens the used-up view and Back returns through each level.
- Clicking an owner in the used-up pie narrows the view to a pie of that owner's consumed items; Back clears the owner filter.

## 1.14.0

- Unified dashboard typography onto a five-step scale (0.7 / 0.8 / 0.9 / 1 / 1.25em) across the Overview, Members, Items and History tabs.

## 1.13.0

- Used-up wealth is now inspectable: click it in the consumables breakdown (or find it in the consumables pie drill-down) to see a per-owner pie and the itemized consumption log.
- GMs can delete individual consumed entries or clear the tracked consumption; the manual entry is left untouched.
- Consumed items keep a bounded 50-entry log per actor alongside the capped total.

## 1.12.0

- History snapshots now compress unchanged periods to their first and last entry, so flat stretches cost at most two points instead of one per interval.
- The History chart now shows only member lines by default. Party Wealth sits first in the Members group but is disabled by default, and Used Up Wealth is grouped with the Categories. Any line can still be toggled in the legend.

## 1.11.0

- Used Up Wealth is now a subcategory of the consumables breakdown instead of a separate Overview statistic and budget line.

## 1.10.0

- History snapshots now include per-member and per-category values. The grouped legend adds optional member/category lines and toggles any line on or off; clicking a group title toggles the whole group.
- History colors: party wealth is black and member lines use their Foundry user colors. The guideline is no longer a line: it is shown as background bands per level, since it is static information.
- The native module settings page is now ordered by logical group, alphabetically inside each group.

## 1.9.0

- Automatic wealth snapshots for the History tab: on by default, recorded every hour by the active GM only, with a configurable interval from 15 minutes to 24 hours.

## 1.8.0

- Easier homebrew guideline selection: boost presets (×1.2, ×1.4, …), a safe custom formula, and a custom level-by-level gp table with the normal guideline values documented as background text.

## 1.7.0

- Added automatic consumable-use tracking for Used Up Wealth: real consumable consumption is recorded per actor as one capped number, temporary/infused items (such as alchemist daily preparations) are ignored, and the total is combined with the manual used-up entry.
- Added a GM-only "Track consumed items" setting, an optional whispered chat message to the GM for each tracked consumable, and `game.wealther.resetConsumedWealth()` to clear the tracked total.

## 1.6.0

- Added a public macro API: `game.wealther.open()`, `openItems()`, `compute()` and `refresh()`.

## 1.5.0

- The status chip beside the gauge is now centered on the bar itself.
- Member wealth values are tinted by their share of party wealth, with a hover comparison against the party average and rank.
- Overview facts are more compact: party level/size are visually separated and smaller, and average/expected per member are stacked for comparison. Currency, items held and party wealth have hover details (holders, totals and calculations).
- Items tab: one compact filter panel for item type, owner, rarity, hide-coins and counted status (all combinable), plus a search field with an inline clear button.
- Clicking a pie slice, legend category or consumable subtype replaces only the chart/category area with a drill-down pie chart and its matching items (max 15 rows). The sort controls and the back button stay together below the chart.
- Consumable breakdown names wrap instead of being truncated.
- The Items-tab filter menus are compact popovers that open leftwards and stay inside the party-sheet window.
- Items table reworked: semantic sortable header buttons with `aria-sort`, sticky header, zebra/hover rows, stable fixed column widths, two-line item names and hover titles instead of font shrinking; resize handles support double-click reset.
- Added a GM-only setting to hide the guideline, difference, budget bar and status from players (shown to everyone by default).

## 1.4.0

- Background refreshes keep the current scroll position instead of jumping back to the top.
- The pie chart now follows the legend sort; a direction button and a sort-mode dropdown replace the single cycling button.
- The guideline formula tooltip starts compact and expands to multi-row per-level details after two seconds of hovering. The compact line stays unchanged when it expands.
- Fixed the tooltip showing gp values a hundred times too small (they were formatted as copper).
- Overview statistics are compact inline facts instead of boxed cards, the status chip aligns with the gauge bar, and the status scale has more steps.
- The category legend keeps a single column until there is genuinely room for two, avoiding premature name truncation.
- Clicking an item's Type chip in the Items table enables that type filter.
- Performance pass: memoized Items filter options and sorted rows, item lists computed only for views that need them, batched setting-change refreshes, rAF-throttled column resizing and scroll hints, mutation-scoped stash rescans, and cleanup of closed party-sheet roots.

## 1.3.0

- All configuration moved to Foundry's module settings; the Wealther Settings tab was removed from the party sheet.
- Added a "Reset Wealther settings" menu in Foundry's settings page.
- Settings are split by scope: party-affecting options are GM-only (`world`) and marked "(GM only)", while display preferences are per-user (`client`).
- Added one-click selling from the party sheet's Stash tab (default on): a coin button sells one piece, Alt+click sells the stack; treasure sells at 100%, other items at a configurable percentage (default 50%, GM-only slider), proceeds paid in gp/sp/cp. Integrates with Marks Mod: when its own "Sell from party stash" setting is on, Wealther's setting is disabled and explained.
- Fixed the Members tab Count checkbox resetting itself: member overrides are now stored as an array, since Foundry's dotted-key expansion mangled UUID-keyed objects.
- Unticking a companion in the Members tab returns it to its automatic exclusion reason (e.g. familiar) instead of marking it manually excluded.
- Party-sheet icon options combined into a single setting (Wealth tab coin + system tab icons), and the Wealth tab now uses the system's native tab font/style without an active-tab box.
- Rune-sharing GM notes are off by default and use a more compact layout.
- Overview guideline note now matches the calculation: the default Paizo mode adds only the listed currency per extra PC, while the homebrew mode scales the 4-PC total.
- Hardened runtime edge cases found in review: forced first render of the standalone window, correct Stash-tab selector, PF2e 7.x/8.x rune-property fallback, sale rollback and `addCoins` fallback, refresh on item create/delete, preserved inner view state, caught flag-write errors, level-0 guideline handling, scoped settings hooks and observer.
- Performance: settings are read once per actor, member wealth is computed once and reused, only the active tab is built, view-only interactions reuse the last dataset, and multiple open views share one calculation per refresh. Refreshes are throttled to at most one every 2 seconds.

## 1.2.0

- Items tab: wider value column, a Hide coins toggle, pagination, sortable headers, draggable column widths, and clickable item/owner entries. The level column is labelled Lvl.
- The item table's share column is now labelled Wealth%.
- Temporary items are not counted by default; used-up wealth counts toward the guideline by default.
- The pie-chart legend and consumables breakdown can be sorted by share of wealth, alphabetically, or by word length.
- Fixed the guideline calculation: it is now cumulative from level 0 (15 gp per PC) through the party's level instead of comparing cumulative party wealth against a single level's treasure.
- Hovering the Guideline value shows the formula in use with the variable values filled in.

## 1.1.0

- **Temporary items** are no longer counted into party wealth by default (configurable); when enabled they are valued from their source price. Individual items can be excluded with a per-item Count checkbox in the Items tab.
- **Companions** (familiars, pets, Companion Compendia eidolons) are no longer counted automatically; the Members tab checkbox still allows manual inclusion.
- **Party size** now counts only the members actually included in the calculation.
- Fixed the member name link opening an extra browser tab, and fixed the member Count checkboxes (including the ones in Settings) not sticking or jumping back to the Overview tab.
- **Rune-sharing items** (Doubling Rings, bandoliers, …) get a GM note with `ItemAlteration` examples and an optional `WealtherRuneCopy` rule element that copies runes between two items.
- The budget gauge now runs to **250%** with markers at **150%** and **200%** for typical Paizo adventure loot, plus a hint that being above 100% is normal.
- Hovering a slice of the overview pie chart highlights its category in the legend and shows the category name.
- Items-tab headers are **sortable** (share of party wealth by default, plus item, owner, type, level, rarity, qty and value).
- GMs can record **used-up wealth**, tracked as its own statistic and optionally counted toward the guideline.
- Currency on hand is shown **in gp**.
- Optional **homebrew guideline** that scales the baseline treasure table proportionally to party size.
- Scroll indicators on Wealther tabs, and the party-sheet tab is now called **Wealth** (coin icon optional, off by default; matching icons can optionally be added to the system's party-sheet tabs).
- Nearly every feature can be toggled in Foundry's module settings.

## 1.0.0

Initial release.

- **Wealther** tab in the PF2e party sheet (GMs always; players when *Metagame → Party Stats* is enabled) plus a standalone window via `game.wealther.open()`.
- **Overview**: budget gauge with status, party wealth vs. GM Core guideline, remaining budget / over-guideline amount, statistics grid, donut chart of wealth by item type with legend, consumables breakdown (scrolls, elixirs, …).
- **Members**: wealth rankings with diverging color coding (relative to party average or expected wealth per member), per-member distribution bars, share of party wealth, GM include/exclude.
- **Items**: top-30 item rankings by value with owner/type/level/rarity/qty/value/share, filters (all / party stash / member), wealth-by-type summary table.
- **Settings (GM)**: level auto/manual, target wealth auto/manual with guideline breakdown, party stash toggle, member color basis, per-member exclusion, reset.
- Guideline from *GM Core p. 59, Table 10-9* including the "Different Party Sizes" adjustment (documented estimate for additional PCs).
- Player visibility mirrors the system rule: players only see identified items.
- Live refresh: open dashboards update when party or member inventories change.
