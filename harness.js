/* Test harness: runs the packaged visual (visual/.tmp/drop/visual.js) against a fake Power BI host.
 * The fake host behaves like Power BI for expand / collapse: toggleExpandCollapse flips the node and sends a new data view.
 * Results: window.results (array of {name, ok, detail}); printed in #log. */
"use strict";
const GUID = Object.keys(powerbi.visuals.plugins)[0];
const plugin = powerbi.visuals.plugins[GUID];
const results = (window.results = []);
const log = (name, ok, detail = "") => { results.push({ name, ok, detail }); document.getElementById("log").textContent += (ok ? "PASS " : "FAIL ") + name + (detail ? "  -  " + detail : "") + "\n"; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

// --------------------------------------------------------------- sample data (Area > Route): Sales, YAGO, Target
const TREE = [
    { name: "Riyadh", v: [28.16e6, 24.88e6, 27.0e6], kids: [["R-101", 9.2e6, 8.1e6, 9.0e6], ["R-102", 7.4e6, 7.9e6, 8.0e6], ["R-103", 11.56e6, 8.88e6, 10.0e6]] },
    { name: "Jeddah", v: [63.51e6, 62.14e6, 66.0e6], kids: [["J-201", 30.1e6, 29.0e6, 30.1e6], ["J-202", 33.41e6, 33.14e6, 35.9e6]] },
    { name: "Dammam", v: [4.60e6, 4.68e6, 4.0e6], kids: [["D-301", 4.6e6, 4.68e6, 4.0e6]] },
    { name: "Triangle", v: [0, 1.2e6, 0.5e6], kids: [["T-401", 0, 1.2e6, 0.5e6]] },
    { name: "New Area", v: [0.8e6, null, null], kids: [["N-501", 0.8e6, null, null]] }
];
const SOURCES = (withTarget) => [
    { displayName: "Sales", roles: { values: true }, format: "#,0" },
    { displayName: "Sales LY", roles: { values: true }, format: "#,0" },
    ...(withTarget ? [{ displayName: "Target", roles: { target: true }, format: "#,0" }] : [])
];

function matrixOf(tree, expanded, withTarget) {
    const vals = (v) => { const o = {}; (withTarget ? v : v.slice(0, 2)).forEach((x, i) => (o[i] = { value: x })); return o; };
    return {
        valueSources: SOURCES(withTarget),
        rows: {
            levels: [{ sources: [{ displayName: "Area" }], canBeExpanded: true }, { sources: [{ displayName: "Route" }] }],
            root: { children: tree.map(a => {
                const open = expanded.has(a.name);
                return { __key: a.name, value: a.name, levelValues: [{ value: a.name }], values: vals(a.v), isCollapsed: !open,
                    children: open ? a.kids.map(k => ({ __key: a.name + "/" + k[0], value: k[0], levelValues: [{ value: k[0] }], values: vals(k.slice(1)) })) : undefined };
            }).concat([{ __key: "total", isSubtotal: true, value: null, values: vals([0, 0, 0]) }]) }
        }
    };
}

// --------------------------------------------------------------- fake host
const mkId = (key) => ({ key, equals: (o) => !!o && o.key === key, getKey: () => key, getSelector: () => ({}), getSelectorsByColumn: () => ({}), hasIdentity: () => true, includes: () => false });
function mount(title, cfg) {
    const card = document.createElement("div"); card.className = "card";
    const h = document.createElement("h3"); h.textContent = title;
    const el = document.createElement("div"); el.className = "host";
    if (cfg.height) el.style.height = cfg.height + "px";
    card.append(h, el); document.getElementById("grid").appendChild(card);
    const ctx = { calls: [], ev: [], tip: { show: 0, move: 0, hide: 0 }, expanded: new Set(cfg.expanded || []), sel: [] };
    const sm = {
        select(id, multi) {
            const ids = Array.isArray(id) ? id : [id];
            if (multi) ids.forEach(i => { const k = ctx.sel.findIndex(x => x.equals(i)); if (k >= 0) ctx.sel.splice(k, 1); else ctx.sel.push(i); });
            else ctx.sel = ctx.sel.length === 1 && ctx.sel[0].equals(ids[0]) ? [] : ids.slice();
            ctx.calls.push(["select", ids[0].key, !!multi]); return Promise.resolve(ctx.sel);
        },
        getSelectionIds: () => ctx.sel, hasSelection: () => ctx.sel.length > 0,
        clear() { ctx.sel = []; ctx.calls.push(["clear"]); return Promise.resolve(); },
        registerOnSelectCallback() { },
        showContextMenu(id, pos, role) { ctx.calls.push(["menu", id && id.key, role]); return Promise.resolve(); },
        toggleExpandCollapse(id, entire) {
            ctx.calls.push(["toggle", id.key, !!entire]);
            setTimeout(() => {   // Power BI fetches, then updates; entire = every row of that level follows the clicked row
                const open = !ctx.expanded.has(id.key);
                const keys = entire && cfg.keysAtDepth ? cfg.keysAtDepth(id.key.split("/").length - 1) : [id.key];
                keys.forEach(k => open ? ctx.expanded.add(k) : ctx.expanded.delete(k));
                ctx.update(2);
            }, 40);
            return Promise.resolve();
        }
    };
    const host = {
        eventService: { renderingStarted: () => ctx.ev.push("start"), renderingFinished: () => ctx.ev.push("done"), renderingFailed: (o, r) => ctx.ev.push("fail:" + r) },
        createSelectionManager: () => sm,
        createSelectionIdBuilder: () => { let k; return { withMatrixNode(n) { k = n.__key; return this; }, createSelectionId: () => mkId(k) }; },
        tooltipService: { show: (o) => { ctx.tip.show++; ctx.lastTip = o; }, move: (o) => { ctx.tip.move++; ctx.lastMove = o; }, hide: () => ctx.tip.hide++, enabled: () => true },
        hostCapabilities: { allowInteractions: true },
        colorPalette: { isHighContrast: !!cfg.hc, foreground: { value: "#FFFF00" }, background: { value: "#000000" }, foregroundSelected: { value: "#00FFFF" }, hyperlink: { value: "#00FFFF" } },
        fetchMoreData: () => false
    };
    const visual = plugin.create({ element: el, host });
    ctx.dataView = () => ({ metadata: { columns: [], objects: cfg.objects || {} }, matrix: cfg.matrix ? cfg.matrix(ctx) : matrixOf(TREE, ctx.expanded, cfg.target !== false) });
    ctx.update = (type = 6, w = cfg.width || 600, hh = cfg.height || 230) => {
        const t0 = performance.now();
        visual.update({ dataViews: [ctx.dataView()], viewport: { width: w, height: hh }, type });
        ctx.lastMs = performance.now() - t0;
    };
    ctx.visual = visual; ctx.el = el; ctx.update();
    ctx.rows = () => [...el.querySelectorAll(".cbc-row")];
    ctx.row = (name) => ctx.rows().find(r => r.querySelector(".cbc-label").textContent === name);
    return ctx;
}
const fill = (c) => ({ solid: { color: c } });
const key = (target, k, extra = {}) => target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...extra }));

// --------------------------------------------------------------- tests
async function run() {
    // 1. Matrix default
    const a = mount("1. Chevron arrows, Compare (Sales vs LY) + target marker; Riyadh expanded (flat rows)", { expanded: ["Riyadh"], objects: { rows: { openAsHeader: false } } });
    await frame();
    log("renders top level + expanded children, subtotal skipped", a.rows().map(r => r.querySelector(".cbc-label").textContent).join(",") === "Riyadh,R-101,R-102,R-103,Jeddah,Dammam,Triangle,New Area");
    log("rendering events start/done", a.ev.join() === "start,done", a.ev.join());
    const icoR = a.row("Riyadh").querySelector(".cbc-ico"), icoJ = a.row("Jeddah").querySelector(".cbc-ico"), leaf = a.row("R-101").querySelector(".cbc-ico");
    log("expanded row shows collapse icon, collapsed row expand icon", icoR.classList.contains("is-expanded") && icoJ.classList.contains("is-collapsed"));
    log("leaf rows keep an invisible slot so names line up", leaf && leaf.classList.contains("is-leaf") && getComputedStyle(leaf).visibility === "hidden");
    const lx = (n) => a.row(n).querySelector(".cbc-label").getBoundingClientRect().left;
    log("child names indented one step from the parent", Math.round(lx("R-101") - lx("Riyadh")) === 14, `${(lx("R-101") - lx("Riyadh")).toFixed(1)} px`);
    log("aria: treegrid, level, expanded", a.el.querySelector(".cbc-scroll").getAttribute("role") === "treegrid" && a.row("R-101").getAttribute("aria-level") === "2" && a.row("Jeddah").getAttribute("aria-expanded") === "false");
    log("pill text (Compare rules)", a.row("Riyadh").querySelector(".cbc-pill").textContent === "▲ 13.2%" && a.row("Dammam").querySelector(".cbc-pill").textContent === "▼ 1.7%"
        && a.row("Triangle").querySelector(".cbc-pill").textContent === "▼ 100.0%" && a.row("New Area").querySelector(".cbc-pill").textContent === "New");
    log("value labels", a.row("Jeddah").querySelector(".cbc-val").textContent === "63.51M" && a.row("Dammam").querySelector(".cbc-val").textContent === "4.60M");
    log("default arrow: one chevron, rotated 90 degrees when open", icoR.classList.contains("rot") && icoJ.querySelector("path").getAttribute("d") === icoR.querySelector("path").getAttribute("d")
        && getComputedStyle(icoR.querySelector("svg")).transform !== "none" && getComputedStyle(icoJ.querySelector("svg")).transform === "matrix(1, 0, 0, 1, 0, 0)",
        getComputedStyle(icoR.querySelector("svg")).transform);
    log("closed arrow neutral grey, open arrow brand blue", getComputedStyle(icoJ).color === "rgb(91, 103, 116)" && getComputedStyle(icoR).color === "rgb(31, 90, 166)");
    log("hierarchy: parents semibold dark, children regular grey", a.row("Riyadh").querySelector(".cbc-name").style.fontWeight === "600" && a.row("R-101").querySelector(".cbc-name").style.fontWeight === "400"
        && getComputedStyle(a.row("R-101").querySelector(".cbc-name")).color === "rgb(66, 80, 95)");
    log("open parent tinted, rows separated by hairlines", a.row("Riyadh").classList.contains("is-open") && getComputedStyle(a.row("Jeddah")).borderBottomStyle === "solid");
    log("numbers use tabular figures", getComputedStyle(a.row("Riyadh").querySelector(".cbc-val")).fontVariantNumeric === "tabular-nums");
    log("target markers drawn for rows with a target", a.row("Riyadh").querySelectorAll(".cbc-marker").length === 1 && a.row("New Area").querySelectorAll(".cbc-marker").length === 0);

    // expand by icon click: one toggle call, instant feedback, children arrive, focus key kept
    icoJ.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const pend = a.row("Jeddah").querySelector(".cbc-ico");
    log("icon click calls toggleExpandCollapse for that row only, no selection", JSON.stringify(a.calls.slice(-1)) === '[["toggle","Jeddah",false]]' && !a.calls.some(c => c[0] === "select"));
    log("instant feedback while data loads (icon flips, pending)", pend.classList.contains("is-pending") && pend.classList.contains("is-expanded"));
    await sleep(80); await frame();
    log("children of Jeddah shown after the data update", a.rows().map(r => r.querySelector(".cbc-label").textContent).slice(4, 7).join() === "Jeddah,J-201,J-202");
    // collapse
    a.row("Riyadh").querySelector(".cbc-ico").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await sleep(80); await frame();
    log("collapse hides the children", !a.row("R-101") && !!a.row("J-201"));

    // selection, ctrl multi-select, dimming, background click clears
    a.row("Dammam").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await frame();
    log("row click selects (cross-filter) and dims others", a.calls.slice(-1)[0].join() === "select,Dammam,false" && a.row("Jeddah").style.opacity === "0.4" && a.row("Dammam").style.opacity === "1");
    log("selected row gets the accent bar", a.row("Dammam").classList.contains("is-selected") && getComputedStyle(a.row("Dammam"), "::before").width === "3px" && !a.row("Jeddah").classList.contains("is-selected"));
    a.row("Triangle").dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
    await frame();
    log("Ctrl+click adds to the selection", a.sel.length === 2 && a.row("Triangle").style.opacity === "1");
    a.el.querySelector(".cbc-scroll").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await frame();
    log("background click clears the selection", a.sel.length === 0 && a.row("Jeddah").style.opacity === "1");

    // context menu with the drillable role (gives Expand / Collapse + Drill through in Power BI)
    a.row("Riyadh").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 50, clientY: 50 }));
    log("right-click opens the Power BI menu with role 'category'", a.calls.slice(-1)[0].join() === "menu,Riyadh,category");

    // tooltips: show once per row, then move
    const r0 = a.row("Riyadh");
    for (let i = 0; i < 5; i++) r0.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 10 + i, clientY: 10 }));
    log("tooltip shown once then moved", a.tip.show === 1 && a.tip.move === 4, JSON.stringify(a.tip));
    log("moving the mouse keeps the tooltip's data (no empty white box)", a.lastMove && Array.isArray(a.lastMove.dataItems) && a.lastMove.dataItems.length === a.lastTip.dataItems.length && a.lastMove.dataItems[1].value === "28,160,000",
        a.lastMove ? a.lastMove.dataItems.length + " items on move" : "no move");
    log("tooltip items include target and % of target", JSON.stringify(a.lastTip.dataItems.map(d => d.displayName)) === '["Riyadh","Sales","Sales LY","Target","% of Target","Change"]', a.lastTip.dataItems.map(d => d.displayName + "=" + d.value).join(" | "));

    // keyboard (tree grid): focus first row, Down, Right expands, Right steps in, Left to parent, Left collapses
    a.row("Riyadh").focus(); await frame();
    key(document.activeElement, "ArrowRight"); await sleep(80); await frame();
    log("ArrowRight expands the focused row", !!a.row("R-101"), a.calls.slice(-1)[0].join());
    log("focus stays on the same row after the data update", document.activeElement && document.activeElement.querySelector(".cbc-label").textContent === "Riyadh");
    key(document.activeElement, "ArrowRight"); await frame();
    log("ArrowRight on an expanded row moves to its first child", document.activeElement.querySelector(".cbc-label").textContent === "R-101");
    key(document.activeElement, "ArrowDown"); await frame();
    log("ArrowDown moves to the next row", document.activeElement.querySelector(".cbc-label").textContent === "R-102");
    key(document.activeElement, "ArrowLeft"); await frame();
    log("ArrowLeft on a child moves to its parent", document.activeElement.querySelector(".cbc-label").textContent === "Riyadh");
    key(document.activeElement, "ArrowLeft"); await sleep(80); await frame();
    log("ArrowLeft on an expanded row collapses it", !a.row("R-101"));
    key(document.activeElement, "Enter"); await frame();
    log("Enter selects", a.calls.slice(-1)[0].join() === "select,Riyadh,false");
    key(document.activeElement, "F10", { shiftKey: true });
    log("Shift+F10 opens the context menu", a.calls.slice(-1)[0].join() === "menu,Riyadh,category");
    log("one tab stop (roving tabindex)", a.rows().filter(r => r.tabIndex === 0).length === 1);
    a.sel.length = 0;

    // 1b. default look: open rows are group headers; Accent field = report theme colour
    const addAccent = (m, hex) => {   // the theme colour arrives as an fx colour in each row's objects (format pane, not a field)
        const walk = (ns) => (ns || []).forEach(n => { n.objects = { bars: { accentColor: { solid: { color: hex } } } }; walk(n.children); }); walk(m.rows.root.children); return m; };
    const th = mount("1b. Default: open rows as group headers, theme colour Maroon from Bars > Theme colour (fx)", { height: 260, expanded: ["Riyadh"],
        matrix: (ctx) => addAccent(matrixOf(TREE, ctx.expanded, true), "#800000") });
    await frame();
    const hr = th.row("Riyadh");
    log("open row is a group header: name only, no bar / value / pill", hr.classList.contains("is-header") && !hr.querySelector(":scope > svg") && !hr.querySelector(".cbc-val") && !hr.querySelector(".cbc-pill"));
    log("children and collapsed rows keep their bars", !!th.row("R-101").querySelector(":scope > svg") && !!th.row("Jeddah").querySelector(".cbc-pill"));
    log("no browser title tooltips on names or icons", !th.el.querySelector("[title]"));
    const mainFill = (row) => row.querySelector(":scope > svg rect:not(.cbc-track):not(.cbc-marker)").getAttribute("fill");
    log("theme colour drives the main bars", mainFill(th.row("Jeddah")) === "#800000" && mainFill(th.row("R-101")) === "#800000", mainFill(th.row("Jeddah")));
    log("theme colour drives the open arrow", getComputedStyle(hr.querySelector(".cbc-ico")).color === "rgb(128, 0, 0)");
    log("theme colour drives the 'New' pill text", getComputedStyle(th.row("New Area").querySelector(".cbc-pill")).color === "rgb(128, 0, 0)");

    // 1c. Top 5 look from the user's mock: single bar, thick rounded bars on a light track, roomy rows, no lines, shorter bar area
    const t5 = mount("1c. Top 5 style: thickness 12, track, row height 36, no separators, bar length 80%", { height: 230, target: false,
        objects: { layout: { mode: "single", sortByValue: true }, pill: { show: false }, bars: { barHeight: 12, trackShow: true, trackColor: fill("#E8EEF8"), lengthPct: 80 },
            rows: { rowHeight: 36, separator: false } } });
    await frame();
    const t5row = t5.row("Jeddah"), t5svg = t5row.querySelector(":scope > svg"), t5rects = [...t5svg.querySelectorAll("rect")];
    log("Top 5 style: 12 px rounded bar on a full-length track", t5rects[0].getAttribute("class") === "cbc-track" && t5rects[0].getAttribute("height") === "12" && t5rects[1].getAttribute("rx") === "6" && t5rects[0].getAttribute("fill") === "#E8EEF8");
    log("Top 5 style: row height 36 and no separator line", t5row.style.height === "36px" && getComputedStyle(t5row).borderBottomColor === "rgba(0, 0, 0, 0)");
    log("Top 5 style: sorted high to low, largest bar fills the track", t5.rows()[0].querySelector(".cbc-label").textContent === "Jeddah" && t5rects[1].getAttribute("width") === t5rects[0].getAttribute("width"));
    const fullW = +t5svg.getAttribute("width") + parseFloat(t5svg.style.marginRight || "0");
    log("bar length 80% shortens the bar area, value column stays aligned", Math.abs(+t5svg.getAttribute("width") / fullW - 0.8) < 0.02, t5svg.getAttribute("width") + " of " + fullW);

    // 1d. Modern UI category card: name above the bar, % of total on the right, lighter bars for lower ranks, grow-in effect
    const st = mount("1d. Name above the bar, % of total, lighter lower ranks, grow-in animation", { height: 260, target: false,
        objects: { layout: { mode: "single", sortByValue: true }, pill: { show: false }, header: { show: false }, labels: { content: "percent" },
            rows: { layout: "stacked", rowHeight: 46 }, bars: { barHeight: 10, trackShow: true, trackColor: fill("#E8EEF8"), rankFade: true } } });
    await frame();
    const sr = st.rows();
    log("stacked rows: name and % on one line, the bar below", sr[0].classList.contains("is-stacked") && !!sr[0].querySelector(".cbc-line .cbc-val") && sr[0].lastElementChild.tagName === "svg");
    const shareTxt = sr.map(r => r.querySelector(".cbc-val").textContent);
    log("% of total labels (of the level total)", shareTxt[0] === "65.4%" && shareTxt[1] === "29.0%", shareTxt.join(" "));
    const op = (r) => r.querySelector("rect.cbc-fill").getAttribute("fill-opacity");
    log("lighter bars for lower ranks", op(sr[0]) === "1" && op(sr[1]) === "0.72" && op(sr[2]) === "0.52", [op(sr[0]), op(sr[1]), op(sr[2])].join(" "));
    const st2 = mount("1e. Bar length scale = 100% of total", { height: 120, target: false,
        objects: { layout: { mode: "single", sortByValue: true }, pill: { show: false }, labels: { content: "percent" }, rows: { layout: "stacked", rowHeight: 46 },
            bars: { trackShow: true, scaleTo: "total" } } });
    await frame();
    const g2 = (r) => { const sv = r.querySelector(":scope > svg"); return +sv.querySelector("rect.cbc-fill").getAttribute("width") / +sv.querySelector("rect.cbc-track").getAttribute("width"); };
    log("100% of total = full track: bar length equals the share", Math.abs(g2(st2.rows()[0]) - 0.654) < 0.01 && Math.abs(g2(st2.rows()[1]) - 0.29) < 0.01, g2(st2.rows()[0]).toFixed(3) + " / " + g2(st2.rows()[1]).toFixed(3));
    log("grow-in animation on first load, staggered", sr[0].classList.contains("anim") && getComputedStyle(sr[0].querySelector("rect.cbc-fill")).animationName === "cbc-grow" && sr[1].style.getPropertyValue("--anim-delay") === "35ms");

    // 2. caret icons, no reserved space, target status colours
    const b = mount("2. Caret icons, no reserved space, bars coloured by target status", {
        expanded: ["Riyadh"],
        objects: { rows: { openAsHeader: false }, expand: { expandShape: "caretRight", collapseShape: "caretDown", reserveSpace: false, size: 10, expandColor: fill("#42505F"), collapseColor: fill("#42505F") },
            target: { statusColors: true } }
    });
    await frame();
    log("no slot on leaf rows when 'keep space' is off", !b.row("R-101").querySelector(".cbc-ico"));
    const fillOf = (row) => row.querySelector(":scope > svg rect:not(.cbc-track):not(.cbc-marker)").getAttribute("fill");
    log("status colours: on target green, off target red", fillOf(b.row("Riyadh")) === "#17714A" && fillOf(b.row("Jeddah")) === "#B42318" && fillOf(b.row("R-101")) === "#17714A", `${fillOf(b.row("Riyadh"))} ${fillOf(b.row("Jeddah"))}`);

    // 3. circle icons with border, background, hover; fill relative to target
    const c = mount("3. Circle icons, 16 px, border + background; bars fill relative to target (target at 80%)", {
        expanded: ["Jeddah"],
        objects: { expand: { expandShape: "plusCircle", collapseShape: "minusCircle", size: 16, padding: 3, borderShow: true, borderColor: fill("#1F5AA6"), borderWidth: 1, borderRadius: 12, expandBg: fill("#E8EEF8"), collapseBg: fill("#FCE8E6"), collapseColor: fill("#B42318") },
            target: { scale: "target", position: 80 } }
    });
    await frame();
    const ci = c.row("Jeddah").querySelector(".cbc-ico");
    log("icon size, border and background applied", Math.round(ci.getBoundingClientRect().width) === 24 && parseFloat(getComputedStyle(ci).borderTopWidth) > 0.8 && getComputedStyle(ci).backgroundColor === "rgb(252, 232, 230)",
        `${ci.getBoundingClientRect().width}px ${getComputedStyle(ci).borderTopWidth} ${getComputedStyle(ci).backgroundColor}`);
    const geo = (row) => { const s = row.querySelector(":scope > svg"), w = +s.getAttribute("width"); const m = s.querySelector(".cbc-marker"); const f = s.querySelector("rect:not(.cbc-track):not(.cbc-marker)");
        return { w, marker: m ? +m.getAttribute("x") + +m.getAttribute("width") / 2 : null, fill: f ? +f.getAttribute("width") : 0 }; };
    const gJ1 = geo(c.row("J-201")), gJ2 = geo(c.row("J-202")), gR = geo(c.row("Riyadh"));
    log("equal to target: fill ends on the marker", Math.abs(gJ1.fill - gJ1.marker) < 0.6, JSON.stringify(gJ1));
    log("below target: fill stops before the marker", gJ2.fill < gJ2.marker, JSON.stringify(gJ2));
    log("above target: fill passes the marker", gR.fill > gR.marker, JSON.stringify(gR));
    log("marker at 80% of the bar width", Math.abs(gR.marker - gR.w * 0.8) < 1.1, `${gR.marker} of ${gR.w}`);

    // 4. custom SVG icons (markup), icon after the name; Target mode (target = bar 2 when no Target field)
    const d = mount("4. Custom SVG icons after the name; Target mode (progress, target at 85%)", {
        expanded: ["Riyadh"], target: false,
        objects: { rows: { openAsHeader: false }, layout: { mode: "target" }, expand: { position: "right", size: 14, expandShape: "custom", collapseShape: "custom",
            expandCustom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M9 6l6 6-6 6"/></svg>', collapseCustom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M6 9l6 6 6-6"/></svg>' } }
    });
    await frame();
    const di = d.row("Riyadh").querySelector(".cbc-ico");
    log("custom icon drawn from path data only", di.querySelector("svg").getAttribute("viewBox") === "0 0 24 24" && di.querySelector("path").getAttribute("d") === "M6 9l6 6 6-6");
    log("icon placed after the name", di.previousElementSibling && di.previousElementSibling.classList.contains("cbc-label"));
    log("Target mode pill uses bar 2 as target", d.row("Riyadh").querySelector(".cbc-pill").textContent === "113.2% ✓" && d.row("Dammam").querySelector(".cbc-pill").textContent === "98.3%",
        d.row("Riyadh").querySelector(".cbc-pill").textContent + " / " + d.row("Dammam").querySelector(".cbc-pill").textContent);
    log("Target mode: track to the target, fill past it when above", (() => { const s = d.row("Riyadh").querySelector(":scope > svg"); const t = s.querySelector(".cbc-track"); const f = s.querySelector("rect:not(.cbc-track):not(.cbc-marker)");
        return +f.getAttribute("width") > +t.getAttribute("width"); })());

    // 5. unsafe custom icon falls back; nothing injected
    const e = mount("5. Unsafe custom icon input -> safe fallback to the chevron arrow", {
        height: 120, objects: { expand: { expandShape: "custom", expandCustom: '<svg onload="window.__x=1"><script>window.__x=1</script><path d="M0 0 javascript:alert(1)"/></svg>' } }
    });
    await frame();
    const ei = e.row("Riyadh").querySelector(".cbc-ico svg");
    log("unsafe input ignored: built-in icon used, no script / handler", !window.__x && !e.el.querySelector("script") && !ei.hasAttribute("onload") && ei.querySelectorAll("path").length === 1 && ei.querySelector("path").getAttribute("d") === "M6 3.5L10.5 8L6 12.5");

    // 6. high contrast
    const hcv = mount("6. High contrast mode", { height: 120, hc: true, objects: { bars: { mainColor: fill("#FF0000") } } });
    await frame();
    log("high contrast uses theme foreground for bars and icons", fillOf(hcv.row("Riyadh")) === "#FFFF00" && getComputedStyle(hcv.row("Riyadh").querySelector(".cbc-ico")).color === "rgb(255, 255, 0)");

    // 7. resize-only update skips the data rebuild
    const t0 = performance.now(); a.update(4, 560, 230); const resizeMs = performance.now() - t0;
    log("resize-only update redraws without rebuilding", resizeMs < 30 && a.rows().length > 0, resizeMs.toFixed(1) + " ms");

    // 7b. four Category levels: level bar, entire-level toggles, guide lines, focus fallback
    const NAMES = ["Region", "Area", "Route", "Customer"];
    const gen = (depth, prefix) => depth > 4 ? undefined : Array.from({ length: 2 }, (_, i) => { const key = (prefix ? prefix + "/" : "") + NAMES[depth - 1][0] + (i + 1);
        return { key, kids: gen(depth + 1, key), v: [1e6 / depth * (i + 1.3), 0.9e6 / depth * (i + 1.1), 1e6 / depth] }; });
    const T4 = gen(1, "");
    const atDepth = (d, nodes = T4, out = []) => { nodes.forEach(n => { if (n.key.split("/").length - 1 === d) out.push(n.key); else if (n.kids) atDepth(d, n.kids, out); }); return out; };
    const toNodes = (nodes, expanded) => nodes.map(n => ({ __key: n.key, value: n.key.split("/").pop(), levelValues: [{ value: n.key.split("/").pop() }],
        values: { 0: { value: n.v[0] }, 1: { value: n.v[1] }, 2: { value: n.v[2] } }, isCollapsed: n.kids ? !expanded.has(n.key) : undefined,
        children: n.kids && expanded.has(n.key) ? toNodes(n.kids, expanded) : undefined }));
    const m4 = mount("7b. Four levels (Region > Area > Route > Customer): + / - keys and Shift+click = whole level", { height: 300, keysAtDepth: (d) => atDepth(d),
        matrix: (ctx) => ({ valueSources: SOURCES(true), rows: { levels: NAMES.map(n => ({ sources: [{ displayName: n }] })), root: { children: toNodes(T4, ctx.expanded) } } }) });
    await frame();
    const depths = () => [...new Set(m4.rows().map(r => +r.getAttribute("aria-level")))].sort().join("");
    const total = () => parseFloat(m4.el.querySelector(".cbc-spacer").style.height) / 30;
    const settle = async () => { await sleep(400); await frame(); };
    const toggles = () => m4.calls.filter(c => c[0] === "toggle");
    log("no level bar above the header", !m4.el.querySelector(".cbc-levels") && !m4.el.querySelector("button"));
    log("header shows the level path", m4.el.querySelector(".cbc-head div").textContent === "Region › Area › Route › Customer");
    m4.row("R1").focus(); await frame();
    key(document.activeElement, "+"); await settle();
    log("+ opens every row one level (Region > Area)", depths() === "12" && total() === 6 && toggles().slice(-1)[0][2] === true, total() + " rows");
    key(document.activeElement, "+"); await settle();
    log("+ again: down to Route", depths() === "123" && total() === 14, total() + " rows");
    key(document.activeElement, "+"); await settle();
    log("+ again: all 4 levels (2+4+8+16 rows)", depths() === "1234" && total() === 30, total() + " rows");
    const deepRow = m4.rows().find(r => r.getAttribute("aria-level") === "4");
    log("guide lines: one per ancestor level", deepRow.querySelectorAll(".cbc-rail").length === 3 && m4.rows()[0].querySelectorAll(".cbc-rail").length === 0);
    const r3 = m4.rows().find(r => r.getAttribute("aria-level") === "3"); r3.focus(); await frame();
    for (let k = 0; k < 3; k++) { key(document.activeElement, "-"); await settle(); }
    log("- three times: back to Region only (closes the deepest level first)", depths() === "1" && total() === 2, toggles().slice(-3).map(c => c[1]).join(" "));
    log("focus falls back to the nearest shown ancestor", document.activeElement && document.activeElement.querySelector(".cbc-label").textContent === "R1");
    m4.row("R1").querySelector(".cbc-ico").dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true })); await settle();
    log("Shift+click on an icon toggles the whole level", toggles().slice(-1)[0].join() === "toggle,R1,true" && depths() === "12" && total() === 6);
    m4.row("A1").focus(); await frame();
    key(m4.row("A1"), "ArrowRight", { shiftKey: true }); await settle();
    log("Shift+ArrowRight opens the whole level of the focused row", depths() === "123" && total() === 14);
    m4.row("A1").querySelector(".cbc-ico").dispatchEvent(new MouseEvent("click", { bubbles: true })); await settle();
    log("plain click still opens / closes one row only", toggles().slice(-1)[0].join() === "toggle,R1/A1,false" && total() === 12);
    m4.row("R1").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    log("right-click menu (Expand / Collapse > Entire level) gets the role", m4.calls.slice(-1)[0].join() === "menu,R1,category");

    // 8. performance: 30,000 rows
    const N = 30000;
    const big = mount("8. 30,000 rows (virtualised)", { height: 230, target: true,
        matrix: () => ({ valueSources: SOURCES(true), rows: { levels: [{ sources: [{}] }], root: { children: Array.from({ length: N }, (_, i) => ({ __key: "I" + i, value: "Item " + i, levelValues: [{ value: "Item " + i }], values: { 0: { value: 1e5 + (i * 7919) % 9e5 }, 1: { value: 1e5 + (i * 104729) % 9e5 }, 2: { value: 5e5 } } })) } } }) });
    await frame();
    const firstMs = big.lastMs;
    const domRows = big.rows().length;
    const sc = big.el.querySelector(".cbc-scroll");
    const times = [];
    // time the redraw itself: run the visual's animation-frame callback at once (a hidden pane throttles real frames)
    const realRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = (cb) => { cb(performance.now()); return 0; };
    for (const pos of [0.25, 0.5, 0.75, 1]) { sc.scrollTop = sc.scrollHeight * pos; const s0 = performance.now(); sc.dispatchEvent(new Event("scroll")); times.push(performance.now() - s0); }
    window.requestAnimationFrame = realRaf;
    const last = big.rows().slice(-1)[0].querySelector(".cbc-label").textContent;
    log("30,000 rows: first render", firstMs < 600, firstMs.toFixed(0) + " ms (incl. building 30,000 selection ids)");
    log("30,000 rows: DOM holds only the visible rows", domRows < 40, domRows + " row elements");
    log("30,000 rows: scroll redraw well inside one 16 ms frame", Math.max(...times) < 16, times.map(t => t.toFixed(1)).join(" / ") + " ms per redraw");
    log("30,000 rows: scrolled to the last row", last === "Item 29999", last);
    const re0 = performance.now(); big.update(6); const reMs = performance.now() - re0;
    log("30,000 rows: data refresh", reMs < 600, reMs.toFixed(0) + " ms");

    // 9. empty states
    const empty = mount("9. No data", { height: 60, matrix: () => ({ valueSources: [], rows: { root: { children: [] }, levels: [] } }) });
    log("empty data shows a hint, no error", empty.el.querySelector(".cbc-empty").textContent.startsWith("Add a Category") && empty.ev.join() === "start,done");

    const failed = results.filter(r => !r.ok).length;
    document.getElementById("log").textContent += `\n${results.length - failed} passed, ${failed} failed\n`;
    window.done = true;
}
run().catch(e => { log("harness error", false, String(e && e.stack || e)); window.done = true; });
