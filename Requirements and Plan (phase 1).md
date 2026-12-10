# Mirnah Compare Bars: custom visual, requirements and plan

Status: **draft for review**. Nothing is built yet. 9 Dec 2026.

## 1. Why

The Sales Analysis bar tables are drawn today by SVG measures (`SA Row SVG`, `SA Ach SVG`, `SA Top SVG`). That works, but it has five drawbacks:

- Export data returns picture code instead of numbers.
- Every look change means editing DAX.
- The "+" expand icon can't be changed.
- Each extra bar means more DAX.
- The same bar style can't be reused on other pages.

One custom visual replaces all of that. It gets real numbers, draws the bars itself, and has its own format pane, like Power BI's own visuals.

## 2. Where it would be used

Phase 1 scope (your decision, 9 Dec 2026): **Sales Analysis + Wastage Analysis + Good Return = 13 visuals.**

| Phase | Page | Visual today | New mode and fields |
|---|---|---|---|
| 1 | Sales Analysis | Item / Customer / Route (3 tables) | Compare: Sales over YAGO, value, vs YAGO % |
| 1 | Sales Analysis | Area-wise vs YAGO | Compare (same) |
| 1 | Sales Analysis | Area-wise vs Target | Target: Achieved on a target track, Ach % ✓ |
| 1 | Sales Analysis | Top 5 Routes / Items / Customers (3) | Single: Sales bar and value, page Top 5 filter |
| 1 | Wastage Analysis | Wastage by Area › Sub Area › Route | Compare: Wastage over `Wastage (View) LY`, **lower is better** (red when up) |
| 1 | Wastage Analysis | Wastage by Sub Major Category › Item Group › Item | Compare (same) |
| 1 | Wastage Analysis | Wastage by Customer Category › Customer | Compare (same) |
| 1 | Good Return | Good Return by Area › Sub Area › Route | Compare: Good Return over `Good Return (View) LY`, lower is better; Return Rate in the tooltip |
| 1 | Good Return | Good Return by Customer Category › Customer | Compare (same) |
| 1 | Good Return | Good Return by Sub Major Category › Item Group › Item | Compare (same); Return Rate and Not Moving in the tooltip |
| 2 | Target vs Achievement | Target vs Achieved by Item Package | Target mode |
| later, optional | Supervisor, Sales Geography, Inventory, Cockpit | bar charts where the same look fits | |

The YAGO measures for Wastage and Good Return already exist, so no new DAX is needed. Each page keeps its own Top 10 / customer return table as is.

## 3. Requirements gathered

| # | Requirement | Source |
|---|---|---|
| R1 | Rounded (pill) bars, the mock's look | Archana 8 Dec meeting ("those bars in the SVG"); you |
| R2 | 2 or more bars per category (e.g. Sales over YAGO, or Sales / YAGO / Target) | you; mock |
| R3 | Value at the end of the row in K / M, and a % pill (green up, red down) | mock; you ("like this, not this type") |
| R4 | vs Target view: bar on a light track, % with ✓ at 100% or more | mock |
| R5 | Hierarchy with expand / collapse, using an arrow instead of the "+" | you; mock (▸ / ▾) |
| R6 | Export data gives real numbers | you |
| R7 | All styling from the format pane, like a native visual | you |
| R8 | No rank numbers on Top lists | you |
| R9 | Must not slow the page | Archana ("if it compromises performance I don't need it"); you |
| R10 | Same look on Sales Analysis, Wastage and Good Return | Archana |
| R11 | Click through to detail / comparison pages | Archana ("land on the details / comparison report") |
| R12 | Mirnah names and colours; no AI wording | you; Archana |
| R13 | Formatting driven by DAX / theme, like native visuals: fx (field value, rules, gradient) on colours, e.g. bars from `[Theme Colour]`, pill colours from a measure | you |

## 4. Capabilities

**Must have (phase 1)**

- **Fields:**
  - Category: 1 to 3 levels, drill and expand like a matrix
  - Values: any number of measures, one bar each; the first is the main value
  - Tooltips: extra fields shown on hover
- **Modes:**
  - *Compare*: main bar over the comparison bar(s), value, and % change pill
  - *Target*: track bar plus % of target, with ✓
  - *Single*: one bar plus value (Top lists)
- **Bars:**
  - colour per measure (or the report theme colour)
  - height, rounding (0 = square, up to full pill), and gap between the bars of one row
  - optional light track behind the main bar
- **Value label:** on / off, display units (Auto / None / K / M), decimals, font and colour.
- **% pill:**
  - on / off and colours (good, bad, neutral)
  - "higher is better" switch, so Wastage turns red when it rises
  - Target mode: the amber threshold (default 95%)
  - the same rules as today: "New" when there was no YAGO, "–" when there's nothing to compare
- **Rows:**
  - height, padding and font
  - sort by value (high to low) or by name
  - optional "show only top N" in the visual (the page's Top N filter also works)
- **Expand / collapse:** native expand and collapse; arrow style (▸ / ▾, chevron or plus), colour and size.
- **Header row:** optional column captions (e.g. "Sales", "vs YAGO %"), legend on / off.
- **Interaction:**
  - click a row to cross-filter the page; Ctrl+click for several
  - tooltips
  - right-click menu, which gives Drill through to detail pages (R11)
  - Export data
  - keyboard focus
- **Conditional formatting (fx), like native visuals (R13):**
  - **fx button on every colour setting:**
    - bar colour (per measure)
    - track colour
    - value label colour
    - % pill background and text colour
    - row background (highlight)
    - expand arrow colour
  - **The three fx options, with examples:**
    - *Field value*: any measure returning a hex colour, e.g. `[Theme Colour]`, or a DAX rule like today's chip colours
    - *Rules*: e.g. below 95% = red
    - *Gradient*: e.g. light to dark by value
  - **Per row and per bar:** colours can differ by row (e.g. each route by its own status) and by bar (Sales vs YAGO).
  - **Optional DAX text fields:**
    - *Pill text*: a measure that overrides the % pill's text, e.g. "Partial day", "New", or any business wording
    - *Label text*: a measure that overrides the value label, e.g. "4.6M Ltr"
  - **Without these fields** the visual uses its own built-in rules, so no DAX is required.
- **Look:**
  - defaults to the report theme's colours (palette)
  - the report theme file can set this visual's default formatting, so all pages match
  - matches the white rounded cards already used
- **Large lists:** smooth with several thousand rows (customers), by only drawing the visible rows.

**Should have (phase 2)**

- A target marker (thin line) on compare bars, e.g. YAGO bar plus target tick.
- Conditional bar colour (e.g. red when below target).
- Data labels inside or outside the bar.
- A search box to find a row in long lists (customers).
- Per-row link to another page (page navigation) without a drill-through setup.

**Could have (later)**

- Small trend spark per row (last 7 days).
- Stacked mode (e.g. good return split by reason).
- Saved sort and expand state in bookmarks.

## 5. Technical plan

- **Project:**
  - folder `MirnahCompareBars-visual\`, next to the report folder (never inside it)
  - TypeScript, Power BI Visuals SDK (`powerbi-visuals-tools` 5.6, API 5.11)
  - Node.js 24 is already installed
- **Packages:** only from the approved list: `d3-selection` and `powerbi-visuals-utils-formattingmodel` (plus `tooltiputils`). Number formatting (K / M) is written in the visual, so nothing else is needed.
- **Data:** matrix data shape (needed for the hierarchy and native expand / collapse), with up to 30,000 rows.
- **Format pane:** cards for Bars, Values, % pill, Rows, Expand icon, Header.
- **fx support:**
  - Colour settings are declared as "constant or rule" with a per-row / per-bar selector, which is what gives them the fx button in the format pane.
  - The two text fields (Pill text, Label text) are extra measure fields in the Fields pane.
- **Build check:** TypeScript compile check after every change; package only at checkpoints, with the version bumped each time so Desktop doesn't use an old copy.
- **Into the report:**
  - copy the `.pbiviz` into the report's custom visuals folder
  - register it the same way the RoutePro AI visual is registered
  - then swap the 7 tables on a **test copy first**
- **Testing on the copy:**
  - the same numbers and % as today's tables, checked visually
  - Export data shows real numbers
  - expand / collapse, cross-filter and tooltips work
  - load time is not worse than today
- **Go live:** back up, swap the 7 tables, delete the 3 SVG measures (and their helpers), report check, live render.
- **Rollback:** restore the backup folder, as with every earlier change.

## 6. What gets removed after go-live

- Measures `SA Row SVG`, `SA Ach SVG`, `SA Top SVG` and their now-unused helpers.
- The 7 table visuals. One custom visual sits in each place, and the Item / Customer / Route and vs Target / vs YAGO switches keep their Bookmark Navigators.
- The Comparison / Sales Details / Achievement tables stay as they are, since they're many-column tables. Their % pills stay as SVG unless you decide otherwise.

## 7. Limits and risks

- **Power BI Service:** viewers only see SDK-built visuals if the tenant admin allows "visuals created using the Power BI SDK". Otherwise these visuals are blank in the Service; Desktop always shows them.
- **Not certified:** Export to PDF / PowerPoint and email subscriptions don't render uncertified custom visuals. Export data works. Certification is a separate Microsoft process (later, optional).
- **Updates:** each new version must be re-imported into the report (versioned, so Desktop picks it up).
- **My testing:** I can't click inside Desktop. You do one click-through after each version; I check renders, numbers and export.

## 8. Decisions needed from you

1. ~~Scope of phase 1~~: **decided: Sales Analysis + Wastage + Good Return (13 visuals).**
2. ~~% rules~~: **decided: keep today's rules as the built-in default.** Up = green, down = red ("lower is better" reverses this for Wastage and Good Return); "New" when there was no YAGO; "–" when there's nothing to compare; vs Target amber from 95%, ✓ at 100%. Pages can override them with fx / Pill text.
3. ~~Click behaviour~~: **decided: a click cross-filters the page**, like now. Right-click still offers Drill through to detail pages.
4. ~~Tenant setting~~: **confirmed: SDK-built visuals are allowed** in your Service tenant.

Status: all decisions made, so the plan is ready to build.

## 9. Phases

1. Build the visual (Must-have list), test on a copy, review with you.
2. Swap the 13 visuals on Sales Analysis, Wastage and Good Return (test copy, then live), remove the SVG measures.
3. Target vs Achievement and the Should-have items.
