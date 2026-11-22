"""صور المشاركة (1200×630) والأيقونات — تُرسم بـ Pillow بخط Amiri وألوان الهوية."""
import pathlib
from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONTS = ROOT / "assets/fonts"
AMIRI_B = str(FONTS / "amiri-arabic-700-normal.woff2")
AMIRI = str(FONTS / "amiri-arabic-400-normal.woff2")
PLEX = str(FONTS / "ibm-plex-sans-arabic-arabic-500-normal.woff2")


def rgb(h):
    h = h.lstrip("#"); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def font(path, size):
    return ImageFont.truetype(path, size, layout_engine=ImageFont.Layout.RAQM)


def tw(draw, s, f):
    b = draw.textbbox((0, 0), s, font=f, direction="rtl", language="ar")
    return b[2] - b[0]


def wrap(draw, text, f, width, max_lines):
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if tw(draw, t, f) <= width or not cur:
            cur = t
        else:
            lines.append(cur); cur = w
    if cur: lines.append(cur)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        last = lines[-1]
        while tw(draw, last + "…", f) > width and " " in last:
            last = last.rsplit(" ", 1)[0]
        lines[-1] = last + "…"
    return lines


def text_r(draw, x_right, y, s, f, fill):
    """نص عربي محاذى لليمين عند x_right"""
    draw.text((x_right - tw(draw, s, f), y), s, font=f, fill=fill, direction="rtl", language="ar")


def frame(tv):
    W, H = 1200, 630
    im = Image.new("RGB", (W, H), rgb(tv["primary"]))
    d = ImageDraw.Draw(im)
    acc = rgb(tv["accent"])
    # زخرفة خفيفة: نجمة ثمانية ومعيّنات بلون المميز
    for gx in range(-40, W + 84, 84):
        for gy in range(-40, H + 84, 84):
            cx, cy = gx + 42, gy + 42
            d.polygon([(cx, cy - 22), (cx + 6, cy - 6), (cx + 22, cy), (cx + 6, cy + 6), (cx, cy + 22), (cx - 6, cy + 6), (cx - 22, cy), (cx - 6, cy - 6)],
                      outline=tuple(int(a * .16 + p * .84) for a, p in zip(acc, rgb(tv["primary"]))))
    # لوح داخلي
    d.rounded_rectangle((44, 44, W - 44, H - 44), radius=26, fill=rgb(tv["primary-d"]), outline=acc, width=2)
    d.rectangle((W - 44 - 10, 110, W - 44, H - 110), fill=acc)
    return im, d


def post_image(p, site, tv, out):
    out.parent.mkdir(parents=True, exist_ok=True)
    im, d = frame(tv)
    acc, bg = rgb(tv["accent"]), rgb(tv["bg"])
    R = 1200 - 110
    kicker = ("ملف PDF • " if p["type"] == "pdf" else "") + p["cat"]["name"]
    text_r(d, R, 92, kicker, font(PLEX, 30), acc)
    f = font(AMIRI_B, 66)
    lines = wrap(d, p["title"], f, 1200 - 220, 3)
    y = 160 + (3 - len(lines)) * 30
    for ln in lines:
        text_r(d, R, y, ln, f, (255, 255, 255)); y += 100
    d.line((110, 488, R, 488), fill=tuple(int(a * .45 + b * .55) for a, b in zip(acc, rgb(tv["primary-d"]))), width=2)
    text_r(d, R, 506, site["title"], font(AMIRI_B, 38), acc)
    au = font(PLEX, 28)
    d.text((110, 516), site["author"], font=au, fill=bg, direction="rtl", language="ar")
    im.save(out, "JPEG", quality=86, optimize=True, progressive=True)


def site_image(site, tv, out):
    out.parent.mkdir(parents=True, exist_ok=True)
    im, d = frame(tv)
    acc, bg = rgb(tv["accent"]), rgb(tv["bg"])
    R = 1200 - 110
    text_r(d, R, 130, site["title"], font(AMIRI_B, 96), (255, 255, 255))
    text_r(d, R, 285, site["author"], font(AMIRI_B, 48), acc)
    f = font(PLEX, 30)
    for i, ln in enumerate(wrap(d, site.get("tagline") or "", f, 1200 - 220, 2)):
        text_r(d, R, 400 + i * 52, ln, f, bg)
    im.save(out, "JPEG", quality=86, optimize=True, progressive=True)


def mark(size, tv, scale=.62, rounded=False):
    """أيقونة: حرف «م» بخط Amiri على اللون الأساسي، بإطار ذهبي"""
    S = size * 4
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if rounded:
        d.rounded_rectangle((0, 0, S - 1, S - 1), radius=S // 5, fill=rgb(tv["primary"]))
    else:
        d.rectangle((0, 0, S, S), fill=rgb(tv["primary"]))
    acc = rgb(tv["accent"])
    inset = S * (1 - scale) / 2
    d.ellipse((inset, inset, S - inset, S - inset), outline=acc, width=max(2, S // 60))
    f = font(AMIRI_B, int(S * scale * .78))
    b = d.textbbox((0, 0), "م", font=f, direction="rtl", language="ar")
    d.text(((S - (b[2] - b[0])) / 2 - b[0], (S - (b[3] - b[1])) / 2 - b[1] - S * .02), "م", font=f, fill=acc, direction="rtl", language="ar")
    return im.resize((size, size), Image.LANCZOS)


def icons(site, tv, outdir):
    outdir.mkdir(parents=True, exist_ok=True)
    mark(192, tv).save(outdir / "icon-192.png")
    mark(512, tv).save(outdir / "icon-512.png")
    mark(512, tv, scale=.5).save(outdir / "icon-maskable-512.png")
    mark(180, tv, scale=.66).save(outdir / "apple-touch-icon.png")
    mark(32, tv, scale=.86, rounded=True).save(outdir / "favicon-32.png")
