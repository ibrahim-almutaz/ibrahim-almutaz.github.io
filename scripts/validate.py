"""التحقق من بيانات المدونة قبل البناء. يوقف البناء برسالة عربية واضحة عند أي خطأ.
الاستخدام: python3 scripts/validate.py"""
import json, re, sys, pathlib, datetime
import yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import theme as themelib

SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
FM = re.compile(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", re.S)
BAD_TAG = re.compile(r"<\s*/?\s*(script|iframe|style|object|embed|form|input|link|meta|base|svg|math)\b", re.I)
BAD_ATTR = re.compile(r"<[^>]*\s(on[a-z]+|srcdoc|formaction)\s*=", re.I)
LINK = re.compile(r"\]\(\s*<?([^)\s>]+)")
HTML_URL = re.compile(r"(?:href|src)\s*=\s*[\"']?\s*([^\"'\s>]+)", re.I)
TABLE = re.compile(r"^\s*\|.*\|\s*$\n^\s*\|?\s*:?-{3,}", re.M)


def parse_post(path):
    raw = path.read_text(encoding="utf-8")
    m = FM.match(raw)
    if not m:
        return None, raw, "ما فيه Front Matter (لازم يبدأ الملف بـ --- وينتهي بـ ---)"
    try:
        meta = yaml.safe_load(m.group(1)) or {}
    except yaml.YAMLError as e:
        return None, raw, f"خطأ في صياغة Front Matter: {e}"
    return meta, m.group(2), None


def url_ok(u, images=False):
    u = u.strip()
    low = re.sub(r"\s", "", u).lower()
    if low.startswith(("javascript:", "data:", "vbscript:", "file:")):
        return False
    if images:  # الصور من المستودع نفسه فقط
        return not re.match(r"^[a-z][a-z0-9+.-]*:|^//", low)
    return bool(re.match(r"^(https?://|mailto:|#|/|\.{0,2}/|[a-z0-9_-])", low))


def validate():
    errors = []
    err = lambda where, msg: errors.append(f"• {where}: {msg}")

    try:
        site = json.loads((ROOT / "data/site.json").read_text(encoding="utf-8"))
    except Exception as e:
        print(f"✖ ملف data/site.json غير صالح: {e}"); sys.exit(1)
    try:
        cats = json.loads((ROOT / "data/categories.json").read_text(encoding="utf-8"))
    except Exception as e:
        print(f"✖ ملف data/categories.json غير صالح: {e}"); sys.exit(1)

    for k in ("title", "author", "url"):
        if not str(site.get(k, "")).strip():
            err("data/site.json", f"الحقل «{k}» فاضي")
    for k in ("bio", "about", "tagline", "title", "author"):
        if BAD_TAG.search(str(site.get(k) or "")) or BAD_ATTR.search(str(site.get(k) or "")):
            err("data/site.json", f"الحقل «{k}» فيه وسوم غير مسموحة")
    if site.get("repo") and not re.match(r"^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$", str(site["repo"])):
        err("data/site.json", "الحقل repo لازم يكون بالشكل: الحساب/المستودع")
    for e in themelib.check(site.get("theme")):
        err("الهوية والألوان", e)

    cslugs, ctopics = set(), {}
    for c in cats:
        ctopics[c.get("slug", "")] = {t.get("slug") for t in (c.get("topics") or [])}
        for tp in c.get("topics") or []:
            if not SLUG.match(str(tp.get("slug", ""))) or not str(tp.get("name", "")).strip():
                err("data/categories.json", f"تصنيف غير صالح داخل القسم «{c.get('slug')}»: {tp}")
        s = c.get("slug", "")
        if not SLUG.match(s):
            err("data/categories.json", f"رابط القسم «{s}» لازم يكون حروفاً لاتينية صغيرة وأرقاماً وشرطة فقط")
        if s in cslugs:
            err("data/categories.json", f"القسم «{s}» مكرر")
        if not str(c.get("name", "")).strip():
            err("data/categories.json", f"القسم «{s}» بدون اسم")
        cslugs.add(s)

    posts, seen = [], {}
    for p in sorted((ROOT / "content/posts").glob("*.md")):
        where = f"content/posts/{p.name}"
        meta, body, e = parse_post(p)
        if e:
            err(where, e); continue
        slug = str(meta.get("slug") or "")
        if not SLUG.match(slug):
            err(where, f"رابط المقال (slug) «{slug}» لازم يكون حروفاً لاتينية صغيرة وأرقاماً وشرطة فقط")
        elif p.stem != slug:
            err(where, f"اسم الملف لازم يطابق الـ slug: {slug}.md")
        if slug in seen:
            err(where, f"الرابط «{slug}» مستخدم في {seen[slug]}")
        seen[slug] = p.name
        if not str(meta.get("title") or "").strip():
            err(where, "العنوان (title) فاضي")
        if meta.get("category") not in cslugs:
            err(where, f"القسم «{meta.get('category')}» غير موجود في data/categories.json")
        tps = ctopics.get(meta.get("category"))
        if tps:
            if meta.get("topic") not in tps:
                err(where, f"التصنيف (topic) «{meta.get('topic') or ''}» لازم يكون واحداً من تصنيفات القسم: {', '.join(sorted(tps))}")
        elif meta.get("topic"):
            err(where, f"القسم «{meta.get('category')}» ما فيه تصنيفات، احذف الحقل topic")
        if meta.get("status") not in ("draft", "published"):
            err(where, "الحالة (status) لازم تكون draft أو published")
        typ = meta.get("type")
        if typ not in ("article", "pdf"):
            err(where, "النوع (type) لازم يكون article أو pdf")
        for dk in ("date", "updated"):
            dv = meta.get(dk)
            if dv not in (None, ""):
                try:
                    datetime.datetime.fromisoformat(str(dv).replace("Z", "+00:00"))
                except ValueError:
                    err(where, f"التاريخ «{dk}» غير صحيح: {dv} (الصيغة: 2026-11-13 أو 2026-11-13T23:30:00+03:00)")
        if typ == "pdf":
            f = str(meta.get("file") or "")
            if not re.match(r"^/files/pdf/[a-z0-9-]+\.pdf$", f):
                err(where, f"مسار الملف «{f}» لازم يكون /files/pdf/<اسم-لاتيني>.pdf")
            elif not (ROOT / f.lstrip("/")).is_file():
                err(where, f"الملف {f} غير موجود في المستودع")
        cover = str(meta.get("cover") or "")
        if cover and (not url_ok(cover, images=True) or not (ROOT / cover.lstrip("/")).is_file()):
            err(where, f"صورة الغلاف «{cover}» لازم تكون ملفاً داخل المستودع")
        # الحماية
        if BAD_TAG.search(body):
            err(where, "فيه وسم ممنوع (script أو iframe أو style أو غيرها)")
        if BAD_ATTR.search(body):
            err(where, "فيه خاصية ممنوعة (on… مثل onerror أو onclick)")
        if re.search(r"(javascript|vbscript|data)\s*:", body, re.I) and re.search(r"[\(\"'=]\s*(javascript|vbscript|data)\s*:", body, re.I):
            err(where, "فيه رابط ممنوع (javascript: أو data:)")
        if TABLE.search(body):
            err(where, "الجداول غير مسموحة في المقالات")
        for u in LINK.findall(body) + HTML_URL.findall(body):
            if not url_ok(u):
                err(where, f"رابط غير مسموح: {u[:60]}")
        for u in re.findall(r"!\[[^\]]*\]\(\s*<?([^)\s>]+)", body):
            if not url_ok(u, images=True):
                err(where, f"الصورة «{u[:60]}» لازم تكون من المستودع نفسه (مجلد images)")
            elif not (ROOT / u.lstrip("/")).is_file():
                err(where, f"الصورة {u} غير موجودة في المستودع")
        posts.append((p, meta, body))

    if errors:
        print("✖ توقف البناء — صحّح الأخطاء التالية:\n" + "\n".join(errors))
        sys.exit(1)
    return site, cats, posts


if __name__ == "__main__":
    site, cats, posts = validate()
    print(f"✓ البيانات سليمة: {len(posts)} منشور، {len(cats)} أقسام")
