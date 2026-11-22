"""الهوية اللونية: من 4 إلى 6 ألوان تُشتق منها كل متغيرات --t-* (نفس قاعدة القالب: لا لون ثابت في CSS).
نسخة Python من deriveTheme في القالب، مع ضمان وضوح النص العربي."""

PRESETS = {
    "literary": {"name": "أدبي (عاجي وذهبي)", "primary": "#5B3A1E", "secondary": "#7A5532", "accent": "#C9A45C", "bg": "#FAF6EC", "soft": "#F1E6CF", "ink": "#2E2418"},
    "academic": {"name": "أكاديمي (كحلي وذهبي)", "primary": "#17365D", "secondary": "#344F70", "accent": "#D9B978", "bg": "#F7F3E8", "soft": "#DCE5EF", "ink": "#1B2A3F"},
    "calm": {"name": "شخصي هادئ", "primary": "#2F5D58", "secondary": "#4A7570", "accent": "#C8A97E", "bg": "#F6F7F4", "soft": "#E3ECE8", "ink": "#22302E"},
}

BLACK, WHITE = (0, 0, 0), (255, 255, 255)


def ok(h):
    return isinstance(h, str) and len(h.strip().lstrip("#")) == 6 and all(c in "0123456789abcdefABCDEF" for c in h.strip().lstrip("#"))


def rgb(h):
    h = h.strip().lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def hx(c):
    return "#" + "".join(f"{max(0, min(255, round(v))):02x}" for v in c)


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def lum(c):
    def f(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])


def contrast(a, b):
    x, y = lum(a), lum(b)
    return (max(x, y) + 0.05) / (min(x, y) + 0.05)


def resolve(theme):
    theme = dict(theme or {})
    base = dict(PRESETS.get(theme.get("preset"), PRESETS["academic"]))
    base.update({k: v for k, v in theme.items() if ok(v)})
    return base


def check(theme):
    """أخطاء الوضوح بالعربي (تباين النص على الخلفية ≥ 4.5:1)."""
    t = resolve(theme)
    errs = []
    if contrast(rgb(t["ink"]), rgb(t["bg"])) < 4.5:
        errs.append(f"لون النص {t['ink']} غير واضح على الخلفية {t['bg']} (التباين أقل من 4.5:1)")
    if contrast(WHITE, rgb(t["primary"])) < 4.5:
        errs.append(f"اللون الأساسي {t['primary']} فاتح جداً، والنص الأبيض عليه غير واضح")
    return errs


def derive(theme):
    t = resolve(theme)
    P, S, A, B, I, So = (rgb(t[k]) for k in ("primary", "secondary", "accent", "bg", "ink", "soft"))
    for _ in range(20):
        if contrast(WHITE, P) >= 5.5: break
        P = mix(P, BLACK, .08)
    for _ in range(20):
        if contrast(WHITE, S) >= 4.5: break
        S = mix(S, BLACK, .08)
    for _ in range(20):
        if contrast(I, B) >= 9: break
        I = mix(I, BLACK, .12)
    Pd = mix(P, BLACK, .36)
    for _ in range(20):
        if contrast(A, Pd) >= 3.2: break
        A = mix(A, WHITE, .1)
    At = mix(A, BLACK, .45)  # نص مميز (ذهبي غامق) على الخلفية الفاتحة
    for _ in range(20):
        if contrast(At, B) >= 4.6: break
        At = mix(At, BLACK, .08)
    card = mix(B, WHITE, .72)
    c = lambda x: " ".join(str(round(v)) for v in x)
    v = {
        "primary": hx(P), "primary-rgb": c(P), "primary-d": hx(Pd), "primary-dd": hx(mix(P, BLACK, .55)),
        "secondary": hx(S), "accent": hx(A), "accent-rgb": c(A), "accent-text": hx(At), "accent-soft": hx(mix(B, A, .22)),
        "bg": hx(B), "bg-rgb": c(B), "card": hx(card), "soft": hx(So), "soft-2": hx(mix(So, WHITE, .5)),
        "line": hx(mix(mix(B, A, .22), I, .05)), "line-2": hx(mix(mix(B, So, .6), I, .08)),
        "ink": hx(I), "ink-rgb": c(I), "muted": hx(mix(I, B, .32)), "head": hx(mix(I, P, .55)),
        "on-primary": "#ffffff", "on-primary-2": hx(mix(B, A, .25)), "shade-rgb": c(mix(P, BLACK, .55)),
    }
    enc = v["accent"].replace("#", "%23")
    v["pat"] = ("url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='84' height='84' viewBox='0 0 84 84'%3E"
                f"%3Cg fill='none' stroke='{enc}' stroke-width='.7' stroke-opacity='.22'%3E%3Cpath d='M42 18l7 17 17 7-17 7-7 17-7-17-17-7 17-7z'/%3E"
                "%3Crect x='27' y='27' width='30' height='30' transform='rotate(45 42 42)'/%3E%3Ccircle cx='42' cy='42' r='5'/%3E"
                "%3Cpath d='M0 0l12 12M84 0L72 12M0 84l12-12M84 84L72 72'/%3E%3C/g%3E%3C/svg%3E\")")
    return v


def css(theme):
    v = derive(theme)
    return ":root{" + ";".join(f"--t-{k}:{val}" for k, val in v.items()) + "}"
