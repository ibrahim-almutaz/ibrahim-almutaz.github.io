"""اختبارات البناء (تشتغل على نسخة مؤقتة، وما تلمس محتوى المدونة):
- المسودة ما تظهر في الموقع ولا sitemap ولا البحث ولا الأرشيف
- مقال فيه script أو onerror ينرفض وقت البناء
- الأرشيف: مقال 11:30 مساءً آخر يوم في الشهر بتوقيت الرياض يبقى في نفس الشهر، والمقال بدون تاريخ في «غير مؤرخ»
- رابط الأرشيف يظهر ويختفي حسب archiveMinPosts
الاستخدام: python3 tools/test_build.py"""
import json, shutil, subprocess, sys, tempfile, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
ok_all = True


def copy():
    tmp = pathlib.Path(tempfile.mkdtemp()) / "blog"
    shutil.copytree(ROOT, tmp, ignore=shutil.ignore_patterns(".git", "_site", "__pycache__"))
    return tmp


def post(d, slug, title, date="", status="published", body="نص تجريبي للاختبار."):
    (d / "content/posts" / f"{slug}.md").write_text(
        f'---\ntitle: "{title}"\nslug: {slug}\ntype: article\ncategory: maqalat\ntopic: misc\ntags: []\ndate: "{date}"\nupdated: ""\n'
        f'cover: ""\ndescription: ""\nfeatured: false\nstatus: {status}\n---\n\n{body}\n', encoding="utf-8")


def build(d):
    return subprocess.run([sys.executable, "-I", str(d / "scripts/build.py")], capture_output=True, text=True, cwd=d)


def check(name, cond):
    global ok_all
    print(("✓ " if cond else "✖ ") + name)
    ok_all &= bool(cond)


# 1) المسودات
d = copy()
post(d, "draft-test", "مسودة سرية للاختبار", "2026-11-01", status="draft")
s = json.loads((d / "data/site.json").read_text()); s["showArchive"] = True
(d / "data/site.json").write_text(json.dumps(s, ensure_ascii=False))
r = build(d)
check("البناء ينجح مع وجود مسودة", r.returncode == 0)
out = d / "_site"
allhtml = "".join(p.read_text(encoding="utf-8") for p in out.rglob("*.html"))
check("المسودة ما لها صفحة", not (out / "articles/draft-test").exists())
check("المسودة ما تظهر في أي صفحة (ولا الأرشيف)", "مسودة سرية" not in allhtml)
check("المسودة ما تدخل sitemap", "draft-test" not in (out / "sitemap.xml").read_text())
check("المسودة ما تدخل فهرس البحث", "مسودة" not in (out / "search-index.json").read_text(encoding="utf-8"))
check("المسودة ما تدخل RSS", "draft-test" not in (out / "feed.xml").read_text())

# 2) الحماية
for bad, label in [("<script>alert(1)</script>", "script"), ('<img src="x" onerror="alert(1)">', "onerror"),
                   ("[اضغط](javascript:alert(1))", "javascript:"), ('<iframe src="https://x.com"></iframe>', "iframe")]:
    d = copy(); post(d, "bad-test", "مقال خطر", "2026-11-01", body=bad)
    r = build(d)
    check(f"مقال فيه {label} ينرفض وقت البناء برسالة عربية", r.returncode != 0 and "توقف البناء" in r.stdout)

# 3) الأرشيف وحدود الشهر بتوقيت الرياض
d = copy()
post(d, "edge-test", "مقال آخر الشهر", "2026-10-31T23:30:00+03:00")
post(d, "nodate-test", "مقال بلا تاريخ", "")
s = json.loads((d / "data/site.json").read_text()); s["showArchive"] = True
(d / "data/site.json").write_text(json.dumps(s, ensure_ascii=False))
r = build(d)
a = (d / "_site/archive/index.html").read_text(encoding="utf-8")
oct_block = re.search(r"<b>أكتوبر</b>(.*?)</details>", a, re.S)
check("مقال 11:30م آخر يوم من أكتوبر بتوقيت الرياض يظهر في أكتوبر", oct_block and "مقال آخر الشهر" in oct_block.group(1))
und = re.search(r'id="undated"(.*?)</details>', a, re.S)
check("المقال بدون تاريخ يظهر في «غير مؤرخ»", und and "مقال بلا تاريخ" in und.group(1))
check("شريط السنوات بروابط #y", 'href="#y2026"' in a)

# 4) ظهور رابط الأرشيف حسب archiveMinPosts
d = copy(); r = build(d)
check("الأرشيف مخفي والمنشورات أقل من الحد", not (d / "_site/archive").exists() and "/archive/" not in (d / "_site/index.html").read_text(encoding="utf-8"))
s = json.loads((d / "data/site.json").read_text()); s["archiveMinPosts"] = 1
(d / "data/site.json").write_text(json.dumps(s, ensure_ascii=False)); build(d)
check("الأرشيف يظهر لما المنشورات تتجاوز الحد", (d / "_site/archive/index.html").exists() and "/archive/" in (d / "_site/index.html").read_text(encoding="utf-8"))

# 5) الألوان: رفض تباين ضعيف
d = copy(); s = json.loads((d / "data/site.json").read_text()); s["theme"]["ink"] = "#EEEEEE"
(d / "data/site.json").write_text(json.dumps(s, ensure_ascii=False)); r = build(d)
check("لون نص غير واضح على الخلفية ينرفض", r.returncode != 0 and "التباين" in r.stdout)

print("\n✓ كل الاختبارات نجحت" if ok_all else "\n✖ فيه اختبارات فشلت")
sys.exit(0 if ok_all else 1)
