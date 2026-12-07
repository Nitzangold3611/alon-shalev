/* Office-friendly tweaks to Decap CMS, loaded right after decap-cms.js.
   1. "פרסום" → "שמירה": saving writes straight to the live site, so one button says so.
      The publish dropdown is skipped: one click saves (the "save now" item is clicked for you).
   2. After a save, go back to the list of the collection that was edited (e.g. the team list).
   3. Tell the editor the site is being updated and when it is live. */
(function () {
  if (!window.CMS) return;

  // ---- 1. wording ----
  try {
    var he = CMS.getLocale("he");
    if (he) {
      var copy = JSON.parse(JSON.stringify(he));
      Object.assign(copy.editor.editorToolbar, {
        publish: "שמירה",
        publishing: "שומר...",
        published: "נשמר",
        publishNow: "שמירה",
        publishAndCreateNew: "שמירה ויצירת חדש",
        publishAndDuplicate: "שמירה ושכפול",
        deletePublishedEntry: "מחיקה",
        deployButtonLabel: "צפייה באתר",
      });
      var ec = copy.editor && copy.editor.editorControlPane;
      if (ec) ec.i18n = Object.assign({}, ec.i18n, {
        writingInLocale: "שפה: %{locale}",
        copyFromLocale: "העתקה משפה אחרת",
        copyFromLocaleConfirm: "להעתיק את התוכן מ-%{locale}?\nהתוכן הקיים בשפה הזו יוחלף.",
      });
      if (copy.ui && copy.ui.toast) Object.assign(copy.ui.toast, { entryPublished: "נשמר. האתר מתעדכן – השינוי יופיע בעוד כדקה", entrySaved: "נשמר" });
      CMS.registerLocale("he", copy);
    }
  } catch (e) { console.warn("cms-custom locale:", e); }

  // ---- 1b. one-click save: when the save dropdown opens, pick "שמירה" straight away ----
  var SAVE = "שמירה";
  document.addEventListener("click", function (e) {
    var btn = e.target.closest && e.target.closest("[role=button],button");
    if (!btn || !btn.closest("[class*='ToolbarSubSectionLast'], [class*='ToolbarSectionMain']")) return;
    if ((btn.textContent || "").trim() !== SAVE) return;
    // the menu renders on the next frame
    var tries = 0;
    (function pick() {
      var items = document.querySelectorAll("[role=menuitem]");
      for (var i = 0; i < items.length; i++) {
        if ((items[i].textContent || "").trim() === SAVE) { items[i].click(); return; }
      }
      if (++tries < 10) requestAnimationFrame(pick);
    })();
  }, true);

  // ---- 2 + 3. after save: back to the list, then watch for the new build ----
  CMS.registerEventListener({
    name: "postSave",
    handler: function (data) {
      var entry = data && data.entry;
      var col = entry && entry.get && entry.get("collection");
      if (col) setTimeout(function () { location.hash = "#/collections/" + col; }, 300);
      watchDeploy();
      // offer to translate what was just saved
      var slug = entry && entry.get && entry.get("slug");
      if (col && slug && typeof offerTranslate === "function") setTimeout(function () { offerTranslate(col, slug); }, 600);
    },
  });

  var banner, watching = false;
  function show(text, done) {
    if (!banner) {
      banner = document.createElement("div");
      banner.className = "as-deploy";
      banner.setAttribute("role", "status");
      document.body.appendChild(banner);
    }
    banner.innerHTML = text;
    banner.classList.toggle("is-done", !!done);
    banner.hidden = false;
    if (done) setTimeout(function () { banner.hidden = true; }, 15000);
  }
  function current() {
    return fetch("/version.json", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) { return j.build; });
  }
  function watchDeploy() {
    if (watching) return;
    watching = true;
    show("⏳ השינוי נשמר. האתר מתעדכן… (בדרך כלל פחות מדקה)");
    current().catch(function () { return null; }).then(function (start) {
      var n = 0;
      var t = setInterval(function () {
        n++;
        current().then(function (b) {
          if (start && b && b !== start) {
            clearInterval(t); watching = false;
            show('✓ האתר עודכן. <a href="/" target="_blank" rel="noopener">צפייה באתר</a>', true);
          }
        }).catch(function () {});
        if (n > 60) { clearInterval(t); watching = false; show("העדכון לוקח יותר מהרגיל. אפשר לבדוק את האתר בעוד כמה דקות.", true); }
      }, 5000);
    });
  }

  // ---- 4. AI translation: Hebrew → English + Russian ----
  // Reads the saved Hebrew version from the repository, sends the texts to /api/translate (Claude),
  // and writes the English and Russian versions back in one commit. Then the editor reloads.
  var GIT = "/.netlify/git/github";
  var BRANCH = "main";
  var TARGETS = [["en", "אנגלית"], ["ru", "רוסית"]];
  var SPEC = {
    blog: { folder: "src/blog/posts", fields: ["title", "author", "summary"], body: true, label: "המאמר" },
    practice: { folder: "src/practice", fields: ["title", "navTitle", "slideText", "summary", "intro", "services", "faq"], body: true, label: "תחום ההתמחות" },
    team: { folder: "src/team", fields: ["name", "role"], body: true, label: "חבר/ת הצוות" },
    testimonials: { folder: "src/testimonials", fields: ["name", "role"], body: true, label: "ההמלצה" },
    pages: { folder: "src/pages", fields: ["title", "coordinatorName"], body: true, label: "העמוד" },
    "settings/site": { file: "src/_data/site.json", fields: ["name", "tagline", "description", "whatsappText", "address", "addressDetails", "hours", "chatbotWelcome"], label: "פרטי ההתקשרות" },
    "settings/home": { file: "src/_data/home.json", fields: ["heroTitle", "heroText", "whyTitle", "why", "aboutTitle", "aboutText", "proBonoTitle", "proBonoText", "proBonoItems", "ctaTitle", "ctaText"], label: "תכני עמוד הבית" },
  };
  var specFor = function (col, slug) { return SPEC[col] || SPEC[col + "/" + slug]; };
  var empty = function (v) { return v == null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length); };

  function token() {
    var u = window.netlifyIdentity && netlifyIdentity.currentUser();
    if (!u) return Promise.reject(new Error("לא מחובר/ת"));
    return u.jwt();
  }
  function git(path, opts) {
    return token().then(function (t) {
      opts = opts || {};
      return fetch(GIT + path, {
        method: opts.method || "GET",
        headers: { authorization: "Bearer " + t, "content-type": "application/json" },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        cache: "no-store",
      });
    });
  }
  var b64decode = function (b) { var bin = atob(b.replace(/\n/g, "")); var bytes = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new TextDecoder().decode(bytes); };
  function readFile(path) {
    return git("/contents/" + encodeURI(path) + "?ref=" + BRANCH).then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("קריאת " + path + " נכשלה (" + r.status + ")");
      return r.json().then(function (j) { return b64decode(j.content); });
    });
  }
  // One commit with several files (git data API through Git Gateway)
  function commitFiles(files, message) {
    var head, baseTree;
    return git("/git/refs/heads/" + BRANCH).then(function (r) { return r.json(); })
      .then(function (ref) { head = ref.object.sha; return git("/git/commits/" + head).then(function (r) { return r.json(); }); })
      .then(function (c) { baseTree = c.tree.sha;
        return git("/git/trees", { method: "POST", body: { base_tree: baseTree, tree: files.map(function (f) { return { path: f.path, mode: "100644", type: "blob", content: f.content }; }) } }).then(function (r) { if (!r.ok) throw new Error("tree " + r.status); return r.json(); }); })
      .then(function (tree) { return git("/git/commits", { method: "POST", body: { message: message, tree: tree.sha, parents: [head] } }).then(function (r) { if (!r.ok) throw new Error("commit " + r.status); return r.json(); }); })
      .then(function (c) { return git("/git/refs/heads/" + BRANCH, { method: "PATCH", body: { sha: c.sha } }).then(function (r) { if (!r.ok) throw new Error("ref " + r.status); }); });
  }

  var yamlReady;
  function loadYaml() {
    if (window.jsyaml) return Promise.resolve();
    if (!yamlReady) yamlReady = new Promise(function (ok, bad) {
      var s = document.createElement("script");
      s.src = "https://unpkg.com/js-yaml@4.1.0/dist/js-yaml.min.js";
      s.onload = ok; s.onerror = function () { bad(new Error("js-yaml לא נטען")); };
      document.head.appendChild(s);
    });
    return yamlReady;
  }
  function parseMd(text) {
    var m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text || "");
    if (!m) return { data: {}, body: text || "" };
    return { data: jsyaml.load(m[1], { schema: jsyaml.JSON_SCHEMA }) || {}, body: m[2] };
  }
  function toMd(data, body) {
    return "---\n" + jsyaml.dump(data, { schema: jsyaml.JSON_SCHEMA, lineWidth: -1, noRefs: true }) + "---\n" + (body || "").trim() + "\n";
  }
  // Long text → parts of ~2500 characters at paragraph boundaries
  function chunks(text) {
    var parts = [], cur = "";
    String(text).split(/\n{2,}/).forEach(function (p) {
      if (cur && (cur.length + p.length) > 2500) { parts.push(cur); cur = ""; }
      cur += (cur ? "\n\n" : "") + p;
    });
    if (cur) parts.push(cur);
    return parts;
  }
  function apiTranslate(to, items) {
    return token().then(function (t) {
      return fetch("/api/translate", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + t }, body: JSON.stringify({ to: to, items: items }) });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || !j.items) throw new Error("התרגום נכשל (" + (j.error || r.status) + (j.message ? ": " + j.message : "") + ")");
        return j.items;
      });
    });
  }
  // Run jobs with limited parallelism
  function pool(jobs, n) {
    var i = 0, results = [];
    function next() { if (i >= jobs.length) return Promise.resolve(); var k = i++; return jobs[k]().then(function (r) { results[k] = r; return next(); }); }
    var runners = []; for (var j = 0; j < Math.min(n, jobs.length); j++) runners.push(next());
    return Promise.all(runners).then(function () { return results; });
  }
  // Translate the chosen fields (+ body) of one language
  function translateParts(to, fields, body, onStep) {
    var jobs = [];
    var small = {}, smallLen = 0;
    Object.keys(fields).forEach(function (k) {
      var len = JSON.stringify(fields[k]).length;
      if (len > 6000) { jobs.push(function () { return apiTranslate(to, (function () { var o = {}; o[k] = fields[k]; return o; })()).then(function (r) { onStep(); return r; }); }); }
      else { small[k] = fields[k]; smallLen += len; }
    });
    if (smallLen) jobs.push(function () { return apiTranslate(to, small).then(function (r) { onStep(); return r; }); });
    var bodyParts = body ? chunks(body) : [];
    bodyParts.forEach(function (part, idx) {
      jobs.push(function () { return apiTranslate(to, { ["b" + idx]: part }).then(function (r) { onStep(); return r; }); });
    });
    return { count: jobs.length, run: function () {
      return pool(jobs, 4).then(function (res) {
        var out = {}, bodyOut = [];
        res.forEach(function (r) { Object.keys(r).forEach(function (k) { if (/^b\d+$/.test(k)) bodyOut[+k.slice(1)] = r[k]; else out[k] = r[k]; }); });
        return { fields: out, body: bodyParts.length ? bodyOut.join("\n\n") : null };
      });
    } };
  }

  function translateEntry(col, slug, overwrite, ui) {
    var spec = specFor(col, slug);
    if (!spec) return Promise.reject(new Error("אין תרגום לסוג התוכן הזה"));
    var files = [];
    return loadYaml().then(function () {
      if (spec.file) {
        // settings: one JSON file with { he, en, ru }
        return readFile(spec.file).then(function (txt) {
          var obj = JSON.parse(txt), he = obj.he || {};
          var tasks = TARGETS.map(function (t) {
            var cur = obj[t[0]] || {}, need = {};
            spec.fields.forEach(function (k) { if (!empty(he[k]) && (overwrite || empty(cur[k]))) need[k] = he[k]; });
            return { lang: t, cur: cur, job: translateParts(t[0], need, null, ui.step), nothing: !Object.keys(need).length };
          }).filter(function (t) { return !t.nothing; });
          ui.total(tasks.reduce(function (a, t) { return a + t.job.count; }, 0));
          if (!tasks.length) return;
          return Promise.all(tasks.map(function (t) { return t.job.run().then(function (r) { obj[t.lang[0]] = Object.assign({}, t.cur, r.fields); }); }))
            .then(function () { files.push({ path: spec.file, content: JSON.stringify(obj, null, 2) + "\n" }); });
        });
      }
      var hePath = spec.folder + "/he/" + slug + ".md";
      return readFile(hePath).then(function (heTxt) {
        if (heTxt == null) throw new Error("הגרסה בעברית עוד לא נשמרה. שמרו קודם ואז תרגמו.");
        var he = parseMd(heTxt);
        return Promise.all(TARGETS.map(function (t) { return readFile(spec.folder + "/" + t[0] + "/" + slug + ".md"); })).then(function (curs) {
          var tasks = TARGETS.map(function (t, i) {
            var cur = parseMd(curs[i] || ""), need = {};
            spec.fields.forEach(function (k) { if (!empty(he.data[k]) && (overwrite || empty(cur.data[k]))) need[k] = he.data[k]; });
            var bodyNeed = spec.body && he.body.trim() && (overwrite || !cur.body.trim()) ? he.body : null;
            return { lang: t[0], cur: cur, job: translateParts(t[0], need, bodyNeed, ui.step), nothing: !Object.keys(need).length && !bodyNeed };
          }).filter(function (t) { return !t.nothing; });
          ui.total(tasks.reduce(function (a, t) { return a + t.job.count; }, 0));
          return Promise.all(tasks.map(function (t) {
            return t.job.run().then(function (r) {
              // shared fields (order, image, dates…) always follow the Hebrew version
              var data = Object.assign({}, he.data);
              spec.fields.forEach(function (k) { data[k] = (k in r.fields) ? r.fields[k] : (t.cur.data[k] != null ? t.cur.data[k] : ""); });
              var body = r.body != null ? r.body : t.cur.body;
              files.push({ path: spec.folder + "/" + t.lang + "/" + slug + ".md", content: toMd(data, body) });
            });
          }));
        });
      });
    }).then(function () {
      if (!files.length) return 0;
      return commitFiles(files, 'CMS: תרגום AI ' + col + ' "' + slug + '" (en, ru)').then(function () { return files.length; });
    });
  }

  // ---- UI: floating button in the editor + dialog ----
  var css = document.createElement("style");
  css.textContent = [
    ".as-tr-btn{position:fixed;z-index:9998;bottom:18px;left:18px;display:flex;align-items:center;gap:8px;background:#0b4fa0;color:#fff;border:0;padding:12px 18px;font:600 15px system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.25);direction:rtl}",
    ".as-tr-btn:hover{background:#083d7c}.as-tr-btn[hidden]{display:none}",
    ".as-tr-back{position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.45);display:grid;place-items:center;direction:rtl;font:15px/1.5 system-ui,sans-serif}",
    ".as-tr-box{background:#fff;color:#111;width:min(460px,92vw);padding:24px;box-shadow:0 20px 60px rgba(0,0,0,.3)}",
    ".as-tr-box h2{margin:0 0 8px;font-size:20px}.as-tr-box p{margin:0 0 14px;color:#444}",
    ".as-tr-box .row{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}",
    ".as-tr-box button{border:1px solid #111;background:#fff;color:#111;padding:10px 16px;font:600 14px system-ui,sans-serif;cursor:pointer}",
    ".as-tr-box button.main{background:#111;color:#fff}.as-tr-box button:disabled{opacity:.5;cursor:default}",
    ".as-tr-bar{height:6px;background:#eee;margin:10px 0}.as-tr-bar i{display:block;height:100%;width:0;background:#0b4fa0;transition:width .3s}",
    ".as-tr-err{color:#b00020}"
  ].join("");
  document.head.appendChild(css);

  var route = function () {
    var m = /^#\/collections\/([^/]+)\/entries\/([^/?]+)/.exec(location.hash);
    return m ? { col: m[1], slug: decodeURIComponent(m[2]) } : null;
  };
  var btn = document.createElement("button");
  btn.type = "button"; btn.className = "as-tr-btn"; btn.hidden = true;
  btn.innerHTML = "🌐 תרגום עם AI";
  btn.title = "תרגום הגרסה השמורה בעברית לאנגלית ולרוסית";
  function syncBtn() { var r = route(); btn.hidden = !(r && specFor(r.col, r.slug)); }
  window.addEventListener("hashchange", syncBtn);
  document.addEventListener("DOMContentLoaded", function () { document.body.appendChild(btn); syncBtn(); });
  if (document.body) { document.body.appendChild(btn); syncBtn(); }

  function unsaved() { return /שינויים לא שמורים/.test((document.querySelector("[class*='Toolbar']") || {}).textContent || ""); }

  function openDialog(col, slug) {
    var spec = specFor(col, slug);
    var back = document.createElement("div"); back.className = "as-tr-back";
    back.innerHTML = '<div class="as-tr-box" role="dialog" aria-modal="true" aria-labelledby="as-tr-h">' +
      '<h2 id="as-tr-h">תרגום ' + spec.label + ' עם AI</h2>' +
      '<p>הגרסה <b>השמורה</b> בעברית תתורגם לאנגלית ולרוסית, והתרגום יעלה לאתר. אחר כך אפשר לעבור על התרגום ולתקן בלשוניות EN / RU.</p>' +
      '<div data-body><div class="row"><button class="main" data-mode="missing">תרגום מה שחסר</button><button data-mode="all">תרגום מחדש של הכול</button><button data-close>ביטול</button></div>' +
      '<p style="margin-top:12px;font-size:13px;color:#666">"תרגום מחדש של הכול" מחליף גם תרגומים קיימים, כולל תיקונים ידניים.</p></div></div>';
    document.body.appendChild(back);
    var bodyEl = back.querySelector("[data-body]");
    var close = function () { back.remove(); btn.focus(); };
    back.addEventListener("click", function (e) { if (e.target === back || e.target.hasAttribute("data-close")) close(); });
    back.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
    back.querySelector("[data-mode=missing]").focus();
    back.querySelectorAll("[data-mode]").forEach(function (b) {
      b.addEventListener("click", function () {
        var overwrite = b.dataset.mode === "all";
        var done = 0, total = 1;
        bodyEl.innerHTML = '<p data-status role="status">מתרגם…</p><div class="as-tr-bar"><i></i></div>';
        var bar = bodyEl.querySelector("i"), status = bodyEl.querySelector("[data-status]");
        var ui = { total: function (n) { total = Math.max(1, n); }, step: function () { done++; bar.style.width = Math.round(done / total * 100) + "%"; status.textContent = "מתרגם… (" + done + "/" + total + ")"; } };
        translateEntry(col, slug, overwrite, ui).then(function (n) {
          bar.style.width = "100%";
          if (!n) { status.textContent = "אין מה לתרגם – הכול כבר מתורגם. לתרגום מחדש בחרו \"תרגום מחדש של הכול\"."; bodyEl.insertAdjacentHTML("beforeend", '<div class="row"><button data-close class="main">סגירה</button></div>'); return; }
          status.textContent = "✓ התרגום נשמר. העמוד ייטען מחדש כדי להציג אותו…";
          watchDeploy();
          setTimeout(function () { location.reload(); }, 1500);
        }).catch(function (err) {
          status.className = "as-tr-err"; status.textContent = err.message || String(err);
          bodyEl.insertAdjacentHTML("beforeend", '<div class="row"><button data-close class="main">סגירה</button></div>');
        });
      });
    });
  }
  btn.addEventListener("click", function () {
    var r = route(); if (!r) return;
    if (unsaved()) { alert("יש שינויים שלא נשמרו. שמרו קודם, ואז תרגמו."); return; }
    openDialog(r.col, r.slug);
  });

  // After saving Hebrew content: a small offer to translate it right away
  function offerTranslate(col, slug) {
    if (!specFor(col, slug)) return;
    var old = document.querySelector(".as-tr-offer"); if (old) old.remove();
    var o = document.createElement("div");
    o.className = "as-tr-offer"; o.setAttribute("role", "status");
    o.style.cssText = "position:fixed;z-index:9999;bottom:76px;left:50%;transform:translateX(-50%);background:#fff;color:#111;border:1px solid #111;padding:10px 12px 10px 16px;display:flex;gap:12px;align-items:center;font:500 15px system-ui,sans-serif;direction:rtl;box-shadow:0 10px 30px rgba(0,0,0,.2)";
    o.innerHTML = 'לעדכן גם את האנגלית והרוסית? <button type="button" class="as-tr-btn" style="position:static;box-shadow:none;padding:8px 14px">🌐 תרגום עם AI</button><button type="button" aria-label="סגירה" style="border:0;background:none;font-size:20px;cursor:pointer">×</button>';
    var bs = o.querySelectorAll("button");
    bs[0].addEventListener("click", function () { o.remove(); openDialog(col, slug); });
    bs[1].addEventListener("click", function () { o.remove(); });
    document.body.appendChild(o);
    setTimeout(function () { if (o.isConnected) o.remove(); }, 30000);
  }

  // ---- 5. "פניות" (inquiries) link in the sidebar, with a counter of new inquiries ----
  var leadsCount = null;
  function refreshLeadsCount() {
    var u = window.netlifyIdentity && netlifyIdentity.currentUser();
    if (!u) return;
    u.jwt().then(function (t) { return fetch("/api/leads?count=new", { headers: { authorization: "Bearer " + t }, cache: "no-store" }); })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j) { leadsCount = j.count; paintLeadsLink(); } })
      .catch(function () {});
  }
  function paintLeadsLink() {
    var list = document.querySelector("[class*='-SidebarNavList']");
    if (!list) return;
    var link = list.querySelector(".as-leads-link");
    if (!link) {
      var tpl = list.querySelector("a");
      if (!tpl) return;
      var li = document.createElement("li");
      link = tpl.cloneNode(false);
      link.className = tpl.className.replace(/\bactive\b/g, "") + " as-leads-link";
      link.removeAttribute("aria-current");
      link.href = "/admin/leads/";
      li.appendChild(link);
      list.insertBefore(li, list.firstChild);
    }
    link.innerHTML = '<span aria-hidden="true">📥</span>&nbsp;פניות מהאתר' +
      (leadsCount ? ' <span class="as-leads-badge">' + leadsCount + '<span class="as-sr"> חדשות</span></span>' : "");
  }
  var lcss = document.createElement("style");
  lcss.textContent = ".as-leads-badge{display:inline-block;min-width:22px;padding:0 7px;margin-inline-start:8px;border-radius:11px;background:#b3261e;color:#fff;font-size:12px;line-height:22px;text-align:center;font-weight:700}.as-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}";
  document.head.appendChild(lcss);
  new MutationObserver(function () { if (!document.querySelector(".as-leads-link")) paintLeadsLink(); })
    .observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(refreshLeadsCount, 3000);
  setInterval(refreshLeadsCount, 120000);

  // Decap is loaded with CMS_MANUAL_INIT so the wording above is registered before it starts
  if (window.CMS_MANUAL_INIT) CMS.init();
})();
