"""اختبار لوحة التحكم كاملة على نسخة وهمية من GitHub (بدون لمس المستودع الحقيقي):
إضافة وتعديل وحذف واسترجاع: مقال نصي، ومقال PDF، وصورة، وقسم + الهوية والإعدادات والمسودات،
ثم يبني الموقع من الناتج ويتأكد إنه سليم. الاستخدام: python3 tools/test_admin.py (بعد scripts/build.py)"""
import sys, os, re, json, base64, hashlib, shutil, subprocess, tempfile, pathlib, threading, functools, http.server, socketserver, io
from urllib.parse import urlparse, parse_qs, unquote
from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "_site"
fails = []
def check(name, cond):
    print(("✓ " if cond else "✖ ") + name)
    if not cond: fails.append(name)

# ===== مستودع وهمي في الذاكرة =====
class Repo:
    def __init__(self):
        self.blobs, self.trees, self.commits = {}, {}, {}
        files = {}
        for d in ("content", "data", "files", "images"):
            for p in (ROOT / d).rglob("*"):
                if p.is_file(): files[str(p.relative_to(ROOT))] = p.read_bytes()
        files["scripts/build.py"] = b"x"
        tree = {k: self.blob(v) for k, v in files.items()}
        self.head = self.commit(tree, "بداية", None)
    def h(self, b): return hashlib.sha1(b).hexdigest()
    def blob(self, data): s = self.h(b"blob" + data); self.blobs[s] = data; return s
    def tree_id(self, tree): s = self.h(json.dumps(sorted(tree.items())).encode()); self.trees[s] = dict(tree); return s
    def commit(self, tree, msg, parent):
        tid = self.tree_id(tree); s = self.h((tid + msg + str(parent) + str(len(self.commits))).encode())
        self.commits[s] = {"tree": tid, "message": msg, "parent": parent, "n": len(self.commits)}; return s
    def files_at(self, csha): return self.trees[self.commits[csha]["tree"]]
    def read(self, path, ref=None):
        t = self.files_at(ref if ref in self.commits else self.head)
        return self.blobs[t[path]] if path in t else None

R = Repo()

class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, obj=None, raw=None):
        body = raw if raw is not None else json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE")
        self.send_header("Content-Type", "application/octet-stream" if raw is not None else "application/json")
        self.end_headers(); self.wfile.write(body)
    def do_OPTIONS(self): self.send(204, raw=b"")
    def body(self): n = int(self.headers.get("Content-Length") or 0); return json.loads(self.rfile.read(n) or b"{}")
    def route(self, method):
        u = urlparse(self.path); qs = parse_qs(u.query); p = unquote(u.path)
        m = re.match(r"^/repos/([^/]+)/([^/]+)(.*)$", p)
        if not m: return self.send(404, {})
        rest = m.group(3)
        if method == "GET" and rest == "": return self.send(200, {"full_name": "MohdAlshehri/almutaz", "default_branch": "main", "permissions": {"push": True}, "size": 1000})
        if method == "GET" and rest.startswith("/contents/"):
            path = rest[len("/contents/"):]; ref = (qs.get("ref") or [None])[0]
            t = R.files_at(ref if ref in R.commits else R.head)
            if path in t: return self.send(200, raw=R.blobs[t[path]])
            kids = sorted({k[len(path) + 1:].split("/")[0] for k in t if k.startswith(path + "/")})
            if not kids: return self.send(404, {"message": "Not Found"})
            out = []
            for k in kids:
                full = path + "/" + k
                out.append({"name": k, "path": full, "type": "file" if full in t else "dir", "sha": t.get(full, "")})
            return self.send(200, out)
        mt = re.match(r"^/git/trees/([^?]+)$", rest)
        if method == "GET" and mt:
            key = mt.group(1)
            tree = R.files_at(R.head) if key == "main" else R.trees.get(key)
            return self.send(200, {"tree": [{"path": k, "type": "blob", "sha": v, "size": len(R.blobs[v])} for k, v in tree.items()]})
        if method == "GET" and rest == "/git/ref/heads/main": return self.send(200, {"object": {"sha": R.head}})
        mc = re.match(r"^/git/commits/(\w+)$", rest)
        if method == "GET" and mc: return self.send(200, {"tree": {"sha": R.commits[mc.group(1)]["tree"]}})
        if method == "POST" and rest == "/git/blobs":
            b = self.body(); return self.send(201, {"sha": R.blob(base64.b64decode(b["content"]))})
        if method == "POST" and rest == "/git/trees":
            b = self.body(); tree = dict(R.trees[b["base_tree"]])
            for e in b["tree"]:
                if e["sha"] is None: tree.pop(e["path"], None)
                else: tree[e["path"]] = e["sha"]
            return self.send(201, {"sha": R.tree_id(tree)})
        if method == "POST" and rest == "/git/commits":
            b = self.body(); s = R.commit(R.trees[b["tree"]], b["message"], b["parents"][0]); return self.send(201, {"sha": s})
        if method == "PATCH" and rest == "/git/refs/heads/main":
            R.head = self.body()["sha"]; return self.send(200, {})
        if method == "GET" and rest == "/commits":
            path = (qs.get("path") or [""])[0]; out = []; c = R.head
            while c:
                cm = R.commits[c]; par = cm["parent"]
                changed = (R.files_at(c).get(path) != (R.files_at(par).get(path) if par else None)) if path else True
                if changed: out.append({"sha": c, "commit": {"message": cm["message"], "author": {"date": "2026-11-23T10:00:00Z"}}})
                c = par
            return self.send(200, out[: int((qs.get("per_page") or ["30"])[0])])
        mc = re.match(r"^/commits/(\w+)$", rest)
        if method == "GET" and mc:
            c = mc.group(1); cm = R.commits[c]; a = R.files_at(c); b = R.files_at(cm["parent"]) if cm["parent"] else {}
            files = [{"filename": k, "status": "added" if k not in b else "removed" if k not in a else "modified"} for k in sorted(set(a) | set(b)) if a.get(k) != b.get(k)]
            return self.send(200, {"files": files, "parents": [{"sha": cm["parent"]}] if cm["parent"] else []})
        if method == "GET" and rest.startswith("/actions/runs"):
            if "/jobs" in rest: return self.send(200, {"jobs": []})
            return self.send(200, {"workflow_runs": [{"id": 1, "status": "completed", "conclusion": "success"}]})
        return self.send(404, {"message": "Not Found: " + rest})
    def do_GET(self): self.route("GET")
    def do_POST(self): self.route("POST")
    def do_PATCH(self): self.route("PATCH")

api = socketserver.ThreadingTCPServer(("127.0.0.1", 0), H); api_port = api.server_address[1]
threading.Thread(target=api.serve_forever, daemon=True).start()

tmp = pathlib.Path(tempfile.mkdtemp()); os.symlink(OUT, tmp / "almutaz")
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
web = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Q, directory=str(tmp))); port = web.server_address[1]
threading.Thread(target=web.serve_forever, daemon=True).start()

# صورة وملف PDF للتجربة
img = io.BytesIO(); Image.new("RGB", (2400, 1400), (30, 60, 100)).save(img, "PNG"); IMG = tmp / "cover.png"; IMG.write_bytes(img.getvalue())
PDF = ROOT / "files/pdf/kpis-achievement-or-illusion.pdf"

import urllib.request, urllib.error
def proxy(route, req):
    url = req.url.replace("https://api.github.com", f"http://127.0.0.1:{api_port}")
    r = urllib.request.Request(url, data=req.post_data_buffer, method=req.method, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(r) as res: code, body, ct = res.status, res.read(), res.headers.get("Content-Type")
    except urllib.error.HTTPError as e: code, body, ct = e.code, e.read(), "application/json"
    route.fulfill(status=code, body=body, content_type=ct, headers={"Access-Control-Allow-Origin": "*"})

def post_meta(slug):
    raw = R.read(f"content/posts/{slug}.md")
    if raw is None: return None
    import yaml
    return yaml.safe_load(raw.decode().split("---")[1])

with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={"width": 1280, "height": 900}, locale="ar-SA")
    ctx.route("https://api.github.com/**", proxy)
    ctx.route("https://raw.githubusercontent.com/**", lambda route, req: route.fulfill(status=200, body=img.getvalue(), content_type="image/png"))
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("dialog", lambda d: d.accept())
    pg.goto(f"http://127.0.0.1:{port}/almutaz/admin/")
    def ok_dialog(label):
        pg.locator("#dlgActs button", has_text=label).click()
    def wait_idle():
        pg.wait_for_selector("#busy", state="hidden", timeout=20000); pg.wait_for_timeout(300)

    # ===== الدخول =====
    check("صفحة الدخول تظهر", pg.is_visible("#loginView"))
    pg.fill("#token", "github_pat_TEST"); pg.click("#loginBtn"); pg.wait_for_selector("#appView:not([hidden])")
    check("الدخول وعرض المنشورات", pg.locator(".pitem").count() == len(list((ROOT / "content/posts").glob("*.md"))))
    check("مؤشر المساحة يظهر", pg.is_visible("#space"))

    # ===== مقال نصي جديد مع غلاف وصورة داخل النص =====
    pg.click("[data-tab=new]")
    pg.fill("#fTitle", "مقال تجريبي عن التعليم")
    check("الرابط اللاتيني يتولّد من العنوان", re.search(r"/articles/[a-z0-9-]+/", pg.inner_text("#slugView")) is not None)
    pg.select_option("#fCat", "maqalat"); pg.select_option("#fTopic", "digital-awareness")
    pg.fill("#fTags", "وسم أول، وسم ثاني")
    pg.fill("#fDesc", "وصف المقال التجريبي.")
    pg.evaluate("""() => { const q = App.quill; q.setText('');
      q.clipboard.dangerouslyPasteHTML(0, Conv.mdToHtml('فقرة **عريضة** و*مائلة* و[رابط](https://example.com).\\n\\n## عنوان\\n\\n- أ\\n- ب\\n\\n> [!quote]\\n> اقتباس مميز للتجربة\\n\\n---\\n\\nنهاية.')); }""")
    pg.set_input_files("#coverFile", str(IMG)); wait_idle()
    check("الغلاف يُضغط ويظهر", pg.locator("#coverBox img").count() == 1)
    pg.click("#btnPublish"); wait_idle()
    slug = pg.input_value("#fSlug")
    m = post_meta(slug)
    check("المقال حُفظ ونُشر", m and m["status"] == "published" and m["topic"] == "digital-awareness" and m["tags"] == ["وسم أول", "وسم ثاني"])
    check("تاريخ النشر سُجّل تلقائياً", m and str(m.get("date", "")).startswith("20"))
    check("صورة الغلاف WebP رُفعت", m and m["cover"].endswith(".webp") and R.read(m["cover"][1:]) is not None and len(R.read(m["cover"][1:])) <= 500 * 1024)
    body = R.read(f"content/posts/{slug}.md").decode()
    check("النص محفوظ بتنسيقاته", "**عريضة**" in body and "> [!quote]" in body and "## عنوان" in body and "---" in body.split("---", 2)[2])
    pg.wait_for_selector("#deploy.ok", timeout=20000)
    check("حالة النشر: نُشر ✓", "نُشر" in pg.inner_text("#deploy"))
    msgs = [c["message"] for c in R.commits.values()]
    check("رسالة commit عربية واضحة", any(x.startswith("إضافة مقال: مقال تجريبي") for x in msgs))

    # ===== تعديل: التاريخ ما يتغير، وupdated يتسجل =====
    first_date = m["date"]
    pg.fill("#fTitle", "مقال تجريبي عن التعليم (معدّل)")
    pg.click("#btnPublish"); wait_idle()
    m2 = post_meta(slug)
    check("التعديل يحافظ على تاريخ النشر الأصلي", m2["date"] == first_date and m2["title"].endswith("(معدّل)") and m2["updated"])

    # ===== تثبيت واحد فقط =====
    pg.check("#fFeatured"); pg.click("#btnPublish"); wait_idle()
    check("التثبيت ينقل من المقال السابق", post_meta(slug)["featured"] is True and post_meta("faculty-wellbeing-saudi-universities")["featured"] is False)
    fw = R.read("content/posts/faculty-wellbeing-saudi-universities.md").decode()
    check("المقال القديم: حقول ومحتوى محفوظة كما هي", 'date: ""' in fw and "[^1]:" in fw and "## المراجع" in fw)

    # ===== النسخ السابقة واسترجاعها =====
    pg.click("#btnVersions"); pg.wait_for_selector("#dlg [data-sha]")
    pg.locator("#dlg [data-sha]").last.click(); wait_idle()
    check("استرجاع نسخة سابقة يعيدها للمحرر", pg.input_value("#fTitle") == "مقال تجريبي عن التعليم")
    if pg.input_value("#fTitle") != "مقال تجريبي عن التعليم": print("   ", pg.input_value("#fTitle"), "|", pg.inner_text("#toast"), "|", pg.inner_text("#edMsg"))
    pg.click("#btnPublish"); wait_idle()
    check("حفظ النسخة المسترجعة", post_meta(slug)["title"] == "مقال تجريبي عن التعليم")

    # ===== مسودة =====
    pg.click("[data-tab=new]")
    pg.fill("#fTitle", "مسودة لا تظهر"); pg.select_option("#fCat", "maqalat")
    pg.evaluate("() => App.quill.setText('نص المسودة')")
    pg.click("#btnDraft"); wait_idle()
    dslug = pg.input_value("#fSlug")
    check("المسودة محفوظة بحالة draft وبدون تاريخ", post_meta(dslug)["status"] == "draft" and not post_meta(dslug).get("date"))

    # ===== مقال PDF =====
    pg.click("[data-tab=new]"); pg.click(".seg [data-type=pdf]")
    pg.set_input_files("#fPdf", str(PDF))
    pg.fill("#fTitle", "ملف تجريبي"); pg.select_option("#fCat", "abhath")
    pg.evaluate("() => App.quill.setText('ملخص الملف التجريبي')")
    pg.check("#fBook")
    pg.click("#btnPublish"); wait_idle()
    pslug = pg.input_value("#fSlug"); pm = post_meta(pslug)
    check("مقال PDF حُفظ مع الملف", pm and pm["type"] == "pdf" and pm["book"] is True and R.read(f"files/pdf/{pslug}.pdf") == PDF.read_bytes())

    # ===== حذف ثم استرجاع من السجل =====
    pg.click("#btnDelete"); ok_dialog("حذف"); wait_idle()
    check("الحذف يزيل المنشور وملفه", post_meta(pslug) is None and R.read(f"files/pdf/{pslug}.pdf") is None)
    pg.click("[data-tab=history]"); pg.wait_for_selector(".hhead")
    pg.locator(".hhead").first.click(); pg.wait_for_selector("[data-restore]")
    for path in [f"content/posts/{pslug}.md", f"files/pdf/{pslug}.pdf"]:
        pg.locator(f"[data-restore='{path}']").click(); ok_dialog("استرجاع"); wait_idle()
        pg.wait_for_selector(".hhead"); pg.locator(".hhead").nth(2 if path.endswith(".pdf") else 1).click(); pg.wait_for_selector("[data-restore]")
    check("الاسترجاع من السجل يعيد المنشور وملفه", post_meta(pslug) is not None and R.read(f"files/pdf/{pslug}.pdf") == PDF.read_bytes())

    # ===== الأقسام =====
    pg.click("[data-tab=cats]")
    pg.click("#catAdd"); pg.locator("[data-name]").last.fill("قسم تجريبي")
    pg.click("#catSave"); wait_idle()
    cats = json.loads(R.read("data/categories.json"))
    check("إضافة قسم", any(c["name"] == "قسم تجريبي" and re.match(r"^[a-z0-9-]+$", c["slug"]) for c in cats))
    check("القسم الأصلي يحتفظ بتصنيفاته", any(len(c.get("topics", [])) == 5 for c in cats))
    pg.locator("[data-del]").last.click(); ok_dialog("حذف"); pg.click("#catSave"); wait_idle()
    check("حذف قسم فاضي", not any(c["name"] == "قسم تجريبي" for c in json.loads(R.read("data/categories.json"))))
    check("القسم اللي فيه منشورات ما له زر حذف", pg.locator(".cat").first.locator("[data-del]").count() == 0)

    # ===== الهوية =====
    pg.click("[data-tab=theme]"); pg.click("[data-preset=literary]")
    check("المعاينة الحية تتغير", pg.evaluate("getComputedStyle(document.getElementById('mock')).getPropertyValue('--t-primary').trim()") != "")
    pg.click("#thSave"); wait_idle()
    check("حفظ هوية جاهزة", json.loads(R.read("data/site.json"))["theme"]["preset"] == "literary")
    pg.locator("[data-c=ink]").fill("#eeeeee")
    check("رفض لون نص غير واضح", pg.is_disabled("#thSave") and "التباين" in pg.inner_text("#thMsg"))
    pg.click("#thReset"); ok_dialog("رجوع"); wait_idle()
    s = json.loads(R.read("data/site.json"))
    check("الرجوع للهوية الأصلية", s["theme"]["primary"].lower() == s["themeOriginal"]["primary"].lower() and s["theme"]["preset"] == "academic")

    # ===== الإعدادات =====
    pg.click("[data-tab=settings]")
    pg.fill("#sX", "@almutaz_test"); pg.fill("#sAbout", "فقرة أولى عن الكاتب.\n\nفقرة ثانية.")
    pg.click("#setSave"); wait_idle()
    s = json.loads(R.read("data/site.json"))
    check("حفظ الإعدادات مع الحفاظ على الحقول الأخرى", s["contact"]["x"] == "almutaz_test" and s["contact"]["email"] == "ialmutaz@gmail.com" and s.get("archiveMinPosts") == 20 and s.get("repo"))

    # ===== المعاينة =====
    pg.click("[data-tab=posts]"); pg.locator("[data-edit]").first.click()
    with ctx.expect_page() as pinfo: pg.click("#btnPreview")
    pv = pinfo.value; pv.wait_for_load_state()
    check("المعاينة بنفس تصميم الموقع", pv.locator(".art-head h1").inner_text().strip() != "" and pv.locator(".prose p").count() > 0)
    pv.close()

    # ===== الجوال =====
    for w in (360, 390):
        m_ = b.new_context(viewport={"width": w, "height": 800}, locale="ar-SA")
        m_.route("https://api.github.com/**", proxy)
        mp = m_.new_page(); mp.goto(f"http://127.0.0.1:{port}/almutaz/admin/")
        mp.fill("#token", "github_pat_TEST"); mp.click("#loginBtn"); mp.wait_for_selector("#appView:not([hidden])")
        over = []
        for tab in ("posts", "new", "cats", "theme", "settings", "history"):
            mp.click(f"[data-tab={tab}]"); mp.wait_for_timeout(400)
            o = mp.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            if o > 0: over.append(f"{tab}:{o}")
            if w == 390 and tab in ("posts", "new"): mp.screenshot(path=f"/tmp/admin-{tab}-{w}.png", full_page=True)
        check(f"بدون تمرير أفقي على عرض {w}px", not over)
        m_.close()
    pg.set_viewport_size({"width": 1280, "height": 900}); pg.click("[data-tab=new]"); pg.screenshot(path="/tmp/admin-new-1280.png", full_page=True)
    pg.click("[data-tab=theme]"); pg.screenshot(path="/tmp/admin-theme-1280.png", full_page=True)
    check("بدون أخطاء JavaScript", not errs)
    if errs: print(errs[:3])
    b.close()

# ===== بناء الموقع من ناتج اللوحة =====
site_dir = pathlib.Path(tempfile.mkdtemp()) / "blog"
shutil.copytree(ROOT, site_dir, ignore=shutil.ignore_patterns(".git", "_site", "__pycache__", "content", "data", "files", "images"))
for path, sha in R.files_at(R.head).items():
    if path.startswith(("content/", "data/", "files/", "images/")):
        (site_dir / path).parent.mkdir(parents=True, exist_ok=True); (site_dir / path).write_bytes(R.blobs[sha])
r = subprocess.run([sys.executable, "-I", str(site_dir / "scripts/build.py")], capture_output=True, text=True)
check("الموقع يُبنى بنجاح من ناتج اللوحة", r.returncode == 0)
if r.returncode: print(r.stdout[-800:], r.stderr[-800:])
else:
    out = site_dir / "_site"
    check("المسودة ما تظهر في الموقع", "مسودة لا تظهر" not in "".join(p.read_text(encoding="utf-8") for p in out.rglob("*.html")))
    check("المقال الجديد له صفحة", any((out / "articles").glob("*/index.html")) and "مقال تجريبي عن التعليم" in (out / "sitemap.xml").read_text() + "".join(p.read_text(encoding="utf-8") for p in (out / "articles").glob("*/index.html")))
    check("صفحة المؤلفات ظهرت لوجود book", (out / "books/index.html").exists())
    check("السيرة: النص الإضافي ظاهر كفقرات", "فقرة ثانية." in (out / "about/index.html").read_text(encoding="utf-8"))

api.shutdown(); web.shutdown()
print("\n✓ كل اختبارات لوحة التحكم نجحت" if not fails else f"\n✖ فشل {len(fails)}: " + "، ".join(fails))
sys.exit(1 if fails else 0)
