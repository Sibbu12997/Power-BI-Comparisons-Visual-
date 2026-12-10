"use strict";
/*
 * Pure business rules and number helpers (no DOM, no Power BI host): unit-tested in ../test/unit.
 * Pill rules are the dashboard's existing rules and must stay in step with its DAX.
 */

export type Mode = "compare" | "target" | "single";
export type State = "good" | "bad" | "amber" | "new" | "neutral";
export interface Pill { text: string; state: State }

export const toNum = (v: unknown): number | null => {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};
export const toStr = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));
export const clamp = (v: number | null | undefined, lo: number, hi: number, dflt: number): number =>
    v === null || v === undefined || !Number.isFinite(v) ? dflt : Math.min(hi, Math.max(lo, v));
export const pct = (x: number): string => (Math.abs(x) * 100).toFixed(1) + "%";

export interface PillInput {
    mode: Mode;
    /** "auto": Compare = change vs bar 2, Target = % of target; "target": % of target whenever a target exists */
    basis: "auto" | "target";
    value: number | null;
    /** bar 2; undefined when the visual has only one bar */
    compare: number | null | undefined;
    target: number | null;
    lowerIsBetter: boolean;
    amberAt: number;
    /** Pill text field: always wins (state still comes from the rule) */
    override: string | null;
}

function achievement(v: number | null, t: number | null, lowerIsBetter: boolean, amberAt: number): Pill | null {
    if (t === null || t <= 0) return v === null ? null : { text: "–", state: "neutral" };
    const x = (v ?? 0) / t;
    const good = lowerIsBetter ? x <= 1 : x >= 1;
    const amber = !good && !lowerIsBetter && amberAt < 1 && x >= amberAt;
    return { text: pct(x) + (good ? " ✓" : ""), state: good ? "good" : amber ? "amber" : "bad" };
}

function change(v: number | null, c: number | null, lowerIsBetter: boolean): Pill | null {
    if (v === null && c === null) return null;
    if (c === null || c <= 0) return (v ?? 0) > 0 ? { text: "New", state: "new" } : { text: "–", state: "neutral" };
    const p = ((v ?? 0) - c) / c;
    const good = lowerIsBetter ? (v ?? 0) <= c : (v ?? 0) >= c;
    return { text: (p >= 0 ? "▲ " : "▼ ") + pct(p), state: good ? "good" : "bad" };
}

export function pillFor(i: PillInput): Pill | null {
    let res: Pill | null = null;
    if (i.mode === "target" || (i.basis === "target" && i.target !== null)) res = achievement(i.value, i.target, i.lowerIsBetter, i.amberAt);
    else if (i.mode === "compare" && i.compare !== undefined) res = change(i.value, i.compare, i.lowerIsBetter);
    if (i.override !== null) res = { text: i.override, state: res ? res.state : "neutral" };
    return res;
}

/** Whether a value meets its target (lowerIsBetter flips it); null without a usable target. */
export function meetsTarget(v: number | null, t: number | null, lowerIsBetter: boolean): boolean | null {
    if (v === null || t === null || t <= 0) return null;
    return lowerIsBetter ? v <= t : v >= t;
}

export interface BarGeom { fill: number; track: number | null; marker: number | null }

/**
 * Bar geometry in pixels.
 * - shared: every bar on one axis (max = largest bar / target of the level); the target is a marker on that axis.
 * - target: the bar fills relative to its own target; the target sits at `pos` (0-1) of the width so values
 *   above target still have room (capped at the full width).
 */
export function barGeom(v: number | null, t: number | null, width: number, scale: "shared" | "target", max: number, pos: number): BarGeom {
    const w = Math.max(0, width), val = v !== null && v > 0 ? v : 0;
    if (scale === "target" && t !== null && t > 0) {
        const p = clamp(pos, 0.1, 1, 0.85);
        return { fill: Math.min(w, w * p * (val / t)), track: w * p, marker: w * p };
    }
    const m = max > 0 ? max : 1;
    const tt = t !== null && t > 0 ? Math.min(w, w * t / m) : null;
    return { fill: Math.min(w, w * val / m), track: tt, marker: tt };
}

// ---------- number formatting (Intl formatters are cached: creating them is the expensive part)
const cache = new Map<string, Intl.NumberFormat>();
function nf(min: number, max: number): Intl.NumberFormat {
    const k = min + "|" + max;
    let f = cache.get(k);
    if (!f) { f = new Intl.NumberFormat("en-US", { minimumFractionDigits: min, maximumFractionDigits: max }); cache.set(k, f); }
    return f;
}

/** Value label: Auto = M (decimals) from 1e6, k (no decimals) from 1e3, else whole number. */
export function fmtValue(v: number | null, units: string, decimals: number): string {
    if (v === null) return "";
    const d = clamp(Math.round(decimals), 0, 6, 2), a = Math.abs(v);
    if (units === "m" || (units === "auto" && a >= 1e6)) return nf(d, d).format(v / 1e6) + "M";
    if (units === "k" || (units === "auto" && a >= 1e3)) return nf(0, 0).format(v / 1e3) + "k";
    return nf(0, 0).format(v);
}

/** Tooltip value: % formats as 0.0%, numbers with up to 2 decimals, text as is. */
export function fmtTip(v: unknown, format: string | undefined): string {
    if (v === null || v === undefined) return "";
    const n = toNum(v);
    if (n === null) return String(v);
    if ((format || "").includes("%")) return nf(1, 1).format(n * 100) + "%";
    return nf(0, 2).format(n);
}
