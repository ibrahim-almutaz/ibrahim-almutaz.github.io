// عارض PDF: مكتبة PDF.js ما تتحمّل إلا لما يضغط الزائر «عرض الملف». زر التحميل يشتغل دائماً حتى لو فشل العارض.
(function () {
  const box = document.getElementById("pdfBox"); if (!box) return;
  const openB = document.getElementById("pdfOpen"), fullB = document.getElementById("pdfFull");
  const view = document.getElementById("pdfView"), status = document.getElementById("pdfStatus");
  openB.hidden = false;
  let started = false;
  openB.addEventListener("click", async () => {
    view.hidden = false;
    if (view.requestFullscreen) fullB.hidden = false;
    openB.hidden = true;
    if (started) return; started = true;
    try {
      const lib = await import(box.dataset.lib);
      lib.GlobalWorkerOptions.workerSrc = box.dataset.worker;
      const pdf = await lib.getDocument({ url: box.dataset.file, isEvalSupported: false, disableFontFace: true, useSystemFonts: false }).promise;
      status.remove();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const io = new IntersectionObserver((es) => es.forEach(async (e) => {
        if (!e.isIntersecting || e.target.dataset.done) return;
        e.target.dataset.done = 1; io.unobserve(e.target);
        const page = await pdf.getPage(Number(e.target.dataset.p));
        const w = Math.min(view.clientWidth - 28, 900), v0 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: (w / v0.width) * dpr });
        e.target.width = vp.width; e.target.height = vp.height; e.target.style.width = w + "px";
        await page.render({ canvasContext: e.target.getContext("2d"), viewport: vp }).promise;
      }), { root: view, rootMargin: "600px 0px" });
      const first = await pdf.getPage(1), r = first.getViewport({ scale: 1 });
      for (let i = 1; i <= pdf.numPages; i++) {
        const c = document.createElement("canvas"); c.dataset.p = i;
        c.setAttribute("aria-label", "صفحة " + i + " من " + pdf.numPages);
        const w = Math.min(view.clientWidth - 28, 900); c.style.width = w + "px"; c.style.aspectRatio = r.width + "/" + r.height;
        view.appendChild(c); io.observe(c);
      }
    } catch (err) {
      status.innerHTML = 'تعذّر عرض الملف هنا. <a href="' + box.dataset.file + '" download>حمّل الملف</a> وافتحه على جهازك.';
    }
  });
  fullB.addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen(); else view.requestFullscreen().catch(() => {});
  });
  document.addEventListener("fullscreenchange", () => { fullB.textContent = document.fullscreenElement ? "خروج من ملء الشاشة" : "ملء الشاشة"; });
})();
