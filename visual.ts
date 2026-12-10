"use strict";
/*
 * Comparison Bar Chart: a hierarchical list of rounded bars (actual over comparison, or progress to target) with optional
 * target markers, value label and status pill. Rows expand / collapse like the Matrix (row +/- icons, right-click
 * Expand / Collapse, keyboard), cross-filter on click, drill through, tooltips and Export data.
 *
 * Structure: model.ts (data -> rows), rules.ts (pill rules, geometry, number formats), icons.ts (icon shapes),
 * settings.ts (format pane). This file owns the DOM, events and rendering.
 */
import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import "./../style/visual.less";
import { VisualFormattingSettingsModel, pick } from "./settings";
import { buildModel, targetOf, levelsShown, nextLevelStep, tint, hexColour, Model, Row } from "./model";
import { pillFor, meetsTarget, barGeom, fmtValue, fmtTip, pct, clamp, Mode, State, Pill } from "./rules";
import { resolveIcon, IconShape } from "./icons";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataViewObjects = powerbi.DataViewObjects;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

type VRow = Row<ISelectionId>;
interface Cols { pad: number; gap: number; nameW: number; barsW: number; valW: number; pillW: number }
interface IconView { slot: number; expand: IconShape; collapse: IconShape; position: string; rotate: boolean }

const SVGNS = "http://www.w3.org/2000/svg";
const ROLE = "category";               // drillable role: lets the context menu offer Expand / Collapse
const OVERSCAN = 6;                     // rows drawn above / below the visible area
const MAX_ROWS = 100000;                // stop asking for more data segments beyond this
const UPDATE_DATA = 2, UPDATE_STYLE = 16; // VisualUpdateType.Data / Style (const enum values)
const EMPTY_MODEL = (): Model<ISelectionId> => ({ rows: [], barNames: [], barFormats: [], targetNames: [], levelMax: [], anyExpandable: false, levelNames: [], accent: null });

const objColor = (o: DataViewObjects | undefined, obj: string, prop: string): string | null => {
    const c = (o?.[obj]?.[prop] as powerbi.Fill | undefined)?.solid?.color;
    return c ? String(c) : null;
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
};

export class Visual implements IVisual {
    private host: IVisualHost;
    private events: powerbi.extensibility.IVisualEventService;
    private sel: ISelectionManager;
    private fmt = new FormattingSettingsService();
    private s: VisualFormattingSettingsModel = new VisualFormattingSettingsModel();

    private root: HTMLElement;
    private head: HTMLElement;
    private scroller: HTMLElement;
    private spacer: HTMLElement;
    private body: HTMLElement;
    private message: HTMLElement;

    private model: Model<ISelectionId> = EMPTY_MODEL();
    private mode: Mode = "compare";
    private cols: Cols = { pad: 8, gap: 8, nameW: 0, barsW: 0, valW: 0, pillW: 0 };
    private icon: IconView | null = null;
    private width = 0;
    private rowH = 30;
    private drawn: [number, number] = [-1, -1];
    private frame = 0;
    private focusIndex = 0;
    private focusKey: string | null = null;
    private hasFocus = false;
    private tipRow = -1;
    private tipShown = -1;
    private tipData: VisualTooltipDataItem[] = [];
    private interactive = true;
    private hc = false;
    private reserve = 0;
    /** rows (by key) that play the grow-in animation; cleared when it has played, so scrolling never replays it */
    private animKeys = new Set<string>();
    private animTimer = 0;
    private toggledAt = 0;
    private sbw = -1;
    /** "+" / "-" keys in progress: show exactly `depth` levels, one entire-level toggle per data update */
    private levelGoal: { depth: number; steps: number; last: string } | null = null;

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.events = this.host.eventService;
        this.sel = this.host.createSelectionManager();
        this.root = el("div", "cbc");
        this.head = el("div", "cbc-head");
        this.scroller = el("div", "cbc-scroll");
        this.spacer = el("div", "cbc-spacer");
        this.body = el("div", "cbc-body");
        this.message = el("div", "cbc-empty");
        this.scroller.setAttribute("role", "treegrid");
        this.scroller.append(this.spacer, this.body);
        this.root.append(this.head, this.scroller, this.message);
        options.element.appendChild(this.root);
        this.bindEvents();
        this.sel.registerOnSelectCallback(() => this.applySelection());
    }

    // ---------------------------------------------------------------- lifecycle
    public update(options: VisualUpdateOptions): void {
        this.events.renderingStarted(options);
        try {
            this.render(options);
            this.events.renderingFinished(options);
        } catch (e) {
            this.showMessage("This visual could not be drawn. Check the fields and format settings.");
            this.events.renderingFailed(options, e instanceof Error ? e.message : String(e));
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.fmt.buildFormattingModel(this.s);
    }

    public destroy(): void {
        cancelAnimationFrame(this.frame);
        this.host.tooltipService.hide({ isTouchEvent: false, immediately: true });
        this.root.remove();
    }

    private render(options: VisualUpdateOptions): void {
        const dv = options.dataViews?.[0];
        const dataChanged = (options.type & (UPDATE_DATA | UPDATE_STYLE)) !== 0 || !this.model.rows.length;
        this.interactive = this.host.hostCapabilities?.allowInteractions !== false;
        this.width = options.viewport.width;
        this.root.style.height = options.viewport.height + "px";

        const prevKeys = new Set(this.model.rows.map(r => r.key));
        if (dataChanged) {
            this.s = this.fmt.populateFormattingSettingsModel(VisualFormattingSettingsModel, dv);
            const m = dv?.matrix;
            if (!m || !m.rows?.root?.children?.length || !m.valueSources?.some(c => c.roles?.["values"])) {
                this.model = EMPTY_MODEL();
                this.showMessage("Add a Category and at least one Value");
                return;
            }
            // large data: Power BI sends rows in segments; ask for the rest (aggregated into one data view)
            if (dv.metadata?.segment && (m.rows.root.children?.length ?? 0) < MAX_ROWS && this.host.fetchMoreData(true)) return;
            this.hc = (this.host.colorPalette as powerbi.extensibility.ISandboxExtendedColorPalette)?.isHighContrast === true;
            if (this.hc) this.applyHighContrast();
            this.mode = pick(this.s.layout.mode, "compare") as Mode;
            const levels = m.rows.levels;
            this.model = buildModel(m, {
                mode: this.mode,
                sortByValue: this.s.layout.sortByValue.value,
                topN: this.s.layout.topN.value,
                scaleWithTargets: this.s.target.show.value && pick(this.s.target.scale, "shared") === "shared"
            }, (n, ancestors) => {   // Microsoft's rule: withMatrixNode for every ancestor, then the node
                let b = this.host.createSelectionIdBuilder();
                for (const a of ancestors) b = b.withMatrixNode(a, levels);
                return b.withMatrixNode(n, levels).createSelectionId();
            });
            this.applyStyleVars();
            this.planAnimation(prevKeys);
        }
        this.message.style.display = "none";
        this.scroller.style.display = "";
        this.rowH = clamp(this.s.rows.rowHeight.value, 16, 200, 30);
        // a scrolling list loses the scrollbar's width: reserve it, or the value / pill columns are cut off on the right
        const headH = this.s.header.show.value ? 24 : 0;
        this.reserve = this.model.rows.length * this.rowH > options.viewport.height - headH ? this.scrollbarWidth() : 0;
        this.cols = this.layoutCols();
        this.icon = this.iconView();
        this.drawHeader();
        this.spacer.style.height = this.model.rows.length * this.rowH + "px";
        const hadFocus = this.hasFocus || this.root.contains(document.activeElement);   // rows are replaced below
        this.restoreFocusIndex();
        this.tipRow = this.tipShown = -1;   // rows were rebuilt: the next hover shows fresh tooltip data
        this.drawRows(true);
        if (hadFocus) this.focusRow(this.focusIndex, false);
        if (dataChanged && this.levelGoal) Promise.resolve().then(() => this.stepLevelGoal());   // next level of a "+" / "-" request
    }

    /** High-contrast mode: only the theme's foreground / background colours (fx colours are ignored, see colourOf). */
    private applyHighContrast(): void {
        const p = this.host.colorPalette as powerbi.extensibility.ISandboxExtendedColorPalette;
        const fg = p.foreground.value, bg = p.background.value, sel = p.foregroundSelected.value;
        const set = (slices: { value: { value: string } }[], c: string) => slices.forEach(x => { x.value = { value: c }; });
        const s = this.s, x = s.expand, t = s.target, pl = s.pill, h = s.header;
        set([s.bars.mainColor, s.rows.guideColor, s.rows.childColor, s.rows.separatorColor, s.rows.selectColor, t.markerColor, t.goodColor, s.labels.color, s.rows.nameColor, x.expandColor, x.collapseColor, x.borderColor, x.hoverBorder, h.color,
            pl.goodText, pl.badText, pl.amberText, pl.newText, pl.neutralText], fg);
        set([s.bars.compareColor1, s.bars.compareColor2, s.bars.compareColor3, t.badColor, x.hoverColor], sel);
        set([s.bars.trackColor, t.trackColor, x.expandBg, x.collapseBg, x.hoverBg, s.rows.hoverColor, h.background, pl.goodFill, pl.badFill, pl.amberFill, pl.newFill, pl.neutralFill], bg);
    }

    private showMessage(text: string): void {
        this.head.replaceChildren();
        this.head.style.display = "none";
        this.levelGoal = null;
        this.body.replaceChildren();
        this.spacer.style.height = "0px";
        this.scroller.style.display = "none";
        this.message.textContent = text;
        this.message.style.display = "";
        this.drawn = [-1, -1];
    }

    // ---------------------------------------------------------------- events (delegated: one set for all rows)
    private bindEvents(): void {
        this.scroller.addEventListener("scroll", () => {
            cancelAnimationFrame(this.frame);
            this.frame = requestAnimationFrame(() => this.drawRows(false));
        }, { passive: true });

        this.root.addEventListener("click", (e) => {
            const t = e.target as HTMLElement;
            const i = this.rowIndexOf(t);
            if (i < 0) { if (this.interactive) this.sel.clear().then(() => this.applySelection()); return; }
            if (t.closest(".cbc-ico")) { e.stopPropagation(); this.toggle(i, e.shiftKey); return; }   // Shift = the whole level
            this.select(i, e.ctrlKey || e.metaKey);
        });
        this.root.addEventListener("contextmenu", (e) => {
            const i = this.rowIndexOf(e.target as HTMLElement);
            e.preventDefault();
            if (i < 0) this.sel.showContextMenu({} as ISelectionId, { x: e.clientX, y: e.clientY });
            else this.sel.showContextMenu(this.model.rows[i].id, { x: e.clientX, y: e.clientY }, ROLE);
        });
        this.root.addEventListener("keydown", (e) => this.onKey(e));
        this.root.addEventListener("focusin", (e) => {
            this.hasFocus = true;
            const i = this.rowIndexOf(e.target as HTMLElement);
            if (i >= 0) this.setFocusIndex(i);
            else if (e.target === this.scroller) this.focusRow(this.focusIndex, true);
        });
        this.root.addEventListener("focusout", (e) => { if (!this.root.contains(e.relatedTarget as Node)) this.hasFocus = false; });

        // tooltips: show once per row, then only move (cheap)
        this.body.addEventListener("mousemove", (e) => {
            const i = this.rowIndexOf(e.target as HTMLElement);
            if (i < 0) return;
            // move() also takes dataItems: sending none made Power BI redraw an EMPTY white box over the bars. Keep the row's items.
            if (i !== this.tipRow) { this.tipRow = i; this.tipData = this.tipItems(this.model.rows[i]); }
            const opts = { coordinates: [e.clientX, e.clientY], isTouchEvent: false, identities: [this.model.rows[i].id], dataItems: this.tipData };
            if (this.tipShown !== i) { this.tipShown = i; this.host.tooltipService.show(opts); }
            else this.host.tooltipService.move(opts);
        });
        this.body.addEventListener("mouseleave", () => { this.tipRow = -1; this.tipShown = -1; this.host.tooltipService.hide({ isTouchEvent: false, immediately: true }); });
    }

    private rowIndexOf(t: HTMLElement | null): number {
        const r = t?.closest?.(".cbc-row") as HTMLElement | null;
        return r ? Number(r.dataset.i) : -1;
    }

    private select(i: number, multi: boolean): void {
        if (!this.interactive) return;
        this.sel.select(this.model.rows[i].id, multi).then(() => this.applySelection());
    }

    /**
     * Matrix behaviour: the icon toggles that row only (entire = every row of that level, like right-click >
     * Expand / Collapse > Entire level). Power BI fetches the new level and sends it in update().
     */
    private toggle(i: number, entire = false, moveFocus = true): void {
        const r = this.model.rows[i];
        if (!r?.canExpand || !this.interactive) return;
        if (moveFocus) this.focusKey = r.key;
        const nowCollapsed = !r.collapsed;
        this.body.querySelectorAll<HTMLElement>(".cbc-row.is-parent").forEach(rowEl => {   // instant feedback while the data loads
            const k = Number(rowEl.dataset.i), x = this.model.rows[k];
            if (!(k === i || (entire && x && x.depth === r.depth))) return;
            const ico = rowEl.querySelector<HTMLElement>(".cbc-ico");
            if (ico && this.icon) {
                if (!this.icon.rotate) ico.replaceChildren(this.iconSvg(nowCollapsed ? this.icon.expand : this.icon.collapse));
                ico.classList.toggle("is-collapsed", nowCollapsed);
                ico.classList.toggle("is-expanded", !nowCollapsed);
                ico.classList.add("is-pending");
            }
            rowEl.classList.toggle("is-open", !nowCollapsed);
            rowEl.setAttribute("aria-expanded", String(!nowCollapsed));
        });
        this.toggledAt = Date.now();
        this.sel.toggleExpandCollapse(r.id, entire);
    }

    /** "+" / "-" keys: show exactly n levels. Done as entire-level toggles, one per data update (see nextLevelStep). */
    private goToLevel(n: number): void {
        const count = this.model.levelNames.length;
        if (!this.interactive || count < 2 || !Number.isFinite(n)) return;
        this.levelGoal = { depth: Math.max(1, Math.min(count, Math.round(n))), steps: 0, last: "" };
        this.stepLevelGoal();
    }

    private stepLevelGoal(): void {
        const g = this.levelGoal;
        if (!g) return;
        const k = nextLevelStep(this.model.rows, g.depth), r = this.model.rows[k];
        const sig = r ? r.key + (r.collapsed ? "+" : "-") : "";
        if (!r || g.steps >= 12 || sig === g.last) {   // reached, or Power BI did not change anything: stop
            this.levelGoal = null;
            return;
        }
        g.steps++; g.last = sig;
        this.toggle(k, true, false);
    }

    private onKey(e: KeyboardEvent): void {
        const rows = this.model.rows;
        if (!rows.length) return;
        const at = this.rowIndexOf(e.target as HTMLElement);   // the row that got the key (focus events can be skipped)
        if (at >= 0 && at !== this.focusIndex) this.setFocusIndex(at);
        let i = this.focusIndex;
        const r = rows[i];
        const page = Math.max(1, Math.floor((this.scroller.clientHeight || this.rowH) / this.rowH) - 1);
        switch (e.key) {
            case "ArrowDown": i = Math.min(rows.length - 1, i + 1); break;
            case "ArrowUp": i = Math.max(0, i - 1); break;
            case "PageDown": i = Math.min(rows.length - 1, i + page); break;
            case "PageUp": i = Math.max(0, i - page); break;
            case "Home": i = 0; break;
            case "End": i = rows.length - 1; break;
            case "ArrowRight":   // tree grid: expand (Shift: the whole level), or step into the first child
                if (r.canExpand && r.collapsed) { this.toggle(i, e.shiftKey); e.preventDefault(); return; }
                if (r.canExpand && rows[i + 1]?.parent === i) i = i + 1;
                break;
            case "ArrowLeft":    // collapse (Shift: the whole level), or step to the parent
                if (r.canExpand && !r.collapsed) { this.toggle(i, e.shiftKey); e.preventDefault(); return; }
                if (r.parent >= 0) i = r.parent;
                break;
            case "+": case "=": case "-": {   // all rows one level deeper / shallower
                const shown = levelsShown(rows, this.model.levelNames.length);
                this.goToLevel(e.key === "-" ? shown - 1 : shown + 1);
                e.preventDefault(); return;
            }
            case "Enter": case " ":
                this.select(i, e.ctrlKey || e.metaKey); e.preventDefault(); return;
            case "Escape":
                if (this.interactive) this.sel.clear().then(() => this.applySelection());
                return;
            case "ContextMenu": case "F10": {
                if (e.key === "F10" && !e.shiftKey) return;
                const box = this.body.querySelector<HTMLElement>(`.cbc-row[data-i="${i}"]`)?.getBoundingClientRect();
                this.sel.showContextMenu(r.id, { x: box ? box.left + 20 : 0, y: box ? box.bottom : 0 }, ROLE);
                e.preventDefault(); return;
            }
            default: return;
        }
        e.preventDefault();
        this.focusRow(i, true);
    }

    private setFocusIndex(i: number): void {
        this.focusIndex = i;
        this.focusKey = this.model.rows[i]?.key ?? null;
        let found = false;
        this.body.querySelectorAll<HTMLElement>(".cbc-row").forEach(x => {
            const me = Number(x.dataset.i) === i;
            x.tabIndex = me ? 0 : -1;
            found = found || me;
        });
        this.scroller.tabIndex = found ? -1 : 0;   // one tab stop for the whole list (roving tabindex)
    }

    /** Scrolls the row into view (drawing it if needed) and focuses it. */
    private focusRow(i: number, scroll: boolean): void {
        if (!this.model.rows.length) return;
        i = Math.max(0, Math.min(this.model.rows.length - 1, i));
        if (scroll) {
            const top = i * this.rowH, h = this.scroller.clientHeight;
            if (top < this.scroller.scrollTop) this.scroller.scrollTop = top;
            else if (top + this.rowH > this.scroller.scrollTop + h) this.scroller.scrollTop = top + this.rowH - h;
        }
        this.drawRows(false);
        this.setFocusIndex(i);
        this.body.querySelector<HTMLElement>(`.cbc-row[data-i="${i}"]`)?.focus({ preventScroll: true });
    }

    /** After new data, keep focus on the same row (by its path), like the Matrix after expand / collapse. */
    private restoreFocusIndex(): void {
        const rows = this.model.rows;
        if (this.focusKey) {
            // the row itself, else its nearest ancestor still shown (e.g. after collapsing a higher level)
            for (let key = this.focusKey; key; key = key.slice(0, Math.max(0, key.lastIndexOf("|")))) {
                const k = rows.findIndex(r => r.key === key);
                if (k >= 0) { this.focusIndex = k; return; }
            }
        }
        this.focusIndex = Math.min(this.focusIndex, Math.max(0, rows.length - 1));
    }

    // ---------------------------------------------------------------- layout
    /** Width of a classic scrollbar in this host (0 where scrollbars overlay the content); measured once. */
    private scrollbarWidth(): number {
        if (this.sbw < 0) {
            const probe = el("div");
            Object.assign(probe.style, { position: "absolute", visibility: "hidden", overflow: "scroll", width: "60px", height: "60px", top: "-200px" });
            this.root.appendChild(probe);
            this.sbw = Math.max(0, probe.offsetWidth - probe.clientWidth);
            probe.remove();
        }
        return this.sbw;
    }

    private layoutCols(): Cols {
        const s = this.s, pad = 8, gap = 8;
        const w = Math.max(120, this.width - this.reserve - pad * 2);
        const pillW = s.pill.show.value ? clamp(s.pill.width.value, 30, 300, 70) : 0;
        const valW = s.labels.show.value ? clamp(s.labels.width.value, 20, 400, 78) * (s.labels.showCompare.value ? 1.8 : 1) : 0;
        const nameW = Math.round(w * clamp(s.rows.nameWidthPct.value, 10, 70, 28) / 100);
        const barsW = Math.max(20, w - nameW - valW - pillW - gap * ((valW ? 1 : 0) + (pillW ? 1 : 0) + 1));
        return { pad, gap, nameW, barsW, valW, pillW };
    }

    private iconView(): IconView | null {
        const x = this.s.expand;
        if (!x.show.value || !this.model.anyExpandable) return null;
        const size = Math.min(clamp(x.size.value, 8, 60, 12), this.rowH - 2);
        const border = x.borderShow.value ? clamp(x.borderWidth.value, 0, 6, 1) : 0;
        this.root.style.setProperty("--ico-size", size + "px");
        const ex = pick(x.expandShape, "chevronRight"), co = pick(x.collapseShape, "chevronDown");
        const turns: Record<string, string> = { chevronRight: "chevronDown", caretRight: "caretDown", arrowRight: "arrowDown" };
        return {
            rotate: turns[ex] === co,   // matching pair: draw one arrow and rotate it 90 degrees when the row opens
            slot: size + 2 * clamp(x.padding.value, 0, 20, 3) + 2 * border,
            expand: resolveIcon(pick(x.expandShape, "chevronRight"), x.expandCustom.value, "chevronRight"),
            collapse: resolveIcon(pick(x.collapseShape, "chevronDown"), x.collapseCustom.value, "chevronDown"),
            position: pick(x.position, "left")
        };
    }

    /**
     * Grow-in effect: all rows on a data / filter change; after an expand / collapse only the rows that just appeared.
     * Stagger: 35 ms per visible row (max 0.35 s). Off when Bars > Animate is off or the OS asks for reduced motion.
     */
    private planAnimation(prevKeys: Set<string>): void {
        clearTimeout(this.animTimer);
        this.animKeys.clear();
        const b = this.s.bars;
        if (!b.animate.value || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
        const afterToggle = Date.now() - this.toggledAt < 5000;
        for (const r of this.model.rows) if (!afterToggle || !prevKeys.has(r.key)) this.animKeys.add(r.key);
        const ms = clamp(b.animMs.value, 100, 2000, 600);
        this.root.style.setProperty("--anim-ms", ms + "ms");
        this.animTimer = window.setTimeout(() => this.animKeys.clear(), ms + 500);
        this.toggledAt = 0;
    }

    /** The Accent field's colour (theme), unless high contrast is on. */
    private accent(): string | null {
        if (this.hc) return null;
        return this.model.accent || hexColour(this.s.bars.accentColor.value.value);   // fx per row, else a fixed colour picked in the pane
    }

    /** Icon look is set once per update as CSS variables, so rows only carry a class (expanded / collapsed). */
    private applyStyleVars(): void {
        const s = this.s, x = s.expand, st = this.root.style;
        const a = this.accent();   // Bars > Theme colour (fx): drives the brand-coloured parts
        const v: Record<string, string> = {
            "--accent-1": a ? tint(a, 0.05) : "rgba(31, 90, 166, 0.035)",
            "--accent-2": a ? tint(a, 0.08) : "rgba(31, 90, 166, 0.06)",
            "--ico-pad": clamp(x.padding.value, 0, 20, 3) + "px",
            "--row-sep": s.rows.separator.value ? s.rows.separatorColor.value.value || "transparent" : "transparent",
            "--row-hover": s.rows.hoverColor.value.value || "transparent",
            "--row-accent": a || s.rows.selectColor.value.value || "#1F5AA6",
            "--row-guide": s.rows.guideColor.value.value || "#DDE3EA",
            "--ico-gap": clamp(x.gap.value, 0, 40, 4) + "px",
            "--ico-justify": { left: "flex-start", center: "center", right: "flex-end" }[pick(x.align, "center")] || "center",
            "--ico-shift": `translate(${clamp(x.offsetX.value, -20, 20, 0)}px, ${clamp(x.offsetY.value, -20, 20, 0)}px)`,
            "--ico-stroke": String(clamp(x.strokeWidth.value, 0.5, 4, 1.75)),
            "--ico-border-w": (x.borderShow.value ? clamp(x.borderWidth.value, 0, 6, 1) : 0) + "px",
            "--ico-border-c": x.borderShow.value ? x.borderColor.value.value || "transparent" : "transparent",
            "--ico-radius": clamp(x.borderRadius.value, 0, 30, 12) + "px",
            "--ico-ex-color": x.expandColor.value.value || "#5B6774",
            "--ico-ex-bg": x.expandBg.value.value || "transparent",
            "--ico-co-color": a || x.collapseColor.value.value || "#1F5AA6",
            "--ico-co-bg": x.collapseBg.value.value || "transparent",
            "--ico-h-color": a || x.hoverColor.value.value || "currentColor",
            "--ico-h-bg": a ? tint(a, 0.12) : x.hoverBg.value.value || "transparent",
            "--ico-h-border": x.borderShow.value ? x.hoverBorder.value.value || "transparent" : "transparent"
        };
        for (const k of Object.keys(v)) st.setProperty(k, v[k]);
    }

    // ---------------------------------------------------------------- drawing
    private drawHeader(): void {
        const h = this.s.header, c = this.cols;
        this.head.replaceChildren();
        if (!h.show.value) { this.head.style.display = "none"; return; }
        Object.assign(this.head.style, { display: "flex", background: h.background.value.value, color: h.color.value.value, fontSize: clamp(h.fontSize.value, 6, 40, 8) + "pt", padding: `4px ${c.pad}px` });
        const cell = (txt: string, w: number, align = "left") => {
            const d = el("div"); d.textContent = txt;
            Object.assign(d.style, { width: w + "px", textAlign: align, flex: "none", overflow: "hidden", textOverflow: "ellipsis" });
            return d;
        };
        const legend = h.legend.value ? this.model.barNames.join("  ·  ") : "";
        this.head.append(cell(h.nameCaption.value || this.model.levelNames.filter(Boolean).join(" › "), c.nameW), this.gapEl(c.gap), cell(h.barsCaption.value || legend, c.barsW));
        if (c.valW) this.head.append(this.gapEl(c.gap), cell(h.valueCaption.value || "", c.valW, "right"));
        if (c.pillW) this.head.append(this.gapEl(c.gap), cell(h.pillCaption.value || "", c.pillW, "center"));
    }
    private gapEl(w: number): HTMLElement { const d = el("div"); d.style.width = w + "px"; d.style.flex = "none"; return d; }

    /** Virtualised: only the visible rows (+ overscan) exist in the DOM; redrawn only when that range changes. */
    private drawRows(force: boolean): void {
        const rows = this.model.rows;
        if (!rows.length) return;
        const rh = this.rowH, top = this.scroller.scrollTop, height = this.scroller.clientHeight || 400;
        const first = Math.max(0, Math.floor(top / rh) - OVERSCAN), last = Math.min(rows.length, Math.ceil((top + height) / rh) + OVERSCAN);
        if (!force && first === this.drawn[0] && last === this.drawn[1]) return;
        this.drawn = [first, last];
        const frag = document.createDocumentFragment();
        for (let i = first; i < last; i++) frag.appendChild(this.rowEl(rows[i], i));
        this.body.style.transform = `translateY(${first * rh}px)`;
        this.body.replaceChildren(frag);
        this.setFocusIndex(this.focusIndex);
        this.applySelection();
    }

    private rowEl(r: VRow, i: number): HTMLElement {
        const s = this.s, c = this.cols, rh = this.rowH;
        const row = el("div", r.canExpand ? (r.collapsed ? "cbc-row is-parent" : "cbc-row is-parent is-open") : "cbc-row");
        row.dataset.i = String(i);
        row.tabIndex = -1;
        row.setAttribute("role", "row");
        row.setAttribute("aria-level", String(r.depth + 1));
        row.setAttribute("aria-label", r.name);
        if (r.canExpand) row.setAttribute("aria-expanded", String(!r.collapsed));
        Object.assign(row.style, { height: rh + "px", padding: `0 ${c.pad}px`, fontSize: clamp(s.rows.fontSize.value, 6, 40, 9) + "pt" });

        const name = el("div", "cbc-name");
        const parentLook = r.canExpand || (r.depth === 0 && !this.model.anyExpandable);   // single-level lists keep the main colour
        Object.assign(name.style, { width: c.nameW + "px", color: parentLook ? s.rows.nameColor.value.value : s.rows.childColor.value.value || s.rows.nameColor.value.value,
            fontWeight: r.canExpand && s.rows.parentBold.value ? "600" : "400", paddingLeft: r.depth * clamp(s.rows.indent.value, 0, 80, 14) + "px" });
        if (r.depth > 0 && s.rows.guides.value) {   // one guide line per ancestor level, through the parent's icon
            const indent = clamp(s.rows.indent.value, 0, 80, 14), mid = this.icon && this.icon.position !== "right" ? this.icon.slot / 2 : 4;
            for (let k = 0; k < r.depth; k++) {
                const g = el("span", "cbc-rail");
                g.style.left = c.pad + k * indent + mid + "px";
                row.appendChild(g);
            }
        }
        const label = el("span", "cbc-label"); label.textContent = r.name;   // no title attribute: the browser box covered names; Power BI's tooltip shows the name
        const ico = this.iconEl(r);
        if (ico && this.icon?.position === "right") { ico.classList.add("at-right"); name.append(label, ico); }
        else if (ico) name.append(ico, label);
        else name.append(label);
        // an open row reads as a group header (name only, full width); its children carry the bars, like the Matrix
        if (r.canExpand && !r.collapsed && s.rows.openAsHeader.value) {
            row.classList.add("is-header");
            name.style.width = "auto"; name.style.flex = "1 1 auto";
            row.append(name);
            return row;
        }
        if (this.animKeys.has(r.key)) { row.classList.add("anim"); row.style.setProperty("--anim-delay", Math.min(350, (i - this.drawn[0]) * 35) + "ms"); }
        if (pick(s.rows.layout, "inline") === "stacked") return this.stackedRow(r, row, name);
        row.append(name, this.gapEl(c.gap), this.barsEl(r));

        if (c.valW) {
            const v = el("div", "cbc-val");
            v.textContent = r.labelText ?? this.labelFor(r);
            Object.assign(v.style, { width: c.valW + "px", fontSize: clamp(s.labels.fontSize.value, 6, 40, 9) + "pt", fontWeight: s.labels.bold.value ? "600" : "400",
                color: this.fx(r.objects, "labels", "color") || s.labels.color.value.value });
            row.append(this.gapEl(c.gap), v);
        }
        if (c.pillW) {
            const holder = el("div"); holder.style.width = c.pillW + "px"; holder.style.flex = "none";
            const p = this.pill(r);
            if (p) {
                const [fill, color] = this.pillColors(p.state, r.objects);
                const pe = el("div", "cbc-pill"); pe.textContent = p.text;
                const ph = clamp(s.pill.height.value, 10, 60, 18);
                Object.assign(pe.style, { background: fill, color, height: ph + "px", lineHeight: ph + "px", borderRadius: ph / 2 + "px", fontSize: clamp(s.pill.fontSize.value, 6, 40, 8) + "pt" });
                if (this.hc) pe.style.border = "1px solid " + color;
                holder.appendChild(pe);
            }
            row.append(this.gapEl(c.gap), holder);
        }
        return row;
    }

    /** "Name above the bar": name and label (and pill) on one line, the bar below it across the row, like the Modern UI card. */
    private stackedRow(r: VRow, row: HTMLElement, name: HTMLElement): HTMLElement {
        const s = this.s, c = this.cols;
        row.classList.add("is-stacked");
        const indent = r.depth * clamp(s.rows.indent.value, 0, 80, 14);
        const full = Math.max(40, this.width - this.reserve - 2 * c.pad - indent);
        const barH = clamp(s.bars.barHeight.value, 2, 60, 8);
        const line = el("div", "cbc-line");
        name.style.width = "auto"; name.style.flex = "1 1 auto";
        line.appendChild(name);
        if (c.valW) {
            const v = el("div", "cbc-val");
            v.textContent = r.labelText ?? this.labelFor(r);
            Object.assign(v.style, { fontSize: clamp(s.labels.fontSize.value, 6, 40, 9) + "pt", fontWeight: s.labels.bold.value ? "600" : "400",
                color: this.fx(r.objects, "labels", "color") || s.labels.color.value.value, marginLeft: c.gap + "px" });
            line.appendChild(v);
        }
        if (c.pillW) {
            const p = this.pill(r);
            if (p) {
                const [fill, color] = this.pillColors(p.state, r.objects);
                const pe = el("div", "cbc-pill"); pe.textContent = p.text;
                const ph = clamp(s.pill.height.value, 10, 60, 18);
                Object.assign(pe.style, { background: fill, color, height: ph + "px", lineHeight: ph + "px", borderRadius: ph / 2 + "px",
                    fontSize: clamp(s.pill.fontSize.value, 6, 40, 8) + "pt", marginLeft: c.gap + "px", flex: "none" });
                line.appendChild(pe);
            }
        }
        const bars = this.barsEl(r, full, barH + 4);
        bars.style.marginLeft = indent + "px";
        row.append(line, bars);
        return row;
    }

    /** The +/- icon slot. Rows without children keep an empty slot (when set) so names line up, as in the Matrix. */
    private iconEl(r: VRow): HTMLElement | null {
        const v = this.icon;
        if (!v) return null;
        if (!r.canExpand && !this.s.expand.reserveSpace.value) return null;
        const ico = el("span", "cbc-ico");
        ico.style.width = ico.style.height = v.slot + "px";
        if (!r.canExpand) { ico.classList.add("is-leaf"); ico.setAttribute("aria-hidden", "true"); return ico; }
        ico.classList.add(r.collapsed ? "is-collapsed" : "is-expanded");
        ico.setAttribute("role", "button");
        ico.setAttribute("aria-label", (r.collapsed ? "Expand " : "Collapse ") + r.name);
        if (v.rotate) ico.classList.add("rot");
        ico.appendChild(this.iconSvg(v.rotate || r.collapsed ? v.expand : v.collapse));
        return ico;
    }

    private iconSvg(shape: IconShape): SVGSVGElement {
        const svg = document.createElementNS(SVGNS, "svg");
        svg.setAttribute("viewBox", shape.viewBox);
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("class", shape.paint === "stroke" ? "paint-stroke" : "paint-fill");
        for (const d of shape.paths) {
            const p = document.createElementNS(SVGNS, "path");
            p.setAttribute("d", d);
            svg.appendChild(p);
        }
        return svg;
    }

    private labelFor(r: VRow): string {
        const s = this.s, units = pick(s.labels.units, "auto"), d = s.labels.decimals.value, what = pick(s.labels.content, "value");
        const share = r.share === null ? "" : (r.share * 100).toFixed(1) + "%";
        if (what === "percent") return share;
        let main = fmtValue(r.bars[0] ?? null, units, d);
        if (s.labels.showCompare.value && r.bars.length > 1 && r.bars[1] !== null) main += " / " + fmtValue(r.bars[1], units, d);
        return what === "both" && share ? main + "  " + share : main;
    }

    private pill(r: VRow): Pill | null {
        const l = this.s.layout;
        return pillFor({
            mode: this.mode, basis: pick(l.pillBasis, "auto") as "auto" | "target",
            value: r.bars[0] ?? null, compare: r.bars.length > 1 ? r.bars[1] : undefined, target: targetOf(r, 0, this.mode),
            lowerIsBetter: l.lowerIsBetter.value, amberAt: clamp(l.amberAt.value, 0, 1, 0.95), override: r.pillText
        });
    }

    /** fx (conditional formatting) colour for a row; ignored in high-contrast mode. */
    private fx(o: DataViewObjects | undefined, obj: string, prop: string): string | null {
        return this.hc ? null : objColor(o, obj, prop);
    }

    private pillColors(state: State, o: DataViewObjects | undefined): [string, string] {
        const p = this.s.pill;
        const base: Record<State, [string, string]> = {
            good: [p.goodFill.value.value, p.goodText.value.value], bad: [p.badFill.value.value, p.badText.value.value],
            amber: [p.amberFill.value.value, p.amberText.value.value], new: [this.accent() ? tint(this.accent() as string, 0.12) : p.newFill.value.value, this.accent() || p.newText.value.value],
            neutral: [p.neutralFill.value.value, p.neutralText.value.value]
        };
        const [f, t] = base[state];
        return [this.fx(o, "pill", "fillOverride") || f, this.fx(o, "pill", "textOverride") || t];   // fx per row wins
    }

    private barsEl(r: VRow, areaW = this.cols.barsW, height = this.rowH): SVGSVGElement {
        const s = this.s, b = s.bars, tg = s.target, rh = height, mode = this.mode;
        const w = Math.max(20, Math.round(areaW * clamp(b.lengthPct.value, 30, 100, 100) / 100));   // Bar length setting
        const svg = document.createElementNS(SVGNS, "svg");
        svg.setAttribute("width", String(w)); svg.setAttribute("height", String(rh)); svg.style.flex = "none";
        if (w < areaW) svg.style.marginRight = areaW - w + "px";   // keep the value column where it is
        const fade = b.rankFade.value ? String([1, 0.72, 0.52, 0.4][r.rank] ?? 0.32) : null;   // lighter bars for lower ranks
        const h0 = clamp(b.barHeight.value, 2, 60, 8), hc = Math.max(2, h0 * clamp(b.compareHeightPct.value, 10, 100, 75) / 100), gap = clamp(b.barGap.value, 0, 20, 3);
        const radius = clamp(b.radius.value, 0, 99, 99);
        const rect = (width: number, y: number, h: number, fill: string, cls?: string, opacity: string | null = null) => {
            if (width <= 0 || !fill) return;
            const e = document.createElementNS(SVGNS, "rect");
            const ww = Math.max(width, Math.min(h, w));   // a tiny bar still shows as a dot
            const rad = Math.min(radius, h / 2);
            e.setAttribute("x", "0"); e.setAttribute("y", String(y)); e.setAttribute("width", String(ww)); e.setAttribute("height", String(h));
            e.setAttribute("rx", String(rad)); e.setAttribute("ry", String(rad)); e.setAttribute("fill", fill);
            if (cls) e.setAttribute("class", cls);
            if (opacity) e.setAttribute("fill-opacity", opacity);
            svg.appendChild(e);
        };
        const marker = (x: number, y: number, h: number) => {
            const mw = clamp(tg.markerWidth.value, 0, 10, 2), ext = clamp(tg.markerExtend.value, 0, 20, 3);
            if (mw <= 0) return;
            const e = document.createElementNS(SVGNS, "rect");
            e.setAttribute("x", String(Math.max(0, Math.min(w - mw, x - mw / 2)))); e.setAttribute("y", String(Math.max(0, y - ext)));
            e.setAttribute("width", String(mw)); e.setAttribute("height", String(Math.min(rh, h + 2 * ext))); e.setAttribute("rx", String(Math.min(1, mw / 2)));
            e.setAttribute("fill", tg.markerColor.value.value || "#1C2733"); e.setAttribute("class", "cbc-marker");
            svg.appendChild(e);
        };
        const fx = this.fx(r.objects, "bars", "mainColor");
        const others = [b.compareColor1.value.value, b.compareColor2.value.value, b.compareColor3.value.value];
        const lower = s.layout.lowerIsBetter.value;
        const colourFor = (i: number, v: number | null, t: number | null) => {
            if (i === 0 && fx) return fx;   // conditional formatting wins
            if (i === 0 && !tg.statusColors.value && this.accent()) return this.accent() as string;   // theme colour
            if (tg.statusColors.value) { const ok = meetsTarget(v, t, lower); if (ok !== null) return ok ? tg.goodColor.value.value : tg.badColor.value.value; }
            return i === 0 ? b.mainColor.value.value : others[(i - 1) % 3];
        };
        const pos = clamp(tg.position.value, 10, 100, 85) / 100;

        if (mode === "target") {   // progress to target: track up to the target position, fill relative to the target
            const v = r.bars[0] ?? null, t = targetOf(r, 0, mode);
            const g = barGeom(v, t, w, "target", 1, pos);
            const y = (rh - h0) / 2;
            rect(g.track ?? w, y, h0, tg.trackColor.value.value || b.trackColor.value.value, "cbc-track");
            if (v !== null && v > 0 && t !== null && t > 0) rect(g.fill, y, h0, colourFor(0, v, t), "cbc-fill", fade);   // no target: track only
            if (tg.show.value && g.marker !== null) marker(g.marker, y, h0);
            return svg;
        }

        const n = mode === "single" ? 1 : r.bars.length;
        // Bar length scale: the level's largest bar, or the level total (bar length = share of total, like the Modern UI card)
        const levelTotal = pick(b.scaleTo, "max") === "total" && r.share && r.bars[0] ? r.bars[0] / r.share : null;
        const total = h0 + (n - 1) * (hc + gap), mx = levelTotal ?? (this.model.levelMax[r.depth] || 1);
        const showT = tg.show.value, scale = pick(tg.scale, "shared") as "shared" | "target";
        const rowRef = r.targets.find(t => t !== null && t > 0) ?? null;   // "fill relative to target": bars without their own target use the row's
        let y = (rh - total) / 2;
        for (let i = 0; i < n; i++) {
            const h = i === 0 ? h0 : hc, v = r.bars[i];
            const own = showT ? targetOf(r, i, mode) : null;
            const ref = showT && scale === "target" ? own ?? rowRef : own;
            const g = barGeom(v, ref, w, ref !== null && scale === "target" ? "target" : "shared", mx, pos);
            if (i === 0 && b.trackShow.value) rect(w, y, h, b.trackColor.value.value, "cbc-track");
            if (own !== null && own > 0 && g.track !== null && tg.trackShow.value) rect(g.track, y, h, tg.trackColor.value.value, "cbc-track");
            if (v !== null && v > 0) rect(g.fill, y, h, colourFor(i, v, own), "cbc-fill", i === 0 ? fade : null);
            if (own !== null && own > 0 && g.marker !== null) marker(g.marker, y, h);
            y += h + gap;
        }
        return svg;
    }

    private tipItems(r: VRow): VisualTooltipDataItem[] {
        const m = this.model, items: VisualTooltipDataItem[] = [{ displayName: r.name, value: "" }];
        r.bars.forEach((b, i) => items.push({ displayName: m.barNames[i], value: b === null ? "" : fmtTip(b, m.barFormats[i]) }));
        r.targets.forEach((t, i) => {
            if (t === null) return;
            items.push({ displayName: m.targetNames[i], value: fmtTip(t, m.barFormats[i]) });
            const v = r.bars[i];
            if (v !== null && v !== undefined && t > 0) items.push({ displayName: "% of " + m.targetNames[i], value: pct(v / t) });
        });
        const p = this.pill(r);
        if (p) items.push({ displayName: this.mode === "target" || pick(this.s.layout.pillBasis, "auto") === "target" ? "Achievement" : "Change", value: p.text });
        return items.concat(r.tips.map(t => ({ displayName: t.name, value: t.value })));
    }

    private applySelection(): void {
        const ids = this.sel.getSelectionIds() as ISelectionId[];
        const dim = String(clamp(this.s.rows.dimOthers.value, 5, 100, 40) / 100);
        this.body.querySelectorAll<HTMLElement>(".cbc-row").forEach(e => {
            const r = this.model.rows[Number(e.dataset.i)];
            const on = !ids.length || (!!r && ids.some(x => x.equals(r.id)));
            e.style.opacity = on ? "1" : dim;
            e.classList.toggle("is-selected", ids.length > 0 && on);
            e.setAttribute("aria-selected", String(ids.length > 0 && on));
        });
    }
}
