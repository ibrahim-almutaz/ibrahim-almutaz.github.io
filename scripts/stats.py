"""يجلب عدد قراءات كل منشور من GoatCounter ويحفظه في data/stats.json قبل البناء.
يُشغَّل من GitHub Actions بمفتاح GOATCOUNTER_TOKEN (سرّ في المستودع، لا يُكتب في أي ملف).
إن لم يوجد المفتاح أو تعطلت الخدمة: يُتخطّى بهدوء ويُبنى الموقع عادياً بدون «الأكثر قراءة»."""
import datetime, json, os, re, sys, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
site = json.loads((ROOT / "data/site.json").read_text(encoding="utf-8"))
code = (site.get("goatcounter") or "").strip()
token = os.environ.get("GOATCOUNTER_TOKEN", "").strip()
if not code or not token:
    print("الإحصاءات: لا يوجد اسم حساب أو مفتاح — تم التخطي"); sys.exit(0)

base = code.rstrip("/") if code.startswith("http") else f"https://{code}.goatcounter.com"
end = (datetime.date.today() + datetime.timedelta(days=1)).isoformat()

def get(path, **q):
    url = f"{base}/api/v0/{path}?" + urllib.parse.urlencode(q, doseq=True)
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())

views, seen = {}, []
try:
    for _ in range(20):
        d = get("stats/hits", start="2026-01-01", end=end, limit=100, exclude_paths=seen)
        hits = d.get("hits") or []
        for h in hits:
            seen.append(h.get("path_id"))
            m = re.search(r"/articles/([a-z0-9-]+)/?$", h.get("path") or "")
            if m:
                views[m.group(1)] = views.get(m.group(1), 0) + int(h.get("count") or h.get("count_unique") or 0)
        if not d.get("more") or not hits:
            break
    total = 0
    try:
        t = get("stats/total", start="2026-01-01", end=end)
        total = int(t.get("total") or t.get("total_unique") or 0)
    except Exception as e:
        print("الإحصاءات (الإجمالي):", e)
except Exception as e:
    print("الإحصاءات: تعذّر الجلب —", e); sys.exit(0)

views = {k: v for k, v in views.items() if v > 0}
out = {"updated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "total": total, "views": views}
(ROOT / "data/stats.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"الإحصاءات: {len(views)} منشوراً، الإجمالي {total}")
