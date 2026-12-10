"use strict";
/*
 * Format pane. Colours marked (fx) accept conditional formatting per row (field value such as a theme-colour measure,
 * rules or gradient). Every property here must exist under the same object name in capabilities.json.
 */
import powerbi from "powerbi-visuals-api";
import { formattingSettings as fs } from "powerbi-visuals-utils-formattingmodel";
import { dataViewWildcard } from "powerbi-visuals-utils-dataviewutils";
import { EXPAND_SHAPES, COLLAPSE_SHAPES } from "./icons";

const FX = {
    instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule,
    selector: dataViewWildcard.createDataViewWildcardSelector(dataViewWildcard.DataViewWildcardMatchingOption.InstancesAndTotals)
};
type Item = { value: string; displayName: string };
const color = (name: string, displayName: string, hex: string, fx = false) =>
    new fs.ColorPicker(Object.assign({ name, displayName, value: { value: hex } }, fx ? FX : {}));
const num = (name: string, displayName: string, value: number, min?: number, max?: number) =>
    new fs.NumUpDown({
        name, displayName, value,
        options: {
            minValue: min === undefined ? undefined : { type: powerbi.visuals.ValidatorType.Min, value: min },
            maxValue: max === undefined ? undefined : { type: powerbi.visuals.ValidatorType.Max, value: max }
        }
    });
const toggle = (name: string, displayName: string, value: boolean) => new fs.ToggleSwitch({ name, displayName, value });
const text = (name: string, displayName: string, value: string, placeholder = "") => new fs.TextInput({ name, displayName, value, placeholder });
const area = (name: string, displayName: string, placeholder: string) => new fs.TextArea({ name, displayName, value: "", placeholder });
const dropdown = (name: string, displayName: string, items: Item[], value: string) =>
    new fs.ItemDropdown({ name, displayName, items, value: items.find(i => i.value === value) });
export const pick = (d: fs.ItemDropdown, dflt: string): string => String(d.value?.value ?? dflt);

const MODES = [{ value: "compare", displayName: "Compare (bar over comparison)" }, { value: "target", displayName: "Target (progress to target)" }, { value: "single", displayName: "Single bar" }];
const BASIS = [{ value: "auto", displayName: "Auto (Compare: vs bar 2, Target: % of target)" }, { value: "target", displayName: "% of target when a target exists" }];
const CONTENT = [{ value: "value", displayName: "Value" }, { value: "percent", displayName: "% of total" }, { value: "both", displayName: "Value and % of total" }];
const BARSCALE = [{ value: "max", displayName: "Largest bar = full track" }, { value: "total", displayName: "100% of total = full track" }];
const ROWLAYOUT = [{ value: "inline", displayName: "Name beside the bar" }, { value: "stacked", displayName: "Name above the bar" }];
const UNITS = [{ value: "auto", displayName: "Auto (k / M)" }, { value: "none", displayName: "None (full number)" }, { value: "k", displayName: "Thousands (k)" }, { value: "m", displayName: "Millions (M)" }];
const SCALES = [{ value: "shared", displayName: "Shared axis (target as marker)" }, { value: "target", displayName: "Fill relative to target" }];
const POSITIONS = [{ value: "left", displayName: "Before the name (Matrix)" }, { value: "right", displayName: "After the name" }];
const ALIGNS = [{ value: "left", displayName: "Left" }, { value: "center", displayName: "Center" }, { value: "right", displayName: "Right" }];

class LayoutCard extends fs.SimpleCard {
    mode = dropdown("mode", "Mode", MODES, "compare");
    pillBasis = dropdown("pillBasis", "Pill shows", BASIS, "auto");
    lowerIsBetter = toggle("lowerIsBetter", "Lower is better (e.g. Wastage)", false);
    amberAt = num("amberAt", "Amber from (% of target as 0-1, 1 = off)", 0.95, 0, 1);
    sortByValue = toggle("sortByValue", "Sort by value (high to low)", false);
    topN = num("topN", "Top N per level (0 = all)", 0, 0, 10000);
    name = "layout"; displayName = "Mode";
    slices = [this.mode, this.pillBasis, this.lowerIsBetter, this.amberAt, this.sortByValue, this.topN];
}
class BarsCard extends fs.SimpleCard {
    accentColor = color("accentColor", "Theme colour (fx: Field value = theme measure)", "", true);
    mainColor = color("mainColor", "Main bar colour (fx)", "#1F5AA6", true);
    compareColor1 = color("compareColor1", "Bar 2 colour", "#C2CCD8");
    compareColor2 = color("compareColor2", "Bar 3 colour", "#8FA3BA");
    compareColor3 = color("compareColor3", "Bar 4 colour", "#5B6774");
    barHeight = num("barHeight", "Bar thickness (px)", 8, 2, 60);
    compareHeightPct = num("compareHeightPct", "Comparison bar thickness (% of main)", 75, 10, 100);
    barGap = num("barGap", "Gap between main and comparison bar (px)", 3, 0, 20);
    lengthPct = num("lengthPct", "Bar length (% of the bar area)", 100, 30, 100);
    scaleTo = dropdown("scaleTo", "Bar length scale", BARSCALE, "max");
    radius = num("radius", "Rounded corners (px, 0 = square, 99 = fully round)", 99, 0, 99);
    rankFade = toggle("rankFade", "Lighter bars for lower ranks", false);
    animate = toggle("animate", "Animate bars on load", true);
    animMs = num("animMs", "Animation time (ms)", 600, 100, 2000);
    trackShow = toggle("trackShow", "Background track behind the bar", false);
    trackColor = color("trackColor", "Track colour", "#EEF1F5");
    name = "bars"; displayName = "Bars";
    slices = [this.accentColor, this.mainColor, this.compareColor1, this.compareColor2, this.compareColor3, this.barHeight, this.compareHeightPct, this.barGap, this.lengthPct, this.scaleTo,
        this.radius, this.trackShow, this.trackColor, this.rankFade, this.animate, this.animMs];
    onPreProcess() { this.trackColor.visible = this.trackShow.value; this.animMs.visible = this.animate.value; }
}
class TargetCard extends fs.SimpleCard {
    show = toggle("show", "Show target", true);
    scale = dropdown("scale", "Bar length", SCALES, "shared");
    position = num("position", "Target position (% of width)", 85, 10, 100);
    trackShow = toggle("trackShow", "Target track", true);
    trackColor = color("trackColor", "Target track colour", "#EEF1F5");
    markerColor = color("markerColor", "Marker colour", "#1C2733");
    markerWidth = num("markerWidth", "Marker width (0 = none)", 2, 0, 10);
    markerExtend = num("markerExtend", "Marker overhang (px)", 3, 0, 20);
    statusColors = toggle("statusColors", "Colour bars by target status", false);
    goodColor = color("goodColor", "On target colour", "#17714A");
    badColor = color("badColor", "Off target colour", "#B42318");
    name = "target"; displayName = "Target";
    topLevelSlice = this.show;
    slices = [this.scale, this.position, this.trackShow, this.trackColor, this.markerColor, this.markerWidth, this.markerExtend, this.statusColors, this.goodColor, this.badColor];
    onPreProcess() {
        this.goodColor.visible = this.badColor.visible = this.statusColors.value;
        this.trackColor.visible = this.trackShow.value;
    }
}
class LabelsCard extends fs.SimpleCard {
    show = toggle("show", "Show", true);
    content = dropdown("content", "Show", CONTENT, "value");
    showCompare = toggle("showCompare", "Also show bar 2 (value / bar 2)", false);
    units = dropdown("units", "Display units", UNITS, "auto");
    decimals = num("decimals", "Decimals (M)", 2, 0, 6);
    fontSize = num("fontSize", "Text size", 9, 6, 40);
    bold = toggle("bold", "Bold", true);
    color = color("color", "Colour (fx)", "#1C2733", true);
    width = num("width", "Width", 78, 20, 400);
    name = "labels"; displayName = "Value labels";
    topLevelSlice = this.show;
    slices = [this.content, this.showCompare, this.units, this.decimals, this.fontSize, this.bold, this.color, this.width];
}
class PillCard extends fs.SimpleCard {
    show = toggle("show", "Show", true);
    width = num("width", "Width", 70, 30, 300);
    height = num("height", "Height", 18, 10, 60);
    fontSize = num("fontSize", "Text size", 8, 6, 40);
    goodFill = color("goodFill", "Good: fill", "#E3F4EA"); goodText = color("goodText", "Good: text", "#17714A");
    badFill = color("badFill", "Bad: fill", "#FCE8E6"); badText = color("badText", "Bad: text", "#B42318");
    amberFill = color("amberFill", "Amber: fill", "#FFF4E0"); amberText = color("amberText", "Amber: text", "#9A6200");
    newFill = color("newFill", "New: fill", "#E8EEF8"); newText = color("newText", "New: text", "#1F5AA6");
    neutralFill = color("neutralFill", "No comparison: fill", "#EEF1F5"); neutralText = color("neutralText", "No comparison: text", "#42505F");
    fillOverride = color("fillOverride", "Fill override (fx, optional)", "", true);
    textOverride = color("textOverride", "Text override (fx, optional)", "", true);
    name = "pill"; displayName = "% pill";
    topLevelSlice = this.show;
    slices = [this.width, this.height, this.fontSize, this.goodFill, this.goodText, this.badFill, this.badText, this.amberFill, this.amberText,
        this.newFill, this.newText, this.neutralFill, this.neutralText, this.fillOverride, this.textOverride];
}
class RowsCard extends fs.SimpleCard {
    layout = dropdown("layout", "Layout", ROWLAYOUT, "inline");
    rowHeight = num("rowHeight", "Row height (space between bars)", 30, 16, 200);
    fontSize = num("fontSize", "Text size", 9, 6, 40);
    nameColor = color("nameColor", "Parent row name colour", "#1C2733");
    childColor = color("childColor", "Child row name colour", "#42505F");
    parentBold = toggle("parentBold", "Bold rows that have children", true);
    openAsHeader = toggle("openAsHeader", "Open rows as group headers (no bar)", true);
    separator = toggle("separator", "Row separator lines", true);
    separatorColor = color("separatorColor", "Separator colour", "#EEF1F5");
    hoverColor = color("hoverColor", "Hover background", "#F4F7FB");
    selectColor = color("selectColor", "Selected row accent", "#1F5AA6");
    guides = toggle("guides", "Level guide lines", true);
    guideColor = color("guideColor", "Guide line colour", "#DDE3EA");
    nameWidthPct = num("nameWidthPct", "Name width (%)", 28, 10, 70);
    indent = num("indent", "Indent per level", 14, 0, 80);
    dimOthers = num("dimOthers", "Opacity of not-selected rows (%)", 40, 5, 100);
    name = "rows"; displayName = "Rows";
    slices = [this.layout, this.rowHeight, this.fontSize, this.nameColor, this.childColor, this.parentBold, this.openAsHeader, this.nameWidthPct, this.indent,
        this.separator, this.separatorColor, this.hoverColor, this.selectColor, this.guides, this.guideColor, this.dimOthers];
    onPreProcess() { this.separatorColor.visible = this.separator.value; this.guideColor.visible = this.guides.value; }
}

/** Expand / collapse icons: one capabilities object ("expand") shown as groups. */
class ExpandCard extends fs.CompositeCard {
    show = toggle("show", "Show", true);
    position = dropdown("position", "Position", POSITIONS, "left");
    size = num("size", "Icon size (px)", 12, 8, 60);
    padding = num("padding", "Padding (px)", 3, 0, 20);
    gap = num("gap", "Space to text (px)", 4, 0, 40);
    align = dropdown("align", "Alignment in its slot", ALIGNS, "center");
    offsetX = num("offsetX", "Nudge right (px)", 0, -20, 20);
    offsetY = num("offsetY", "Nudge down (px)", 0, -20, 20);
    strokeWidth = num("strokeWidth", "Line thickness", 1.75, 0.5, 4);
    reserveSpace = toggle("reserveSpace", "Keep space on rows without children", true);

    expandShape = dropdown("expandShape", "Shape", EXPAND_SHAPES, "chevronRight");
    expandCustom = area("expandCustom", "Custom SVG (path data or <svg> markup)", "M12 5v14M5 12h14");
    expandColor = color("expandColor", "Colour", "#5B6774");
    expandBg = color("expandBg", "Background", "");

    collapseShape = dropdown("collapseShape", "Shape", COLLAPSE_SHAPES, "chevronDown");
    collapseCustom = area("collapseCustom", "Custom SVG (path data or <svg> markup)", "M5 12h14");
    collapseColor = color("collapseColor", "Colour", "#1F5AA6");
    collapseBg = color("collapseBg", "Background", "");

    borderShow = toggle("borderShow", "Border", false);
    borderColor = color("borderColor", "Colour", "#C2CCD8");
    borderWidth = num("borderWidth", "Width (px)", 1, 0, 6);
    borderRadius = num("borderRadius", "Rounded corners (px)", 12, 0, 30);

    hoverColor = color("hoverColor", "Icon colour", "#1F5AA6");
    hoverBg = color("hoverBg", "Background", "#E8EEF8");
    hoverBorder = color("hoverBorder", "Border colour", "#1F5AA6");

    name = "expand"; displayName = "Expand / collapse icons";
    topLevelSlice = this.show;
    groups = [
        new fs.Group({ name: "iconLayout", displayName: "Layout", slices: [this.position, this.size, this.padding, this.gap, this.align, this.offsetX, this.offsetY, this.strokeWidth, this.reserveSpace] }),
        new fs.Group({ name: "iconExpand", displayName: "Expand icon (row collapsed)", slices: [this.expandShape, this.expandCustom, this.expandColor, this.expandBg] }),
        new fs.Group({ name: "iconCollapse", displayName: "Collapse icon (row expanded)", slices: [this.collapseShape, this.collapseCustom, this.collapseColor, this.collapseBg] }),
        new fs.Group({ name: "iconBorder", displayName: "Border", topLevelSlice: this.borderShow, slices: [this.borderColor, this.borderWidth, this.borderRadius] }),
        new fs.Group({ name: "iconHover", displayName: "Hover", slices: [this.hoverColor, this.hoverBg, this.hoverBorder] })
    ];
    onPreProcess() {
        this.expandCustom.visible = pick(this.expandShape, "") === "custom";
        this.collapseCustom.visible = pick(this.collapseShape, "") === "custom";
    }
}
class HeaderCard extends fs.SimpleCard {
    show = toggle("show", "Show", true);
    nameCaption = text("nameCaption", "Name caption", "");
    barsCaption = text("barsCaption", "Bars caption", "");
    valueCaption = text("valueCaption", "Value caption", "");
    pillCaption = text("pillCaption", "% caption", "");
    fontSize = num("fontSize", "Text size", 8, 6, 40);
    color = color("color", "Text colour", "#6B7785");
    background = color("background", "Background", "#F4F7FB");
    legend = toggle("legend", "Legend (bar names)", false);
    name = "header"; displayName = "Header";
    topLevelSlice = this.show;
    slices = [this.nameCaption, this.barsCaption, this.valueCaption, this.pillCaption, this.fontSize, this.color, this.background, this.legend];
}

export class VisualFormattingSettingsModel extends fs.Model {
    layout = new LayoutCard();
    bars = new BarsCard();
    target = new TargetCard();
    labels = new LabelsCard();
    pill = new PillCard();
    rows = new RowsCard();
    expand = new ExpandCard();
    header = new HeaderCard();
    cards = [this.layout, this.bars, this.target, this.labels, this.pill, this.rows, this.expand, this.header];
}
