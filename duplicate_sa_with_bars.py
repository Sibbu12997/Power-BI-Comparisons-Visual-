"""Duplicate the Sales Analysis page of the live-connected Mirnah report and put Comparison Bar Chart on the copy.

The original page is not changed. On the copy:
  - every visual, the page and the page's 16 bookmarks (8 single + 3 navigator groups) get new ids; all references
    (groups, interactions, buttons, navigators, bookmark targets) are remapped, so the copy works on its own
  - the 8 SVG bar visuals become Comparison Bar Chart:
      Item / Customer / Route tables   -> Compare: Sales vs YAGO (same measures the SVG used)
      Area vs YAGO                     -> Compare: Sales vs YAGO
      Area vs Target                   -> Target mode: TA Achieved, Target field TA Target, red / green as today (amber off)
      Top 5 Routes / Items / Customers -> Single bar: Sales, sorted high to low, same Top N filter
  - Power BI header icons on those 8: the 4 drill buttons + "..." menu (Export data); everything else off
The visual must already be registered in the report (test/scripts/import_visual.py). Re-runnable: an earlier copy is
replaced (ids are deterministic).
usage: python -I duplicate_sa_with_bars.py <.Report dir> ["Page name"]"""
import io, os, re, sys, json, uuid, shutil

REP = sys.argv[1]; NAME = sys.argv[2] if len(sys.argv) > 2 else "Sales Analysis (Comparison Bars)"
D = os.path.join(REP, "definition"); SA = "868a4eac477d8afd7e49"
GUID = "cbarchartCAE4324EE12"
nid = lambda key: uuid.uuid5(uuid.NAMESPACE_URL, "comparisonbarchart/sa-copy/" + key).hex[:20]
NP = nid("page")
rd = lambda p: json.load(io.open(p, encoding="utf-8-sig"))
def wr(p, obj):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    io.open(p, "w", encoding="utf-8", newline="\n").write(json.dumps(obj, indent=2, ensure_ascii=False) + "\n")

assert os.path.isdir(os.path.join(REP, "CustomVisuals", GUID)), "register the visual first (import_visual.py)"
src_page = os.path.join(D, "pages", SA)
visuals = sorted(os.listdir(os.path.join(src_page, "visuals")))
assert all(re.fullmatch(r"[0-9a-f]{20}", v) for v in visuals)

# ---- bookmarks of the SA page
bm_dir = os.path.join(D, "bookmarks"); bmj = rd(os.path.join(bm_dir, "bookmarks.json"))
def sa_bookmarks():
    out = []
    for f in sorted(os.listdir(bm_dir)):
        if f == "bookmarks.json": continue
        j = rd(os.path.join(bm_dir, f))
        if j.get("explorationState", {}).get("activeSection") == SA: out.append(j["name"])
    return out
SA_BM = sa_bookmarks()
GROUPS = [it for it in bmj["items"] if any(c in SA_BM for c in it.get("children", []))]

# ---- id map: page, visuals, bookmarks, bookmark groups
MAP = {SA: NP}
MAP.update({v: nid("v/" + v) for v in visuals})
MAP.update({b: nid("b/" + b) for b in SA_BM})
MAP.update({g["name"]: nid("g/" + g["name"]) for g in GROUPS})
assert len(set(MAP.values())) == len(MAP)
remap = lambda text: re.sub(r"[0-9a-f]{20}", lambda m: MAP.get(m.group(0), m.group(0)), text)

# ---- remove an earlier copy (re-run)
new_ids = set(MAP.values())
shutil.rmtree(os.path.join(D, "pages", NP), ignore_errors=True)
for f in os.listdir(bm_dir):
    if f.split(".")[0] in new_ids: os.remove(os.path.join(bm_dir, f))
bmj["items"] = [it for it in bmj["items"] if it["name"] not in new_ids]

# ---- copy the page with remapped ids
for root, _, files in os.walk(src_page):
    rel = os.path.relpath(root, src_page)
    dst_root = os.path.join(D, "pages", NP, *[MAP.get(p, p) for p in ([] if rel == "." else rel.split(os.sep))])
    os.makedirs(dst_root, exist_ok=True)
    for fn in files:
        t = io.open(os.path.join(root, fn), encoding="utf-8-sig").read()
        io.open(os.path.join(dst_root, fn), "w", encoding="utf-8", newline="\n").write(remap(t))
pj = os.path.join(D, "pages", NP, "page.json"); p = rd(pj); p["name"] = NP; p["displayName"] = NAME; wr(pj, p)

# ---- swap the 8 SVG visuals
L = lambda v: {"expr": {"Literal": {"Value": v}}}; LS = lambda s: L("'%s'" % s.replace("'", "''")); LB = lambda b: L("true" if b else "false"); LN = lambda n: L("%sD" % n)
def mea(ent, prop, dn, ext=False):
    src = {"Entity": ent}
    if ext: src["Schema"] = "extension"
    return {"field": {"Measure": {"Expression": {"SourceRef": src}, "Property": prop}}, "queryRef": "%s.%s" % (ent, prop), "nativeQueryRef": prop, "displayName": dn}
SALES = lambda: mea("Fact_Sales", "Sales (View)", "Sales")
YAGO = lambda: mea("Trend Axis", "Sales (View) Same Days LY", "YAGO", True)
# Theme colour = the report's theme picker, bound in the FORMAT pane (fx). [Theme Colour] is never blank; if a never-blank measure
# reaches the query Power BI can return every dimension member, so the report measure gives it only where sales exist.
def theme_fx(v):
    """Bars > Theme colour (fx) = Field value [CB Theme Colour]: formatting only, so it is not in Export data or the field wells."""
    fx = {"solid": {"color": {"expr": {"Measure": {"Expression": {"SourceRef": {"Schema": "extension", "Entity": "Trend Axis"}}, "Property": "CB Theme Colour"}}}}}
    v.setdefault("objects", {}).setdefault("bars", []).append(
        {"properties": {"accentColor": fx}, "selector": {"data": [{"dataViewWildcard": {"matchingOption": 0}}]}})
def ensure_theme_measure():
    ep = os.path.join(D, "reportExtensions.json"); e = rd(ep)
    ent = next(x for x in e["entities"] if x["name"] == "Trend Axis")
    ent["measures"] = [m for m in ent["measures"] if m["name"] != "CB Theme Colour"]
    ent["measures"].append({"name": "CB Theme Colour", "dataType": "Text", "hidden": True,
                            "expression": "IF ( NOT ISEMPTY ( Fact_Sales ), [Theme Colour] )",
                            "references": {"measures": [{"entity": "Theme", "name": "Theme Colour"}]}})
    wr(ep, e)
HEADER_ON = {"showDrillUpButton", "showDrillToggleButton", "showDrillDownLevelButton", "showDrillDownExpandButton", "showOptionsMenu"}
HEADER_ALL = ["showVisualInformationButton", "showVisualWarningButton", "showVisualErrorButton", "showDrillRoleSelector", "showDrillUpButton",
              "showDrillToggleButton", "showDrillDownLevelButton", "showDrillDownExpandButton", "showPinButton", "showFocusModeButton",
              "showFilterRestatementButton", "showSeeDataLayoutToggleButton", "showOptionsMenu", "showCopyVisualImageButton",
              "showPersonalizeVisualButton", "showTooltipButton"]
def header(nameCap, barsCap, valCap, pillCap):
    return [{"properties": {"show": LB(True), "nameCaption": LS(nameCap), "barsCaption": LS(barsCap), "valueCaption": LS(valCap), "pillCaption": LS(pillCap)}}]

def compare(v, nameCap):
    rows = v["query"]["queryState"]["Rows"]["projections"]
    v["query"] = {"queryState": {"category": {"projections": rows}, "values": {"projections": [SALES(), YAGO()]}}}
    v["objects"] = {"layout": [{"properties": {"mode": LS("compare")}}], "header": header(nameCap, "Sales vs YAGO", "Sales", "vs YAGO")}
def target(v):
    q = v["query"]["queryState"]; vals = {x["queryRef"]: x for x in q["Values"]["projections"]}
    v["query"] = {"queryState": {"category": {"projections": q["Rows"]["projections"]},
                                 "values": {"projections": [vals["Trend Axis.TA Achieved"]]}, "target": {"projections": [vals["Trend Axis.TA Target"]]}}}
    v["objects"] = {"layout": [{"properties": {"mode": LS("target"), "amberAt": LN(1)}}], "target": [{"properties": {"position": LN(85)}}],
                    "header": header("Area", "Achieved vs Target", "Achieved", "% of Target")}
def top5(v):
    vals = v["query"]["queryState"]["Values"]["projections"]
    cat = [x for x in vals if "Measure" not in x["field"]]; sales = [x for x in vals if x.get("queryRef") == "Fact_Sales.Sales (View)"]
    v["query"] = {"queryState": {"category": {"projections": cat}, "values": {"projections": sales}},
                  "sortDefinition": v["query"].get("sortDefinition")}
    if v["query"]["sortDefinition"] is None: del v["query"]["sortDefinition"]
    v["objects"] = {"layout": [{"properties": {"mode": LS("single"), "sortByValue": LB(True)}}],
                    "pill": [{"properties": {"show": LB(False)}}],
                    # user's mock (10 Dec 2026): thicker rounded bars on a light track, more space between rows, no lines, no rank numbers
                    "bars": [{"properties": {"barHeight": LN(12), "radius": LN(99), "trackShow": LB(True), "trackColor": {"solid": {"color": L("'#E8EEF8'")}}}}],
                    "rows": [{"properties": {"rowHeight": LN(36), "separator": LB(False)}}],
                    "labels": [{"properties": {"fontSize": LN(10)}}],
                    "header": header(cat[0].get("displayName") or "", "", "Sales", "")}
# name caption "" = the visual shows the level path, e.g. "Sub Major Category › Item Group › Item"
SWAPS = {"5a7fbb41f2973a5607a1": lambda v: compare(v, ""), "5a2028b678f62d5fac8b": lambda v: compare(v, ""),
         "5a0a5aa3728e5d5a68bc": lambda v: compare(v, ""), "5a94e83260acb95071bb": lambda v: compare(v, ""),
         "5aa15781d038c35d0ebc": target, "5a077119c507925b10a4": top5, "5a168e410adb7458a385": top5, "5ac5cfa0297f735c329b": top5}
for old, fn in SWAPS.items():
    f = os.path.join(D, "pages", NP, "visuals", MAP[old], "visual.json"); j = rd(f); v = j["visual"]
    v["visualType"] = GUID
    for k in ("expansionStates", "drillFilterOtherVisuals"): v.pop(k, None)
    fn(v)
    theme_fx(v)
    props = {"show": LB(True)}; props.update({k: LB(k in HEADER_ON) for k in HEADER_ALL})
    v.setdefault("visualContainerObjects", {})["visualHeader"] = [{"properties": props}]
    wr(f, j)
SWAPPED = {MAP[o] for o in SWAPS}

ensure_theme_measure()

# ---- clone the SA bookmarks onto the copy
for b in SA_BM:
    j = json.loads(remap(io.open(os.path.join(bm_dir, b + ".bookmark.json"), encoding="utf-8-sig").read()))
    for sec in j.get("explorationState", {}).get("sections", {}).values():
        for name, vc in sec.get("visualContainers", {}).items():   # bookmarks remember the visual type: keep it in step
            if name in SWAPPED and "singleVisual" in vc: vc["singleVisual"]["visualType"] = GUID
    wr(os.path.join(bm_dir, MAP[b] + ".bookmark.json"), j)
in_group = {c for g in GROUPS for c in g["children"]}
new_items = [{"name": MAP[b]} for b in SA_BM if b not in in_group]
new_items += [{"name": MAP[g["name"]], "displayName": g.get("displayName", "").replace("Sales Analysis", NAME, 1),
               "children": [MAP[c] for c in g["children"]]} for g in GROUPS]
last = max(i for i, it in enumerate(bmj["items"]) if it["name"] in SA_BM or it in GROUPS)
bmj["items"][last + 1:last + 1] = new_items
wr(os.path.join(bm_dir, "bookmarks.json"), bmj)

# ---- page order: right after Sales Analysis (the report keeps its landing page)
pp = os.path.join(D, "pages", "pages.json"); po = rd(pp)
po["pageOrder"] = [x for x in po["pageOrder"] if x != NP]; po["pageOrder"].insert(po["pageOrder"].index(SA) + 1, NP)
wr(pp, po)
print("page %s '%s': %d visuals, %d swapped, %d bookmarks, %d groups" % (NP, NAME, len(visuals), len(SWAPS), len(SA_BM), len(GROUPS)))
