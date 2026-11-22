// البحث: MiniSearch على فهرس JSON مختصر، يتجاهل التشكيل والهمزات والتاء المربوطة
(function () {
  const B = window.Blog, q = document.getElementById("q"), out = document.getElementById("sResults"), cnt = document.getElementById("sCount");
  if (!q || !window.MiniSearch) return;
  const norm = (s) => String(s || "").replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/g, "")
    .replace(/[إأآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي").toLowerCase();
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let ms, docs = [];
  const ready = fetch(B.base + "/search-index.json", { cache: "no-store" }).then((r) => r.json()).then((d) => {
    docs = d;
    ms = new MiniSearch({ fields: ["tn", "dn", "bn"], storeFields: ["t", "u", "c", "y", "d", "s"], processTerm: (t) => norm(t),
      searchOptions: { boost: { tn: 3, dn: 1.5 }, prefix: true, fuzzy: 0.15, combineWith: "AND" } });
    ms.addAll(d);
  });
  function render(term) {
    term = term.trim();
    history.replaceState(null, "", term ? "?q=" + encodeURIComponent(term) : location.pathname);
    if (!term) { out.innerHTML = ""; cnt.textContent = ""; return; }
    const res = ms.search(norm(term));
    cnt.textContent = res.length ? res.length + " " + B.plural(res.length, "result") + " لـ «" + term + "»" : "";
    out.innerHTML = res.length ? res.map((r) =>
      '<article class="card' + (r.y === "pdf" ? " is-pdf" : "") + '"><a class="card-link" href="' + esc(r.u) + '"><div class="card-body"><div class="card-meta"><span class="chip">' + esc(r.c) + "</span>" +
      (r.y === "pdf" ? '<span class="chip chip-pdf">PDF</span>' : "") + '</div><h3 dir="auto">' + esc(r.t) + '</h3><p dir="auto">' + esc(r.s) + "</p>" +
      (r.d ? '<div class="card-foot"><span>' + esc(r.d) + "</span></div>" : "") + "</div></a></article>").join("")
      : '<p class="empty">ما فيه نتائج لـ «' + esc(term) + '». جرّب كلمة ثانية.</p>';
  }
  const init = new URLSearchParams(location.search).get("q") || "";
  q.value = init;
  ready.then(() => { render(init); let t; q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => render(q.value), 150); }); })
    .catch(() => { cnt.textContent = "تعذّر تحميل فهرس البحث. حدّث الصفحة."; });
  document.getElementById("sForm").addEventListener("submit", (e) => { e.preventDefault(); ready.then(() => render(q.value)); });
})();
