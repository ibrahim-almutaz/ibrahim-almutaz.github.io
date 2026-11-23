// صفحة المعاينة: تعرض المنشور بنفس تصميم الموقع (البيانات من المحرر عبر sessionStorage)
(function () {
  let d = null;
  try { d = JSON.parse(localStorage.getItem("blog-preview") || "null"); localStorage.removeItem("blog-preview"); } catch (e) {}
  if (!d) { document.getElementById("pTitle").textContent = "لا توجد معاينة. ارجع للوحة التحكم واضغط «معاينة»."; return; }
  U.applyVars(document.documentElement, d.theme);
  document.title = "معاينة: " + d.title;
  document.getElementById("pTitle").textContent = d.title;
  document.getElementById("pCrumb").textContent = d.cat + (d.topic ? " › " + d.topic : "");
  document.getElementById("pAu").textContent = d.author || "";
  document.getElementById("pDate").textContent = d.date || "تاريخ النشر يُسجَّل عند النشر";
  document.getElementById("pTags").innerHTML = (d.tags || []).map((t) => "<li></li>").join("");
  document.querySelectorAll("#pTags li").forEach((li, i) => (li.textContent = d.tags[i]));
  if (d.cover) { document.getElementById("pCoverWrap").hidden = false; document.getElementById("pCover").src = d.cover; }
  const body = document.getElementById("pBody");
  body.innerHTML = DOMPurify.sanitize((d.type === "pdf" ? '<h2 class="pdf-h">من مقدمة الملف</h2>' : "") + d.html, { ADD_ATTR: ["target", "dir"] });
})();
