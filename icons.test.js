const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("./build/icons.js");

test("every built-in shape listed in the format pane exists", () => {
    for (const s of [...I.EXPAND_SHAPES, ...I.COLLAPSE_SHAPES]) if (s.value !== "custom") assert.ok(I.BUILT_IN[s.value], s.value);
});
test("custom icon: raw path data", () => {
    assert.deepEqual(I.parseCustomIcon("M12 5v14M5 12h14"), { viewBox: "0 0 24 24", paths: ["M12 5v14M5 12h14"], paint: "fill" });
});
test("custom icon: svg markup keeps only viewBox and path data", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="none" stroke="currentColor"><path d="M4 10h12"/><path d="M10 4v12"/></svg>';
    assert.deepEqual(I.parseCustomIcon(svg), { viewBox: "0 0 20 20", paths: ["M4 10h12", "M10 4v12"], paint: "stroke" });
});
test("custom icon: script, event handlers and bad path data are rejected", () => {
    assert.equal(I.parseCustomIcon('<svg onload="alert(1)"><script>alert(1)</script></svg>'), null);
    assert.equal(I.parseCustomIcon('<svg><path d="M0 0 javascript:alert(1)"/></svg>'), null);
    assert.equal(I.parseCustomIcon("M0 0 <img src=x onerror=alert(1)>"), null);
    assert.equal(I.parseCustomIcon("url(http://evil)"), null);
    assert.equal(I.parseCustomIcon("M" + "1 ".repeat(5000)), null);   // too long
    const odd = I.parseCustomIcon('<svg viewBox="0 0 24 24; x"><path d="M1 1h2"/></svg>');
    assert.equal(odd.viewBox, "0 0 24 24");                              // a bad viewBox falls back
});
test("resolveIcon falls back to the built-in shape", () => {
    assert.equal(I.resolveIcon("custom", "not an icon", "plusBox"), I.BUILT_IN.plusBox);
    assert.equal(I.resolveIcon("nonsense", "", "minusBox"), I.BUILT_IN.minusBox);
    assert.equal(I.resolveIcon("caretDown", "", "minusBox"), I.BUILT_IN.caretDown);
});
