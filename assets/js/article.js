// صفحة المقال: شريط التقدّم، والقراءة الهادئة، والنسخ، وبطاقة حالة الواتس
(function () {
  const B = window.Blog, art = document.querySelector(".article");
  if (!art) return;
  const $ = (id) => document.getElementById(id);
  const prose = $("prose");

  // شريط تقدّم القراءة
  const bar = $("progress");
  if (bar && prose) {
    let raf = 0;
    const upd = () => {
      raf = 0;
      const r = prose.getBoundingClientRect(), h = r.height - innerHeight * .6;
      bar.style.width = Math.max(0, Math.min(100, (-r.top + 80) / Math.max(1, h) * 100)) + "%";
    };
    addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(upd); }, { passive: true });
    upd();
  }

  // قراءة هادئة + حجم الخط
  const qb = $("quietBtn"), qbar = $("quietBar");
  if (qb && qbar) {
    qb.hidden = false;
    const sizes = [0.98, 1.06, 1.13, 1.24, 1.36, 1.5];
    let i = Number(B.store.get("blog-fs")); if (!(i >= 0 && i < sizes.length)) i = 2;
    const setFs = () => { document.documentElement.style.setProperty("--fs", sizes[i] + "rem"); B.store.set("blog-fs", String(i)); };
    if (B.store.get("blog-fs")) setFs();
    const quiet = (on) => {
      document.body.classList.toggle("quiet", on); qbar.hidden = !on; qb.setAttribute("aria-pressed", String(on));
      if (on) { setFs(); art.scrollIntoView({ behavior: "smooth" }); }
    };
    qb.addEventListener("click", () => quiet(!document.body.classList.contains("quiet")));
    $("quietExit").addEventListener("click", () => quiet(false));
    $("fsPlus").addEventListener("click", () => { if (i < sizes.length - 1) { i++; setFs(); } });
    $("fsMinus").addEventListener("click", () => { if (i > 0) { i--; setFs(); } });
    addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("quiet")) quiet(false); });
  }

  // نسخ الرابط
  const cb = $("copyBtn");
  if (cb) {
    cb.hidden = false;
    cb.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(art.dataset.url); B.toast("تم نسخ رابط المقال"); }
      catch (e) { prompt("انسخ الرابط:", art.dataset.url); }
    });
  }

  // بطاقة حالة الواتس (للمقال كاملاً، ولكل اقتباس مميز)
  const sb = $("statusBtn");
  if (sb && window.StatusCard) {
    sb.hidden = false;
    sb.addEventListener("click", () => StatusCard.share({ title: art.dataset.title, text: art.dataset.desc, cat: art.dataset.cat, url: art.dataset.url }));
    document.querySelectorAll(".pq-share").forEach((b) => b.addEventListener("click", () =>
      StatusCard.share({ title: art.dataset.title, quote: b.dataset.quote, cat: art.dataset.cat, url: art.dataset.url })));
  } else {
    document.querySelectorAll(".pq-share").forEach((b) => (b.hidden = true));
  }
})();
