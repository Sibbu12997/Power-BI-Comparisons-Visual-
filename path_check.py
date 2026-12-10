"""Lists report files whose full path is near Power BI Desktop's 260-character limit (it refuses to open the report).
usage: python -I path_check.py <.Report or project folder> [limit=240]"""
import os, sys
LONG = chr(92) * 2 + "?" + chr(92)   # long-path prefix so os.walk can read paths over 260
root = os.path.abspath(sys.argv[1]); limit = int(sys.argv[2]) if len(sys.argv) > 2 else 240
rows = sorted(((len(os.path.join(r, f)[4:]), os.path.join(r, f)[4:]) for r, _, fs in os.walk(LONG + root) for f in fs), reverse=True)
bad = [x for x in rows if x[0] >= limit]
print("longest: %d %s" % rows[0] if rows else "no files")
for n, p in bad: print("TOO LONG %d %s" % (n, p))
sys.exit(1 if any(n >= 260 for n, _ in bad) else 0)
