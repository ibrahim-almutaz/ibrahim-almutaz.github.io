// الاتصال بـ GitHub: المفتاح ما يُرسل لأي جهة غير api.github.com، ولا يُكتب في أي ملف.
(function () {
  "use strict";
  const API = "https://api.github.com";
  const KEY = "blog-admin-token";
  const S = { owner: "", repo: "", branch: "main", token: "", expires: "" };

  const b64enc = (str) => {
    const bytes = new TextEncoder().encode(str);
    let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  const b64dec = (b64) => {
    const bin = atob(String(b64).replace(/\s/g, "")); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  };
  const bufToB64 = (buf) => {
    const bytes = new Uint8Array(buf); let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };

  class GhError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

  function arabicError(status, body) {
    if (status === 401) return "المفتاح غير صحيح أو انتهت صلاحيته. أنشئ مفتاحاً جديداً وأدخله.";
    if (status === 403) return (body && /rate limit/i.test(body.message || "")) ? "تجاوزت حد الطلبات المسموح مؤقتاً. انتظر دقائق ثم أعد المحاولة." : "المفتاح لا يملك صلاحية الكتابة على هذا المستودع.";
    if (status === 404) return "لم يُعثر على المستودع أو الملف. تأكد من صلاحيات المفتاح.";
    if (status === 409 || status === 422) return "تعارض في الحفظ (ربما حُفظ تعديل آخر في نفس اللحظة). أعد المحاولة.";
    if (status >= 500) return "خدمة GitHub لا تستجيب حالياً. أعد المحاولة بعد قليل.";
    return "تعذّر الاتصال (" + status + ").";
  }

  async function req(method, path, body, opts) {
    opts = opts || {};
    const headers = { Accept: opts.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    if (S.token && !opts.anon) headers.Authorization = "Bearer " + S.token;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res;
    try {
      res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store" });
    } catch (e) { throw new GhError("لا يوجد اتصال بالإنترنت أو تعذّر الوصول إلى GitHub.", 0); }
    const exp = res.headers.get("github-authentication-token-expiration");
    if (exp) S.expires = exp;
    if (!res.ok) {
      let j = null; try { j = await res.json(); } catch (e) {}
      throw new GhError(arabicError(res.status, j), res.status);
    }
    if (res.status === 204) return null;
    if (opts.raw) return res.text();
    return res.json();
  }

  const repoPath = (p) => "/repos/" + S.owner + "/" + S.repo + (p || "");
  const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");

  const GH = {
    state: S, b64enc, b64dec, bufToB64, GhError,
    saved() {
      try { return sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || ""; } catch (e) { return ""; }
    },
    remember(token, persist) {
      try { sessionStorage.setItem(KEY, token); if (persist) localStorage.setItem(KEY, token); else localStorage.removeItem(KEY); } catch (e) {}
    },
    logout() {
      S.token = "";
      try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); } catch (e) {}
    },
    async connect(owner, repo, token) {
      S.owner = owner; S.repo = repo; S.token = token;
      const r = await req("GET", repoPath(""));
      if (!r.permissions || !r.permissions.push) throw new GhError("هذا المفتاح يقرأ فقط ولا يملك صلاحية الكتابة. أنشئ مفتاحاً بصلاحية Contents: Read and write.", 403);
      if (r.full_name.toLowerCase() !== (owner + "/" + repo).toLowerCase()) throw new GhError("المفتاح لمستودع مختلف.", 403);
      S.branch = r.default_branch || "main";
      S.sizeKB = r.size || 0;
      return r;
    },
    async readText(path, ref) {
      return req("GET", repoPath("/contents/" + encPath(path) + "?ref=" + encodeURIComponent(ref || S.branch)), undefined, { raw: true });
    },
    async readJSON(path, ref) { return JSON.parse(await GH.readText(path, ref)); },
    async list(path) {
      try { return await req("GET", repoPath("/contents/" + encPath(path) + "?ref=" + encodeURIComponent(S.branch))); }
      catch (e) { if (e.status === 404) return []; throw e; }
    },
    async tree() {
      const t = await req("GET", repoPath("/git/trees/" + encodeURIComponent(S.branch) + "?recursive=1"));
      return t.tree || [];
    },
    async treeAt(commitSha) {
      const c = await req("GET", repoPath("/git/commits/" + commitSha));
      const t = await req("GET", repoPath("/git/trees/" + c.tree.sha + "?recursive=1"));
      return t.tree || [];
    },
    async commits(path, n) {
      return req("GET", repoPath("/commits?sha=" + encodeURIComponent(S.branch) + "&per_page=" + (n || 30) + (path ? "&path=" + encodeURIComponent(path) : "")));
    },
    async commit(sha) { return req("GET", repoPath("/commits/" + sha)); },
    // حفظ عدة ملفات في commit واحد.
    // changes: [{path, text}|{path, base64}|{path, sha}|{path, delete:true}]
    async save(changes, message, onProgress) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const ref = await req("GET", repoPath("/git/ref/heads/" + encodeURIComponent(S.branch)));
          const head = await req("GET", repoPath("/git/commits/" + ref.object.sha));
          const entries = [];
          let i = 0;
          for (const c of changes) {
            i++;
            if (onProgress) onProgress(i, changes.length, c.path);
            if (c.delete) { entries.push({ path: c.path, mode: "100644", type: "blob", sha: null }); continue; }
            if (c.sha) { entries.push({ path: c.path, mode: "100644", type: "blob", sha: c.sha }); continue; }
            const blob = await req("POST", repoPath("/git/blobs"), { content: c.base64 != null ? c.base64 : b64enc(c.text), encoding: "base64" });
            c.sha = blob.sha; // لإعادة المحاولة بدون رفع جديد
            entries.push({ path: c.path, mode: "100644", type: "blob", sha: blob.sha });
          }
          const tree = await req("POST", repoPath("/git/trees"), { base_tree: head.tree.sha, tree: entries });
          const commit = await req("POST", repoPath("/git/commits"), { message, tree: tree.sha, parents: [ref.object.sha] });
          await req("PATCH", repoPath("/git/refs/heads/" + encodeURIComponent(S.branch)), { sha: commit.sha });
          return commit.sha;
        } catch (e) {
          if (attempt === 0 && (e.status === 409 || e.status === 422)) continue;
          throw e;
        }
      }
    },
    // حالة النشر: المستودع عام، فنقرأ حالة GitHub Actions بدون إرسال المفتاح
    async deployRun(sha) {
      const r = await req("GET", repoPath("/actions/runs?head_sha=" + sha + "&per_page=1"), undefined, { anon: true });
      return (r.workflow_runs || [])[0] || null;
    },
    async failedStep(run) {
      try {
        const j = await req("GET", repoPath("/actions/runs/" + run.id + "/jobs"), undefined, { anon: true });
        for (const job of j.jobs || []) for (const st of job.steps || []) if (st.conclusion === "failure") return st.name;
      } catch (e) {}
      return "";
    },
  };
  window.GH = GH;
})();
