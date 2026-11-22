// أدوات عامة لكل الصفحات (الموقع يشتغل بدونها؛ هذه تحسينات فقط)
(function () {
  const base = document.body.dataset.base || "";
  document.documentElement.classList.add("js");
  // تثبيت كتطبيق (PWA)
  if ("serviceWorker" in navigator && !/^(localhost|127\.)/.test(location.hostname)) {
    addEventListener("load", () => navigator.serviceWorker.register(base + "/sw.js", { scope: base + "/" }).catch(() => {}));
  }
  // إغلاق القائمة بعد الضغط على رابط (الجوال)
  const t = document.getElementById("navToggle");
  document.querySelectorAll(".nav a").forEach((a) => a.addEventListener("click", () => { if (t) t.checked = false; }));

  // صياغة الأعداد بالعربية: منشوران / 3 منشورات / 11 منشوراً
  const WORDS = { post: ["منشور", "منشوران", "منشورات", "منشوراً", "منشور"], result: ["نتيجة", "نتيجتان", "نتائج", "نتيجة", "نتيجة"] };
  function plural(n, w) {
    const f = WORDS[w] || w; n = Math.abs(Math.round(Number(n) || 0)); const m = n % 100;
    if (n === 1) return f[0]; if (n === 2) return f[1];
    if (n >= 100 && m <= 2) return f[4]; if (m >= 11) return f[3]; return f[2];
  }
  function toast(msg) {
    let el = document.getElementById("toast");
    if (!el) { el = document.createElement("div"); el.id = "toast"; el.className = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
    el.textContent = msg; el.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (el.hidden = true), 3200);
  }
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };

  // الأرشيف: شريط السنوات + الفلتر
  const years = document.getElementById("years");
  if (years) {
    const on = years.querySelector(".yr.on");
    if (on) years.scrollLeft = on.offsetLeft - years.clientWidth / 2 + on.clientWidth / 2;
    const mark = (id) => years.querySelectorAll(".yr").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + id));
    years.addEventListener("click", (e) => {
      const a = e.target.closest(".yr"); if (!a) return;
      const d = document.getElementById(a.getAttribute("href").slice(1)); if (d) d.open = true;
      mark(a.getAttribute("href").slice(1));
    });
    if (location.hash) { const d = document.getElementById(location.hash.slice(1)); if (d && d.tagName === "DETAILS") { d.open = true; mark(d.id); } }
    document.querySelectorAll(".a-filter button").forEach((b) => b.addEventListener("click", () => {
      const f = b.dataset.f;
      document.querySelectorAll(".a-filter button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      document.querySelectorAll("#arch li[data-t]").forEach((li) => li.classList.toggle("off", f !== "all" && li.dataset.t !== f));
      document.querySelectorAll("#arch details").forEach((d) => { d.hidden = !d.querySelector("li[data-t]:not(.off)"); });
    }));
  }
  window.Blog = { base, plural, toast, store };
})();
