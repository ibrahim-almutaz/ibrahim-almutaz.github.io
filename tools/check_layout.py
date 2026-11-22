"""فحص التصميم بـ Playwright: iPhone 13، و360، و1024، و1440، و1920 — بدون تمرير أفقي.
الاستخدام: python3 tools/check_layout.py [مجلد-الصور]   (بعد python3 scripts/build.py)"""
import sys, json, pathlib, threading, functools, http.server, socketserver, tempfile, os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "_site"
site = json.loads((ROOT / "data/site.json").read_text(encoding="utf-8"))
base = urlparse(site["url"]).path.rstrip("/")
shots = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None

tmp = pathlib.Path(tempfile.mkdtemp())
dest = tmp / base.strip("/") if base else tmp
dest.parent.mkdir(parents=True, exist_ok=True)
if base: os.symlink(OUT, dest)
else: tmp = OUT
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
handler = functools.partial(Quiet, directory=str(tmp))
srv = socketserver.TCPServer(("127.0.0.1", 0), handler)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

pages = ["/", "/categories/", "/search/?q=الاداء", "/about/", "/contact/", "/404.html"]
pages += [f"/articles/{p.stem}/" for p in sorted((ROOT / "content/posts").glob("*.md"))]
pages += [f"/categories/{c['slug']}/" for c in json.loads((ROOT / "data/categories.json").read_text(encoding="utf-8")) if (OUT / "categories" / c["slug"]).exists()]
for extra in ("archive", "books"):
    if (OUT / extra).exists(): pages.append(f"/{extra}/")

fails = 0
with sync_playwright() as p:
    br = p.chromium.launch()
    devices = [("iphone13", p.devices["iPhone 13"]), ("w360", {"viewport": {"width": 360, "height": 740}}),
               ("w1024", {"viewport": {"width": 1024, "height": 800}}), ("w1440", {"viewport": {"width": 1440, "height": 900}}),
               ("w1920", {"viewport": {"width": 1920, "height": 1080}})]
    for name, dev in devices:
        ctx = br.new_context(**dev, locale="ar-SA")
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        for path in pages:
            pg.goto(f"http://127.0.0.1:{port}{base}{path}", wait_until="networkidle")
            pg.wait_for_timeout(250)
            over = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            if over > 0:
                fails += 1
                wide = pg.evaluate("""() => [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1).slice(0, 5).map(e => e.tagName + '.' + e.className)""")
                print(f"✖ {name} {path}: تمرير أفقي {over}px — {wide}")
            if shots and name in ("iphone13", "w1440"):
                shots.mkdir(parents=True, exist_ok=True)
                fn = (path.strip("/").split("?")[0].replace("/", "_") or "home") + f"-{name}.png"
                pg.screenshot(path=str(shots / fn), full_page=True)
        for e in errs:
            fails += 1; print(f"✖ {name}: خطأ JavaScript: {e}")
        ctx.close()
    br.close()
srv.shutdown()
print("✓ لا يوجد تمرير أفقي ولا أخطاء JavaScript" if not fails else f"✖ {fails} مشكلة")
sys.exit(1 if fails else 0)
