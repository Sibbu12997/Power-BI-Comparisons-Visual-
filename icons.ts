"use strict";
/*
 * Expand / collapse icons: the built-in shapes (16 x 16 box) and a safe parser for custom SVG icons.
 * Custom icons never reach the DOM as markup: only validated path data ("d") and a numeric viewBox are kept.
 */

export interface IconShape {
    viewBox: string;
    paths: string[];
    /** "stroke": outline drawn with the icon colour; "fill": solid shape */
    paint: "stroke" | "fill";
}

const BOX = "M2.5 2.5h11v11h-11z";
const RING = "M8 1.75a6.25 6.25 0 1 0 0 12.5a6.25 6.25 0 1 0 0-12.5z";
const H = "M5 8h6", V = "M8 5v6";

export const BUILT_IN: Record<string, IconShape> = {
    plusBox: { viewBox: "0 0 16 16", paths: [BOX, H, V], paint: "stroke" },     // the Matrix +/- icon
    minusBox: { viewBox: "0 0 16 16", paths: [BOX, H], paint: "stroke" },
    plus: { viewBox: "0 0 16 16", paths: ["M8 3v10", "M3 8h10"], paint: "stroke" },
    minus: { viewBox: "0 0 16 16", paths: ["M3 8h10"], paint: "stroke" },
    plusCircle: { viewBox: "0 0 16 16", paths: [RING, H, V], paint: "stroke" },
    minusCircle: { viewBox: "0 0 16 16", paths: [RING, H], paint: "stroke" },
    caretRight: { viewBox: "0 0 16 16", paths: ["M6 3.5l5 4.5-5 4.5z"], paint: "fill" },
    caretDown: { viewBox: "0 0 16 16", paths: ["M3.5 6l4.5 5 4.5-5z"], paint: "fill" },
    chevronRight: { viewBox: "0 0 16 16", paths: ["M6 3.5L10.5 8L6 12.5"], paint: "stroke" },
    chevronDown: { viewBox: "0 0 16 16", paths: ["M3.5 6L8 10.5L12.5 6"], paint: "stroke" },
    arrowRight: { viewBox: "0 0 16 16", paths: ["M3 8h10", "M9 4l4 4-4 4"], paint: "stroke" },
    arrowDown: { viewBox: "0 0 16 16", paths: ["M8 3v10", "M4 9l4 4 4-4"], paint: "stroke" }
};

export const EXPAND_SHAPES = [
    { value: "chevronRight", displayName: "Chevron arrow" }, { value: "caretRight", displayName: "Caret (solid arrow)" },
    { value: "arrowRight", displayName: "Arrow" }, { value: "plusBox", displayName: "Plus in box (Matrix)" },
    { value: "plus", displayName: "Plus" }, { value: "plusCircle", displayName: "Plus in circle" },
    { value: "custom", displayName: "Custom SVG" }
];
export const COLLAPSE_SHAPES = [
    { value: "chevronDown", displayName: "Chevron arrow" }, { value: "caretDown", displayName: "Caret (solid arrow)" },
    { value: "arrowDown", displayName: "Arrow" }, { value: "minusBox", displayName: "Minus in box (Matrix)" },
    { value: "minus", displayName: "Minus" }, { value: "minusCircle", displayName: "Minus in circle" },
    { value: "custom", displayName: "Custom SVG" }
];

const MAX_INPUT = 8000;
const PATH_OK = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]+$/;
const VIEWBOX_OK = /^\s*-?[\d.]+(?:[\s,]+-?[\d.]+){3}\s*$/;

/**
 * Reads a custom icon typed in the format pane. Accepts either raw path data ("M4 8h8...") or SVG markup
 * (<svg viewBox="0 0 24 24"><path d="..."/></svg>); from markup only viewBox and path d values are taken.
 * Returns null when nothing valid is found, so the caller falls back to a built-in shape.
 */
export function parseCustomIcon(input: string | null | undefined): IconShape | null {
    const text = (input || "").trim();
    if (!text || text.length > MAX_INPUT) return null;
    if (!text.includes("<")) return PATH_OK.test(text) ? { viewBox: "0 0 24 24", paths: [text], paint: "fill" } : null;
    const vb = /viewBox\s*=\s*["']([^"']+)["']/i.exec(text)?.[1];
    const paths: string[] = [];
    const re = /<path\b[^>]*?\sd\s*=\s*["']([^"']+)["']/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null && paths.length < 32) if (PATH_OK.test(m[1])) paths.push(m[1]);
    if (!paths.length) return null;
    const stroke = /fill\s*=\s*["']none["']/i.test(text) && /stroke\s*=/i.test(text);
    return { viewBox: vb && VIEWBOX_OK.test(vb) ? vb.trim().replace(/,/g, " ") : "0 0 24 24", paths, paint: stroke ? "stroke" : "fill" };
}

/** The shape to draw: the custom icon when chosen and valid, else the built-in one (or the state default). */
export function resolveIcon(shape: string, custom: string, fallback: string): IconShape {
    if (shape === "custom") return parseCustomIcon(custom) || BUILT_IN[fallback];
    return BUILT_IN[shape] || BUILT_IN[fallback];
}
