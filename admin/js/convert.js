// تحويل نص المقال بين المحرر المرئي (Quill) وصيغة التخزين (Markdown).
// المسموح: عنوان فرعي H2 وH3، عريض، مائل، قائمة نقطية ورقمية، اقتباس، رابط، صورة مع تعليق، فاصل،
// «اقتباس مميز» (> [!quote])، والحواشي [^1] كنص كما هي.
(function () {
  "use strict";
  let registered = false;

  function registerBlots(Quill) {
    if (registered) return;
    registered = true;
    const BlockEmbed = Quill.import("blots/block/embed");
    const Block = Quill.import("blots/block");

    // فاصل
    class Divider extends BlockEmbed {}
    Divider.blotName = "divider";
    Divider.tagName = "HR";
    Quill.register(Divider);

    // صورة مع تعليق
    class Figure extends BlockEmbed {
      static create(v) {
        const node = super.create();
        node.setAttribute("contenteditable", "false");
        const img = document.createElement("img");
        img.setAttribute("src", v.preview || v.src || "");
        img.setAttribute("data-src", v.src || "");
        img.setAttribute("alt", v.alt || "");
        if (v.preview) img.setAttribute("data-preview", v.preview);
        const cap = document.createElement("figcaption");
        cap.textContent = v.caption || "";
        node.appendChild(img);
        node.appendChild(cap);
        return node;
      }
      static value(node) {
        const img = node.querySelector("img"), cap = node.querySelector("figcaption");
        return { src: img ? img.getAttribute("data-src") || img.getAttribute("src") : "", alt: img ? img.getAttribute("alt") || "" : "",
                 caption: cap ? cap.textContent : "", preview: img ? img.getAttribute("data-preview") || "" : "" };
      }
    }
    Figure.blotName = "figure";
    Figure.tagName = "FIGURE";
    Quill.register(Figure);

    // اقتباس مميز
    class PullQuote extends Block {}
    PullQuote.blotName = "pullquote";
    PullQuote.tagName = "ASIDE";
    Quill.register(PullQuote);
  }

  // ===== Markdown ← HTML للمحرر =====
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  function mdToHtml(md, resolveSrc) {
    let src = String(md || "").replace(/\r\n?/g, "\n");
    // تعريفات الحواشي تبقى نصاً كما هي (ما يفسرها marked كمرجع رابط)
    src = src.replace(/^\[\^([^\]\s]+)\]:/gm, "\\[^$1]:");
    // الاقتباس المميز: > [!quote] ← وسم خاص قبل التحويل
    src = src.replace(/^>\s*\[!quote\]\s*\n((?:>.*(?:\n|$))*)/gm, (m, body) => {
      const lines = body.split("\n").map((l) => l.replace(/^>\s?/, "")).filter((l) => l.trim() !== "");
      return lines.map((l) => "<aside>" + window.marked.parseInline(l) + "</aside>").join("\n") + "\n\n";
    });
    let html = window.marked.parse(src, { gfm: true, breaks: false });
    const doc = new DOMParser().parseFromString("<div>" + html + "</div>", "text/html");
    const root = doc.body.firstChild;
    // صورة داخل فقرة لوحدها ← figure
    root.querySelectorAll("p").forEach((p) => {
      const kids = [...p.childNodes].filter((n) => !(n.nodeType === 3 && !n.textContent.trim()));
      if (kids.length === 1 && kids[0].nodeName === "IMG") {
        const img = kids[0], fig = doc.createElement("figure");
        const im = doc.createElement("img");
        const s = img.getAttribute("src") || "";
        im.setAttribute("src", s);
        im.setAttribute("alt", img.getAttribute("alt") || "");
        if (resolveSrc) im.setAttribute("data-preview", resolveSrc(s));
        const cap = doc.createElement("figcaption");
        cap.textContent = img.getAttribute("title") || "";
        fig.appendChild(im); fig.appendChild(cap);
        p.replaceWith(fig);
      }
    });
    // الاقتباس متعدد الفقرات ← سطر لكل فقرة
    root.querySelectorAll("blockquote").forEach((bq) => {
      const ps = bq.querySelectorAll("p");
      if (ps.length > 1) {
        const frag = doc.createDocumentFragment();
        ps.forEach((p) => { const b = doc.createElement("blockquote"); b.innerHTML = p.innerHTML; frag.appendChild(b); });
        bq.replaceWith(frag);
      } else if (ps.length === 1) bq.innerHTML = ps[0].innerHTML;
    });
    // العنوان الأول/الرابع… ← H2/H3 فقط
    root.querySelectorAll("h1").forEach((h) => { const n = doc.createElement("h2"); n.innerHTML = h.innerHTML; h.replaceWith(n); });
    root.querySelectorAll("h4,h5,h6").forEach((h) => { const n = doc.createElement("h3"); n.innerHTML = h.innerHTML; h.replaceWith(n); });
    return root.innerHTML;
  }

  // ===== HTML من المحرر ← Markdown =====
  let td;
  function turndown() {
    if (td) return td;
    td = new window.TurndownService({ headingStyle: "atx", bulletListMarker: "-", emDelimiter: "*", strongDelimiter: "**",
                                      hr: "---", codeBlockStyle: "fenced", linkStyle: "inlined" });
    // تهريب أقل: نحافظ على [^1] والأقواس كما هي
    td.escape = (s) => s
      .replace(/\\/g, "\\\\")
      .replace(/\*/g, "\\*")
      .replace(/_/g, "\\_")
      .replace(/`/g, "\\`")
      .replace(/^(#{1,6} )/gm, "\\$1")
      .replace(/^>/gm, "\\>")
      .replace(/^([-+] )/gm, "\\$1")
      .replace(/^(\d+)\. /gm, "$1\\. ")
      .replace(/^\[\^/gm, "[^");
    td.addRule("figure", {
      filter: "figure",
      replacement: (c, node) => {
        const img = node.querySelector("img"), cap = node.querySelector("figcaption");
        if (!img) return "";
        const src = img.getAttribute("src") || "", alt = (img.getAttribute("alt") || "").replace(/[\[\]]/g, "");
        const t = cap ? cap.textContent.trim().replace(/"/g, "”") : "";
        return "\n\n![" + alt + "](" + src + (t ? ' "' + t + '"' : "") + ")\n\n";
      },
    });
    td.addRule("pullquote", {
      filter: "aside",
      replacement: (c) => "\n\n> [!quote]\n> " + c.trim().replace(/\n+/g, " ") + "\n\n",
    });
    td.addRule("autolink", {
      filter: (node) => node.nodeName === "A" && node.getAttribute("href") && node.textContent === node.getAttribute("href"),
      replacement: (c, node) => "<" + node.getAttribute("href") + ">",
    });
    td.addRule("img", { filter: "img", replacement: (c, node) => "![" + (node.getAttribute("alt") || "") + "](" + (node.getAttribute("src") || "") + ")" });
    td.addRule("strip", { filter: ["span", "u", "s", "sub", "sup", "font", "mark"], replacement: (c) => c });
    td.addRule("pre", { filter: ["pre", "code"], replacement: (c) => c });
    td.addRule("table", { filter: ["table"], replacement: (c, node) => "\n\n" + node.textContent.replace(/\s+/g, " ").trim() + "\n\n" });
    td.addRule("br", { filter: "br", replacement: () => " " });
    return td;
  }

  function cleanHtml(html) {
    return window.DOMPurify.sanitize(html, {
      ALLOWED_TAGS: ["p", "h2", "h3", "strong", "b", "em", "i", "ul", "ol", "li", "blockquote", "a", "img", "figure", "figcaption", "hr", "aside", "br"],
      ALLOWED_ATTR: ["href", "src", "alt", "title"],
      ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|#|\/|\.{0,2}\/|[a-z0-9_-]+\/)/i,
    });
  }

  function htmlToMd(html) {
    const clean = cleanHtml(html);
    // دمج الاقتباسات المميزة المتتالية في كتلة واحدة
    let md = turndown().turndown(clean);
    md = md.replace(/(> \[!quote\]\n> .*)\n\n> \[!quote\]\n> /g, "$1 ");
    md = md.replace(/\n{3,}/g, "\n\n").replace(/[ \t]+$/gm, "").trim();
    return md + "\n";
  }

  // من المحرر: نص HTML دلالي (القوائم الصحيحة) مع إعادة مسار الصور الأصلي
  function editorHtml(quill) {
    const html = quill.getSemanticHTML();
    const doc = new DOMParser().parseFromString("<div>" + html + "</div>", "text/html");
    doc.querySelectorAll("figure").forEach((f) => f.removeAttribute("contenteditable"));
    doc.querySelectorAll("img").forEach((i) => {
      if (i.hasAttribute("data-src")) i.setAttribute("src", i.getAttribute("data-src"));
      i.removeAttribute("data-src"); i.removeAttribute("data-preview");
    });
    return doc.body.firstChild.innerHTML.replace(/&nbsp;/g, " ");
  }

  window.Conv = { registerBlots, mdToHtml, htmlToMd, editorHtml, cleanHtml, esc };
})();
