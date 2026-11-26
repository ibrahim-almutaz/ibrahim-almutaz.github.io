"""بناء المدونة: يتحقق من البيانات أولاً (validate.py)، ثم يولّد كل الصفحات الثابتة في مجلد _site.
الاستخدام:  python3 scripts/build.py            (الناتج في _site)
           python3 scripts/build.py --serve    (يبني ويشغّل معاينة محلية على http://localhost:8000/<المسار>)
"""
import json, re, sys, math, shutil, hashlib, pathlib, datetime, html, unicodedata
from zoneinfo import ZoneInfo
from urllib.parse import urlparse, quote

import markdown
from jinja2 import Environment, FileSystemLoader, select_autoescape

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import validate as V
import theme as themelib
import og as oglib

OUT = ROOT / "_site"
RIYADH = ZoneInfo("Asia/Riyadh")
GREG_MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]
HIJRI_MONTHS = ["محرم", "صفر", "ربيع الأول", "ربيع الآخر", "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان", "رمضان", "شوال", "ذو القعدة", "ذو الحجة"]
NAV_MAX = 6

# ===== صياغة الأعداد بالعربية (نفس Lib.plural في القالب) =====
WORDS = {
    "post": ["منشور", "منشوران", "منشورات", "منشوراً", "منشور"],
    "article": ["مقال", "مقالان", "مقالات", "مقالاً", "مقال"],
    "file": ["ملف", "ملفان", "ملفات", "ملفاً", "ملف"],
    "cat": ["قسم", "قسمان", "أقسام", "قسماً", "قسم"],
    "minute": ["دقيقة", "دقيقتان", "دقائق", "دقيقة", "دقيقة"],
    "page": ["صفحة", "صفحتان", "صفحات", "صفحة", "صفحة"],
    "book": ["مؤلَّف", "مؤلَّفان", "مؤلفات", "مؤلَّفاً", "مؤلَّف"],
}


def plural(n, w):
    f = WORDS[w]; n = abs(int(n)); m = n % 100
    if n == 1: return f[0]
    if n == 2: return f[1]
    if n >= 100 and m <= 2: return f[4]
    if m >= 11: return f[3]
    return f[2]


def count(n, w):
    """«منشور واحد» / «منشوران» / «3 منشورات» / «11 منشوراً»"""
    if n == 1: return f"{plural(1, w)} واحد" if w not in ("page", "minute") else f"{plural(1, w)} واحدة"
    if n == 2: return plural(2, w)
    return f"{n} {plural(n, w)}"


# ===== التواريخ =====
def parse_date(v):
    if v in (None, ""): return None
    s = str(v).strip()
    d = datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))
    if d.tzinfo is None:
        d = d.replace(tzinfo=RIYADH)  # تاريخ بدون منطقة زمنية = توقيت الرياض
    return d.astimezone(RIYADH)


def hijri(d):
    from hijridate import Gregorian
    h = Gregorian(d.year, d.month, d.day).to_hijri()
    return h.year, h.month, h.day


def fmt_greg(d): return f"{d.day} {GREG_MONTHS[d.month - 1]} {d.year}م"


def fmt_hijri(d):
    y, m, dd = hijri(d)
    return f"{dd} {HIJRI_MONTHS[m - 1]} {y}هـ"


# ===== تحويل نص المقال =====
AR_DIAC = re.compile(r"[ؐ-ًؚ-ٰٟۖ-ۭـ]")


def heading_id(text, used):
    t = AR_DIAC.sub("", html.unescape(re.sub(r"<[^>]+>", "", text))).strip()
    t = re.sub(r"[^\w\s-]", "", t, flags=re.U)
    t = re.sub(r"[\s_]+", "-", t).strip("-").lower() or "h"
    base, i = t, 2
    while t in used:
        t = f"{base}-{i}"; i += 1
    used.add(t)
    return t


def render_body(body, base):
    md = markdown.Markdown(extensions=["footnotes", "sane_lists"], extension_configs={
        "footnotes": {"BACKLINK_TEXT": "↩", "BACKLINK_TITLE": "رجوع إلى موضع الحاشية", "SUPERSCRIPT_TEXT": "{}"}})
    h = md.convert(body)
    # روابط وصور المستودع تبدأ بـ / ← نضيف مسار الموقع
    h = re.sub(r'(src|href)="/(?!/)', lambda m: f'{m.group(1)}="{base}/', h)
    # الروابط الخارجية تفتح في تبويب جديد
    h = re.sub(r'<a href="(https?://[^"]+)"', r'<a href="\1" target="_blank" rel="noopener"', h)
    # الاقتباس المميز: > [!quote]
    def pull(m):
        inner = re.sub(r"^\s*<p>\s*\[!quote\]\s*(?:<br\s*/?>)?\s*", "<p>", m.group(1))
        txt = html.unescape(re.sub(r"<[^>]+>", "", inner)).strip()
        return (f'<figure class="pull-quote"><blockquote>{inner}</blockquote>'
                f'<button type="button" class="pq-share" data-quote="{html.escape(txt, quote=True)}">'
                '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z"/></svg>'
                '<span>شارك الاقتباس في حالة الواتس</span></button></figure>')
    h = re.sub(r"<blockquote>\s*(<p>\s*\[!quote\].*?)</blockquote>", pull, h, flags=re.S)
    # صورة مع تعليق ← figure
    h = re.sub(r'<p>\s*<img alt="([^"]*)" src="([^"]+)" title="([^"]*)"\s*/?>\s*</p>',
               lambda m: (f'<figure class="art-fig"><img src="{m.group(2)}" alt="{m.group(1)}" loading="lazy" decoding="async">'
                          f'<figcaption>{m.group(3)}</figcaption></figure>'), h)
    h = re.sub(r"<img (?![^>]*loading=)", '<img loading="lazy" decoding="async" ', h)
    # اتجاه تلقائي لكل فقرة (الفقرات الإنجليزية تتعدل وحدها)
    h = re.sub(r"<(p|li|h2|h3|blockquote|figcaption)>", r'<\1 dir="auto">', h)
    # عناوين بمعرّفات للفهرس
    used, toc = set(), []
    def head(m):
        lvl, txt = m.group(1), m.group(3)
        hid = heading_id(txt, used)
        toc.append({"level": int(lvl), "id": hid, "text": html.unescape(re.sub(r"<[^>]+>", "", txt)).strip()})
        return f'<h{lvl} id="{hid}"{m.group(2)}>{txt}</h{lvl}>'
    h = re.sub(r"<h([23])((?: dir=\"auto\")?)>(.*?)</h\1>", head, h, flags=re.S)
    h = h.replace('<div class="footnote">', '<section class="footnotes" aria-label="الحواشي"><h2 class="fn-h">الحواشي</h2><div class="footnote">', 1)
    if '<section class="footnotes"' in h:
        h = re.sub(r'(<div class="footnote">.*?</div>)\s*$', r"\1</section>", h, flags=re.S)
        h = h.replace('<hr />\n<ol>', '<ol>', 1) if '<hr />\n<ol>' in h else h
    return h, toc


def plain(text):
    t = re.sub(r"\[\^[^\]]+\]:?.*", "", text)
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", t)
    t = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"<[^>]+>", "", t)
    t = re.sub(r"^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s*", "", t, flags=re.M)
    t = t.replace("[!quote]", "").replace("**", "").replace("*", "")
    return re.sub(r"\s+", " ", t).strip()


def norm_ar(s):
    """للبحث: يتجاهل التشكيل والهمزات والتاء المربوطة"""
    s = AR_DIAC.sub("", s or "")
    s = re.sub("[إأآٱ]", "ا", s).replace("ة", "ه").replace("ى", "ي").replace("ؤ", "و").replace("ئ", "ي")
    return s.lower()


def crop(s, n):
    s = re.sub(r"\s+", " ", s or "").strip()
    return s if len(s) <= n else s[:n].rsplit(" ", 1)[0] + "…"


def ver(path):
    return hashlib.md5(path.read_bytes()).hexdigest()[:8]


def build(serve=False):
    site, cats, raw_posts = V.validate()
    url = site["url"].rstrip("/")
    base = urlparse(url).path.rstrip("/")  # "/almutaz" أو ""
    now = datetime.datetime.now(RIYADH)

    # ===== تجهيز المنشورات =====
    posts = []
    for p, meta, body in raw_posts:
        d, u = parse_date(meta.get("date")), parse_date(meta.get("updated"))
        h, toc = render_body(body, base)
        text = plain(body)
        words = len(text.split())
        post = dict(meta)
        post.update({
            "slug": meta["slug"], "title": str(meta["title"]).strip(), "type": meta.get("type", "article"),
            "tags": [str(t) for t in (meta.get("tags") or [])], "date_obj": d, "updated_obj": u,
            "date_iso": d.isoformat() if d else "", "updated_iso": (u or d).isoformat() if (u or d) else "",
            "date_greg": fmt_greg(d) if d else "", "date_hijri": fmt_hijri(d) if d else "",
            "updated_greg": fmt_greg(u) if u and (not d or u.date() != d.date()) else "",
            "html": h, "toc": toc if len(toc) > 3 else [], "text": text, "words": words,
            "minutes": max(1, math.ceil(words / 200)),
            "description": str(meta.get("description") or "").strip() or crop(text, 180),
            "url": f"{base}/articles/{meta['slug']}/", "abs": f"{url}/articles/{meta['slug']}/",
            "book": bool(meta.get("book")) and meta.get("type") == "pdf", "featured": bool(meta.get("featured")),
            "cover": str(meta.get("cover") or ""),
        })
        if post["type"] == "pdf":
            post["file_url"] = base + post["file"]
            post["file_size"] = (ROOT / post["file"].lstrip("/")).stat().st_size
        posts.append(post)

    published = [p for p in posts if p["status"] == "published"]
    # الترتيب: الأحدث أولاً، والمنشورات بلا تاريخ في الآخر
    key_new = lambda p: (p["date_obj"] is not None, p["date_obj"] or datetime.datetime.min.replace(tzinfo=RIYADH))
    published.sort(key=key_new, reverse=True)
    cat_by = {c["slug"]: dict(c, posts=[]) for c in cats}
    for p in published:
        cat_by[p["category"]]["posts"].append(p)
        p["cat"] = cat_by[p["category"]]
    cat_list = [cat_by[c["slug"]] for c in cats]
    for c in cat_list:  # التصنيفات الفرعية داخل القسم (مثل: مقالات ← التعليم والأكاديمية)
        c["topics"] = [dict(tp, posts=[q for q in c["posts"] if q.get("topic") == tp["slug"]]) for tp in (c.get("topics") or [])]
    for p in published:
        p["topic_obj"] = next((tp for tp in p["cat"]["topics"] if tp["slug"] == p.get("topic")), None)

    stats = {}
    sp = ROOT / "data/stats.json"
    if site.get("goatcounter") and sp.is_file():
        try: stats = json.loads(sp.read_text(encoding="utf-8")).get("views", {})
        except Exception: stats = {}

    # مقالات ذات صلة: نفس القسم + الوسوم المشتركة، ثم الأحدث
    for p in published:
        others = [q for q in published if q is not p]
        others.sort(key=lambda q: (-(len(set(q["tags"]) & set(p["tags"])) * 2 + (q["category"] == p["category"]) * 3),
                                   -(q["date_obj"].timestamp() if q["date_obj"] else 0)))
        p["related"] = others[:3]

    books = [p for p in published if p["book"]]
    show_archive = bool(site.get("showArchive")) or len(published) > int(site.get("archiveMinPosts", 20))
    featured = next((p for p in published if p["featured"]), published[0] if published else None)

    # ===== القائمة الرئيسية (لا تزيد على 6، وأي عنصر بلا محتوى يختفي) =====
    nonempty = [c for c in cat_list if c["posts"] or c.get("alwaysShow")]
    tail = []
    if books: tail.append({"key": "books", "label": "المؤلفات", "href": f"{base}/books/"})
    if show_archive: tail.append({"key": "archive", "label": "الأرشيف", "href": f"{base}/archive/"})
    tail.append({"key": "about", "label": "السيرة الذاتية", "href": f"{base}/about/"})
    if any((site.get("contact") or {}).values()):
        tail.append({"key": "contact", "label": "للتواصل", "href": f"{base}/contact/"})
    nav = [{"key": "home", "label": "الرئيسية", "href": f"{base}/"}]
    catnav = [{"key": "cat:" + c["slug"], "label": c["name"], "href": f"{base}/categories/{c['slug']}/"} for c in nonempty]
    if 1 + len(catnav) + len(tail) <= NAV_MAX:
        nav += catnav + tail
    else:
        nav += [{"key": "cats", "label": "الأقسام", "href": f"{base}/categories/"}] + tail
    nav = nav[:NAV_MAX]

    # ===== المخرجات =====
    if OUT.exists(): shutil.rmtree(OUT)
    OUT.mkdir()
    for d in ("assets", "files", "images", "admin"):
        if (ROOT / d).exists(): shutil.copytree(ROOT / d, OUT / d)
    # إعداد لوحة التحكم: المستودع والفرع (اللوحة تتعرف عليه تلقائياً)
    owner, _, repo = str(site.get("repo") or "").partition("/")
    (OUT / "admin/config.json").write_text(json.dumps({"owner": owner, "repo": repo, "siteUrl": url}, ensure_ascii=False), encoding="utf-8")
    # ضغط ملفات PDF المنشورة (الأصل في المستودع ما يتغير)
    import pdfshrink
    saved = 0
    for src in sorted((ROOT / "files").rglob("*.pdf")):
        dst = OUT / src.relative_to(ROOT)
        n = pdfshrink.shrink(src, dst, ROOT / ".cache/pdf")
        saved += src.stat().st_size - n
    for p in posts:
        if p["type"] == "pdf" and (OUT / p["file"].lstrip("/")).exists():
            p["file_size"] = (OUT / p["file"].lstrip("/")).stat().st_size
    if saved > 0:
        print(f"• ضغط ملفات PDF وفّر {saved / 1048576:.1f} ميجابايت")
    for f in ROOT.glob("google*.html"):  # ملف التحقق من Search Console
        shutil.copy(f, OUT / f.name)
    (OUT / ".nojekyll").write_text("")

    theme_css = themelib.css(site.get("theme"))
    tv = themelib.derive(site.get("theme"))
    assets_v = {n: ver(ROOT / "assets" / n) for n in ("css/site.css", "js/site.js", "js/article.js", "js/pdf-view.js", "js/search.js", "js/status-card.js")}

    env = Environment(loader=FileSystemLoader(ROOT / "templates"), autoescape=select_autoescape(["html", "xml"]),
                      trim_blocks=True, lstrip_blocks=True)
    env.filters["count"] = count
    env.filters["plural"] = plural
    env.filters["crop"] = crop
    env.filters["mb"] = lambda n: f"{n / 1048576:.1f}".rstrip("0").rstrip(".") + " ميجابايت" if n >= 1048576 else f"{max(1, round(n / 1024))} كيلوبايت"
    g = dict(site=site, base=base, url=url, theme_css=theme_css, tv=tv, nav=nav, cats=cat_list, nonempty=nonempty,
             published=published, books=books, show_archive=show_archive, v=assets_v, now=now, count=count, plural=plural,
             year=now.year, has_stats=bool(stats), search_url=f"{base}/search/")

    def page(tpl, out, **ctx):
        path = OUT / out
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(env.get_template(tpl).render(**g, **ctx), encoding="utf-8")

    sitemap = []  # (loc, lastmod)

    # الرئيسية
    latest = [p for p in published if p is not featured][:6]
    page("index.html", "index.html", active="home", featured=featured, latest=latest,
         n_articles=sum(p["type"] == "article" for p in published), n_files=sum(p["type"] == "pdf" for p in published),
         canonical=f"{url}/", og_image=f"{url}/assets/og.jpg")
    sitemap.append((f"{url}/", max((p["updated_iso"] for p in published if p["updated_iso"]), default="")))

    # صفحات المنشورات (المسودات ما تُنشر أبداً)
    for p in published:
        oglib.post_image(p, site, tv, OUT / "articles" / p["slug"] / "og.jpg")
        page("post.html", f"articles/{p['slug']}/index.html", active="cat:" + p["category"], p=p,
             canonical=p["abs"], og_image=f"{p['abs']}og.jpg")
        sitemap.append((p["abs"], p["updated_iso"]))

    # الأقسام
    per = int(site.get("postsPerPage", 12))
    page("categories.html", "categories/index.html", active="cats", canonical=f"{url}/categories/", og_image=f"{url}/assets/og.jpg")
    sitemap.append((f"{url}/categories/", ""))
    for c in cat_list:
        if not c["posts"]:
            if c.get("alwaysShow"):  # قسم مطلوب في القائمة حتى لو فاضي ← صفحة «قريباً»
                rel = f"categories/{c['slug']}/"
                page("category.html", rel + "index.html", active="cat:" + c["slug"], c=c, items=[], order="new", page_no=1, pages=1,
                     cbase=f"{base}/{rel}", prefix={"new": ""}, topic=None, canonical=f"{url}/{rel}", og_image=f"{url}/assets/og.jpg")
            continue  # قسم بلا منشورات ما تتولّد له صفحة
        if c["topics"]:  # القسم مقسّم بتصنيفات: «الكل» + صفحة لكل تصنيف فيه منشورات
            groups = [(None, c["posts"], "")] + [(tp, tp["posts"], tp["slug"] + "/") for tp in c["topics"] if tp["posts"]]
            for tp, lst, sub in groups:
                pages = max(1, math.ceil(len(lst) / per))
                for i in range(pages):
                    rel = f"categories/{c['slug']}/{sub}" + (f"page/{i + 1}/" if i else "")
                    page("category.html", rel + "index.html", active="cat:" + c["slug"], c=c, items=lst[i * per:(i + 1) * per],
                         order="new", page_no=i + 1, pages=pages, cbase=f"{base}/categories/{c['slug']}/{sub}", prefix={"new": ""},
                         topic=tp, canonical=f"{url}/{rel}", og_image=f"{url}/assets/og.jpg")
                    sitemap.append((f"{url}/{rel}", ""))
            continue
        orders = {"new": c["posts"], "old": sorted(c["posts"], key=key_new)}
        orders["old"] = [p for p in orders["old"] if p["date_obj"]] + [p for p in orders["old"] if not p["date_obj"]]
        if stats:
            orders["top"] = sorted(c["posts"], key=lambda p: -int(stats.get(p["slug"], 0)))
        prefix = {"new": "", "old": "oldest/", "top": "popular/"}
        for o, lst in orders.items():
            pages = max(1, math.ceil(len(lst) / per))
            for i in range(pages):
                rel = f"categories/{c['slug']}/{prefix[o]}" + (f"page/{i + 1}/" if i else "")
                page("category.html", rel + "index.html", active="cat:" + c["slug"], c=c, items=lst[i * per:(i + 1) * per],
                     order=o, page_no=i + 1, pages=pages, cbase=f"{base}/categories/{c['slug']}/", prefix=prefix, topic=None,
                     canonical=f"{url}/{rel}", og_image=f"{url}/assets/og.jpg")
                if o == "new": sitemap.append((f"{url}/{rel}", ""))

    # البحث: فهرس JSON مختصر
    idx = [{"id": i, "t": p["title"], "u": p["url"], "c": p["cat"]["name"], "y": p["type"], "d": p["date_greg"],
            "s": crop(p["description"], 160), "tn": norm_ar(p["title"]), "dn": norm_ar(p["description"] + " " + " ".join(p["tags"])),
            "bn": norm_ar(crop(p["text"], 1500))} for i, p in enumerate(published)]
    (OUT / "search-index.json").write_text(json.dumps(idx, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    page("search.html", "search/index.html", active="search", canonical=f"{url}/search/", og_image=f"{url}/assets/og.jpg", noindex=True)

    # المؤلفات
    if books:
        page("books.html", "books/index.html", active="books", canonical=f"{url}/books/", og_image=f"{url}/assets/og.jpg")
        sitemap.append((f"{url}/books/", ""))

    # الأرشيف (صفحة واحدة)
    if show_archive:
        page("archive.html", "archive/index.html", active="archive", arch=archive_data(published, site, now),
             canonical=f"{url}/archive/", og_image=f"{url}/assets/og.jpg")
        sitemap.append((f"{url}/archive/", ""))

    # عن الكاتب والتواصل و404
    dated = [p["date_obj"] for p in published if p["date_obj"]]
    about_html = "".join(f'<p dir="auto">{html.escape(par.strip())}</p>' for par in re.split(r"\n\s*\n", str(site.get("about") or "")) if par.strip())
    page("about.html", "about/index.html", active="about", since=min(dated).year if dated else None, about_html=about_html,
         canonical=f"{url}/about/", og_image=f"{url}/assets/og.jpg")
    sitemap.append((f"{url}/about/", ""))
    if any((site.get("contact") or {}).values()):
        page("contact.html", "contact/index.html", active="contact", canonical=f"{url}/contact/", og_image=f"{url}/assets/og.jpg")
        sitemap.append((f"{url}/contact/", ""))
    page("404.html", "404.html", active="", canonical="", og_image=f"{url}/assets/og.jpg", noindex=True)

    # ===== ملفات محركات البحث =====
    sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for loc, lm in sitemap:
        sm.append(f"  <url><loc>{html.escape(loc)}</loc>" + (f"<lastmod>{lm[:10]}</lastmod>" if lm else "") + "</url>")
    sm.append("</urlset>")
    (OUT / "sitemap.xml").write_text("\n".join(sm) + "\n", encoding="utf-8")
    (OUT / "robots.txt").write_text(f"User-agent: *\nAllow: /\nDisallow: {base}/admin/\n\nSitemap: {url}/sitemap.xml\n", encoding="utf-8")
    page("feed.xml", "feed.xml", items=published[:30])
    llms = [f"# {site['title']}", "", f"> {site['bio']}", "", f"الكاتب: {site['author']}", "", "## المنشورات", ""]
    llms += [f"- [{p['title']}]({p['abs']}): {crop(p['description'], 200)}" for p in published]
    llms += ["", "## صفحات", "", f"- [السيرة الذاتية]({url}/about/)", f"- [خلاصة RSS]({url}/feed.xml)"]
    (OUT / "llms.txt").write_text("\n".join(llms) + "\n", encoding="utf-8")
    # posts.json (يتولّد وقت البناء فقط — لا يُعدّل يدوياً)
    pj = [{k: p.get(k) for k in ("slug", "title", "type", "category", "tags", "description", "featured", "book", "cover", "file")}
          | {"date": p["date_iso"], "updated": p["updated_iso"], "url": p["url"], "minutes": p["minutes"]} for p in published]
    (OUT / "posts.json").write_text(json.dumps(pj, ensure_ascii=False, indent=1), encoding="utf-8")

    # ===== الهوية: صورة المشاركة العامة، والأيقونات، وPWA =====
    oglib.site_image(site, tv, OUT / "assets/og.jpg")
    oglib.icons(site, tv, OUT / "assets")
    build_id = hashlib.md5(json.dumps([assets_v, theme_css, len(published)], ensure_ascii=False).encode()).hexdigest()[:10]
    manifest = {"name": site.get("appName") or site["title"], "short_name": (site.get("appShortName") or site["title"])[:12],
                "lang": "ar", "dir": "rtl", "start_url": f"{base}/", "scope": f"{base}/", "display": "standalone",
                "background_color": tv["bg"], "theme_color": tv["primary"], "description": crop(site.get("tagline") or site["bio"], 120),
                "icons": [{"src": f"{base}/assets/icon-192.png", "sizes": "192x192", "type": "image/png"},
                          {"src": f"{base}/assets/icon-512.png", "sizes": "512x512", "type": "image/png"},
                          {"src": f"{base}/assets/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]}
    (OUT / "manifest.webmanifest").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    page("sw.js", "sw.js", build_id=build_id)

    print(f"✓ تم البناء: {count(len(published), 'post')}، ومسودات غير منشورة: {len(posts) - len(published)} ← {OUT.relative_to(ROOT)}/")
    if serve:
        serve_local(base)


def archive_data(published, site, now):
    cal = site.get("archiveCalendar", "gregorian")
    years, undated = {}, []
    for p in published:
        d = p["date_obj"]
        if not d:
            undated.append(p); continue
        if cal == "hijri":
            y, m, dd = hijri(d); mname = HIJRI_MONTHS[m - 1]; suffix = "هـ"
            other = fmt_greg(d)
        else:
            y, m, dd = d.year, d.month, d.day; mname = GREG_MONTHS[m - 1]; suffix = "م"
            other = fmt_hijri(d)
        years.setdefault(y, {}).setdefault(m, {"name": mname, "items": []})["items"].append(
            {"p": p, "day": dd, "other": other})
    cur = hijri(now)[0] if cal == "hijri" else now.year
    ys = []
    for y in sorted(years, reverse=True):
        months = [dict(years[y][m], num=m) for m in sorted(years[y], reverse=True)]
        for mo in months:
            mo["items"].sort(key=lambda it: it["p"]["date_obj"], reverse=True)
        ys.append({"y": y, "months": months, "n": sum(len(mo["items"]) for mo in months), "open": y == cur})
    if ys and not any(x["open"] for x in ys):
        ys[0]["open"] = True
    return {"years": ys, "undated": undated, "suffix": "هـ" if cal == "hijri" else "م", "current": cur,
            "total": len(published), "n_article": sum(p["type"] == "article" for p in published),
            "n_pdf": sum(p["type"] == "pdf" and not p["book"] for p in published), "n_book": sum(p["book"] for p in published)}


def serve_local(base):
    import http.server, functools, socketserver, tempfile, os
    tmp = pathlib.Path(tempfile.mkdtemp())
    dest = tmp / base.strip("/") if base else tmp
    dest.parent.mkdir(parents=True, exist_ok=True)
    os.symlink(OUT, dest)
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(tmp))
    with socketserver.TCPServer(("", 8000), h) as s:
        print(f"المعاينة: http://localhost:8000{base}/")
        s.serve_forever()


if __name__ == "__main__":
    build(serve="--serve" in sys.argv)
