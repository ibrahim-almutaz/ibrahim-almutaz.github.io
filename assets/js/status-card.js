// «شاركه في حالة الواتس»: بطاقة 1080×1920 بألوان الهوية (من القالب v35، معدّلة للمقالات والاقتباسات)
(function () {
  const W = 1080, H = 1920;
  const v = (n) => getComputedStyle(document.documentElement).getPropertyValue("--t-" + n).trim();

  function lines(ctx, text, maxW, maxLines) {
    const words = String(text || "").replace(/\s+/g, " ").trim().split(" ");
    const out = []; let cur = "";
    for (const w of words) {
      const t = cur ? cur + " " + w : w;
      if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { out.push(cur); cur = w; }
    }
    if (cur) out.push(cur);
    if (out.length > maxLines) {
      out.length = maxLines; let last = out[maxLines - 1];
      while (ctx.measureText(last + "…").width > maxW && last.includes(" ")) last = last.slice(0, last.lastIndexOf(" "));
      out[maxLines - 1] = last + "…";
    }
    return out;
  }

  function star(ctx, x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 16; i++) { const a = Math.PI / 8 * i - Math.PI / 2, rr = i % 2 ? r * .38 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath(); ctx.stroke();
  }

  async function draw(o) {
    try { await Promise.all(["700 80px Amiri", "400 40px Amiri", "500 36px Plex", "400 36px Plex"].map((f) => document.fonts.load(f, "مدونة"))); } catch (e) {}
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d"), P = v("primary"), Pd = v("primary-dd"), A = v("accent"), Bg = v("bg"), On2 = v("on-primary-2");
    const g = x.createLinearGradient(0, 0, W * .4, H); g.addColorStop(0, P); g.addColorStop(1, Pd);
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    // زخرفة
    x.strokeStyle = A; x.globalAlpha = .13; x.lineWidth = 2;
    for (let i = 0; i < 7; i++) for (let j = 0; j < 12; j++) star(x, 80 + i * 160 + (j % 2) * 80, 80 + j * 160, 34);
    x.globalAlpha = 1;
    // إطار
    x.strokeStyle = A; x.lineWidth = 3; x.strokeRect(60, 60, W - 120, H - 120);
    x.lineWidth = 1; x.globalAlpha = .5; x.strokeRect(78, 78, W - 156, H - 156); x.globalAlpha = 1;
    x.direction = "rtl"; x.textAlign = "center"; x.textBaseline = "alphabetic";
    // الرأس
    x.fillStyle = A; x.font = "700 64px Amiri"; x.fillText(document.querySelector(".brand-txt b").textContent, W / 2, 230);
    x.fillStyle = On2; x.font = "500 34px Plex"; x.fillText(document.querySelector(".brand-txt small").textContent, W / 2, 290);
    x.fillStyle = A; x.fillRect(W / 2 - 60, 336, 120, 4);
    let y;
    if (o.quote) {
      x.font = "700 220px Amiri"; x.fillStyle = A; x.globalAlpha = .9; x.fillText("”", W / 2, 640); x.globalAlpha = 1;
      x.font = "700 66px Amiri"; x.fillStyle = v("on-primary");
      const L = lines(x, o.quote, W - 260, 9); y = 760 + (9 - L.length) * 30;
      L.forEach((l) => { x.fillText(l, W / 2, y); y += 112; });
      x.font = "500 34px Plex"; x.fillStyle = On2;
      lines(x, "من مقال: " + o.title, W - 260, 2).forEach((l) => { y += 20; x.fillText(l, W / 2, y + 30); y += 34; });
    } else {
      x.font = "500 38px Plex"; x.fillStyle = A; x.fillText(o.cat || "", W / 2, 520);
      x.font = "700 84px Amiri"; x.fillStyle = v("on-primary");
      const L = lines(x, o.title, W - 240, 5); y = 680 + (5 - L.length) * 40;
      L.forEach((l) => { x.fillText(l, W / 2, y); y += 140; });
      x.font = "400 40px Plex"; x.fillStyle = On2; y += 40;
      lines(x, o.text, W - 280, 5).forEach((l) => { x.fillText(l, W / 2, y); y += 70; });
    }
    // التذييل
    x.fillStyle = A; x.beginPath(); x.roundRect ? x.roundRect(W / 2 - 250, H - 330, 500, 96, 48) : x.rect(W / 2 - 250, H - 330, 500, 96); x.fill();
    x.fillStyle = Pd; x.font = "700 44px Plex"; x.fillText("اقرأ المقال كاملاً", W / 2, H - 267);
    x.direction = "ltr"; x.fillStyle = On2; x.font = "400 30px Plex";
    x.fillText(o.url.replace(/^https?:\/\//, "").replace(/\/$/, ""), W / 2, H - 170);
    return c;
  }

  let modal;
  function ui() {
    if (modal) return modal;
    modal = document.createElement("div");
    modal.className = "sc-modal"; modal.setAttribute("role", "dialog"); modal.setAttribute("aria-modal", "true"); modal.setAttribute("aria-label", "بطاقة حالة الواتس");
    modal.innerHTML = '<div class="sc-box"><div class="sc-head"><b>شاركه في حالة الواتس</b><button type="button" class="sc-x" aria-label="إغلاق">✕</button></div>' +
      '<div class="sc-prev"><img alt="معاينة البطاقة"></div><p class="sc-note"></p>' +
      '<div class="sc-acts"><button type="button" class="btn sc-share" hidden>مشاركة</button><button type="button" class="btn btn-ghost sc-dl">تنزيل الصورة</button></div></div>';
    document.body.appendChild(modal);
    const close = () => { modal.hidden = true; };
    modal.querySelector(".sc-x").onclick = close;
    modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
    addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    return modal;
  }

  async function share(o) {
    const m = ui(); m.hidden = false;
    const img = m.querySelector("img"), note = m.querySelector(".sc-note");
    note.textContent = "جارٍ تجهيز البطاقة…"; img.removeAttribute("src");
    const c = await draw(o);
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    const url = URL.createObjectURL(blob); img.src = url;
    const file = new File([blob], "status.png", { type: "image/png" });
    const canShare = navigator.canShare && navigator.canShare({ files: [file] });
    const sh = m.querySelector(".sc-share"); sh.hidden = !canShare;
    note.textContent = canShare ? "اضغط «مشاركة» واختر واتساب ← حالتي. والرابط ينسخ تلقائياً عشان تلصقه معها." : "نزّل الصورة وأضفها في حالة الواتس، والرابط ينسخ تلقائياً عشان تلصقه معها.";
    const copy = () => navigator.clipboard && navigator.clipboard.writeText(o.url).catch(() => {});
    sh.onclick = async () => { copy(); try { await navigator.share({ files: [file], text: o.url }); } catch (e) {} };
    m.querySelector(".sc-dl").onclick = () => { copy(); const a = document.createElement("a"); a.href = url; a.download = "status.png"; a.click(); };
  }
  window.StatusCard = { share, draw };
})();
