"use strict";
/*
 * Data model: turns the matrix data view into a flat list of visible rows (parents before children, like the Matrix).
 * Only type imports from the API, so it runs in unit tests without Power BI.
 */
import type powerbi from "powerbi-visuals-api";
import { toNum, toStr, fmtTip, Mode } from "./rules";

type Node = powerbi.DataViewMatrixNode;
type Objects = powerbi.DataViewObjects | undefined;

export interface Row<Id = unknown> {
    /** stable path key ("Area|Route"), used to keep focus on the same row after an update */
    key: string;
    name: string;
    depth: number;
    /** index of the parent row in the list, -1 at the top level */
    parent: number;
    bars: (number | null)[];
    /** target per bar (by position); empty when no Target field */
    targets: (number | null)[];
    pillText: string | null;
    labelText: string | null;
    tips: { name: string; value: string }[];
    id: Id;
    canExpand: boolean;
    collapsed: boolean;
    objects: Objects;
    /** main value / total of its level (top rows: the grand total; child rows: their parent); null when unknown */
    share: number | null;
    /** position among its siblings as shown (0 = first) */
    rank: number;
}

export interface Model<Id = unknown> {
    rows: Row<Id>[];
    barNames: string[];
    barFormats: string[];
    targetNames: string[];
    /** largest value per level, for the shared bar scale */
    levelMax: number[];
    anyExpandable: boolean;
    /** report theme colour from the format pane: Bars > Theme colour (fx, Field value e.g. [Theme Colour]); null when not set */
    accent: string | null;
    /** names of the Category levels (fields), e.g. ["Area", "Sub Area", "Route"] */
    levelNames: string[];
}

export interface ModelOptions {
    mode: Mode;
    sortByValue: boolean;
    topN: number;
    /** include targets in the shared scale so their markers fit */
    scaleWithTargets: boolean;
}

/**
 * idOf gets the node and its ancestors (top first): Power BI needs the whole chain in the selection id
 * (withMatrixNode per level), or expanding / selecting a lower-level row targets the wrong row.
 */
export function buildModel<Id>(m: powerbi.DataViewMatrix, o: ModelOptions, idOf: (n: Node, ancestors: Node[]) => Id): Model<Id> {
    const src = m.valueSources || [];
    const idx = (role: string) => src.map((c, i) => (c.roles?.[role] ? i : -1)).filter(i => i >= 0);
    const bars = idx("values"), targets = idx("target"), pill = idx("pillText"), label = idx("labelText"), tips = idx("tooltips");
    const rows: Row<Id>[] = [];
    // With the subtotal API on, Power BI puts a parent's totals in a subtotal child (rowSubtotalsType Top = first child),
    // not on the parent itself once a deeper level is in the query: read them from there.
    type Vals = { [k: number]: powerbi.DataViewMatrixNodeValue } | undefined;
    const own = (n: Node) => n.values && Object.keys(n.values).length ? n.values as Vals : undefined;
    const valuesOf = (n: Node): Vals => own(n) ?? own(n.children?.find(c => c.isSubtotal) as Node);
    const val = (n: Node, i: number) => valuesOf(n)?.[i]?.value;
    const topN = Math.max(0, Math.round(o.topN || 0));
    let anyExpandable = false;
    // fx colours arrive per row in node.objects (they are formatting, so they are not part of Export data)
    const objHex = (n: Node | undefined) => hexColour((n?.objects?.["bars"]?.["accentColor"] as { solid?: { color?: string } } | undefined)?.solid?.color);
    let accent: string | null = null;

    const levels = m.rows?.levels || [];
    const walk = (nodes: Node[] | undefined, depth: number, parent: number, path: string, ancestors: Node[], total: number | null) => {
        if (!nodes) return;
        let list = nodes.filter(n => !n.isSubtotal);
        if (bars.length && (total === null || total === 0)) {   // no total from Power BI: the siblings' sum (before Top N)
            let sum = 0, any = false;
            for (const n of list) { const x = toNum(val(n, bars[0])); if (x !== null) { sum += x; any = true; } }
            total = any ? sum : null;
        }
        let rank = 0;
        if (o.sortByValue && bars.length) list = list.slice().sort((a, b) => (toNum(val(b, bars[0])) ?? -Infinity) - (toNum(val(a, bars[0])) ?? -Infinity));
        if (topN > 0) list = list.slice(0, topN);
        for (const n of list) {
            // isCollapsed is true / false on rows that can expand; lower levels arrive only after a row is expanded
            // expandable = Power BI flags the row (isCollapsed true / false) AND its level can go deeper (not the last field)
            const lvl = levels[typeof n.level === "number" ? n.level : depth];
            const canExpand = (n.isCollapsed === true || n.isCollapsed === false) && lvl?.canBeExpanded !== false;
            const raw = n.levelValues?.[0]?.value ?? n.value;
            const name = raw === null || raw === undefined ? "(Blank)" : String(raw);
            const key = path + "|" + name;
            const row: Row<Id> = {
                key, name, depth, parent,
                bars: bars.map(i => toNum(val(n, i))),
                targets: targets.map(i => toNum(val(n, i))),
                pillText: pill.length ? toStr(val(n, pill[0])) : null,
                labelText: label.length ? toStr(val(n, label[0])) : null,
                tips: tips.map(i => ({ name: src[i].displayName, value: fmtTip(val(n, i), src[i].format) })),
                id: idOf(n, ancestors), canExpand, collapsed: canExpand ? n.isCollapsed !== false : true, objects: n.objects,
                share: null, rank: 0
            };
            // a row with no value at all (e.g. only an always-filled colour measure made Power BI return it) is not shown,
            // like native visuals. An open row is always kept (its children carry the data even without a total).
            const empty = row.bars.every(x => x === null) && row.targets.every(x => x === null) && row.pillText === null && row.labelText === null;
            if (empty && !(canExpand && !row.collapsed)) continue;
            const v0 = row.bars[0] ?? null;
            row.share = v0 !== null && total ? v0 / total : null;
            row.rank = rank++;
            anyExpandable = anyExpandable || canExpand;
            if (accent === null) accent = objHex(n);
            const me = rows.push(row) - 1;
            // children of an open row; also rows opened by Power BI's header "Expand to next level" (children sent, no flag)
            if (n.children?.length && (canExpand ? !row.collapsed : true)) walk(n.children, depth + 1, me, key, ancestors.concat([n]), row.bars[0] ?? null);
        }
    };
    const grand = (m.rows?.root?.children || []).find(t => t.isSubtotal);   // grand total row of the subtotal API
    walk(m.rows?.root?.children, 0, -1, "", [], grand && bars.length ? toNum(own(grand)?.[bars[0]]?.value) : null);
    if (accent === null)   // grand total (subtotal API) as a fallback source of the theme colour
        for (const t of m.rows?.root?.children || []) if (t.isSubtotal && accent === null) accent = objHex(t);

    const levelMax: number[] = [];
    if (o.mode !== "target") for (const r of rows) {
        let mx = levelMax[r.depth] || 0;
        for (const b of r.bars) if (b !== null && Math.abs(b) > mx) mx = Math.abs(b);
        if (o.scaleWithTargets) for (const t of r.targets) if (t !== null && t > mx) mx = t;
        levelMax[r.depth] = mx;
    }
    return {
        rows, levelMax, anyExpandable, accent,
        levelNames: (m.rows?.levels || []).map(l => String(l.sources?.[0]?.displayName ?? "")),
        barNames: bars.map(i => src[i].displayName), barFormats: bars.map(i => src[i].format || ""),
        targetNames: targets.map(i => src[i].displayName)
    };
}

/** Target for bar i: its own Target field; in Target mode bar 1 falls back to bar 2 (the original Target mode input). */
/** A #RGB / #RRGGBB / #RRGGBBAA colour (as the theme measure returns it), else null. */
export function hexColour(v: unknown): string | null {
    const t = typeof v === "string" ? v.trim() : "";
    return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(t) ? t.toUpperCase() : null;
}

/** rgba() of a #hex colour with the given alpha (for theme-tinted backgrounds). */
export function tint(hex: string, alpha: number): string {
    let h = hex.slice(1);
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    const n = parseInt(h.slice(0, 6), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Number of levels shown completely: 1 + each following level whose parents are all expanded. */
export function levelsShown(rows: Row[], levelCount: number): number {
    let shown = 1;
    for (let d = 0; d < levelCount - 1; d++) {
        const parents = rows.filter(r => r.depth === d && r.canExpand);
        if (!parents.length || parents.some(r => r.collapsed)) break;
        shown = d + 2;
    }
    return shown;
}

/**
 * Next step towards showing exactly `goal` levels ("+" / "-" keys): the row whose whole level should be toggled
 * (Power BI expands / collapses an entire level from one row), or -1 when the goal is reached.
 * Expanding goes top-down (a level's rows exist only once its parents are open); collapsing goes bottom-up.
 */
export function nextLevelStep(rows: Row[], goal: number): number {
    for (let d = 0; d < goal - 1; d++) {
        const k = rows.findIndex(r => r.depth === d && r.canExpand && r.collapsed);
        if (k >= 0) return k;
    }
    let deepest = -1;
    for (let k = 0; k < rows.length; k++) {
        const r = rows[k];
        if (r.depth >= goal - 1 && r.canExpand && !r.collapsed && (deepest < 0 || r.depth > rows[deepest].depth)) deepest = k;
    }
    return deepest;
}

export function targetOf(r: Row, i: number, mode: Mode): number | null {
    if (i < r.targets.length) return r.targets[i];
    if (mode === "target" && i === 0 && r.targets.length === 0 && r.bars.length > 1) return r.bars[1];
    return null;
}
