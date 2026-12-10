// Unit tests for the pure rules. Run: npm test (from ../../visual)
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("./build/rules.js");

// v1.0.2.0 pill rule, copied verbatim in behaviour, to prove the refactor changed nothing for existing modes
const pctOld = (x) => (Math.abs(x) * 100).toFixed(1) + "%";
function legacyPill(mode, bars, lower, amber, pillText) {
    const v = bars[0], c = bars.length > 1 ? bars[1] : null; let res = null;
    if (mode === "compare" && bars.length > 1) {
        if (v === null && c === null) res = null;
        else if (c === null || c <= 0) res = { text: (v ?? 0) > 0 ? "New" : "–", state: (v ?? 0) > 0 ? "new" : "neutral" };
        else { const p = ((v ?? 0) - c) / c; const good = lower ? (v ?? 0) <= c : (v ?? 0) >= c; res = { text: (p >= 0 ? "▲ " : "▼ ") + pctOld(p), state: good ? "good" : "bad" }; }
    } else if (mode === "target" && bars.length > 1) {
        if (c === null || c === 0) res = v === null ? null : { text: "–", state: "neutral" };
        else { const x = (v ?? 0) / c; res = { text: pctOld(x) + (x >= 1 ? " ✓" : ""), state: x >= 1 ? "good" : (amber < 1 && x >= amber ? "amber" : "bad") }; }
    }
    if (pillText !== null) res = { text: pillText, state: res ? res.state : "neutral" };
    return res;
}
const vals = [null, 0, -5, 1, 50, 94, 95, 99.99, 100, 100.0001, 120, 4.6e6, 28.16e6];
const newPill = (mode, bars, lower, amber, override) => R.pillFor({ mode, basis: "auto", value: bars[0] ?? null,
    compare: bars.length > 1 ? bars[1] : undefined, target: mode === "target" && bars.length > 1 ? bars[1] : null, lowerIsBetter: lower, amberAt: amber, override });

test("compare pill identical to v1.0.2.0 for every value pair", () => {
    let n = 0;
    for (const v of vals) for (const c of vals) for (const lower of [false, true]) for (const ov of [null, "x"]) {
        assert.deepEqual(newPill("compare", [v, c], lower, 0.95, ov), legacyPill("compare", [v, c], lower, 0.95, ov), `v=${v} c=${c} lower=${lower}`); n++;
    }
    assert.ok(n > 600);
});
test("target pill identical to v1.0.2.0 (positive targets, higher is better)", () => {
    for (const v of vals) for (const t of vals.filter(x => x === null || x >= 0)) for (const amber of [0.95, 1, 0.5])
        assert.deepEqual(newPill("target", [v, t], false, amber, null), legacyPill("target", [v, t], false, amber, null), `v=${v} t=${t} amber=${amber}`);
});
test("one bar in compare mode: no pill (as before)", () => {
    assert.equal(newPill("compare", [100], false, 0.95, null), null);
    assert.equal(newPill("single", [100, 90], false, 0.95, null), null);
});
test("target rule: below / equal / above, and lower-is-better flips it", () => {
    const p = (v, t, lower = false) => R.pillFor({ mode: "target", basis: "auto", value: v, compare: undefined, target: t, lowerIsBetter: lower, amberAt: 0.95, override: null });
    assert.deepEqual(p(80, 100), { text: "80.0%", state: "bad" });
    assert.deepEqual(p(96, 100), { text: "96.0%", state: "amber" });
    assert.deepEqual(p(100, 100), { text: "100.0% ✓", state: "good" });
    assert.deepEqual(p(130, 100), { text: "130.0% ✓", state: "good" });
    assert.deepEqual(p(80, 100, true), { text: "80.0% ✓", state: "good" });
    assert.deepEqual(p(130, 100, true), { text: "130.0%", state: "bad" });
    assert.deepEqual(p(50, -10), { text: "–", state: "neutral" });   // a negative target is no target
});
test("pill basis 'target' shows achievement in Compare mode when a target exists", () => {
    const i = { mode: "compare", basis: "target", value: 90, compare: 80, target: 100, lowerIsBetter: false, amberAt: 1, override: null };
    assert.deepEqual(R.pillFor(i), { text: "90.0%", state: "bad" });
    assert.deepEqual(R.pillFor({ ...i, target: null }), { text: "▲ 12.5%", state: "good" });   // falls back to the change
});
test("meetsTarget", () => {
    assert.equal(R.meetsTarget(100, 100, false), true);
    assert.equal(R.meetsTarget(99, 100, false), false);
    assert.equal(R.meetsTarget(99, 100, true), true);
    assert.equal(R.meetsTarget(null, 100, false), null);
    assert.equal(R.meetsTarget(5, 0, false), null);
});
test("bar geometry: shared axis and fill relative to target", () => {
    assert.deepEqual(R.barGeom(50, 80, 200, "shared", 100, 0.85), { fill: 100, track: 160, marker: 160 });
    assert.deepEqual(R.barGeom(150, 80, 200, "shared", 100, 0.85), { fill: 200, track: 160, marker: 160 });   // capped at the width
    const below = R.barGeom(50, 100, 200, "target", 0, 0.8), eq = R.barGeom(100, 100, 200, "target", 0, 0.8), above = R.barGeom(110, 100, 200, "target", 0, 0.8);
    assert.equal(below.fill, 80); assert.equal(below.marker, 160);
    assert.equal(eq.fill, 160); assert.equal(eq.fill, eq.marker);              // equal: fill ends on the marker
    assert.ok(Math.abs(above.fill - 176) < 1e-9); assert.ok(above.fill > above.marker);   // above: passes the marker
    assert.equal(R.barGeom(500, 100, 200, "target", 0, 0.8).fill, 200);       // capped
    assert.deepEqual(R.barGeom(null, 100, 200, "target", 0, 0.8).fill, 0);
    assert.deepEqual(R.barGeom(-5, null, 200, "shared", 100, 0.85), { fill: 0, track: null, marker: null });
    assert.equal(R.barGeom(10, 0, 200, "target", 100, 0.85).marker, null);     // zero target: shared, no marker
});
test("value labels identical to v1.0.2.0", () => {
    const old = (v, u, d) => { if (v === null) return ""; const g = (x, dd) => x.toLocaleString("en-US", { minimumFractionDigits: dd, maximumFractionDigits: dd }); const a = Math.abs(v);
        if (u === "m" || (u === "auto" && a >= 1e6)) return g(v / 1e6, d) + "M"; if (u === "k" || (u === "auto" && a >= 1e3)) return g(v / 1e3, 0) + "k"; return g(v, 0); };
    for (const v of [null, 0, 12.4, 999, 1000, 45210, 999999, 1e6, 4.6e6, 28160000, -63510000]) for (const u of ["auto", "none", "k", "m"]) for (const d of [0, 1, 2])
        assert.equal(R.fmtValue(v, u, d), old(v, u, d), `${v} ${u} ${d}`);
});
test("tooltip numbers and toNum edge cases", () => {
    assert.equal(R.fmtTip(0.9584, "0.0%"), "95.8%");
    assert.equal(R.fmtTip(1234.567, "#,0"), "1,234.57");
    assert.equal(R.fmtTip("Triangle", ""), "Triangle");
    assert.equal(R.toNum(Infinity), null); assert.equal(R.toNum(NaN), null); assert.equal(R.toNum(""), null); assert.equal(R.toNum(true), null); assert.equal(R.toNum("12"), 12);
    assert.equal(R.clamp(500, 8, 60, 12), 60); assert.equal(R.clamp(undefined, 8, 60, 12), 12); assert.equal(R.clamp(NaN, 8, 60, 12), 12);
});
