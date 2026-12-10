const test = require("node:test");
const assert = require("node:assert/strict");
const { buildModel, targetOf } = require("./build/model.js");

const src = [
    { displayName: "Sales", roles: { values: true }, format: "#,0" },
    { displayName: "YAGO", roles: { values: true } },
    { displayName: "Target", roles: { target: true } },
    { displayName: "Return rate", roles: { tooltips: true }, format: "0.0%" }
];
const node = (value, vals, extra = {}) => ({ value, levelValues: [{ value }], values: Object.fromEntries(vals.map((v, i) => [i, { value: v }])), ...extra });
const matrix = () => ({
    valueSources: src,
    rows: { levels: [{}, {}], root: { children: [
        node("North", [300, 250, 280, 0.05], { isCollapsed: false, children: [
            node("R1", [200, 150, 210, 0.02]), node("R2", [100, 100, 70, 0.1]), node(null, [5, null, null, null]),
            node("Total", [305, 250, 280, null], { isSubtotal: true })
        ] }),
        node("South", [500, 600, 450, 0.01], { isCollapsed: true }),
        node("Central", [50, null, null, null], { isCollapsed: true }),
        node("Grand", [850, 850, 730, null], { isSubtotal: true })
    ] } }
});
const opts = { mode: "compare", sortByValue: false, topN: 0, scaleWithTargets: true };

test("flattens expanded rows parent-first, skips subtotals, keeps keys / parents", () => {
    const m = buildModel(matrix(), opts, n => n.value);
    assert.deepEqual(m.rows.map(r => r.name), ["North", "R1", "R2", "(Blank)", "South", "Central"]);
    assert.deepEqual(m.rows.map(r => r.depth), [0, 1, 1, 1, 0, 0]);
    assert.deepEqual(m.rows.map(r => r.parent), [-1, 0, 0, 0, -1, -1]);
    assert.equal(m.rows[1].key, "|North|R1");
    assert.deepEqual(m.rows.map(r => [r.canExpand, r.collapsed]), [[true, false], [false, true], [false, true], [false, true], [true, true], [true, true]]);
    assert.equal(m.anyExpandable, true);
    assert.deepEqual(m.barNames, ["Sales", "YAGO"]); assert.deepEqual(m.targetNames, ["Target"]);
    assert.deepEqual(m.rows[0].targets, [280]);
    assert.deepEqual(m.rows[0].tips, [{ name: "Return rate", value: "5.0%" }]);
});
test("level scale includes targets only when asked", () => {
    assert.deepEqual(buildModel(matrix(), opts, n => n).levelMax, [600, 210]);
    const r2 = matrix(); r2.rows.root.children[0].children[0].values[2].value = 999;
    assert.deepEqual(buildModel(r2, opts, n => n).levelMax, [600, 999]);
    assert.deepEqual(buildModel(r2, { ...opts, scaleWithTargets: false }, n => n).levelMax, [600, 200]);
    assert.deepEqual(buildModel(r2, { ...opts, mode: "target" }, n => n).levelMax, []);
});
test("sort by value and top N per level", () => {
    const m = buildModel(matrix(), { ...opts, sortByValue: true, topN: 2 }, n => n);
    assert.deepEqual(m.rows.map(r => r.name), ["South", "North", "R1", "R2"]);
});
test("target per bar, with the Target-mode fallback to bar 2", () => {
    const r = { bars: [90, 100], targets: [] };
    assert.equal(targetOf(r, 0, "target"), 100);
    assert.equal(targetOf(r, 0, "compare"), null);
    assert.equal(targetOf({ bars: [90, 100], targets: [120] }, 0, "target"), 120);
    assert.equal(targetOf({ bars: [90, 100], targets: [120] }, 1, "compare"), null);
});
test("30,000 rows build quickly", () => {
    const kids = Array.from({ length: 30000 }, (_, i) => node("Item " + i, [i * 3, i * 2, i * 2.5, 0.01]));
    const m = { valueSources: src, rows: { levels: [{}], root: { children: kids } } };
    const t0 = performance.now(); const res = buildModel(m, opts, n => n); const ms = performance.now() - t0;
    assert.equal(res.rows.length, 30000);
    console.log(`    buildModel 30,000 rows: ${ms.toFixed(1)} ms`);
    assert.ok(ms < 500, `${ms} ms`);
});

// ---------- multi-level (3-4 levels): level bar logic
const { levelsShown, nextLevelStep } = require("./build/model.js");
const R = (key, depth, canExpand, collapsed) => ({ key, depth, canExpand, collapsed });
test("levelsShown counts fully opened levels", () => {
    assert.equal(levelsShown([R("a", 0, true, true), R("b", 0, true, true)], 4), 1);
    assert.equal(levelsShown([R("a", 0, true, false), R("a1", 1, true, true), R("b", 0, true, true)], 4), 1);   // partly open = 1
    assert.equal(levelsShown([R("a", 0, true, false), R("a1", 1, true, true), R("b", 0, true, false), R("b1", 1, true, true)], 4), 2);
    assert.equal(levelsShown([R("a", 0, true, false), R("a1", 1, true, false), R("a1x", 2, false, true)], 3), 3);
    assert.equal(levelsShown([R("a", 0, false, true)], 1), 1);
});
test("nextLevelStep expands top-down and collapses bottom-up", () => {
    const rows = [R("a", 0, true, false), R("a1", 1, true, false), R("a1x", 2, true, true), R("b", 0, true, true)];
    assert.equal(nextLevelStep(rows, 4), 3);   // open level 1 first (b is closed), whatever deeper rows do
    const open1 = [R("a", 0, true, false), R("a1", 1, true, true), R("b", 0, true, false), R("b1", 1, true, true)];
    assert.equal(nextLevelStep(open1, 3), 1);  // then level 2
    assert.equal(nextLevelStep(open1, 2), -1); // goal reached
    const deep = [R("a", 0, true, false), R("a1", 1, true, false), R("a1x", 2, true, false), R("a1xq", 3, false, true), R("b", 0, true, false), R("b1", 1, true, true)];
    assert.equal(nextLevelStep(deep, 1), 2);   // collapse the deepest open level first
    assert.equal(nextLevelStep(deep, 3), 5);   // goal 3: first open the closed level-2 row (b1), then close level 3
    assert.equal(nextLevelStep([R("a", 0, true, true)], 1), -1);
});

test("rows opened by Power BI's header 'Expand to next level' (children, no flag) are shown", () => {
    const m = { valueSources: src, rows: { levels: [{}, {}], root: { children: [node("North", [1, 1, 1, 0], { children: [node("R1", [1, 1, 1, 0])] })] } } };
    const res = buildModel(m, opts, n => n.value);
    assert.deepEqual(res.rows.map(r => [r.name, r.depth, r.canExpand]), [["North", 0, false], ["R1", 1, false]]);
});

// ---------- 2.4: parent chain ids, last-level arrows, theme accent
const { hexColour, tint } = require("./build/model.js");
test("selection ids get the whole ancestor chain (Microsoft's withMatrixNode rule)", () => {
    const res = buildModel(matrix(), opts, (n, anc) => anc.map(a => a.value).concat([n.value]).join(">"));
    assert.equal(res.rows[0].id, "North");
    assert.equal(res.rows[1].id, "North>R1");
});
test("no arrow on the last level even if Power BI sends an isCollapsed flag", () => {
    const m = { valueSources: src, rows: { levels: [{ canBeExpanded: true }, { canBeExpanded: false }],
        root: { children: [node("North", [1, 1, 1, 0], { isCollapsed: false, level: 0, children: [node("R1", [1, 1, 1, 0], { isCollapsed: true, level: 1 })] })] } } };
    const res = buildModel(m, opts, n => n.value);
    assert.deepEqual(res.rows.map(r => [r.name, r.canExpand]), [["North", true], ["R1", false]]);
});
test("theme colour read from the format pane fx (node objects), not from a data field", () => {
    const m = { valueSources: src, rows: { levels: [{}], root: { children: [node("A", [1, 1, 1, 0], { objects: { bars: { accentColor: { solid: { color: "#800000" } } } } })] } } };
    assert.equal(buildModel(m, opts, n => n).accent, "#800000");
    assert.equal(buildModel(matrix(), opts, n => n).accent, null);
    assert.equal(hexColour("#1f5aa6"), "#1F5AA6"); assert.equal(hexColour("red"), null); assert.equal(hexColour("#12345"), null); assert.equal(hexColour(5), null);
    assert.equal(tint("#800000", 0.1), "rgba(128, 0, 0, 0.1)"); assert.equal(tint("#fff", 1), "rgba(255, 255, 255, 1)");
});
test("parent totals are read from Power BI's subtotal child (subtotal API, Top)", () => {
    const sub = (v) => ({ isSubtotal: true, value: undefined, values: { 0: { value: v }, 1: { value: v / 2 } } });
    const m = { valueSources: src, rows: { levels: [{ canBeExpanded: true }, { canBeExpanded: true }], root: { children: [
        sub(912),
        { value: "HORECA", levelValues: [{ value: "HORECA" }], isCollapsed: true, level: 0, children: [sub(301)] },
        { value: "KEY ACCOUNT", levelValues: [{ value: "KEY ACCOUNT" }], isCollapsed: false, level: 0, children: [sub(403),
            node("AL MEERA 1", [62.7, 60, null, null], { isCollapsed: true, level: 1 }), node("C4", [66.7, 58, null, null], { isCollapsed: true, level: 1 })] },
        { value: "TRADITIONAL TRADE", levelValues: [{ value: "TRADITIONAL TRADE" }], isCollapsed: true, level: 0, children: [sub(207)] }] } } };
    const res = buildModel(m, opts, n => n.value);
    assert.deepEqual(res.rows.map(r => [r.name, r.depth, r.bars[0]]),
        [["HORECA", 0, 301], ["KEY ACCOUNT", 0, 403], ["AL MEERA 1", 1, 62.7], ["C4", 1, 66.7], ["TRADITIONAL TRADE", 0, 207]]);
    assert.deepEqual(buildModel(m, { ...opts, sortByValue: true }, n => n.value).rows.map(r => r.name)[0], "KEY ACCOUNT");
});
test("rows with no value at all are skipped (always-filled colour measure), open parents kept", () => {
    const m = { valueSources: src, rows: { levels: [{ canBeExpanded: true }, {}], root: { children: [
        node("A", [10, 9, null, null]),
        node(null, [null, null, null, null]),                                   // (Blank) member with no value
        node("B", [null, null, null, null], { isCollapsed: false, children: [node("B1", [3, 2, null, null])] })] } } };
    const res = buildModel(m, opts, n => n.value);
    assert.deepEqual(res.rows.map(r => r.name), ["A", "B", "B1"]);
});

// ---------- 2.6: share of total and rank
test("share of total: top rows vs the grand total, child rows vs their parent; rank per sibling group", () => {
    const sub = (v) => ({ isSubtotal: true, value: undefined, values: { 0: { value: v }, 1: { value: v } } });
    const m = { valueSources: src, rows: { levels: [{ canBeExpanded: true }, {}], root: { children: [
        sub(1000),
        { value: "A", levelValues: [{ value: "A" }], isCollapsed: false, level: 0, children: [sub(600), node("A1", [450, 1, null, null]), node("A2", [150, 1, null, null])] },
        { value: "B", levelValues: [{ value: "B" }], isCollapsed: true, level: 0, children: [sub(400)] }] } } };
    const res = buildModel(m, { ...opts, sortByValue: true }, n => n.value);
    assert.deepEqual(res.rows.map(r => [r.name, r.share, r.rank]), [["A", 0.6, 0], ["A1", 0.75, 0], ["A2", 0.25, 1], ["B", 0.4, 1]]);
});
test("share without a Power BI total falls back to the siblings' sum (before Top N)", () => {
    const m = { valueSources: src, rows: { levels: [{}], root: { children: [node("X", [30, 1, null, null]), node("Y", [50, 1, null, null]), node("Z", [20, 1, null, null])] } } };
    const res = buildModel(m, { ...opts, sortByValue: true, topN: 2 }, n => n.value);
    assert.deepEqual(res.rows.map(r => [r.name, r.share]), [["Y", 0.5], ["X", 0.3]]);
});
