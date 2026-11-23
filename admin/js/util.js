// أدوات مساعدة: الهوية والألوان، والروابط اللاتينية، وضغط الصور، وFront Matter.
(function () {
  "use strict";

  // ===== الهوية (نفس قواعد scripts/theme.py) =====
  const PRESETS = {
    literary: { name: "أدبي (عاجي وذهبي)", primary: "#5B3A1E", secondary: "#7A5532", accent: "#C9A45C", bg: "#FAF6EC", soft: "#F1E6CF", ink: "#2E2418" },
    academic: { name: "أكاديمي (كحلي وذهبي)", primary: "#17365D", secondary: "#344F70", accent: "#D9B978", bg: "#F7F3E8", soft: "#DCE5EF", ink: "#1B2A3F" },
    calm: { name: "شخصي هادئ", primary: "#2F5D58", secondary: "#4A7570", accent: "#C8A97E", bg: "#F6F7F4", soft: "#E3ECE8", ink: "#22302E" },
  };
  const okHex = (h) => /^#?[0-9a-f]{6}$/i.test(String(h || "").trim());
  const rgb = (h) => { h = h.trim().replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16)); };
  const hx = (c) => "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
  const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const BLACK = [0, 0, 0], WHITE = [255, 255, 255];

  function resolve(theme) {
    theme = theme || {};
    const base = Object.assign({}, PRESETS[theme.preset] || PRESETS.academic);
    for (const k of Object.keys(theme)) if (okHex(theme[k])) base[k] = theme[k];
    return base;
  }
  function check(theme) {
    const t = resolve(theme), errs = [];
    const c1 = contrast(rgb(t.ink), rgb(t.bg));
    if (c1 < 4.5) errs.push("لون النص غير واضح على الخلفية (التباين " + c1.toFixed(1) + ":1، والمطلوب 4.5:1 على الأقل).");
    const c2 = contrast(WHITE, rgb(t.primary));
    if (c2 < 4.5) errs.push("اللون الأساسي فاتح جداً، والنص الأبيض عليه غير واضح (التباين " + c2.toFixed(1) + ":1).");
    return errs;
  }
  function derive(theme) {
    const t = resolve(theme);
    let P = rgb(t.primary), S = rgb(t.secondary), A = rgb(t.accent), B = rgb(t.bg), I = rgb(t.ink), So = rgb(t.soft);
    for (let i = 0; i < 20 && contrast(WHITE, P) < 5.5; i++) P = mix(P, BLACK, .08);
    for (let i = 0; i < 20 && contrast(WHITE, S) < 4.5; i++) S = mix(S, BLACK, .08);
    for (let i = 0; i < 20 && contrast(I, B) < 9; i++) I = mix(I, BLACK, .12);
    const Pd = mix(P, BLACK, .36);
    for (let i = 0; i < 20 && contrast(A, Pd) < 3.2; i++) A = mix(A, WHITE, .1);
    let At = mix(A, BLACK, .45);
    for (let i = 0; i < 20 && contrast(At, B) < 4.6; i++) At = mix(At, BLACK, .08);
    const c = (x) => x.map(Math.round).join(" ");
    return {
      "primary": hx(P), "primary-rgb": c(P), "primary-d": hx(Pd), "primary-dd": hx(mix(P, BLACK, .55)),
      "secondary": hx(S), "accent": hx(A), "accent-rgb": c(A), "accent-text": hx(At), "accent-soft": hx(mix(B, A, .22)),
      "bg": hx(B), "bg-rgb": c(B), "card": hx(mix(B, WHITE, .72)), "soft": hx(So), "soft-2": hx(mix(So, WHITE, .5)),
      "line": hx(mix(mix(B, A, .22), I, .05)), "line-2": hx(mix(mix(B, So, .6), I, .08)),
      "ink": hx(I), "ink-rgb": c(I), "muted": hx(mix(I, B, .32)), "head": hx(mix(I, P, .55)),
      "on-primary": "#ffffff", "on-primary-2": hx(mix(B, A, .25)), "shade-rgb": c(mix(P, BLACK, .55)),
    };
  }
  function applyVars(el, theme) {
    const v = derive(theme);
    for (const k of Object.keys(v)) el.style.setProperty("--t-" + k, v[k]);
  }

  // ===== رابط لاتيني من العنوان =====
  const MAP = { "ا": "a", "أ": "a", "إ": "e", "آ": "a", "ٱ": "a", "ب": "b", "ت": "t", "ث": "th", "ج": "j", "ح": "h", "خ": "kh", "د": "d", "ذ": "th",
    "ر": "r", "ز": "z", "س": "s", "ش": "sh", "ص": "s", "ض": "d", "ط": "t", "ظ": "z", "ع": "a", "غ": "gh", "ف": "f", "ق": "q", "ك": "k", "ل": "l",
    "م": "m", "ن": "n", "ه": "h", "ة": "a", "و": "w", "ؤ": "o", "ي": "y", "ى": "a", "ئ": "e", "ء": "", "٠": "0", "١": "1", "٢": "2", "٣": "3",
    "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9" };
  function slugify(title) {
    let s = String(title || "").replace(/[ً-ٰٟـ]/g, "");
    s = s.split(/\s+/).map((w) => w.replace(/^ال(?=[ء-ي]{2,})/, "al-")).join(" ");
    s = [...s].map((ch) => (MAP[ch] !== undefined ? MAP[ch] : ch)).join("");
    s = s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
    if (s.length > 60) s = s.slice(0, 60).replace(/-[^-]*$/, "");
    return s || "post";
  }
  const validSlug = (s) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s || "");
  const cleanName = (name) => String(name || "").toLowerCase().replace(/\.[a-z0-9]+$/, "").normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "file";

  // ===== ضغط الصور إلى WebP في المتصفح =====
  async function toWebP(file, maxW, maxBytes) {
    const bmp = await createImageBitmap(file);
    let w = bmp.width, h = bmp.height;
    if (w > maxW) { h = Math.round(h * maxW / w); w = maxW; }
    for (let scale = 1; scale > 0.3; scale -= 0.15) {
      const cw = Math.round(w * scale), ch = Math.round(h * scale);
      const cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
      cv.getContext("2d").drawImage(bmp, 0, 0, cw, ch);
      for (let q = 0.86; q >= 0.5; q -= 0.08) {
        const blob = await new Promise((r) => cv.toBlob(r, "image/webp", q));
        if (blob && blob.size <= maxBytes) return { blob, width: cw, height: ch };
      }
    }
    throw new Error("تعذّر ضغط الصورة إلى الحجم المسموح. جرّب صورة أصغر.");
  }
  const blobToB64 = async (blob) => window.GH.bufToB64(await blob.arrayBuffer());

  // ===== Front Matter =====
  const ORDER = ["title", "slug", "type", "file", "book", "category", "topic", "tags", "date", "updated", "cover", "description", "featured", "status"];
  function parsePost(raw) {
    const m = String(raw).replace(/\r\n?/g, "\n").match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
    if (!m) return { meta: {}, body: raw };
    let meta = {};
    try { meta = window.jsyaml.load(m[1], { schema: window.jsyaml.JSON_SCHEMA }) || {}; } catch (e) { meta = {}; }
    return { meta, body: m[2].replace(/^\n+/, "") };
  }
  function yval(v) {
    if (v === null || v === undefined) return '""';
    if (typeof v === "boolean" || typeof v === "number") return String(v);
    if (Array.isArray(v)) return "[" + v.map((x) => JSON.stringify(String(x))).join(", ") + "]";
    if (typeof v === "object") return JSON.stringify(v);
    return JSON.stringify(String(v));
  }
  function buildPost(meta, body) {
    const keys = ORDER.filter((k) => k in meta).concat(Object.keys(meta).filter((k) => !ORDER.includes(k)));
    const fm = keys.filter((k) => !(k === "topic" && !meta.topic) && !(k === "file" && meta.type !== "pdf") && !(k === "book" && meta.type !== "pdf"))
      .map((k) => k + ": " + yval(meta[k])).join("\n");
    return "---\n" + fm + "\n---\n\n" + String(body || "").trim() + "\n";
  }

  // ===== التاريخ بتوقيت الرياض =====
  function nowRiyadh() {
    const d = new Date(Date.now() + 3 * 3600 * 1000);
    return d.toISOString().slice(0, 19) + "+03:00";
  }
  const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(String(iso).length <= 10 ? iso + "T12:00:00+03:00" : iso);
    if (isNaN(d)) return String(iso);
    const r = new Date(d.getTime() + 3 * 3600 * 1000);
    return r.getUTCDate() + " " + MONTHS[r.getUTCMonth()] + " " + r.getUTCFullYear();
  }
  function fmtAgo(iso) {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 90) return "قبل لحظات";
    if (s < 3600) return "قبل " + Math.round(s / 60) + " دقيقة";
    if (s < 86400) return "قبل " + Math.round(s / 3600) + " ساعة";
    return fmtDate(iso);
  }
  const mb = (n) => n >= 1073741824 ? (n / 1073741824).toFixed(2) + " جيجابايت" : n >= 1048576 ? (n / 1048576).toFixed(1).replace(/\.0$/, "") + " ميجابايت" : Math.max(1, Math.round(n / 1024)) + " كيلوبايت";

  window.U = { PRESETS, resolve, check, derive, applyVars, slugify, validSlug, cleanName, toWebP, blobToB64, parsePost, buildPost, nowRiyadh, fmtDate, fmtAgo, mb, contrast, rgb, okHex };
})();
