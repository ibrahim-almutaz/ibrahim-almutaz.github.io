// لوحة تحكم المدونة — كل حفظ = commit واحد برسالة عربية واضحة، ثم يُبنى الموقع وينشر تلقائياً.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const S = GH.state;
  const App = { cfg: {}, site: {}, cats: [], posts: [], tree: [], pending: new Map(), cur: null, quill: null, siteSha: "" };
  window.App = App;

  // ===== أدوات الواجهة =====
  function toast(msg, ms) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms || 3500);
  }
  function say(id, kind, msg) { const el = $(id); el.className = "msg " + (kind || ""); el.textContent = msg || ""; }
  function busy(on, msg) { $("busy").hidden = !on; if (msg) $("busyMsg").textContent = msg; }
  function dialog(title, bodyHtml, actions) {
    return new Promise((resolve) => {
      const d = $("dlg");
      $("dlgTitle").textContent = title;
      $("dlgBody").innerHTML = bodyHtml || "";
      const acts = $("dlgActs"); acts.innerHTML = "";
      (actions || [{ label: "حسناً", value: true }]).forEach((a) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "btn " + (a.cls || ""); b.textContent = a.label;
        b.onclick = () => { d.close(); resolve(a.value); };
        acts.appendChild(b);
      });
      d.onclose = () => resolve(d.returnValue === "" ? null : null);
      d.oncancel = () => resolve(null);
      d.showModal();
    });
  }
  const confirmBox = (title, text, ok, danger) => dialog(title, "<p>" + text + "</p>",
    [{ label: "إلغاء", value: false, cls: "btn-ghost" }, { label: ok || "تأكيد", value: true, cls: danger ? "btn-danger" : "" }]);
  const rawUrl = (p) => "https://raw.githubusercontent.com/" + S.owner + "/" + S.repo + "/" + S.branch + p;
  const srcFor = (p) => (App.pending.has(p) ? App.pending.get(p).url : rawUrl(p));
  const siteUrl = (path) => (App.cfg.siteUrl || "").replace(/\/$/, "") + (path || "/");

  // ===== الإعداد والدخول =====
  async function init() {
    try { App.cfg = await (await fetch("config.json", { cache: "no-store" })).json(); } catch (e) { App.cfg = {}; }
    if (!App.cfg.owner) {
      const host = location.hostname.split(".")[0], seg = location.pathname.split("/").filter(Boolean)[0];
      App.cfg.owner = host; App.cfg.repo = seg && seg !== "admin" ? seg : location.hostname;
      App.cfg.siteUrl = location.origin + (seg && seg !== "admin" ? "/" + seg : "");
    }
    $("repoLine").textContent = "المستودع: " + App.cfg.owner + "/" + App.cfg.repo;
    $("viewSite").href = siteUrl("/");
    // رابط إنشاء المفتاح معبّأ مسبقاً (الاسم والمدة والصلاحية)
    $("tokenLink").href = "https://github.com/settings/personal-access-tokens/new?" + new URLSearchParams({
      name: "لوحة المدونة", description: "مفتاح لوحة تحكم المدونة (" + App.cfg.owner + "/" + App.cfg.repo + ")",
      target_name: App.cfg.owner, expires_in: "365", contents: "write" }).toString();
    document.querySelectorAll(".repo-name").forEach((e) => (e.textContent = App.cfg.owner + "/" + App.cfg.repo));
    const saved = GH.saved();
    if (saved) { $("loginView").hidden = true; await login(saved, null, true); }
    else $("loginView").hidden = false;
  }

  async function login(token, remember, silent) {
    busy(true, "جارٍ الدخول والتحقق من الصلاحية…");
    try {
      await GH.connect(App.cfg.owner, App.cfg.repo, token.trim());
      if (remember !== null) GH.remember(token.trim(), remember);
      await loadAll();
      $("loginView").hidden = true; $("appView").hidden = false;
      showExpiry();
      showTab("posts");
    } catch (e) {
      GH.logout();
      $("appView").hidden = true; $("loginView").hidden = false;
      say("loginMsg", "err", e.message);
    } finally { busy(false); }
  }

  function showExpiry() {
    const note = $("expiryNote");
    if (!S.expires) { note.hidden = true; return; }
    const d = new Date(S.expires.replace(" UTC", "Z").replace(" ", "T"));
    const days = Math.ceil((d - Date.now()) / 86400000);
    $("logoutBtn").title = "ينتهي المفتاح في " + U.fmtDate(d.toISOString());
    if (isNaN(days) || days > 14) { note.hidden = true; return; }
    note.hidden = false;
    note.textContent = days <= 0 ? "انتهت صلاحية مفتاح الدخول. أنشئ مفتاحاً جديداً من GitHub."
      : "تنبيه: مفتاح الدخول ينتهي بعد " + days + " يوم (" + U.fmtDate(d.toISOString()) + "). أنشئ مفتاحاً جديداً قبل انتهائه.";
  }

  async function loadAll() {
    const [site, cats, list, tree] = await Promise.all([
      GH.readJSON("data/site.json"), GH.readJSON("data/categories.json"), GH.list("content/posts"), GH.tree()]);
    App.site = site; App.cats = cats; App.tree = tree;
    U.applyVars(document.documentElement, site.theme);
    $("siteName").textContent = site.title || "المدونة";
    const files = list.filter((f) => f.type === "file" && /\.md$/.test(f.name));
    const out = [];
    for (let i = 0; i < files.length; i += 6) {
      const chunk = await Promise.all(files.slice(i, i + 6).map(async (f) => {
        const raw = await GH.readText(f.path);
        const { meta, body } = U.parsePost(raw);
        return { path: f.path, sha: f.sha, meta, body };
      }));
      out.push(...chunk);
    }
    App.posts = out;
    renderSpace();
  }

  // ===== المساحة =====
  function treeBytes() { return App.tree.reduce((s, x) => s + (x.type === "blob" ? x.size || 0 : 0), 0); }
  function renderSpace() {
    const used = treeBytes(), LIM = 1024 * 1048576, pct = Math.min(100, used / LIM * 100);
    $("space").hidden = false;
    $("spUsed").textContent = U.mb(used) + " (" + Math.round(pct) + "٪)";
    $("spFree").textContent = "المتبقي تقريباً: " + U.mb(Math.max(0, LIM - used));
    $("spBar").style.width = pct.toFixed(1) + "%";
    $("space").className = "space" + (used >= 950 * 1048576 ? " bad" : used >= 800 * 1048576 ? " warn" : "");
    say("spMsg", used >= 950 * 1048576 ? "err" : "info",
      used >= 950 * 1048576 ? "المساحة قاربت على الامتلاء. تواصل مع المصمم قبل رفع ملفات جديدة." :
      used >= 800 * 1048576 ? "تجاوزت المدونة 800 ميجابايت. الموقع يعمل طبيعياً، ويُفضّل التواصل مع المصمم للتخطيط للتوسعة." : "");
  }

  // ===== التبويبات =====
  function showTab(tab) {
    document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab || (tab === "edit" && false)));
    document.querySelectorAll(".view").forEach((v) => (v.hidden = true));
    if (tab === "posts") { $("v-posts").hidden = false; renderPosts(); }
    else if (tab === "new") { openEditor(null); }
    else if (tab === "cats") { $("v-cats").hidden = false; renderCats(); }
    else if (tab === "theme") { $("v-theme").hidden = false; renderTheme(); }
    else if (tab === "settings") { $("v-settings").hidden = false; renderSettings(); }
    else if (tab === "history") { $("v-history").hidden = false; renderHistory(); }
    window.scrollTo(0, 0);
  }

  // ===== قائمة المنشورات =====
  const catName = (slug) => (App.cats.find((c) => c.slug === slug) || {}).name || slug;
  const topicName = (cat, t) => ((App.cats.find((c) => c.slug === cat) || {}).topics || []).find((x) => x.slug === t);
  function sortKey(p) { return String(p.meta.date || p.meta.updated || "0000"); }
  function renderPosts() {
    const sel = $("pCat"), v = sel.value;
    sel.innerHTML = '<option value="">كل الأقسام</option>' + App.cats.map((c) => '<option value="' + esc(c.slug) + '">' + esc(c.name) + "</option>").join("");
    sel.value = v;
    const q = $("pSearch").value.trim(), st = $("pStatus").value, cat = sel.value;
    const list = App.posts.filter((p) => (!q || String(p.meta.title || "").includes(q)) && (!st || p.meta.status === st) && (!cat || p.meta.category === cat))
      .sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
    $("pCount").textContent = list.length + " من " + App.posts.length + " منشور";
    $("pList").innerHTML = list.length ? list.map((p) => {
      const m = p.meta, tp = topicName(m.category, m.topic);
      return '<li class="pitem"><div class="pi-main"><b dir="auto">' + esc(m.title) + '</b><div class="pi-meta">' +
        (m.status === "draft" ? '<span class="badge draft">مسودة</span>' : '<span class="badge ok">منشور</span>') +
        (m.featured ? '<span class="badge star">مثبّت</span>' : "") + (m.type === "pdf" ? '<span class="badge pdf">PDF</span>' : "") +
        "<span>" + esc(catName(m.category)) + (tp ? " ← " + esc(tp.name) : "") + "</span>" +
        "<span>" + (m.date ? esc(U.fmtDate(m.date)) : "بدون تاريخ") + "</span></div></div>" +
        '<div class="pi-acts"><button type="button" class="btn btn-sm" data-edit="' + esc(p.path) + '">تعديل</button>' +
        (m.status === "published" ? '<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="' + esc(siteUrl("/articles/" + m.slug + "/")) + '">عرض</a>' : "") +
        "</div></li>";
    }).join("") : '<li class="empty">لا توجد منشورات مطابقة.</li>';
  }

  // ===== المحرر =====
  function setupQuill() {
    if (App.quill) return;
    Conv.registerBlots(Quill);
    App.quill = new Quill("#editor", {
      theme: "snow", placeholder: "اكتب هنا…",
      modules: { toolbar: { container: "#toolbar" } },
      formats: ["header", "bold", "italic", "list", "blockquote", "link", "divider", "figure", "pullquote"],
    });
    const q = App.quill;
    $("tbPull").onclick = () => { const r = q.getSelection(true); const f = q.getFormat(r); q.formatLine(r.index, r.length || 1, "pullquote", !f.pullquote, "user"); };
    $("tbHr").onclick = () => { const r = q.getSelection(true); q.insertEmbed(r.index, "divider", true, "user"); q.setSelection(r.index + 1, 0); };
    $("tbImg").onclick = () => insertFigure();
    q.root.setAttribute("dir", "rtl");
  }

  function currentType() { return document.querySelector(".seg button.on").dataset.type; }
  function setType(t) {
    document.querySelectorAll(".seg button").forEach((b) => { const on = b.dataset.type === t; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); });
    $("pdfBox").hidden = t !== "pdf"; $("bookWrap").hidden = t !== "pdf";
    $("bodyLabel").textContent = t === "pdf" ? "ملخص الملف (يظهر فوق الملف ويفيد محركات البحث)" : "نص المقال";
  }

  function fillCats(sel, val) {
    $(sel).innerHTML = App.cats.map((c) => '<option value="' + esc(c.slug) + '">' + esc(c.name) + "</option>").join("");
    if (val && App.cats.some((c) => c.slug === val)) $(sel).value = val;
  }
  function fillTopics(topic) {
    const c = App.cats.find((x) => x.slug === $("fCat").value) || {};
    const ts = c.topics || [];
    $("topicWrap").hidden = !ts.length;
    $("fTopic").innerHTML = ts.map((t) => '<option value="' + esc(t.slug) + '">' + esc(t.name) + "</option>").join("");
    if (topic && ts.some((t) => t.slug === topic)) $("fTopic").value = topic;
  }

  function openEditor(post) {
    setupQuill();
    document.querySelectorAll(".view").forEach((v) => (v.hidden = true));
    document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === (post ? "posts" : "new")));
    $("v-edit").hidden = false;
    const m = post ? Object.assign({}, post.meta) : { type: "article", status: "draft", tags: [], featured: false };
    App.cur = { post, meta: m, pdfFile: null, cover: m.cover || "", slugTouched: !!post };
    $("edTitle").textContent = post ? "تعديل: " + (m.title || "") : "منشور جديد";
    setType(m.type || "article");
    document.querySelectorAll(".seg button").forEach((b) => (b.disabled = !!post));
    $("fTitle").value = m.title || "";
    $("fSlug").value = m.slug || ""; $("fSlug").hidden = true; $("fSlug").disabled = !!post;
    $("slugEdit").hidden = !!post;
    updateSlugView();
    fillCats("fCat", m.category); fillTopics(m.topic);
    $("fTags").value = (m.tags || []).join("، ");
    $("fDesc").value = m.description || "";
    $("fDate").value = m.date ? String(m.date).slice(0, 10) : "";
    $("fFeatured").checked = !!m.featured; $("fBook").checked = !!m.book;
    $("fPdf").value = ""; $("pdfInfo").textContent = m.file ? "الملف الحالي: " + m.file.split("/").pop() : "لم يُختر ملف";
    $("pdfPick").textContent = m.file ? "استبدال الملف" : "اختيار ملف PDF";
    renderCover();
    App.quill.setContents([]);
    if (post) App.quill.clipboard.dangerouslyPasteHTML(0, Conv.mdToHtml(post.body, srcFor), "silent");
    App.quill.history.clear();
    const pub = m.status === "published";
    $("btnPublish").textContent = post && pub ? "حفظ التعديلات" : "نشر";
    $("btnDraft").hidden = post && pub;
    $("btnUnpublish").hidden = !(post && pub);
    $("btnDelete").hidden = !post; $("btnVersions").hidden = !post;
    $("edState").textContent = post ? (pub ? "الحالة: منشور" : "الحالة: مسودة (غير ظاهرة في الموقع)") : "";
    say("edMsg", "", "");
    window.scrollTo(0, 0);
  }

  function updateSlugView() {
    const c = App.cur; if (!c) return;
    if (!c.slugTouched && !c.post) $("fSlug").value = U.slugify($("fTitle").value);
    $("slugView").textContent = siteUrl("/articles/" + ($("fSlug").value || "…") + "/");
  }

  function renderCover() {
    const c = App.cur.cover, box = $("coverBox");
    box.innerHTML = c ? '<img alt="" src="' + esc(srcFor(c)) + '">' : '<span class="muted">بدون غلاف</span>';
    $("coverDel").hidden = !c;
  }

  async function addImage(file, kind) {
    const isCover = kind === "cover";
    busy(true, "جارٍ ضغط الصورة…");
    try {
      const { blob } = await U.toWebP(file, isCover ? 1600 : 1600, isCover ? 500 * 1024 : 1024 * 1024);
      const base = isCover ? "/images/covers/" : kind === "photo" ? "/images/site/" : "/images/articles/";
      const name = (App.cur && $("fSlug").value ? $("fSlug").value : U.cleanName(file.name)) + "-" + Date.now().toString(36) + ".webp";
      const path = base + name;
      App.pending.set(path, { blob, url: URL.createObjectURL(blob) });
      toast("تم تجهيز الصورة (" + U.mb(blob.size) + "). تُرفع عند الحفظ.");
      return path;
    } catch (e) { toast(e.message || "تعذّر قراءة الصورة."); return ""; }
    finally { busy(false); }
  }

  function libraryImages() {
    return App.tree.filter((x) => x.type === "blob" && /^images\/.*\.(webp|jpe?g|png)$/i.test(x.path)).map((x) => "/" + x.path)
      .concat([...App.pending.keys()]).filter((v, i, a) => a.indexOf(v) === i).reverse();
  }
  async function pickFromLibrary() {
    const imgs = libraryImages();
    if (!imgs.length) { await dialog("الصور السابقة", "<p>لا توجد صور مرفوعة بعد.</p>"); return ""; }
    return new Promise((resolve) => {
      const d = $("dlg");
      $("dlgTitle").textContent = "اختر صورة";
      $("dlgBody").innerHTML = '<div class="lib">' + imgs.map((p) => '<button type="button" data-p="' + esc(p) + '"><img loading="lazy" alt="" src="' + esc(srcFor(p)) + '"></button>').join("") + "</div>";
      $("dlgActs").innerHTML = '<button type="button" class="btn btn-ghost">إلغاء</button>';
      $("dlgActs").firstChild.onclick = () => { d.close(); resolve(""); };
      $("dlgBody").querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => { d.close(); resolve(b.dataset.p); }));
      d.oncancel = () => resolve("");
      d.showModal();
    });
  }
  function chooseFile(accept) {
    return new Promise((resolve) => {
      const inp = document.createElement("input"); inp.type = "file"; inp.accept = accept;
      inp.onchange = () => resolve(inp.files[0] || null); inp.click();
    });
  }

  async function insertFigure() {
    const q = App.quill, range = q.getSelection(true) || { index: q.getLength() };
    const how = await dialog("إضافة صورة", "<p>من أين الصورة؟</p>", [
      { label: "إلغاء", value: null, cls: "btn-ghost" }, { label: "من الصور السابقة", value: "lib", cls: "btn-ghost" }, { label: "رفع صورة جديدة", value: "up" }]);
    if (!how) return;
    let path = "";
    if (how === "up") { const f = await chooseFile("image/*"); if (f) path = await addImage(f, "inline"); }
    else path = await pickFromLibrary();
    if (!path) return;
    const info = await new Promise((resolve) => {
      const d = $("dlg");
      $("dlgTitle").textContent = "تعليق الصورة";
      $("dlgBody").innerHTML = '<img class="dlg-img" alt="" src="' + esc(srcFor(path)) + '"><label for="capIn">التعليق تحت الصورة (اختياري)</label><input id="capIn" type="text"><label for="altIn">وصف مختصر للصورة (لمحركات البحث وقارئ الشاشة)</label><input id="altIn" type="text">';
      $("dlgActs").innerHTML = '<button type="button" class="btn">إدراج</button>';
      $("dlgActs").firstChild.onclick = () => { const v = { caption: $("capIn").value.trim(), alt: $("altIn").value.trim() }; d.close(); resolve(v); };
      d.oncancel = () => resolve({ caption: "", alt: "" });
      d.showModal();
    });
    q.insertEmbed(range.index, "figure", { src: path, alt: info.alt, caption: info.caption, preview: srcFor(path) }, "user");
    q.setSelection(range.index + 1, 0);
  }

  // جمع بيانات المحرر والتحقق منها
  function collect() {
    const c = App.cur, m = Object.assign({}, c.meta);
    m.title = $("fTitle").value.trim();
    m.slug = $("fSlug").value.trim();
    m.type = currentType();
    m.category = $("fCat").value;
    const cat = App.cats.find((x) => x.slug === m.category) || {};
    if ((cat.topics || []).length) m.topic = $("fTopic").value; else delete m.topic;
    m.tags = $("fTags").value.split(/[،,]/).map((t) => t.trim()).filter(Boolean);
    m.description = $("fDesc").value.trim();
    m.featured = $("fFeatured").checked;
    m.cover = c.cover || "";
    if (m.type === "pdf") { m.book = $("fBook").checked; m.file = "/files/pdf/" + m.slug + ".pdf"; }
    const d = $("fDate").value;
    if (d) { if (!m.date || String(m.date).slice(0, 10) !== d) m.date = d; } else m.date = "";
    const body = Conv.htmlToMd(Conv.editorHtml(App.quill));
    const errs = [];
    if (!m.title) errs.push("اكتب عنوان المنشور.");
    if (!U.validSlug(m.slug)) errs.push("الرابط لازم يكون حروفاً لاتينية صغيرة وأرقاماً وشرطة فقط.");
    else if (App.posts.some((p) => p !== c.post && p.meta.slug === m.slug)) errs.push("الرابط «" + m.slug + "» مستخدم لمنشور آخر. غيّره.");
    if (!m.category) errs.push("اختر القسم.");
    if (m.type === "article" && body.trim().length < 2) errs.push("نص المقال فارغ.");
    if (m.type === "pdf" && !c.pdfFile && !(c.post && c.post.meta.file)) errs.push("اختر ملف PDF.");
    return { m, body, errs };
  }

  async function savePost(mode) {
    const c = App.cur;
    const { m, body, errs } = collect();
    if (errs.length) { say("edMsg", "err", errs.join(" ")); return; }
    const wasPublished = c.post && c.post.meta.status === "published";
    if (mode === "publish") m.status = "published";
    else if (mode === "draft" || mode === "unpublish") m.status = "draft";
    if (m.status === "published" && !wasPublished && !m.date) m.date = U.nowRiyadh();
    if (c.post) m.updated = U.nowRiyadh(); else m.updated = "";
    const path = "content/posts/" + m.slug + ".md";
    const text = U.buildPost(m, body);
    const changes = [{ path, text }];
    // الملفات الجديدة (صور مستخدمة فقط + ملف PDF)
    const used = new Set([m.cover].concat((body.match(/\]\((\/images\/[^)\s"]+)/g) || []).map((s) => s.slice(2))));
    for (const [p, v] of App.pending) if (used.has(p)) changes.push({ path: p.slice(1), base64: await U.blobToB64(v.blob) });
    if (m.type === "pdf" && c.pdfFile) changes.push({ path: m.file.slice(1), base64: await U.blobToB64(c.pdfFile) });
    // تثبيت واحد فقط في الرئيسية
    if (m.featured) for (const p of App.posts) if (p !== c.post && p.meta.featured) {
      const pm = Object.assign({}, p.meta, { featured: false });
      changes.push({ path: p.path, text: U.buildPost(pm, p.body), _post: p, _meta: pm });
    }
    const verb = mode === "unpublish" ? "إلغاء نشر" : mode === "draft" ? "حفظ مسودة" : c.post ? "تعديل " + (m.type === "pdf" ? "ملف" : "مقال") : "إضافة " + (m.type === "pdf" ? "ملف PDF" : "مقال");
    busy(true, "جارٍ الحفظ…");
    try {
      const sha = await GH.save(changes, verb + ": " + m.title, (i, n) => $("busyMsg").textContent = "جارٍ رفع الملفات (" + i + " من " + n + ")…");
      // تحديث النسخة المحلية
      for (const ch of changes) if (ch._post) ch._post.meta = ch._meta;
      if (c.post) { c.post.meta = m; c.post.body = body; c.post.path = path; }
      else { c.post = { path, meta: m, body }; App.posts.push(c.post); }
      for (const ch of changes) if (ch.base64) App.tree.push({ path: ch.path, type: "blob", size: Math.round(ch.base64.length * 0.75) });
      for (const p of used) App.pending.delete(p);
      renderSpace();
      trackDeploy(sha, m.status === "published" ? "/articles/" + m.slug + "/" : "");
      toast(m.status === "published" ? "تم الحفظ. سيظهر في المدونة خلال دقيقة إلى دقيقتين." : "تم حفظ المسودة (غير ظاهرة في الموقع).");
      openEditor(c.post);
    } catch (e) { say("edMsg", "err", e.message); }
    finally { busy(false); }
  }

  async function deletePost() {
    const p = App.cur.post; if (!p) return;
    const ok = await confirmBox("حذف المنشور", "سيُحذف «" + esc(p.meta.title) + "» من المدونة" + (p.meta.type === "pdf" ? " مع ملف PDF الخاص به" : "") + ". تقدر تسترجعه لاحقاً من «السجل».", "حذف", true);
    if (!ok) return;
    const changes = [{ path: p.path, delete: true }];
    if (p.meta.type === "pdf" && p.meta.file && App.tree.some((x) => x.path === p.meta.file.slice(1))) changes.push({ path: p.meta.file.slice(1), delete: true });
    busy(true, "جارٍ الحذف…");
    try {
      const sha = await GH.save(changes, "حذف " + (p.meta.type === "pdf" ? "ملف" : "مقال") + ": " + p.meta.title);
      App.posts = App.posts.filter((x) => x !== p);
      App.tree = App.tree.filter((x) => !changes.some((c) => c.path === x.path));
      trackDeploy(sha, "");
      toast("تم الحذف.");
      showTab("posts");
    } catch (e) { say("edMsg", "err", e.message); }
    finally { busy(false); }
  }

  async function showVersions() {
    const p = App.cur.post; if (!p) return;
    busy(true, "جارٍ جلب النسخ السابقة…");
    let list = [];
    try { list = await GH.commits(p.path, 20); } catch (e) { busy(false); toast(e.message); return; }
    busy(false);
    const html = list.length ? '<ul class="vlist">' + list.map((c, i) => '<li><span><b>' + esc(c.commit.message.split("\n")[0]) + "</b><small>" + esc(U.fmtAgo(c.commit.author.date)) + "</small></span>" +
      (i === 0 ? '<em class="muted">الحالية</em>' : '<button type="button" class="btn btn-sm btn-ghost" data-sha="' + c.sha + '">استرجاع هذه النسخة</button>') + "</li>").join("") + "</ul>" : "<p>لا توجد نسخ سابقة.</p>";
    const d = $("dlg");
    $("dlgTitle").textContent = "النسخ السابقة";
    $("dlgBody").innerHTML = html + '<p class="hint">الاسترجاع يضع النسخة في المحرر، ثم تحفظها بزر الحفظ.</p>';
    $("dlgActs").innerHTML = '<button type="button" class="btn btn-ghost">إغلاق</button>';
    $("dlgActs").firstChild.onclick = () => d.close();
    $("dlgBody").querySelectorAll("[data-sha]").forEach((b) => (b.onclick = async () => {
      d.close(); busy(true, "جارٍ جلب النسخة…");
      try {
        const raw = await GH.readText(p.path, b.dataset.sha);
        const { meta, body } = U.parsePost(raw);
        const keep = App.cur.post;
        openEditor({ path: keep.path, sha: keep.sha, meta: Object.assign({}, meta, { status: keep.meta.status, slug: keep.meta.slug }), body });
        App.cur.post = keep;
        $("btnPublish").textContent = keep.meta.status === "published" ? "حفظ التعديلات" : "نشر";
        say("edMsg", "info", "تم تحميل النسخة السابقة في المحرر. راجعها ثم اضغط حفظ لاعتمادها.");
      } catch (e) { toast(e.message); }
      finally { busy(false); }
    }));
    d.showModal();
  }

  // ===== المعاينة =====
  function previewHtml() {
    const doc = new DOMParser().parseFromString("<div>" + Conv.cleanHtml(Conv.editorHtml(App.quill)) + "</div>", "text/html");
    const root = doc.body.firstChild;
    root.querySelectorAll("aside").forEach((a) => { const f = doc.createElement("figure"); f.className = "pull-quote"; const b = doc.createElement("blockquote"); b.innerHTML = a.innerHTML; f.appendChild(b); a.replaceWith(f); });
    root.querySelectorAll("figure:not(.pull-quote)").forEach((f) => { f.className = "art-fig"; const i = f.querySelector("img"); if (i) i.src = srcFor(i.getAttribute("src")); });
    root.querySelectorAll("p,li,h2,h3,blockquote,figcaption").forEach((e) => e.setAttribute("dir", "auto"));
    root.querySelectorAll("a[href]").forEach((a) => { a.target = "_blank"; a.rel = "noopener"; });
    return root.innerHTML;
  }
  function openPreview() {
    const { m } = collect();
    const tp = topicName(m.category, m.topic);
    const data = { title: m.title || "بدون عنوان", cat: catName(m.category), topic: tp ? tp.name : "", type: m.type, author: App.site.author,
                   date: m.date ? U.fmtDate(m.date) : "", tags: m.tags, html: previewHtml(), cover: m.cover ? srcFor(m.cover) : "", theme: App.site.theme,
                   site: App.site.title, desc: m.description };
    try { localStorage.setItem("blog-preview", JSON.stringify(data)); } catch (e) { toast("تعذّرت المعاينة في هذا المتصفح."); return; }
    window.open("preview.html", "_blank", "noopener");
  }

  // ===== حالة النشر =====
  async function trackDeploy(sha, path) {
    const el = $("deploy"); el.hidden = false; el.className = "deploy run"; el.textContent = "جارٍ النشر…";
    const t0 = Date.now(); let run = null;
    while (Date.now() - t0 < 8 * 60000) {
      await new Promise((r) => setTimeout(r, run ? 8000 : 6000));
      try { run = await GH.deployRun(sha); } catch (e) { continue; }
      if (run && run.status === "completed") break;
    }
    if (run && run.conclusion === "success") {
      el.className = "deploy ok";
      el.innerHTML = "نُشر ✓ " + (path ? '<a target="_blank" rel="noopener" href="' + esc(siteUrl(path) + "?v=" + sha.slice(0, 7)) + '">عرض</a>' : "");
      setTimeout(() => { if (el.classList.contains("ok")) el.hidden = true; }, 60000);
    } else if (run && run.status === "completed") {
      const step = await GH.failedStep(run);
      el.className = "deploy err";
      el.textContent = "تعذّر النشر" + (step ? " — الخطوة: «" + step + "»" : "") + ". المحتوى محفوظ، وتقدر تسترجع آخر نسخة من «السجل» أو تتواصل مع المصمم.";
    } else { el.className = "deploy run"; el.textContent = "النشر يأخذ وقتاً أطول من المعتاد… حدّث الصفحة بعد قليل."; }
  }

  // ===== الأقسام =====
  const ICONS = { pen: "قلم", compass: "بوصلة", file: "ملف", book: "كتاب", flask: "بحث علمي", drop: "ماء", school: "تعليم" };
  let catDraft = [];
  function renderCats() {
    catDraft = JSON.parse(JSON.stringify(App.cats));
    drawCats(); say("catMsg", "", "");
  }
  function postsIn(slug, topic) { return App.posts.filter((p) => p.meta.category === slug && (!topic || p.meta.topic === topic)); }
  function drawCats() {
    $("catList").innerHTML = catDraft.map((c, i) => {
      const n = c._new ? 0 : postsIn(c.slug).length;
      return '<div class="cat box" data-i="' + i + '"><div class="cat-row">' +
        '<div class="ord"><button type="button" class="icon" data-up="' + i + '" aria-label="أعلى"' + (i === 0 ? " disabled" : "") + '>▲</button><button type="button" class="icon" data-down="' + i + '" aria-label="أسفل"' + (i === catDraft.length - 1 ? " disabled" : "") + ">▼</button></div>" +
        '<div class="grow"><label>اسم القسم</label><input type="text" data-name="' + i + '" value="' + esc(c.name) + '"></div>' +
        '<div><label>الأيقونة</label><select data-icon="' + i + '">' + Object.keys(ICONS).map((k) => '<option value="' + k + '"' + (c.icon === k ? " selected" : "") + ">" + ICONS[k] + "</option>").join("") + "</select></div>" +
        "</div>" +
        '<div class="cat-meta"><span class="muted">الرابط: <code dir="ltr">' + esc(c.slug) + "</code> • " + n + " منشور</span>" +
        '<label class="check"><input type="checkbox" data-always="' + i + '"' + (c.alwaysShow ? " checked" : "") + "> يظهر في القائمة حتى لو فاضي</label>" +
        (n ? '<span class="move">نقل منشوراته إلى <select data-moveto="' + i + '">' + catDraft.filter((x) => x.slug !== c.slug && !x._new).map((x) => '<option value="' + esc(x.slug) + '">' + esc(x.name) + "</option>").join("") + '</select><button type="button" class="link" data-move="' + i + '">نقل</button></span>'
           : '<button type="button" class="link danger" data-del="' + i + '">حذف القسم</button>') + "</div>" +
        '<details class="topics"' + ((c.topics || []).length ? " open" : "") + "><summary>التصنيفات داخل القسم (" + (c.topics || []).length + ")</summary>" +
        (c.topics || []).map((t, j) => { const tn = c._new ? 0 : postsIn(c.slug, t.slug).length; return '<div class="topic"><input type="text" data-tname="' + i + "," + j + '" value="' + esc(t.name) + '"><span class="muted">' + tn + " منشور</span>" + (tn ? "" : '<button type="button" class="link danger" data-tdel="' + i + "," + j + '">حذف</button>') + "</div>"; }).join("") +
        '<button type="button" class="link" data-tadd="' + i + '">+ تصنيف</button></details></div>';
    }).join("");
  }
  function catEvents() {
    const L = $("catList");
    L.addEventListener("input", (e) => {
      const t = e.target;
      if (t.dataset.name != null) catDraft[t.dataset.name].name = t.value;
      if (t.dataset.tname != null) { const [i, j] = t.dataset.tname.split(","); catDraft[i].topics[j].name = t.value; }
    });
    L.addEventListener("change", (e) => {
      const t = e.target;
      if (t.dataset.icon != null) catDraft[t.dataset.icon].icon = t.value;
      if (t.dataset.always != null) catDraft[t.dataset.always].alwaysShow = t.checked;
    });
    L.addEventListener("click", async (e) => {
      const t = e.target.closest("button"); if (!t) return;
      const d = t.dataset;
      if (d.up != null) { const i = +d.up; [catDraft[i - 1], catDraft[i]] = [catDraft[i], catDraft[i - 1]]; drawCats(); }
      else if (d.down != null) { const i = +d.down; [catDraft[i + 1], catDraft[i]] = [catDraft[i], catDraft[i + 1]]; drawCats(); }
      else if (d.del != null) { if (await confirmBox("حذف القسم", "حذف قسم «" + esc(catDraft[d.del].name) + "»؟ (يُعتمد بعد «حفظ الأقسام»)", "حذف", true)) { catDraft.splice(+d.del, 1); drawCats(); } }
      else if (d.tadd != null) { const c = catDraft[d.tadd]; c.topics = c.topics || []; c.topics.push({ slug: "", name: "", _new: true }); drawCats(); }
      else if (d.tdel != null) { const [i, j] = d.tdel.split(","); catDraft[i].topics.splice(+j, 1); drawCats(); }
      else if (d.move != null) await moveCat(+d.move);
    });
  }
  async function moveCat(i) {
    const from = catDraft[i], to = L_val("[data-moveto='" + i + "']");
    const toCat = App.cats.find((c) => c.slug === to);
    const list = postsIn(from.slug);
    if (!toCat || !list.length) return;
    if (!(await confirmBox("نقل المنشورات", "نقل " + list.length + " منشور من «" + esc(from.name) + "» إلى «" + esc(toCat.name) + "»؟", "نقل"))) return;
    const firstTopic = (toCat.topics || [])[0];
    const changes = list.map((p) => { const m = Object.assign({}, p.meta, { category: to }); if (firstTopic) m.topic = m.topic && toCat.topics.some((t) => t.slug === m.topic) ? m.topic : firstTopic.slug; else delete m.topic; return { path: p.path, text: U.buildPost(m, p.body), p, m }; });
    busy(true, "جارٍ النقل…");
    try {
      const sha = await GH.save(changes, "نقل منشورات قسم «" + from.name + "» إلى «" + toCat.name + "»");
      changes.forEach((c) => (c.p.meta = c.m));
      trackDeploy(sha, ""); toast("تم النقل. تقدر الحين تحذف القسم."); drawCats();
    } catch (e) { say("catMsg", "err", e.message); }
    finally { busy(false); }
  }
  const L_val = (sel) => { const el = document.querySelector(sel); return el ? el.value : ""; };
  async function saveCats() {
    const errs = [], used = new Set();
    for (const c of catDraft) {
      c.name = String(c.name || "").trim();
      if (!c.name) errs.push("يوجد قسم بدون اسم.");
      if (c._new || !c.slug) c.slug = U.slugify(c.name);
      let s = c.slug, k = 2; while (used.has(s)) s = c.slug + "-" + k++; c.slug = s; used.add(s);
      const tused = new Set();
      c.topics = (c.topics || []).filter((t) => String(t.name || "").trim()).map((t) => {
        t.name = t.name.trim(); if (t._new || !t.slug) t.slug = U.slugify(t.name);
        let ts = t.slug, n = 2; while (tused.has(ts)) ts = t.slug + "-" + n++; t.slug = ts; tused.add(ts);
        delete t._new; return t;
      });
      if (!c.topics.length) delete c.topics;
    }
    for (const c of App.cats) if (!catDraft.some((x) => x.slug === c.slug) && postsIn(c.slug).length) errs.push("القسم «" + c.name + "» فيه منشورات، انقلها أولاً.");
    for (const p of App.posts) {
      const c = catDraft.find((x) => x.slug === p.meta.category);
      if (c && c.topics && !c.topics.some((t) => t.slug === p.meta.topic)) errs.push("المنشور «" + p.meta.title + "» يحتاج تصنيفاً داخل قسم «" + c.name + "».");
    }
    if (errs.length) { say("catMsg", "err", errs.join(" ")); return; }
    const out = catDraft.map((c) => { const o = Object.assign({}, c); delete o._new; return o; });
    busy(true, "جارٍ حفظ الأقسام…");
    try {
      const sha = await GH.save([{ path: "data/categories.json", text: JSON.stringify(out, null, 2) + "\n" }], "تعديل الأقسام");
      App.cats = out; trackDeploy(sha, "/"); say("catMsg", "ok", "تم حفظ الأقسام."); renderCats();
    } catch (e) { say("catMsg", "err", e.message); }
    finally { busy(false); }
  }

  // ===== الهوية والألوان =====
  const COLOR_FIELDS = [["primary", "اللون الأساسي (الشريط العلوي والأزرار)"], ["secondary", "اللون الثانوي"], ["accent", "اللون المميز (الذهبي)"],
                        ["bg", "الخلفية"], ["soft", "الخلفية الثانوية (البطاقات)"], ["ink", "لون النص"]];
  let themeDraft = {};
  function renderTheme() {
    themeDraft = Object.assign({}, U.resolve(App.site.theme), { preset: (App.site.theme || {}).preset || "academic" });
    $("presets").innerHTML = Object.entries(U.PRESETS).map(([k, p]) => '<button type="button" class="preset" data-preset="' + k + '"><span class="sw"><i style="background:' + p.primary + '"></i><i style="background:' + p.accent + '"></i><i style="background:' + p.bg + '"></i></span>' + esc(p.name) + "</button>").join("");
    $("colors").innerHTML = COLOR_FIELDS.map(([k, l]) => '<label class="color"><input type="color" data-c="' + k + '" value="' + themeDraft[k] + '"><span>' + l + '</span><code dir="ltr">' + themeDraft[k] + "</code></label>").join("");
    drawMock();
  }
  function drawMock() {
    const mock = $("mock");
    U.applyVars(mock, themeDraft);
    mock.querySelector(".mk-name").textContent = App.site.title || "";
    mock.querySelector(".mk-title").textContent = App.site.title || "";
    mock.querySelector(".mk-au").textContent = App.site.author || "";
    mock.querySelector(".mk-eyebrow").textContent = App.site.tagline || "";
    document.querySelectorAll("#colors input").forEach((i) => { i.value = themeDraft[i.dataset.c]; i.nextElementSibling.nextElementSibling.textContent = themeDraft[i.dataset.c]; });
    const errs = U.check(themeDraft);
    say("thMsg", errs.length ? "err" : "ok", errs.length ? errs.join(" ") : "الألوان واضحة ومناسبة للقراءة ✓");
    $("thSave").disabled = !!errs.length;
  }
  async function saveTheme(theme, msg) {
    const errs = U.check(theme); if (errs.length) { say("thMsg", "err", errs.join(" ")); return; }
    busy(true, "جارٍ حفظ الألوان…");
    try {
      const site = await GH.readJSON("data/site.json");
      site.theme = Object.assign({}, theme);
      if (!site.themeOriginal) site.themeOriginal = Object.assign({}, App.site.theme);
      const sha = await GH.save([{ path: "data/site.json", text: JSON.stringify(site, null, 2) + "\n" }], msg);
      App.site = site; U.applyVars(document.documentElement, site.theme);
      trackDeploy(sha, "/"); say("thMsg", "ok", "تم حفظ الألوان. تظهر في المدونة خلال دقيقة إلى دقيقتين.");
    } catch (e) { say("thMsg", "err", e.message); }
    finally { busy(false); }
  }

  // ===== الإعدادات =====
  let photoDraft = "";
  function renderSettings() {
    const s = App.site, c = s.contact || {};
    $("sTitle").value = s.title || ""; $("sTagline").value = s.tagline || ""; $("sAuthor").value = s.author || ""; $("sBio").value = s.bio || "";
    $("sAbout").value = s.about || ""; $("sEmail").value = c.email || ""; $("sWa").value = c.whatsapp || ""; $("sX").value = c.x || ""; $("sIn").value = c.linkedin || "";
    photoDraft = s.photo || ""; drawPhoto(); say("setMsg", "", "");
  }
  function drawPhoto() {
    $("photoBox").innerHTML = photoDraft ? '<img alt="" src="' + esc(srcFor(photoDraft)) + '">' : '<span class="muted">بدون صورة</span>';
    $("photoDel").hidden = !photoDraft;
  }
  async function saveSettings() {
    const errs = [];
    const title = $("sTitle").value.trim(), author = $("sAuthor").value.trim();
    if (!title) errs.push("اكتب اسم المدونة."); if (!author) errs.push("اكتب اسم الكاتب.");
    const wa = $("sWa").value.replace(/\D/g, ""); if (wa && !/^9\d{9,13}$/.test(wa)) errs.push("رقم الواتساب لازم يكون بالصيغة الدولية مثل 9665xxxxxxxx.");
    const li = $("sIn").value.trim(); if (li && !/^https:\/\//.test(li)) errs.push("رابط لينكدإن لازم يبدأ بـ https://");
    if (/<\s*\/?\s*[a-z]/i.test($("sAbout").value + $("sBio").value)) errs.push("الرجاء كتابة نص عادي بدون وسوم HTML.");
    if (errs.length) { say("setMsg", "err", errs.join(" ")); return; }
    busy(true, "جارٍ حفظ الإعدادات…");
    try {
      const site = await GH.readJSON("data/site.json");
      site.title = title; site.author = author; site.tagline = $("sTagline").value.trim(); site.bio = $("sBio").value.trim();
      site.about = $("sAbout").value.trim(); site.photo = photoDraft;
      site.contact = Object.assign({}, site.contact, { email: $("sEmail").value.trim(), whatsapp: wa, x: $("sX").value.trim().replace(/^@/, ""), linkedin: li });
      const changes = [{ path: "data/site.json", text: JSON.stringify(site, null, 2) + "\n" }];
      if (photoDraft && App.pending.has(photoDraft)) changes.push({ path: photoDraft.slice(1), base64: await U.blobToB64(App.pending.get(photoDraft).blob) });
      const sha = await GH.save(changes, "تعديل الإعدادات");
      App.site = site; $("siteName").textContent = site.title;
      if (App.pending.has(photoDraft)) { App.tree.push({ path: photoDraft.slice(1), type: "blob", size: App.pending.get(photoDraft).blob.size }); App.pending.delete(photoDraft); }
      trackDeploy(sha, "/about/"); say("setMsg", "ok", "تم حفظ الإعدادات.");
    } catch (e) { say("setMsg", "err", e.message); }
    finally { busy(false); }
  }

  // ===== السجل =====
  async function renderHistory() {
    $("hList").innerHTML = '<li class="muted">جارٍ التحميل…</li>';
    try {
      const list = await GH.commits("", 30);
      $("hList").innerHTML = list.map((c) => '<li class="hitem"><button type="button" class="hhead" data-sha="' + c.sha + '"><b>' + esc(c.commit.message.split("\n")[0]) + "</b><small>" + esc(U.fmtAgo(c.commit.author.date)) + '</small></button><div class="hfiles" hidden></div></li>').join("");
    } catch (e) { $("hList").innerHTML = '<li class="msg err">' + esc(e.message) + "</li>"; }
  }
  const FILE_LABEL = (p) => p.startsWith("content/posts/") ? "منشور: " + p.slice(14) : p === "data/site.json" ? "الإعدادات والألوان" : p === "data/categories.json" ? "الأقسام" : p.startsWith("files/") ? "ملف: " + p.split("/").pop() : p.startsWith("images/") ? "صورة: " + p.split("/").pop() : p;
  async function openCommit(btn) {
    const box = btn.nextElementSibling;
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false; box.innerHTML = '<p class="muted">جارٍ التحميل…</p>';
    try {
      const c = await GH.commit(btn.dataset.sha);
      const files = (c.files || []).filter((f) => !/^(\.github|scripts|templates|assets|admin|tools)\//.test(f.filename));
      box.innerHTML = files.length ? files.map((f) => '<div class="hf"><span>' + esc(FILE_LABEL(f.filename)) + ' <em class="muted">' + ({ added: "أُضيف", removed: "حُذف", modified: "عُدّل", renamed: "أعيدت تسميته" }[f.status] || "") + '</em></span><button type="button" class="btn btn-sm btn-ghost" data-restore="' + esc(f.filename) + '" data-parent="' + (c.parents[0] || {}).sha + '">استرجاع كما كان قبل هذا التعديل</button></div>').join("")
        : '<p class="muted">تعديلات تقنية فقط.</p>';
    } catch (e) { box.innerHTML = '<p class="msg err">' + esc(e.message) + "</p>"; }
  }
  async function restoreFile(path, parentSha) {
    if (!parentSha || parentSha === "undefined") { toast("لا توجد نسخة أقدم لهذا الملف."); return; }
    if (!(await confirmBox("استرجاع", "استرجاع «" + esc(FILE_LABEL(path)) + "» كما كان قبل هذا التعديل؟", "استرجاع"))) return;
    busy(true, "جارٍ الاسترجاع…");
    try {
      const tree = await GH.treeAt(parentSha);
      const old = tree.find((x) => x.path === path);
      const sha = await GH.save([old ? { path, sha: old.sha } : { path, delete: true }], "استرجاع: " + FILE_LABEL(path));
      trackDeploy(sha, "");
      await loadAll(); toast("تم الاسترجاع."); renderHistory();
    } catch (e) { toast(e.message, 6000); }
    finally { busy(false); }
  }

  // ===== الأحداث =====
  function bind() {
    $("loginForm").addEventListener("submit", (e) => { e.preventDefault(); say("loginMsg", "", ""); login($("token").value, $("remember").checked); });
    $("logoutBtn").onclick = () => { GH.logout(); location.reload(); };
    document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
    ["pSearch", "pStatus", "pCat"].forEach((id) => $(id).addEventListener("input", renderPosts));
    $("pList").addEventListener("click", (e) => { const b = e.target.closest("[data-edit]"); if (b) openEditor(App.posts.find((p) => p.path === b.dataset.edit)); });
    document.querySelectorAll(".seg button").forEach((b) => (b.onclick = () => { if (!b.disabled) setType(b.dataset.type); }));
    $("fTitle").addEventListener("input", updateSlugView);
    $("slugEdit").onclick = () => { App.cur.slugTouched = true; $("fSlug").hidden = false; $("fSlug").focus(); };
    $("fSlug").addEventListener("input", () => { $("fSlug").value = $("fSlug").value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-"); updateSlugView(); });
    $("fCat").addEventListener("change", () => fillTopics());
    $("fPdf").addEventListener("change", () => {
      const f = $("fPdf").files[0]; if (!f) return;
      if (f.size > 100 * 1048576) { $("fPdf").value = ""; App.cur.pdfFile = null; say("edMsg", "err", "حجم الملف " + U.mb(f.size) + " أكبر من الحد المسموح (100 ميجابايت). اضغطه أولاً."); return; }
      if (treeBytes() + f.size > 1024 * 1048576) { $("fPdf").value = ""; say("edMsg", "err", "لا توجد مساحة كافية لهذا الملف. تواصل مع المصمم."); return; }
      App.cur.pdfFile = f;
      $("pdfInfo").textContent = f.name + " — " + U.mb(f.size);
      say("edMsg", f.size > 25 * 1048576 ? "warn" : "", f.size > 25 * 1048576 ? "تنبيه: الملف كبير (" + U.mb(f.size) + ")، وقد يتأخر فتحه على الجوال. يُفضّل ضغطه." : "");
      if (!$("fTitle").value.trim()) { $("fTitle").value = f.name.replace(/\.pdf$/i, ""); updateSlugView(); }
    });
    $("pdfPick").onclick = () => $("fPdf").click();
    $("coverUp").onclick = () => $("coverFile").click();
    $("coverFile").addEventListener("change", async () => { const f = $("coverFile").files[0]; $("coverFile").value = ""; if (!f) return; const p = await addImage(f, "cover"); if (p) { App.cur.cover = p; renderCover(); } });
    $("coverLib").onclick = async () => { const p = await pickFromLibrary(); if (p) { App.cur.cover = p; renderCover(); } };
    $("coverDel").onclick = () => { App.cur.cover = ""; renderCover(); };
    $("btnPublish").onclick = () => savePost("publish");
    $("btnDraft").onclick = () => savePost("draft");
    $("btnUnpublish").onclick = async () => { if (await confirmBox("إلغاء النشر", "سيختفي المنشور من المدونة ويبقى محفوظاً كمسودة.", "إلغاء النشر")) savePost("unpublish"); };
    $("btnDelete").onclick = deletePost;
    $("btnVersions").onclick = showVersions;
    $("btnPreview").onclick = openPreview;
    catEvents();
    $("catAdd").onclick = () => { catDraft.push({ slug: "", name: "", icon: "pen", description: "", _new: true }); drawCats(); const ins = $("catList").querySelectorAll("[data-name]"); ins[ins.length - 1].focus(); };
    $("catSave").onclick = saveCats;
    $("presets").addEventListener("click", (e) => { const b = e.target.closest("[data-preset]"); if (!b) return; themeDraft = Object.assign({ preset: b.dataset.preset }, U.PRESETS[b.dataset.preset]); delete themeDraft.name; drawMock(); });
    $("colors").addEventListener("input", (e) => { const i = e.target.closest("[data-c]"); if (!i) return; themeDraft[i.dataset.c] = i.value; drawMock(); });
    $("thSave").onclick = () => { const t = Object.assign({}, themeDraft); delete t.name; saveTheme(t, "تعديل الهوية والألوان"); };
    $("thReset").onclick = async () => {
      const orig = App.site.themeOriginal; if (!orig) { toast("لا توجد هوية أصلية محفوظة."); return; }
      if (await confirmBox("رجوع للهوية الأصلية", "إرجاع ألوان المدونة كما كانت عند التسليم؟", "رجوع")) { themeDraft = Object.assign({}, U.resolve(orig), { preset: orig.preset }); drawMock(); saveTheme(Object.assign({}, orig), "رجوع للهوية الأصلية"); }
    };
    $("photoUp").onclick = () => $("photoFile").click();
    $("photoFile").addEventListener("change", async () => { const f = $("photoFile").files[0]; $("photoFile").value = ""; if (!f) return; const p = await addImage(f, "photo"); if (p) { photoDraft = p; drawPhoto(); } });
    $("photoDel").onclick = () => { photoDraft = ""; drawPhoto(); };
    $("setSave").onclick = saveSettings;
    $("hList").addEventListener("click", (e) => {
      const h = e.target.closest(".hhead"); if (h) { openCommit(h); return; }
      const r = e.target.closest("[data-restore]"); if (r) restoreFile(r.dataset.restore, r.dataset.parent);
    });
    window.addEventListener("beforeunload", (e) => { if (App.pending.size) { e.preventDefault(); e.returnValue = ""; } });
  }

  bind();
  init();
})();
