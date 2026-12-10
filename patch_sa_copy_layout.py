"""In-place patch of the user-edited page "Sales Analysis (Comparison Bars)" (10 Dec 2026). Keeps the user's own layout.
  1. KPI chips: the user removed the Wastage % and Buying Customers tiles from the KPI card -> delete their chip buttons and
     re-space the 6 remaining chips over the 6 wider tiles
  2. "Sales by Customer Category" donut -> Comparison Bar Chart like Modern UI's "Sales by Customer Hierarchy":
     Customer Category > Customer, single theme-coloured bar, sorted high to low, value labels, no pill / header
  3. right column snapped to the KPI band (x 1108): category visual at the top, both Area views (vs Target / vs YAGO) level
     with the table, their navigator back in the title row
Re-runnable (each step checks the current state). Never re-run duplicate_sa_with_bars.py on this page: it would undo the user's layout.
usage: python -I patch_sa_copy_layout.py <.Report dir>"""
import io, os, sys, json, re

REP = sys.argv[1]; D = os.path.join(REP, "definition"); NP = "3b8941ae33a45e138f7c"
GUID = "cbarchartCAE4324EE12"
VD = os.path.join(D, "pages", NP, "visuals")
rd = lambda p: json.load(io.open(p, encoding="utf-8-sig"))
def wr(p, obj): io.open(p, "w", encoding="utf-8", newline="\n").write(json.dumps(obj, indent=2, ensure_ascii=False) + "\n")
vpath = lambda n: os.path.join(VD, n, "visual.json")
L = lambda v: {"expr": {"Literal": {"Value": v}}}; LS = lambda s: L("'%s'" % s); LB = lambda b: L("true" if b else "false"); LN = lambda n: L("%sD" % n)
EXT = lambda prop: {"expr": {"Measure": {"Expression": {"SourceRef": {"Schema": "extension", "Entity": "Trend Axis"}}, "Property": prop}}}
V = {n: rd(vpath(n)) for n in os.listdir(VD)}
txt = {n: json.dumps(j) for n, j in V.items()}
log = []

# ---- 1. KPI chips follow the card's tiles
card = next(n for n, j in V.items() if (j.get("visual") or {}).get("visualType") == "cardVisual" and "SA Sales Tile" in txt[n])
tiles = [re.match(r"Trend Axis\.SA (.+) Tile", p["queryRef"]).group(1) for p in V[card]["visual"]["query"]["queryState"]["Data"]["projections"]]
chips = {re.search(r'"Property": "SA ([A-Za-z ]+) Chip"', txt[n]).group(1): n for n, j in V.items()
         if (j.get("visual") or {}).get("visualType") == "actionButton" and re.search(r'"Property": "SA [A-Za-z ]+ Chip"', txt[n])}
for k, n in chips.items():
    if k not in tiles:   # its tile was removed from the card
        os.remove(vpath(n)); os.rmdir(os.path.join(VD, n)); log.append("deleted chip %s (%s)" % (k, n))
W = V[card]["position"]["width"]; pitch = (W + 13.2) / len(tiles)   # 8 tiles in 1598 px measured 201.4 px apart
for i, k in enumerate(tiles):
    n = chips.get(k)
    if not n: continue
    V[n]["position"]["x"] = round(i * pitch + 13); wr(vpath(n), V[n])
log.append("chips re-spaced for %d tiles (pitch %.1f)" % (len(tiles), pitch))

# ---- report measures for the category visual (the original page's donut keeps its own text)
ep = os.path.join(D, "reportExtensions.json"); e = rd(ep); ent = next(x for x in e["entities"] if x["name"] == "Trend Axis")
NEW = {"CB Customer Title": ('"Sales by Customer Hierarchy " & UNICHAR ( 8211 ) & " " & IF ( [Is Qty View], "Volume", "Value" )',
                             [{"entity": "Fact_Sales", "name": "Is Qty View"}]),
       "CB SubArea LY Title": ('"Sub Area vs YAGO " & UNICHAR ( 183 ) & " " & [SA Period Text]',   # short: the view buttons sit in the title row
                               [{"schema": "extension", "entity": "Trend Axis", "name": "SA Period Text"}]),
       "CB SubArea Target Title": ('"Sub Area vs Target" & IF ( [TA Value Mode] = 1, "", " (Volume)" ) & " " & UNICHAR ( 183 ) & " " & [SA Period Text]',
                                   [{"schema": "extension", "entity": "Trend Axis", "name": "SA Period Text"}, {"schema": "extension", "entity": "Trend Axis", "name": "TA Value Mode"}]),
       "CB Customer Subtitle": ('[SA Period Text] & " " & UNICHAR ( 183 ) & " share of total sales " & UNICHAR ( 183 ) & " Customer Category " & UNICHAR ( 8250 ) & " Customer"',
                                [{"schema": "extension", "entity": "Trend Axis", "name": "SA Period Text"}])}
ent["measures"] = [m for m in ent["measures"] if m["name"] not in NEW]
for name, (expr, refs) in NEW.items():
    m = {"name": name, "dataType": "Text", "expression": expr, "hidden": True}
    if refs: m["references"] = {"measures": refs}
    ent["measures"].append(m)
# reference entity of [Is Qty View]: reuse whatever the existing SA Mix Title declares
mix = next((m for m in ent["measures"] if m["name"] == "SA Mix Title"), None)
if mix and mix.get("references"): next(m for m in ent["measures"] if m["name"] == "CB Customer Title")["references"] = mix["references"]
wr(ep, e); log.append("report measures CB Customer Title / Subtitle")

# ---- 2. donut -> Comparison Bar Chart (Modern UI "Sales by Customer Hierarchy")
cat = next(n for n, j in V.items() if "Dim_Category.categoryname" in txt[n] and (j.get("visual") or {}).get("visualType") in ("donutChart", GUID))
j = V[cat]; v = j["visual"]
if v["visualType"] == "donutChart":
    q = v["query"]["queryState"]
    c1 = q["Category"]["projections"][0]; c1["active"] = True
    c2 = {"field": {"Column": {"Expression": {"SourceRef": {"Entity": "Dim_Customer"}}, "Property": "Customer"}}, "queryRef": "Dim_Customer.Customer",
          "nativeQueryRef": "Customer", "active": False, "displayName": "Customer"}
    sales = q["Y"]["projections"][0]
    v["visualType"] = GUID
    v["query"] = {"queryState": {"category": {"projections": [c1, c2]}, "values": {"projections": [sales]}},
                  "sortDefinition": {"sort": [{"field": sales["field"], "direction": "Descending"}]}}
    v.pop("expansionStates", None)
fx = {"solid": {"color": EXT("CB Theme Colour")}}
v["objects"] = {
    "layout": [{"properties": {"mode": LS("single"), "sortByValue": LB(True)}}],
    "pill": [{"properties": {"show": LB(False)}}],
    "header": [{"properties": {"show": LB(False)}}],
    # user's Modern UI card (10 Dec 2026): name above the bar, % of total on the right, light track, lighter lower ranks, grow-in
    "labels": [{"properties": {"content": LS("percent"), "fontSize": LN(10), "bold": LB(False), "color": {"solid": {"color": LS("#1C2733")}}}}],
    "bars": [{"properties": {"barHeight": LN(10), "radius": LN(99), "trackShow": LB(True), "trackColor": {"solid": {"color": LS("#E8EEF8")}},
                             "rankFade": LB(True), "animate": LB(True), "scaleTo": LS("total")}},
             {"properties": {"accentColor": fx}, "selector": {"data": [{"dataViewWildcard": {"matchingOption": 0}}]}}],
    "rows": [{"properties": {"layout": LS("stacked"), "rowHeight": LN(48), "fontSize": LN(10), "separator": LB(False)}}]}
vco = v.setdefault("visualContainerObjects", {})
for e2 in vco.get("title", []): e2["properties"]["text"] = EXT("CB Customer Title")
for e2 in vco.get("subTitle", []): e2["properties"]["text"] = EXT("CB Customer Subtitle")
on = {"showDrillUpButton", "showDrillToggleButton", "showDrillDownLevelButton", "showDrillDownExpandButton", "showOptionsMenu"}
allb = ["showVisualInformationButton", "showVisualWarningButton", "showVisualErrorButton", "showDrillRoleSelector", "showDrillUpButton", "showDrillToggleButton",
        "showDrillDownLevelButton", "showDrillDownExpandButton", "showPinButton", "showFocusModeButton", "showFilterRestatementButton",
        "showSeeDataLayoutToggleButton", "showOptionsMenu", "showCopyVisualImageButton", "showPersonalizeVisualButton", "showTooltipButton"]
props = {"show": LB(True)}; props.update({k: LB(k in on) for k in allb})
vco["visualHeader"] = [{"properties": props}]
j["position"].update({"x": 1108, "y": 438, "width": 546, "height": 310})
wr(vpath(cat), j); log.append("category visual %s -> Comparison Bar Chart (Customer Category > Customer)" % cat)

# bookmarks of this page remember the visual type: keep it in step
for f in os.listdir(os.path.join(D, "bookmarks")):
    if f == "bookmarks.json": continue
    p = os.path.join(D, "bookmarks", f); b = rd(p)
    sec = b.get("explorationState", {}).get("sections", {}).get(NP, {})
    vc = sec.get("visualContainers", {}).get(cat)
    if vc and "singleVisual" in vc and vc["singleVisual"].get("visualType") != GUID:
        vc["singleVisual"]["visualType"] = GUID; wr(p, b); log.append("bookmark %s: visual type updated" % f)

# ---- 3. right column: both Area views level with the table, flush with the KPI band; navigator in their title row
areas = [n for n, j in V.items() if "visualGroup" in j and (j["visualGroup"].get("displayName", "").startswith("area/"))]
# same height as the Item / Customer / Route table beside them, so both cards end on one line (user, 10 Dec 2026)
where_h = max((j["position"]["height"] for j in V.values() if (j.get("visualGroup") or {}).get("displayName", "").startswith("where/")), default=310)
for n in areas:
    V[n]["position"].update({"x": 1108, "y": 764, "width": 546, "height": where_h}); wr(vpath(n), V[n])
    for c, cj in V.items():
        if cj.get("parentGroupName") == n:
            cj["position"]["height"] = where_h; wr(vpath(c), cj)

# ---- 4. vs YAGO view by Sub Area (drill to Route), sorted high to low (user, 10 Dec 2026)
ly = next((c for c, cj in V.items() if cj.get("parentGroupName") in areas and "SA Area LY Title" in txt[c] or "CB SubArea LY Title" in txt[c]), None)
if ly:
    lj = V[ly]; lv = lj["visual"]
    col = lambda ent, prop, dn, act: {"field": {"Column": {"Expression": {"SourceRef": {"Entity": ent}}, "Property": prop}}, "queryRef": "%s.%s" % (ent, prop),
                                      "nativeQueryRef": prop, "active": act, "displayName": dn}
    lv["query"]["queryState"]["category"] = {"projections": [col("Dim_SubArea", "subareaname", "Sub Area", True), col("Dim_Route", "Route", "Route", False)]}
    lv.pop("expansionStates", None)
    lv["objects"].setdefault("layout", [{"properties": {}}])[0]["properties"].update({"mode": LS("compare"), "sortByValue": LB(True)})
    for e2 in lv.get("visualContainerObjects", {}).get("title", []): e2["properties"]["text"] = EXT("CB SubArea LY Title")
    wr(vpath(ly), lj); log.append("vs YAGO view %s -> Sub Area > Route, sorted high to low" % ly)
nav = next(n for n, j in V.items() if (j.get("visual") or {}).get("visualType") == "bookmarkNavigator" and V[n]["position"]["x"] > 1100 and 700 < V[n]["position"]["y"] < 900)
V[nav]["position"].update({"x": 1442, "y": 772}); wr(vpath(nav), V[nav])
log.append("area groups %s at (1108, 764); navigator %s at (1442, 772)" % (areas, nav))


# ---- 5. user, 10 Dec 2026: (a) all Top 5 cards formatted like the user's own Top 5 Routes (30 px square bars, no gap, track);
#         (b) vs Target view by Sub Area > Route, thicker round bars on a light track, amber target line
TOP5 = {"bars": {"barHeight": LN(30), "radius": LN(0), "barGap": LN(0), "trackShow": LB(True), "trackColor": {"solid": {"color": LS("#E8EEF8")}}},
        "rows": {"rowHeight": LN(36), "separator": LB(False)}, "labels": {"fontSize": LN(10)}}
for n, j in V.items():
    if os.path.exists(vpath(n)) and (j.get("filterConfig") and "saTop5" in json.dumps(j["filterConfig"])) and (j.get("visual") or {}).get("visualType") == GUID:
        j = rd(vpath(n)); o = j["visual"]["objects"]
        for obj, props in TOP5.items():
            ents = o.setdefault(obj, [])
            base = next((e for e in ents if "selector" not in e), None)
            if base is None: base = {"properties": {}}; ents.insert(0, base)
            base["properties"].update(props)
        wr(vpath(n), j); log.append("Top 5 %s: 30 px square bars on a track" % n)

tg = next((c for c, cj in V.items() if cj.get("parentGroupName") in areas and ("SA Area Target Title" in txt[c] or "CB SubArea Target Title" in txt[c])), None)
if tg:
    tj = rd(vpath(tg)); tv = tj["visual"]
    col = lambda ent, prop, dn, act: {"field": {"Column": {"Expression": {"SourceRef": {"Entity": ent}}, "Property": prop}}, "queryRef": "%s.%s" % (ent, prop),
                                      "nativeQueryRef": prop, "active": act, "displayName": dn}
    tv["query"]["queryState"]["category"] = {"projections": [col("Dim_SubArea", "subareaname", "Sub Area", True), col("Dim_Route", "Route", "Route", False)]}
    tv.pop("expansionStates", None)
    o = tv["objects"]
    o.setdefault("layout", [{"properties": {}}])[0]["properties"].update({"mode": LS("target"), "sortByValue": LB(True)})
    o["target"] = [{"properties": {"position": LN(85), "trackShow": LB(True), "trackColor": {"solid": {"color": LS("#E8EEF8")}},
                                   "markerColor": {"solid": {"color": LS("#F59E0B")}}, "markerWidth": LN(3), "markerExtend": LN(4)}}]
    bars = o.setdefault("bars", [])
    bb = next((e for e in bars if "selector" not in e), None)
    if bb is None: bb = {"properties": {}}; bars.insert(0, bb)
    bb["properties"].update({"barHeight": LN(12), "radius": LN(99)})
    o["rows"] = [{"properties": {"rowHeight": LN(30), "separator": LB(True)}}]
    for e2 in o.get("header", []): e2["properties"]["nameCaption"] = LS("")
    for e2 in tv.get("visualContainerObjects", {}).get("title", []): e2["properties"]["text"] = EXT("CB SubArea Target Title")
    wr(vpath(tg), tj); log.append("vs Target view %s -> Sub Area > Route, 12 px round bars, amber target line" % tg)

print("\n".join(log))
