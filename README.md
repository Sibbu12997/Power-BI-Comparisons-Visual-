# Comparison Bar Chart (Power BI custom visual)

A hierarchical list of rounded bars, one row per category, laid out like a Matrix. Each row can show:
- **Bars:** the main bar over up to 3 comparison bars, or progress to a target.
- **Target:** an optional marker or track.
- **Value label:** value, % of total, or both.
- **Status pill:** ▲ / ▼ % change, or % of target.

Rows expand and collapse like the native Matrix, at any depth.
- **One row:** the arrow icon, → / ←, or right-click › Expand / Collapse.
- **A whole level:** Shift+click the icon, Shift+→ / Shift+←, or right-click › Entire level.
- **All rows one level deeper or shallower:** Power BI's own header icons (Expand to next level, Show next level, Drill up / down), or the `+` / `−` keys.

Other interactions:
- Click a row to cross-filter.
- Right-click for Drill through.
- Use Export data from the "…" header menu.

**Report setting:** in the visual's *General › Header icons*, turn on the drill icons and *More options*.

| | |
|---|---|
| Visual name | Comparison Bar Chart |
| guid | `cbarchartCAE4324EE12`. Keep it short: see the path-length rule below. |
| Current version | 2.6.1.0. The package is in `releases/`. |
| Previous name | *Mirnah Compare Bars* (v1.0.2.0) |

## Toolchain (exact versions used to build 2.6.1)

| Tool | Version |
|---|---|
| Node.js | 24.x (see `.nvmrc`) |
| powerbi-visuals-tools (`pbiviz`) | 5.6.0, installed locally by `npm ci` |
| powerbi-visuals-api | 5.11.0 |
| TypeScript | 5.5.4 |
| powerbi-visuals-utils-formattingmodel | 6.0.4 |
| powerbi-visuals-utils-dataviewutils | 6.1.x |
| Python | 3.x, only for the helper scripts |

`visual/package-lock.json` pins every package, so `npm ci` installs exactly the same versions.

## Quick start after cloning

From `visual/`:

```powershell
npm ci
```
```powershell
npx tsc --noEmit -p tsconfig.json
```
```powershell
npx eslint .
```
```powershell
npm test
```
```powershell
npx pbiviz package
```

- **What the commands do:**
  - `npm ci` installs the exact package versions.
  - The `tsc` line type-checks, and `eslint` runs Microsoft's custom-visual lint rules.
  - `npm test` runs the unit tests.
  - `pbiviz package` builds `visual/dist/<guid>.<version>.pbiviz`.
- **Bump the version:** change both `version` fields in `pbiviz.json` before every package. Desktop caches visuals by version.
- **Copy the release:** put each released `.pbiviz` into `releases/` and keep the old ones; rolling back means importing an older file.
- **Browser harness:**
  - It needs the build first (it loads `visual/.tmp/drop/visual.js`).
  - From the repository root, run `python -m http.server 8765` and open `http://localhost:8765/test/harness/index.html`.
  - The log at the bottom must end with `82 passed, 0 failed`.

## Folder

| Path | What |
|---|---|
| `visual/src/visual.ts` | DOM, events, rendering, expand / collapse, keyboard, tooltips, grow-in animation. |
| `visual/src/model.ts` | Matrix data view → flat row list (parents before children), subtotals, % of total, ranks. |
| `visual/src/rules.ts` | Pill rules, target geometry, number formats. Pure code, unit-tested. |
| `visual/src/icons.ts` | Built-in expand / collapse icons and the safe custom-SVG parser. |
| `visual/src/settings.ts` | Format pane. Every property must exist in `capabilities.json` under the same object. |
| `visual/capabilities.json` | Fields, data mapping (matrix, subtotal API, expand / collapse, drill) and format objects. |
| `visual/tools/gen_capabilities.py` | Regenerates the format objects in `capabilities.json` from `settings.ts`. Run it after adding a setting. |
| `visual/assets/` | `icon.svg` (source) and `icon.png` (20 × 20, used by the package). |
| `visual/AGENTS.md` | Rules and pitfalls for whoever edits the visual next. |
| `test/unit/` | Node unit tests, including parity tests against the v1.0.2.0 rules. |
| `test/harness/` | Browser harness: the packaged visual on a fake Power BI host. |
| `test/scripts/import_visual.py` | Registers a `.pbiviz` in a PBIR report: `CustomVisuals/<guid>/` plus the `report.json` entry. |
| `test/scripts/path_check.py` | Lists report files near Desktop's 260-character path limit. |
| `scripts/duplicate_sa_with_bars.py` | Mirnah report: copies the Sales Analysis page to "Sales Analysis (Comparison Bars)" with the bar visuals swapped. **Don't re-run on the live page:** the user has edited it since. |
| `scripts/patch_sa_copy_layout.py` | Mirnah report: in-place patch of that page (KPI chips, customer card, Sub Area views, Top 5 style). Re-runnable. |
| `releases/` | Released `.pbiviz` packages. |
| `docs/CHANGES-2.0.0.md` | Every change from 2.0 to 2.6 and its reason. |
| `docs/Requirements and Plan (phase 1).md` | The original requirements and plan. |

## Put it in a report (PBIR)

```powershell
python -I test\scripts\import_visual.py "<Report folder>" releases\cbarchartCAE4324EE12.2.6.1.0.pbiviz
```
```powershell
python -I test\scripts\path_check.py "<Report or project folder>"
```

Close Desktop on that report first. In a client's tenant, the alternative is an organizational visual: their Fabric admin uploads the `.pbiviz` once.

## Keep the guid short (path-length rule)

Power BI Desktop refuses to open a report when any file path reaches 260 characters.

The visual lives at `<Report>\CustomVisuals\<guid>\resources\<guid>.pbiviz.json`, so the guid counts twice.

- An earlier 50-character guid made that path 262 characters, and the live report could not open.
- Never lengthen the guid.
- Run `path_check.py` after registering the visual.

## Fields

| Field | Use |
|---|---|
| Category | 1 or more levels, e.g. Sub Area › Route. |
| Values | Up to 4 bars. The first is the main bar; the next are comparison bars. In Target mode, bar 2 is the target when no Target field is used. |
| Target (optional) | One target per bar, in the same order as Values. |
| Pill text (optional) | Text measure that replaces the pill text. The colour still comes from the rule. |
| Label text (optional) | Text measure that replaces the value label. |
| Tooltips | Extra tooltip measures. |

**Theme colour** is set in the format pane, not as a field, so it is not part of Export data. The setting is *Bars › Theme colour (fx)*, as Field value, bound to a measure that returns a #hex colour. In the Mirnah report that measure is `Trend Axis[CB Theme Colour]`.

## Business rules (must stay in step with the dashboard DAX)

- **Compare mode:**
  - Up is good; *Lower is better* flips this.
  - "New" when the comparison is blank or ≤ 0 and there are sales.
  - "–" when there is nothing to compare.
- **Target / achievement:**
  - % = value / target, with ✓ when the target is met.
  - Amber from *Amber from* (1 = off).
  - A target ≤ 0 counts as no target.
- **Pill text field:** always wins.

## Known limits

- **PDF / PowerPoint export:** the visual prints as "This visual does not support exporting". Only certified (AppSource) visuals export.
- **Customer tenants:** the admin must allow SDK visuals, or add this one as an organizational visual.
