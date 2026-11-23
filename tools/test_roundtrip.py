"""اختبار إلزامي: تحويل مقال فيه كل التنسيقات المسموحة من المحرر إلى Markdown والعكس 5 مرات متتالية،
ولازم يطلع نفس النص ونفس التنسيق بالضبط. الاستخدام: python3 tools/test_roundtrip.py"""
import sys, re, json, pathlib, threading, functools, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from build import render_body

SAMPLE = """فقرة أولى فيها **عريض** و*مائل* و[رابط](https://example.com) ونص English mixed في الوسط.

## عنوان فرعي

### عنوان أصغر

- عنصر أول
- عنصر **ثانٍ**

1. خطوة أولى
2. خطوة ثانية

> اقتباس عادي من كاتب.

> [!quote]
> العلم يُؤتى ولا يأتي، والاقتباس المميز يظهر بتصميم خاص.

![وصف الصورة](/images/articles/sample.webp "تعليق تحت الصورة")

---

This paragraph is fully in English to test automatic direction.

نص فيه حاشية[^1] ورقم 2026 وعلامات: (أ) و«ب» و50%.

[^1]: نص الحاشية كما كتبه الكاتب.
"""

def body_of(p):
    t = p.read_text(encoding="utf-8")
    return re.split(r"^---\s*$", t, maxsplit=2, flags=re.M)[2].strip() + "\n"

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.TCPServer(("127.0.0.1", 0), functools.partial(Q, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
port = srv.server_address[1]

def words(s):
    s = re.sub(r"[\\*#>\-_\[\]()!`]|\d+\.", " ", s)
    return re.sub(r"\s+", " ", s).strip()

ok = True
cases = [("عينة بكل التنسيقات", SAMPLE)] + [(p.stem, body_of(p)) for p in sorted((ROOT / "content/posts").glob("*.md"))]
with sync_playwright() as pw:
    b = pw.chromium.launch(); pg = b.new_page()
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"http://127.0.0.1:{port}/tools/roundtrip/index.html")
    for name, md in cases:
        res = pg.evaluate("([m, n]) => roundtrip(m, n)", [md, 6])
        mds = [r["md"] for r in res]; deltas = [r["delta"] for r in res]
        stable = all(m == mds[0] for m in mds) and all(d == deltas[0] for d in deltas)
        same_text = words(mds[0]) == words(md)
        # نفس الشكل النهائي في الموقع: نبني الصفحة من الأصل ومن الناتج ونقارن
        norm = lambda h: re.sub(r">\s+<", "><", re.sub(r"\s+", " ", h)).strip()
        sa, sc = norm(render_body(md, "")[0]), norm(render_body(mds[0], "")[0])
        same_html = sa == sc
        good = stable and same_text and same_html
        if not same_html:
            i = next((k for k in range(min(len(sa), len(sc))) if sa[k] != sc[k]), min(len(sa), len(sc)))
            print("   الشكل النهائي مختلف عند:", repr(sa[max(0, i - 90):i + 90]), "\n   مقابل:", repr(sc[max(0, i - 90):i + 90]))
        ok &= good
        print(("✓ " if good else "✖ ") + name + f" — ثابت عبر 5 مرات: {'نعم' if stable else 'لا'}، النص نفسه: {'نعم' if same_text else 'لا'}")
        if not good:
            import difflib
            src = md if not same_text else mds[0]
            for l in difflib.unified_diff(src.splitlines(), mds[-1 if not stable else 0].splitlines(), lineterm="", n=0):
                print("   ", l[:160])
    if errs: ok = False; print("✖ أخطاء:", errs)
    b.close()
srv.shutdown()
print("✓ اختبار التحويل ذهاباً وعودة نجح" if ok else "✖ اختبار التحويل فشل")
sys.exit(0 if ok else 1)
