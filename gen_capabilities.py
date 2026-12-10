"""Regenerates the format-pane objects in capabilities.json from src/settings.ts (+ icon lists in src/icons.ts).
Run from visual/:  python -I tools/gen_capabilities.py   (keeps dataRoles, mappings and the subTotals object)."""
import json, re
cap = json.load(open("capabilities.json", encoding="utf-8"))
src = open("src/settings.ts", encoding="utf-8").read(); icons = open("src/icons.ts", encoding="utf-8").read()
fix = lambda s: json.loads(re.sub(r'\b(value|displayName):', r'"\1":', s))
enums = {k: fix(v) for k, v in re.findall(r"const ([A-Z_]+) = (\[\{.*?\}\]);", src, re.S)}   # every dropdown list in settings.ts
enums.update({k: fix(re.search(r"export const %s = (\[.*?\]);" % k, icons, re.S).group(1)) for k in ("EXPAND_SHAPES", "COLLAPSE_SHAPES")})
T = {"color": {"fill": {"solid": {"color": True}}}, "num": {"numeric": True}, "toggle": {"bool": True}, "text": {"text": True}, "area": {"text": True}}
objects = {"subTotals": cap["objects"]["subTotals"]}
for cls in re.finditer(r'class (\w+) extends fs\.\w+ \{(.*?)\n\}', src, re.S):
    nm = re.search(r'name = "(\w+)"; displayName', cls.group(2))
    if not nm: continue
    objects[nm.group(1)] = {"properties": {p: {"type": {"enumeration": enums[a]} if k == "dropdown" else T[k]}
        for k, p, a in re.findall(r'\w+ = (color|num|toggle|text|area|dropdown)\("(\w+)", "[^"]*"(?:, (\w+))?', cls.group(2))}}
cap["objects"] = objects
json.dump(cap, open("capabilities.json", "w", encoding="utf-8"), indent=2, ensure_ascii=False)
print(sum(len(o["properties"]) for k, o in objects.items() if k != "subTotals"), "format properties")
