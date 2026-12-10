"""Register (or update) a custom visual .pbiviz in a PBIR report: unzip into <Report>/CustomVisuals/<guid>/ and add / keep the
CustomVisual entry in definition/report.json resourcePackages (same layout as the RoutePro AI visual). Re-runnable.
usage: python -I mcb_import.py <.Report dir> <file.pbiviz>"""
import io, os, sys, json, shutil, zipfile
rep, pv = sys.argv[1], sys.argv[2]
z = zipfile.ZipFile(pv); pkg = json.loads(z.read("package.json")); guid = pkg["visual"]["guid"]
dst = os.path.join(rep, "CustomVisuals", guid)
if os.path.isdir(dst): shutil.rmtree(dst)
for n in z.namelist():
    if n.endswith("/"): continue
    out = os.path.join(dst, *n.split("/")); os.makedirs(os.path.dirname(out), exist_ok=True)
    io.open(out, "wb").write(z.read(n))
rp = os.path.join(rep, "definition", "report.json"); r = json.load(io.open(rp, encoding="utf-8-sig"))
pk = r.setdefault("resourcePackages", [])
item = {"name": guid + ".pbiviz.json", "path": guid + ".pbiviz.json", "type": "CustomVisualMetadata"}
e = next((p for p in pk if p.get("name") == guid), None)
if e is None: pk.append({"name": guid, "type": "CustomVisual", "items": [item]})
else: e["items"] = [item]
io.open(rp, "w", encoding="utf-8", newline="\n").write(json.dumps(r, indent=2, ensure_ascii=False) + "\n")
print("registered %s %s" % (guid, pkg["visual"]["version"]))
