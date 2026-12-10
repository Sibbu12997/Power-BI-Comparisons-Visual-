# Comparison Bar Chart: change report (10 Dec 2026)

Current release: **2.6.1.0** (`releases/`). Sections 1–7 describe 2.0.0; section 8 adds 2.1–2.3.

This version refactors and renames *Mirnah Compare Bars* 1.0.2.0.

The visual was never in the live report: it was only in a review copy, which is kept in `backup/`.

## 1. Project structure and backup

**Location and backup**
- The project moved out of `Mirnah_Sales_Dashboard_Live_Updated` into its own folder, `C:\Users\acer\Downloads\ComparisonBarChart`.
- The live report folder now holds only the live report and its backups, as before.
- A backup was taken before any change: `backup/2026-12-10_MirnahCompareBars_v1.0.2.0_before_refactor.zip`, containing the source, the v1.0.2.0 package, the review copy, the scripts and the plan.

**History**
- A local git repository holds the history.
- The first commit is the v1.0.2.0 baseline.

**Workspace cleanup**
- The unused `d3` and `@types/d3` packages were removed (67 packages).
- `webpack.statistics` output is no longer kept.
- The old review copy was removed from the working tree; it stays in the backup zip and the git history.

**Testing location:** all testing runs in `test/`, on a copy of the live report (`test/Review_ComparisonBarChart`). Live was not touched.

## 2. Matrix-style expand / collapse

| Matrix behaviour | Comparison Bar Chart 2.0 |
|---|---|
| +/− icon on rows that have children; none on the last level | Same. Shown only when Power BI flags the row as expandable (`isCollapsed`). |
| Clicking the icon expands or collapses that row only, without selecting | Same: one `toggleExpandCollapse` call, no cross-filter. |
| Clicking the row text selects (cross-filter); Ctrl adds | Same. |
| Right-click › Expand / Collapse (Selection, Entire level…) and Drill through | Now available. The menu is opened with the drillable role (`category`); v1.0.2.0 left it out, so those items were missing. |
| Expand state saved with the report and bookmarks | Same, because Power BI stores the state. |
| Leaf names line up under their parent's name | The empty icon slot is kept on leaf rows (format option). |
| Default icon: plus / minus in a box | The new default is "Plus in box (Matrix)" / "Minus in box (Matrix)". |
| Keyboard | Tree-grid keys: ↑ ↓ PgUp PgDn Home End move, → expands or steps into the first child, ← collapses or steps to the parent, Enter / Space selects, Shift+F10 or the menu key opens the menu, Esc clears. One tab stop for the whole list. |

**Additional behaviour**
- The icon flips at once and dims while Power BI fetches the new level.
- Focus stays on the same row after the data update.
- Screen readers get `treegrid`, `aria-level` and `aria-expanded`.

## 3. Expand / collapse icon formatting (Format pane › *Expand / collapse icons*)

**Layout**
- Position: before or after the name.
- Size: 8–60 px, the same range as the Matrix.
- Padding, space to text, alignment in the slot, nudge right and nudge down.
- Line thickness.
- Keep space on rows without children.

**Expand icon and collapse icon (set separately)**
- Shape:
  - Expand: plus in box, plus, plus in circle, caret, chevron, arrow, or Custom SVG.
  - Collapse: the matching minus / down shapes, or Custom SVG.
- Colour and background.

**Border:** on/off, colour, width, rounded corners.

**Hover:** icon colour, background, border colour.

**Custom SVG**
- Paste either raw path data or `<svg>` markup, for example from an icon library.
- Only `viewBox` and the `<path d>` values are kept, after checking them against the SVG path grammar. Anything else (scripts, event handlers, URLs) is ignored, and the visual falls back to the built-in icon.
- Image upload is not possible: the custom-visual `capabilities` schema has no image property type.

**Rendering:** icons are scalable vector paths (no font glyphs), so they stay sharp at any size. The colours come from CSS variables that are set once per update.

## 4. Target-based bars

**New Target field:** up to 4 targets, one per bar, in the same order as Values.

**Format pane › Target**
- Show target (card toggle).
- Bar length:
  - *Shared axis*: all rows on one axis, with the target as a marker.
  - *Fill relative to target*: each bar fills its own track. The target sits at *Target position* (default 85% of the width), so values above target visibly pass it.
- Target track on/off and colour.
- Marker colour, width and overhang.
- Optional *Colour bars by target status*, with on-target and off-target colours. This respects *Lower is better*.

**Behaviour against the target**

| Case | Bar | Marker |
|---|---|---|
| Below target | Stops before the marker | Drawn at the target |
| Equal to target | Ends exactly on the marker | Drawn at the target |
| Above target | Passes the marker | Drawn at the target |
| Over the visual width | Capped at the full width | Drawn at the target |
| Blank or ≤ 0 target | Bar only | None; the pill shows "–" |

**Related changes**
- *Target* mode now uses the Target field. Without one it still uses bar 2 as before, so existing setups keep working.
- New *Mode › Pill shows*: "% of target when a target exists". This lets a Compare chart (e.g. Sales vs YAGO bars) show achievement in the pill.
- Tooltips add the target and "% of target".

## 5. Code audit: bugs fixed

1. **Right-click menu**
   - **Before:** it was opened without the drillable role, so Power BI dropped the Expand / Collapse entries and logged a console error.
   - **Now:** the role is passed.
2. **Scrolling**
   - **Before:** every scroll event rebuilt all visible rows, even when the visible range had not changed.
   - **Now:** redraws are limited to one per animation frame and skipped when the range is unchanged.
3. **Event listeners**
   - **Before:** five listeners were added to every row element on every redraw.
   - **Now:** six listeners in total, delegated, added once.
4. **Tooltips**
   - **Before:** `show()` was called, and the tooltip items rebuilt, on every mouse move.
   - **Now:** `show()` runs once per row, then `move()`.
5. **Early format pane call**
   - **Before:** `getFormattingModel()` before the first update read an undefined settings model.
   - **Now:** it reads defaults.
6. **Non-numbers:** Infinity and NaN were accepted as numbers; they are now rejected.
7. **Target mode, negative target:**
   - **Before:** a negative target gave a meaningless %.
   - **Now:** it is treated as no target ("–").
8. **Target mode, lower is better:** *Lower is better* was ignored; it is now respected (higher-is-better output is unchanged).
9. **Target mode, over-achievement**
   - **Before:** the fill was capped at 100%, so over-achievement was invisible.
   - **Now:** the target sits at a set position and the bar can pass it.
10. **Keyboard: tab stops**
    - **Before:** every row was a tab stop.
    - **Now:** one tab stop with arrow-key navigation.
11. **Keyboard: focus after expand / collapse:** focus was lost; it is now restored to the same row.
12. **Resize:** every resize rebuilt the whole data model; a resize now only re-lays out.
13. **Format values**
    - **Before:** values such as negative heights or huge sizes were not checked.
    - **Now:** the format pane has min / max validators, and the code clamps every value.
14. **Errors**
    - **Before:** a drawing error left a blank visual.
    - **Now:** it shows a message and reports `renderingFailed`.
15. **Large data:** rows beyond the first data window were silently dropped. The visual now asks Power BI for the remaining segments with `fetchMoreData` (up to 100,000 rows).
16. **No-interaction hosts:** the visual now respects `allowInteractions` (e.g. dashboard tiles).
17. **High contrast:** not supported before. It now uses only the theme foreground / background colours and ignores fx colours.
18. **Header text:** long header text overflowed; it is now cut with an ellipsis.

## Security and input validation

- No `innerHTML`: all text is set through `textContent`.
- Custom SVG is reduced to validated path data and a numeric `viewBox`.
- Colours and numbers go through the CSSOM or attributes, never as markup.
- Privileges are empty: no web access, no local storage.

## Maintainability

- One 345-line file became five modules, with the pure logic separated from the DOM so it can be unit-tested.
- `capabilities.json` objects match the settings classes exactly: 91 properties, all checked.

## 6. Renaming

- **Display name:** Comparison Bar Chart.
- **Internal name:** `comparisonbarchart`.
- **GUID:** `comparisonbarchartCAE4324EE12D42038C8C01A4CBBDDC40`.
- **CSS prefix:** `cbc-`.
- **Description and package name:** updated, with no client name in the visual.
- **Version:** 2.0.0.0.
- **Compatibility:** the new GUID makes this a new visual. That is safe because 1.0.2.0 was never live. The phase 1 swap of 13 visuals will use the new GUID.

## 7. Test results

**Unit tests (`npm test`): 19 / 19 passed.** They cover:
- Compare pills identical to 1.0.2.0 across 676 value combinations.
- Target pills identical to 1.0.2.0 for positive targets.
- Value labels identical to 1.0.2.0 across all units and decimals.
- Target geometry for below, equal, above and capped values.
- The icon parser, including script / handler / URL injection attempts.
- Model flattening, subtotals, sort and top N.
- 30,000 rows built in about 150 ms.

**Browser harness (`test/harness`): 48 / 48 passed.** This is the packaged visual on a fake Power BI host. It covers:
- Rendering events and the row order with expanded children.
- Icon states, the leaf slot and indentation.
- Icon click → `toggleExpandCollapse` only, with instant feedback, children arriving, and collapse.
- Click, Ctrl+click, background clear and dimming.
- Right-click with role `category`.
- Tooltip show and move.
- Every keyboard key.
- Caret, circle, bordered and custom icons, and the icon position.
- Target below / equal / above and Target mode.
- Unsafe icon input, high contrast, resize-only updates and empty data.
- 30,000 rows.

**Real Power BI Desktop:** the off-screen render of `test/Review_ComparisonBarChart`, Sales Analysis page, with live data (see `test/render_SA_v2*.png`).
- **Item table (Compare):** same numbers as 1.0.2.0: 4.60M ▼1.7%, 28.16M ▲13.2%, 63.51M ▲2.2%, Triangle ▼100.0%. Matrix +/− icons shown.
- **Area vs Target, using the new Target field:** KEY ACCOUNT 40.56M at 93.7% and TRADITIONAL TRADE 25.20M at 99.4%. These are the same values the dashboard shows today.

**Speed, old vs new** (`test/bench`, 30,000 rows, median of 3 runs, same machine)

| | 1.0.2.0 | 2.0.0 |
|---|---|---|
| First render | 17–21 ms | 15–27 ms (same, within noise) |
| Data refresh | 14–22 ms | 17–21 ms (same, within noise) |
| Resize | 12–18 ms | 4 ms |
| Scroll step inside the drawn range | 2–2.4 ms | 0 ms (skipped) |
| Scroll to a new range | 2–3 ms | 1.8–2 ms |
| Event listeners per row | 5 (recreated every redraw) | 0 (6 shared) |
| Row elements in the DOM at 30,000 rows | 24 | 14–26 (visible rows only) |
| Package size | 24.9 KB JS | 40 KB JS (more features), 18 KB .pbiviz |

## Remaining limitations

1. **Click test in Desktop:** clicking in real Desktop (icons, right-click › Expand / Collapse entire level, Drill through, Export data, format pane) is still for the user. Here I tested with the fake host and an off-screen render only.
2. **Only Power BI's own expand-all:** "Expand all" / "Entire level" is offered by Power BI's context menu and visual header. The visual has no expand-all button of its own, matching the Matrix.
3. **Cross-highlighting:** the matrix data view does not support highlights from other visuals. Those visuals filter this one instead.
4. **Tooltip number formats:** tooltips show % formats as 0.0% and other numbers with up to 2 decimals. Full model format strings (currency symbols, custom formats) are not applied. Value labels use k / M as before.
5. **Number locale:** fixed to en-US, as before.
6. **Custom icons:** path data only, without gradients or per-path colours. Image upload is not available to custom visuals.
7. **Column hierarchies:** expand / collapse of columns is not supported by the custom-visual API.

## 8. Versions 2.1–2.3 (same day)

### 2.1: redesign

The redesign followed a UI/UX Pro Max design audit. It changes defaults only; every format option stays.

| Area | Before | Now |
|---|---|---|
| Expand / collapse icon | Plus / minus box swapped between two glyphs | One **chevron arrow** that rotates 90° when a row opens (160 ms; off when the OS asks for reduced motion). Grey when closed, brand blue when open. Round hover chip. The click target is larger than the drawn icon. |
| Row hierarchy | All rows looked the same | Rows with children are semibold and dark; child rows are regular and grey. An open parent gets a light tint. |
| Rhythm | No row lines | Hairline separators (#EEF1F5) and a hover tint (#F4F7FB). |
| Numbers | Proportional digits, bold 700 | Tabular figures so digits line up; semibold 600. |
| Selection | Only dimming the other rows | The selected row also gets a 3 px accent bar and a tint. The focus ring is kept. |

New Rows settings: child row colour, bold parent rows, separator lines and colour, hover background, selected-row accent.

### 2.2: three or four Category levels

**Expanding and collapsing**
- **One row:** the icon, right-click › Expand / Collapse › Selection, or → / ←.
- **A whole level:** **Shift+click** the icon, Shift+→ / Shift+←, or right-click › Expand / Collapse › Entire level.
- **All rows one level deeper or shallower:** Power BI's own **visual header icons** (Expand to next level, Show next level, Drill down, Drill up), or the `+` / `−` keys. The keys step one entire level per data update, so going from level 1 to level 4 works in one press per level.

**Readability**
- **Guide lines** (Rows › Level guide lines) join each child to its parent at every depth.
- When the name caption is empty, the header shows the level path, e.g. "Region › Area › Route › Customer".

**Behaviour**
- Rows opened by the header's "Expand to next level" (children sent without an expand flag) are shown.
- When a higher level closes, keyboard focus falls back to the nearest shown ancestor.

**Removed at the user's request:** an in-visual level bar (− 1 2 3 4 +). Power BI's own header icons are used instead.

### 2.3: report setup and robustness

**Header icons in the report**
- Power BI's header icons must be switched on in the report for the drill icons to show.
- The original SA tables had *Header icons* off, which also hid the "…" menu where **Export data** lives.
- `test/scripts/swap_review.py` now turns on only the 4 drill icons and the "…" menu; everything else stays off, like the report's other pages.
- The phase 1 swap must do the same.

**Keyboard robustness:** a key press now acts on the row that received it. Before, the visual used a remembered focused row, which could be stale when the browser skipped focus events (for example, a window without focus).

### Tests (2.3.0)

| Check | Result |
|---|---|
| Unit tests | 22 / 22 |
| Browser harness | 66 / 66. Adds: rotating arrow, colours, hierarchy styling, accent bar; 4 levels with `+` × 3 to 30 rows, `−` × 3 back, Shift+click and Shift+→ for a whole level, single-row click, guide lines, focus fallback, menu role |
| Desktop render | `test/render_SA_v2.3*.png`, live data. Same numbers; chevrons shown. Header icons appear on hover only, so a still render cannot show them; their settings were checked in `visual.json` |

### 2.3.1: shorter guid (live report would not open)

- **Error:** after the Sales Analysis copy was added to live, Desktop said "the specified path ... is too long".
- **Cause:** the visual's file `CustomVisuals\<guid>\resources\<guid>.pbiviz.json` was 262 characters in the live folder; the limit is 260.
- **Why the tests missed it:** they open copies from short temp folders.
- **Fix:**
  - The guid is now `cbarchartCAE4324EE12` (20 characters).
  - Live was re-registered and the copied page rebuilt; no file still names the old guid.
  - The longest live path is now 244, from the RoutePro AI visual. Ours is 202.
  - Backup before the fix: `backups\Live_before_short_guid_fix_20261210`.
- **Prevention:** `test/scripts/path_check.py` lists any report path of 240 characters or more.

### 2.4: expand / collapse fixed with real Power BI data, group headers, theme colour

**Bugs the user found in Desktop on 2.3.1**
- Expanding one row hid all the others until it was collapsed.
- An expanded Sub Area showed no Routes.
- An empty browser tooltip box covered row names.
- Arrows showed on rows that could not go deeper.

**Root causes**, proven with a diagnostic build that printed Power BI's raw data tree in an off-screen Desktop render with saved expand states:
1. **Subtotal API not enabled.** It only switches on when all six subtotal switches are declared; `levelSubtotalEnabled` and `rowSubtotalsType` were missing. Without it, after an expand Power BI sent only the expanded branch: no sibling rows and no parent totals.
2. **Row ids without their parent chain.** Microsoft requires `withMatrixNode` for every ancestor and then the node. Ids built from the row alone sent expand requests for the wrong row.
3. **Tooltip:** the browser's `title` attribute on names and icons drew the empty box.

**Fixes**
- **Subtotals:** the subtotal API is complete (rowSubtotalsType Top). Parent totals are read from Power BI's subtotal child row.
- **Row ids:** built from the full parent chain.
- **Arrows:** shown only where Power BI flags the row and the level `canBeExpanded`.
- **Tooltip:** title attributes removed; Power BI's own tooltip still shows the row.
- **Group headers:** open rows show the name only, full width, and their children carry the bars, like the original multi-level SA view. Rows › "Open rows as group headers".
- **Theme colour:** a new Accent field takes a #hex measure. The duplicate script binds the report measure `CB Theme Colour` = `IF ( NOT ISEMPTY ( Fact_Sales ), [Theme Colour] )`. Main bars, the open arrow, icon hover, the selected-row accent, the focus ring, the "New" pill and the open-row tint then follow the theme picker.
- **Why not plain `[Theme Colour]`:** it is never blank, which made Power BI return every member ("(Blank)" rows, routes without sales, slow cross joins).
- **Safety net:** the visual skips rows with no value at all (open parents are always kept).

**Verified in Desktop on a test copy:** Area, then KEY ACCOUNT, then AL MEERA GROUP 2 open.
- All 3 areas are shown, with totals 912M / 301M / 403M / 207M.
- The 6 Sub Areas and 10 Routes are shown with bars and pills, and there are no blank rows.

**Live:** 2.4.1 applied on 10 Dec 2026. Backup: `backups\Live_before_cbc_2_4_1_20261210`.

**Tests:** unit 27 / 27, harness 72 / 72.

### 2.5: tooltip fix, bar formatting, Top 5 look, theme in the format pane, icon (10 Dec 2026)

- **Blank white box over the bars, now gone**
  - **Cause:** the visual showed Power BI's tooltip on entering a row, then called `move()` with an empty item list, and Power BI redrew the tooltip with no content.
  - **Fix:** every move sends the row's items, so the tooltip shows the data. The harness now checks the content on move, not only the call count.
- **Bars card:** clear names, plus a new **Bar length** setting.
  - Bar thickness (px).
  - Comparison bar thickness (%).
  - Gap between main and comparison bar.
  - Bar length (% of the bar area): new.
  - Rounded corners (0 = square, 99 = fully round).
  - Background track and its colour.
- **Rows card:** "Row height (space between bars)".
- **Top 5 cards** follow the user's mock:
  - bar thickness 12, fully round, on a #E8EEF8 track;
  - row height 36, no separator lines;
  - text size 10;
  - no rank numbers.
- **Theme colour, now in the format pane**
  - The setting is Bars › "Theme colour (fx)", bound to Field value `Trend Axis[CB Theme Colour]`.
  - The Accent data field is removed, so the theme colour is no longer a column in Export data.
  - Verified in Desktop: with the Theme picker on Maroon, all 8 visuals turn maroon.
- **Icon:** `assets/icon.svg` is the source, and `icon.png` is 20 × 20, pixel-snapped. It shows an expand chevron next to three rounded brand-blue bars, each over a lighter comparison bar.
- **Live:** backups `Live_before_cbc_2_5_1_20261210` and `Live_before_cbc_icon_20261210`.
- **Tests:** unit 27 / 27, harness 77 / 77.

### 2.5.3 and the user's layout of "Sales Analysis (Comparison Bars)" (10 Dec 2026)

**The page is now hand-edited by the user.** At 13:07 the user removed the Wastage % and Buying Customers tiles and moved the donut and the Area view. Patch it in place with `scripts/patch_sa_copy_layout.py`. **Never re-run `duplicate_sa_with_bars.py`** on it: that rebuilds the page and would undo the user's layout.

**What the patch does**
- **KPI chips:** deletes the chip buttons of the removed tiles and re-spaces the other 6 at (1598 + 13.2) / 6 = 268.5 px.
- **Category visual:** the donut becomes a Comparison Bar Chart like Modern UI's "Sales Amt by Customer Hierarchy":
  - Customer Category › Customer;
  - single theme-coloured bar (format fx), sorted high to low;
  - grey value labels, no pill or header;
  - report measures `CB Customer Title` ("Sales by Customer Hierarchy – Value/Volume") and `CB Customer Subtitle` ("YTD · Customer Category › Customer");
  - drill icons and the "…" menu in the header.
- **Right column:**
  - both Area views (vs Target, and the hidden vs YAGO, which had been left in the old spot) go to (1108, 764), flush with the KPI band and level with the table;
  - the navigator goes back to the title row at (1442, 772).
- **Clean-up audit:** all 16 page bookmarks are used, and there are no orphaned hidden layers or empty groups. Only the 2 chips were dead.

**Visual 2.5.3:** a scrolling list now reserves the scrollbar's width; before, values were cut off on the right.

**Live:**
- Backup: `backups\\Live_before_sa_copy_layout_20261210`.
- The original SA page is untouched: Desktop's save only renumbered z / tab order there.

### 2.6: % of total, name above the bar, rank shading, grow-in effect (10 Dec 2026)

**New format options**
- **Value labels › Show:** Value / % of total / both.
  - Top rows: share of the grand total (subtotal API).
  - Child rows: share of their parent.
  - Fallback: the siblings' sum.
- **Rows › Layout:** "Name above the bar" puts the name and label on one line and the bar across the row underneath (the Modern UI card).
- **Bars › Bar length scale:** "Largest bar = full track", or "100% of total = full track" (bar length = share).
- **Bars › Lighter bars for lower ranks:** 1, 0.72, 0.52, 0.4, then 0.32.
- **Bars › Animate bars on load (+ time):**
  - bars grow in from the left, 35 ms apart per row;
  - all rows animate on a data / filter change, and only the new rows after an expand;
  - scrolling never replays it, and it is off under reduced motion.

**Customer category card on live**
- Stacked layout, % of total, share-length bars on a #E8EEF8 track, rank shading and grow-in.
- Subtitle: "YTD · share of total sales · Customer Category › Customer".
- Applied through `patch_sa_copy_layout.py`.

**Tests:** unit 29 / 29, harness 82 / 82. Backup: `backups\\Live_before_cbc_2_6_1_20261210`.

### Sub Area view and alignment (10 Dec 2026, live)

- **vs YAGO view:** now "Sub Area-wise Sales vs YAGO".
  - Sub Area › Route, sorted high to low.
  - New report measure `CB SubArea LY Title`; the original page keeps its Area view.
- **Height:** both Area views (vs Target and vs YAGO) are as tall as the Item / Customer / Route table (370), so the cards end on one line.
- **Live:** backup `backups\\Live_before_subarea_yago_20261210`. The report check is unchanged and the original SA page is untouched.

### Top 5 style, vs Target by Sub Area (10 Dec 2026, live)

- **Top 5 cards:** all three now use the user's own Top 5 Routes format: 30 px square bars, no gap, a #E8EEF8 track, 36 px rows, text size 10.
- **vs Target view:** now Sub Area › Route, sorted high to low.
  - 12 px round bars on a #E8EEF8 track; target at 85% of the track.
  - **Amber target line** (#F59E0B, 3 px, overhang 4).
  - Title measure `CB SubArea Target Title`, shortened to "Sub Area vs Target (Volume) · YTD" and "Sub Area vs YAGO · YTD" so they clear the view buttons.
- **Live:** backup `backups\\Live_before_top5_subarea_target_20261210`. The report check is unchanged and the original SA page is untouched.
