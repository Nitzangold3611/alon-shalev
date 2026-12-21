/* Case management system – cases.as-lawoffice.co.il (served from /cases/ on the same Netlify site).
   Login: the same Netlify Identity accounts as the site admin. Data: /api/cases (Netlify Blobs). */
(function () {
  "use strict";

  // ---------- constants ----------
  var STATUSES = { open: "פתוח", pending: "ממתין", closed: "סגור" };
  var REPRESENT = { seller: "מוכר", buyer: "רוכש", both: "מוכר+רוכש", rent: "שכירות", other: "אחר" };
  var repLabel = function (c) { return c.represent === "other" && c.representOther ? c.representOther : REPRESENT[c.represent] || ""; };
  var AREAS = ["דיני מקרקעין (נדל\"ן)", "התחדשות עירונית", "ליטיגציה", "הוצאה לפועל", "צוואות, ירושות וייפוי כוח מתמשך", "פירוק ורישום חברות", "דיני עבודה", "גישור"];
  var CATEGORIES = ["כתב תביעה", "כתב הגנה", "בקשה", "החלטה / פסק דין", "פרוטוקול", "הסכם", "ייפוי כוח", "התכתבות", "אסמכתא / קבלה", "אחר"];
  var CHUNK = 4 * 1024 * 1024, MAX_FILE = 20 * 1024 * 1024;
  var EV = { all: "הכל", update: "עדכונים", doc: "מסמכים", note: "הערות", hearing: "מועדים", change: "שינויים" };
  var ICONS = {
    search: '<path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3"/>',
    update: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
    doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
    note: '<path d="M4 5h16v11H9l-5 4z"/>',
    hearing: '<rect x="4" y="5" width="16" height="15" rx="1"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    status: '<path d="M5 12l5 5L20 7"/>',
    created: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
    trash: '<path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    back: '<path d="M9 6l6 6-6 6"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    open: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  };
  var icon = function (n, s) { return '<svg viewBox="0 0 24 24" width="' + (s || 18) + '" height="' + (s || 18) + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[n] + "</svg>"; };

  // ---------- helpers ----------
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var TZ = "Asia/Jerusalem";
  var fDate = function (iso) { return iso ? new Date(iso).toLocaleDateString("he-IL", { timeZone: TZ, day: "numeric", month: "numeric", year: "numeric" }) : ""; };
  var fTime = function (iso) { return new Date(iso).toLocaleTimeString("he-IL", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }); };
  var fDateTime = function (iso) { return fDate(iso) + " · " + fTime(iso); };
  var fDay = function (iso) { return new Date(iso).toLocaleDateString("he-IL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }); };
  var fMonth = function (iso) { return new Date(iso).toLocaleDateString("he-IL", { timeZone: TZ, month: "long", year: "numeric" }); };
  var dayKey = function (iso) { return new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ }); };
  var todayKey = function () { return dayKey(new Date().toISOString()); };
  var fSize = function (b) { return b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + " KB" : (b / 1048576).toFixed(1) + " MB"; };
  var ext = function (name) { var m = /\.([a-z0-9]{1,5})$/i.exec(name || ""); return m ? m[1].toLowerCase() : ""; };
  var isSoon = function (iso) { var t = new Date(iso).getTime() - Date.now(); return t < 3 * 864e5; };
  var localInput = function (iso) { // ISO → value for <input type=date|time> in Israel time
    if (!iso) return { d: "", t: "" };
    var d = new Date(iso);
    return { d: dayKey(iso), t: d.toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) };
  };
  var fromLocal = function (d, t) { // Israel local date+time → ISO
    if (!d) return null;
    var guess = new Date(d + "T" + (t || "09:00") + ":00Z");
    var off = new Date(guess.toLocaleString("en-US", { timeZone: TZ })).getTime() - new Date(guess.toLocaleString("en-US", { timeZone: "UTC" })).getTime();
    return new Date(guess.getTime() - off).toISOString();
  };

  function toast(text, err) {
    var el = $("#toast");
    el.textContent = text; el.className = "toast" + (err ? " err" : ""); el.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { el.hidden = true; }, err ? 5000 : 2600);
  }
  var ERR = { missing: "חסרים שדות חובה.", bad_area: "התחום שנבחר לא קיים. רעננו את הדף.", no_areas: "צריך להשאיר לפחות תחום אחד.", forbidden: "אין לך הרשאה למערכת התיקים. פנו למנהל/ת המערכת.", too_large: "הקובץ גדול מ-20MB.", conflict: "מישהו אחר שמר שינוי באותו רגע. נסו שוב.", confirm_required: "מספר התיק שהוקלד אינו תואם.", not_found: "לא נמצא.", incomplete: "ההעלאה לא הושלמה. נסו שוב." };
  var errText = function (e) { return ERR[e && e.message] || "אירעה שגיאה (" + ((e && e.message) || "") + "). נסו שוב."; };

  // ---------- API ----------
  function user() { return window.netlifyIdentity && netlifyIdentity.currentUser(); }
  function token() {
    var u = user();
    if (!u) return Promise.reject(new Error("login"));
    return u.jwt();
  }
  function api(method, path, body) {
    return token().then(function (t) {
      return fetch("/api/cases" + (path || ""), {
        method: method, cache: "no-store",
        headers: { authorization: "Bearer " + t, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
    }).then(function (r) {
      if (r.status === 401) throw new Error("login");
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || String(r.status)); return j; });
    }).catch(function (e) {
      if (e.message === "login") showLogin("login", "פג תוקף ההתחברות. נא להתחבר מחדש.");
      throw e;
    });
  }
  function putChunk(caseId, docId, i, blob, onProgress) { return putPath("/api/cases/" + caseId + "/docs/" + docId + "/chunks/" + i, blob, onProgress); }
  function putPath(path, blob, onProgress) {
    return token().then(function (t) {
      return new Promise(function (resolve, reject) {
        var x = new XMLHttpRequest();
        x.open("PUT", path);
        x.setRequestHeader("authorization", "Bearer " + t);
        x.setRequestHeader("content-type", "application/octet-stream");
        x.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded); };
        x.onload = function () { x.status < 300 ? resolve() : reject(new Error((JSON.parse(x.responseText || "{}").error) || x.status)); };
        x.onerror = function () { reject(new Error("network")); };
        x.send(blob);
      });
    });
  }
  function fetchFile(caseId, doc) {
    return token().then(function (t) {
      return fetch("/api/cases/" + caseId + "/docs/" + doc.id + "/file", { headers: { authorization: "Bearer " + t }, cache: "no-store" });
    }).then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
      .then(function (b) { return new Blob([b], { type: doc.type }); });
  }

  // ---------- login ----------
  var loginMode = "login", recoveredUser = null, started = false;
  function lMsg(t, kind) { var el = $("#l-msg"); el.textContent = t || ""; el.className = "login-msg" + (t ? " show " + (kind || "err") : ""); }
  function heError(e) {
    var t = ((e && (e.json && (e.json.error_description || e.json.msg || e.json.error))) || (e && e.message) || "").toLowerCase();
    if (t.indexOf("invalid") > -1 || t.indexOf("no user") > -1) return "הדוא\"ל או הסיסמה שגויים.";
    if (t.indexOf("not confirmed") > -1) return "החשבון עדיין לא אושר. יש לאשר את ההזמנה מהמייל.";
    if (t.indexOf("expired") > -1 || t.indexOf("not found") > -1) return "הקישור פג תוקף או כבר נוצל. בקשו קישור חדש.";
    if (t.indexOf("fetch") > -1 || t.indexOf("network") > -1) return "אין חיבור לשרת. בדקו את החיבור לאינטרנט.";
    return "אירעה שגיאה. נסו שוב.";
  }
  function setLoginMode(m) {
    loginMode = m; lMsg("");
    var c = {
      login: ["מערכת ניהול תיקים", "כניסה עם פרטי ההתחברות של אזור הניהול", "כניסה", "שכחתי סיסמה", 1, 1, 0],
      forgot: ["איפוס סיסמה", "נשלח אליכם מייל עם קישור לבחירת סיסמה חדשה", "שליחת קישור לאיפוס", "חזרה לכניסה", 1, 0, 0],
      invite: ["ברוכים הבאים!", "בחרו סיסמה לחשבון שלכם", "שמירת סיסמה וכניסה", "", 0, 1, 1],
      recovery: ["בחירת סיסמה חדשה", "הזינו סיסמה חדשה לחשבון", "שמירת סיסמה וכניסה", "", 0, 1, 1],
    }[m];
    $("#l-title").textContent = c[0]; $("#l-sub").textContent = c[1]; $("#l-submit").textContent = c[2]; $("#l-submit").disabled = false;
    $("#l-switch").textContent = c[3]; $("#l-switch").hidden = !c[3];
    $("#l-email-f").hidden = !c[4]; $("#l-pass-f").hidden = !c[5]; $("#l-pass2-f").hidden = !c[6];
    $("#l-pass-label").textContent = c[6] ? "סיסמה חדשה (לפחות 8 תווים)" : "סיסמה";
  }
  function showLogin(m, message) {
    $("#loading").hidden = true; $("#app").hidden = true; $("#login").hidden = false;
    setLoginMode(m || "login");
    if (message) lMsg(message);
    setTimeout(function () { var f = $("#l-form .field:not([hidden]) input"); f && f.focus(); }, 50);
  }
  $("#l-switch").addEventListener("click", function () { setLoginMode(loginMode === "login" ? "forgot" : "login"); });
  $("#l-form").addEventListener("submit", function (e) {
    e.preventDefault(); lMsg("");
    var g = netlifyIdentity.gotrue, b = $("#l-submit");
    var email = $("#l-email").value.trim(), pass = $("#l-pass").value, pass2 = $("#l-pass2").value;
    var fail = function (err) { setLoginMode(loginMode); lMsg(heError(err)); };
    if (loginMode === "login") {
      if (!email || !pass) return lMsg("נא למלא דוא\"ל וסיסמה.");
      b.disabled = true; b.textContent = "מתחבר…";
      g.login(email, pass, true).then(function () { location.reload(); }, fail);
    } else if (loginMode === "forgot") {
      if (!email) return lMsg("נא להזין כתובת דוא\"ל.");
      b.disabled = true;
      g.requestPasswordRecovery(email).then(function () { setLoginMode("forgot"); lMsg("אם הכתובת רשומה, נשלח אליה מייל עם קישור לאיפוס.", "ok"); }, fail);
    } else {
      if (pass.length < 8) return lMsg("הסיסמה צריכה להכיל לפחות 8 תווים.");
      if (pass !== pass2) return lMsg("הסיסמאות אינן תואמות.");
      b.disabled = true;
      (loginMode === "invite" ? g.acceptInvite(window.__asToken.token, pass, true) : recoveredUser.update({ password: pass }))
        .then(function () { location.replace(location.pathname); }, fail);
    }
  });
  var decided = false;
  function decide(u) {
    if (decided) return; decided = true;
    var t = window.__asToken;
    if (t && t.type === "invite") return showLogin("invite");
    if (t && t.type === "recovery") return netlifyIdentity.gotrue.recover(t.token, true).then(function (ru) { recoveredUser = ru; showLogin("recovery"); }, function (err) { showLogin("forgot", heError(err)); });
    if (u) return start(u);
    showLogin("login");
  }
  netlifyIdentity.on("init", decide);
  setTimeout(function () { decide(netlifyIdentity.currentUser()); }, 3000);
  netlifyIdentity.on("logout", function () { location.replace(location.pathname); });

  // ---------- app shell ----------
  var state = { q: "", status: "active", cases: null, current: null, tab: "timeline", evFilter: "all" };

  function start(u) {
    if (started) return; started = true;
    $("#loading").hidden = true; $("#login").hidden = true; $("#app").hidden = false;
    $("#me").textContent = (u.user_metadata && u.user_metadata.full_name) || u.email;
    // Back to the site admin (on the cases subdomain it lives on the main domain)
    var roles = ((u.app_metadata && u.app_metadata.roles) || []).filter(function (x) { return /^(admin|content|leads|cases)$/.test(x); });
    var canAdmin = !roles.length || roles.some(function (r) { return r === "admin" || r === "content" || r === "leads"; });
    var toAdmin = $("#to-admin");
    if (canAdmin) {
      if (/^cases\./.test(location.hostname)) toAdmin.href = "https://www." + location.hostname.replace(/^cases\./, "") + "/admin/";
      else if (roles.length && roles.indexOf("admin") < 0 && roles.indexOf("content") < 0) toAdmin.href = "/admin/leads/";
      toAdmin.hidden = false;
    }
    $("#logout").addEventListener("click", function () { var x = user(); x ? x.logout().then(function () { location.replace(location.pathname); }) : location.reload(); });
    window.addEventListener("hashchange", route);
    document.addEventListener("visibilitychange", function () { if (!document.hidden && state.current && !$("#dlg").open) refreshCase(); });
    loadConfig().catch(function () {}).then(route);
  }

  function setNav(name) { $$(".top-nav a").forEach(function (a) { a.toggleAttribute("aria-current", a.dataset.nav === name); if (a.dataset.nav === name) a.setAttribute("aria-current", "page"); }); }
  function main(html) { var m = $("#main"); m.innerHTML = html; return m; }
  function loadingView() { main('<p class="muted" style="padding:40px 0;text-align:center">טוען…</p>'); }
  function errorView(e) {
    if (e.message === "login") return;
    main('<div class="empty">' + esc(errText(e)) + (e.message === "forbidden" ? "" : '<p><button class="btn" onclick="location.reload()">רענון</button></p>') + "</div>");
  }

  function route() {
    var h = location.hash.replace(/^#\/?/, "");
    var parts = h.split("/");
    if (parts[0] === "case" && parts[1]) return caseView(Number(parts[1]), parts[2]);
    if (parts[0] === "new") return newView();
    if (parts[0] === "upcoming") return upcomingView();
    if (parts[0] === "settings") return settingsView();
    return listView();
  }

  // ---------- list ----------
  var searchTimer;
  function listView() {
    setNav("list"); state.current = null;
    document.title = "תיקים | מערכת ניהול תיקים";
    var chips = [["active", "פעילים"], ["open", "פתוחים"], ["pending", "ממתינים"], ["closed", "סגורים"], ["", "הכל"]];
    main(
      '<div class="page-head"><h1>תיקים</h1><a class="btn btn-dark" href="#/new">+ תיק חדש</a></div>' +
      '<div class="layout"><div>' +
      '<div class="searchbar" role="search">' + icon("search", 20) +
      '<label class="sr-only" for="q">חיפוש תיקים</label><input id="q" type="search" placeholder="חיפוש לפי שם, מספר תיק, תאריך או כל מילה…" value="' + esc(state.q) + '" autocomplete="off"></div>' +
      '<div class="filters" role="group" aria-label="סינון לפי סטטוס">' + chips.map(function (c) { return '<button class="chip" type="button" data-st="' + c[0] + '" aria-pressed="' + (state.status === c[0]) + '">' + c[1] + "</button>"; }).join("") +
      '<span class="count" id="count" aria-live="polite"></span></div>' +
      '<div id="results"><p class="muted">טוען…</p></div></div>' +
      '<aside class="panel" aria-labelledby="up-h"><div class="panel-h"><h2 id="up-h">מועדים קרובים</h2><a href="#/upcoming" style="font-size:14px">לכל המועדים</a></div><div class="panel-b" id="upc"><p class="muted">טוען…</p></div></aside>' +
      "</div>"
    );
    var q = $("#q");
    q.addEventListener("input", function () { clearTimeout(searchTimer); searchTimer = setTimeout(function () { state.q = q.value; loadList(); }, 250); });
    $$(".chip").forEach(function (b) { b.addEventListener("click", function () { state.status = b.dataset.st; $$(".chip").forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); loadList(); }); });
    if (!("ontouchstart" in window)) q.focus();
    loadList();
    api("GET", "/upcoming?days=14").then(function (j) { $("#upc") && ($("#upc").innerHTML = upcomingList(j.hearings, 8) || '<p class="muted" style="margin:0">אין מועדים ב-14 הימים הקרובים.</p>'); }).catch(function () { $("#upc") && ($("#upc").innerHTML = '<p class="muted">לא נטען.</p>'); });
  }

  var listReq = 0;
  function loadList() {
    var my = ++listReq;
    api("GET", "?q=" + encodeURIComponent(state.q.trim()) + "&status=" + encodeURIComponent(state.status)).then(function (j) {
      if (my !== listReq || !$("#results")) return;
      state.cases = j.cases;
      renderList(j.cases);
    }).catch(function (e) { if ($("#results")) $("#results").innerHTML = '<div class="empty">' + esc(errText(e)) + "</div>"; });
  }

  function hlText(text) {
    var words = state.q.trim().split(/\s+/).filter(function (w) { return w.length > 1; });
    var out = esc(text);
    words.forEach(function (w) { var re = new RegExp("(" + esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"); out = out.replace(re, '<mark class="hl">$1</mark>'); });
    return out;
  }

  function renderList(list) {
    $("#count").textContent = list.length ? list.length + " תיקים" : "";
    if (!list.length) {
      $("#results").innerHTML = '<div class="empty">' + (state.q ? "לא נמצאו תיקים התואמים לחיפוש.<br><span style=\"font-size:14px\">החיפוש עובר על שמות, מספרי תיק, תאריכים, מסמכים, הערות ועדכונים.</span>" : 'עוד אין תיקים. <a href="#/new">פתיחת תיק ראשון</a>') + "</div>";
      return;
    }
    $("#results").innerHTML = '<table class="cases"><caption class="sr-only">רשימת תיקים</caption><thead><tr><th scope="col">מס\' תיק</th><th scope="col">שם התיק</th><th scope="col">תחום</th><th scope="col">עו"ד</th><th scope="col">סטטוס</th><th scope="col">מועד קרוב</th><th scope="col">עודכן</th></tr></thead><tbody>' +
      list.map(function (c) {
        var nh = c.nextHearing;
        return '<tr data-id="' + c.id + '">' +
          '<td class="no"><a href="#/case/' + c.id + '">' + hlText(c.no) + "</a></td>" +
          '<td><div class="client">' + (hlText(c.name || c.clientName) || '<span class="muted">ללא לקוח</span>') + '</div><div class="sub">' + (c.areaId ? hlText(c.sub || "") : [c.name && c.clientName ? hlText(c.clientName) : "", c.represent ? "מייצגים: " + hlText(c.represent) : "", hlText(c.title)].filter(Boolean).join(" · ")) + (c.procNum ? ' · <span class="ltr">' + hlText(c.procNum) + "</span>" : "") + "</div></td>" +
          '<td data-l="תחום">' + esc(c.area) + "</td>" +
          '<td data-l="עו&quot;ד">' + esc(c.lawyer) + "</td>" +
          '<td class="c-st"><span class="st st-' + c.status + '">' + STATUSES[c.status] + "</span></td>" +
          '<td data-l="מועד קרוב">' + (nh ? '<span class="due' + (isSoon(nh.date) ? " soon" : "") + '">' + fDate(nh.date) + "</span><div class=\"sub\">" + esc(nh.title) + "</div>" : '<span class="muted">—</span>') + "</td>" +
          '<td data-l="עודכן" class="sub">' + fDate(c.updatedAt) + "</td></tr>";
      }).join("") + "</tbody></table>";
    $$("#results tbody tr").forEach(function (tr) {
      tr.addEventListener("click", function (e) { if (e.target.closest("a")) return; location.hash = "#/case/" + tr.dataset.id; });
    });
  }

  function upcomingList(items, limit) {
    if (!items || !items.length) return "";
    var tk = todayKey();
    return '<ul class="up">' + items.slice(0, limit || 999).map(function (h) {
      var today = dayKey(h.date) === tk;
      return '<li><a href="#/case/' + h.caseId + '"><div class="up-d' + (today ? " today" : "") + '">' + (today ? "היום" : fDay(h.date)) + " · " + fTime(h.date) + '</div><div class="up-t">' + esc(h.title) + '</div><div class="up-d">תיק ' + esc(h.no) + " · " + esc(h.caseName || h.clientName || h.caseTitle) + (h.place ? " · " + esc(h.place) : "") + "</div></a></li>";
    }).join("") + "</ul>";
  }

  function upcomingView() {
    setNav("upcoming"); state.current = null;
    document.title = "מועדים קרובים | מערכת ניהול תיקים";
    main('<div class="page-head"><h1>מועדים קרובים</h1></div><div id="ub"><p class="muted">טוען…</p></div>');
    api("GET", "/upcoming?days=60").then(function (j) {
      if (!j.hearings.length) return ($("#ub").innerHTML = '<div class="empty">אין דיונים או מועדים ב-60 הימים הקרובים.</div>');
      var groups = {}, order = [];
      j.hearings.forEach(function (h) { var k = dayKey(h.date); if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(h); });
      $("#ub").innerHTML = '<div class="panel"><div class="panel-b">' + order.map(function (k) {
        return '<h2 class="day-h">' + (k === todayKey() ? "היום – " : "") + fDay(groups[k][0].date) + "</h2>" + upcomingList(groups[k]);
      }).join("") + "</div></div>";
    }).catch(errorView);
  }

  // ---------- case form (new + edit) – fields come from the area's definition ----------
  var OTHER = "אחר";
  function loadConfig(force) {
    if (state.config && !force) return Promise.resolve(state.config);
    return api("GET", "/config").then(function (j) {
      state.config = j.config; state.fieldTypes = j.types; state.roles = j.roles; state.canEditConfig = j.canEdit;
      var nav = $('[data-nav="settings"]'); if (nav) nav.hidden = !j.canEdit;
      return j.config;
    });
  }
  function areaById(id) { return ((state.config && state.config.areas) || []).filter(function (a) { return a.id === id; })[0] || null; }
  var vText = function (v) { return v && typeof v === "object" && !Array.isArray(v) ? (v.value === OTHER && v.other ? v.other : v.value) : v == null ? "" : String(v); };

  var fseq = 0;
  function inputHtml(f, val, attrs) {
    var id = "fx" + (++fseq), req = f.required ? " required" : "";
    var lab = '<label for="' + id + '">' + esc(f.label) + (f.required ? " *" : "") + "</label>";
    var a = attrs + ' id="' + id + '"' + req;
    var v = val == null ? "" : val;
    switch (f.type) {
      case "textarea": return '<div class="field field-wide">' + lab + "<textarea" + a + ">" + esc(v) + "</textarea></div>";
      case "select": {
        var cur = typeof v === "object" ? v.value : v, other = typeof v === "object" ? v.other || "" : "";
        var opts = (f.options || []).slice();
        if (cur && opts.indexOf(cur) < 0) opts.push(cur);
        return '<div class="field">' + lab + "<select" + a + ' data-select><option value="">בחירה…</option>' + opts.map(function (o) { return '<option' + (o === cur ? " selected" : "") + ">" + esc(o) + "</option>"; }).join("") + "</select>" +
          '<input class="other-in" data-other aria-label="' + esc(f.label) + ' – פירוט" placeholder="פירוט" value="' + esc(other) + '"' + (cur === OTHER ? "" : " hidden") + "></div>";
      }
      default: {
        var t = { date: "date", phone: "tel", email: "email", number: "text" }[f.type] || "text";
        var extra = (f.type === "phone" || f.type === "email" || f.type === "idnum" || f.type === "number") ? ' dir="ltr"' : "";
        if (f.type === "idnum") extra += ' inputmode="numeric"';
        if (f.type === "number") extra += ' inputmode="decimal"';
        return '<div class="field">' + lab + '<input type="' + t + '"' + a + extra + ' value="' + esc(v) + '"></div>';
      }
    }
  }
  function groupRow(f, row) {
    row = row || {};
    return '<div class="rep-row" role="group" aria-label="' + esc(f.label) + '">' + (f.sub || []).map(function (s) {
      return inputHtml({ label: s.label, type: s.type, options: s.options }, row[s.id], ' data-k="' + esc(s.id) + '"');
    }).join("") + '<button class="iconbtn rep-del" type="button" aria-label="הסרת שורה" title="הסרה">' + icon("x", 18) + "</button></div>";
  }
  function areaFieldsHtml(area, values) {
    values = values || {};
    var html = "", simple = [];
    var flush = function () { if (simple.length) { html += '<div class="grid2">' + simple.join("") + "</div>"; simple = []; } };
    area.fields.forEach(function (f) {
      if (f.type === "group") {
        flush();
        var rows = (values[f.id] || []).slice(); if (!rows.length) rows.push({});
        html += '<div class="group" data-group="' + esc(f.id) + '"><h3 class="sub-h">' + esc(f.label) + '</h3><div class="rep">' + rows.map(function (r) { return groupRow(f, r); }).join("") + "</div>" +
          '<button class="btn btn-sm rep-add" type="button" data-add="' + esc(f.id) + '">+ הוספה</button></div>';
      } else if (f.type === "textarea") { flush(); html += inputHtml(f, values[f.id], ' data-f="' + esc(f.id) + '"'); }
      else simple.push(inputHtml(f, values[f.id], ' data-f="' + esc(f.id) + '"'));
    });
    flush();
    return html || '<p class="muted">לתחום הזה עוד לא הוגדרו שדות.</p>';
  }
  // Cases opened before areas existed: offer their old details in the matching fields
  function legacyValues(c) {
    if (c.type || !c.client) return {};
    var P = parties(c), rep = repLabel(c);
    var clients = [{ name: c.client.name, idNum: c.client.idNum, phone: c.client.phone }].concat(P.extraClients).filter(function (x) { return x.name || x.idNum || x.phone; });
    return { name: c.name || c.title || "", represent: rep === "שכירות" ? "שוכר" : rep, clients: clients,
      oppLawyers: P.oppLawyer.name || P.oppLawyer.phone || P.oppLawyer.email ? [P.oppLawyer] : [], opponents: P.opponents,
      clientName: c.client.name, idNum: c.client.idNum, email: c.client.email, phone: c.client.phone, procNum: c.matter && c.matter.procNum };
  }

  function caseForm(c) {
    var isNew = !c;
    c = c || { status: "open" };
    var areas = state.config.areas, typeId = c.type || (isNew && areas.length === 1 ? areas[0].id : "");
    var values = c.type ? c.fields || {} : legacyValues(c);
    var lawyers = ["נטלי שלו", "מישל אלון", "אדיר זמר", "שגיא צרויה"];
    var v = function (x) { return esc(x || ""); };
    return '<form id="cf" novalidate>' +
      '<fieldset><legend>תחום</legend>' +
      (!isNew && !c.type ? '<p class="note-box">התיק נפתח לפני שהוגדרו תחומים. בחרו תחום, בדקו את הפרטים ושמרו.</p>' : "") +
      '<div class="field" style="max-width:420px"><label for="f-type">תחום התיק *</label><select id="f-type" required><option value="">בחירת תחום…</option>' +
      areas.map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === typeId ? " selected" : "") + ">" + esc(a.label) + "</option>"; }).join("") + "</select></div></fieldset>" +
      '<fieldset id="area-box"' + (typeId ? "" : " hidden") + '><legend id="area-legend">' + esc(typeId && areaById(typeId) ? "פרטי התיק – " + areaById(typeId).label : "פרטי התיק") + '</legend><div id="area-fields">' + (typeId && areaById(typeId) ? areaFieldsHtml(areaById(typeId), values) : "") + "</div></fieldset>" +
      '<fieldset id="gen-box"' + (typeId ? "" : " hidden") + '><legend>טיפול בתיק</legend><div class="grid2">' +
      '<div class="field"><label for="f-lawyer">עו"ד אחראי/ת</label><input id="f-lawyer" name="lawyer" list="dl-lawyers" value="' + v(c.lawyer) + '"></div>' +
      '<div class="field"><label for="f-status">סטטוס</label><select id="f-status" name="status">' + Object.keys(STATUSES).map(function (k) { return '<option value="' + k + '"' + (c.status === k ? " selected" : "") + ">" + STATUSES[k] + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="f-opened">תאריך פתיחה</label><input id="f-opened" name="openedAt" type="date" value="' + (c.openedAt ? dayKey(c.openedAt) : todayKey()) + '"></div>' +
      "</div>" +
      '<div class="field"><label for="f-desc">הערות כלליות</label><textarea id="f-desc" name="description">' + v(c.description) + "</textarea></div></fieldset>" +
      '<datalist id="dl-lawyers">' + lawyers.map(function (a) { return '<option value="' + esc(a) + '">'; }).join("") + "</datalist>" +
      '<div class="page-head"><button class="btn btn-dark" type="submit">' + (c.id ? "שמירת שינויים" : "פתיחת התיק") + '</button><a class="btn" href="' + (c.id ? "#/case/" + c.id : "#/") + '">ביטול</a></div>' +
      "</form>";
  }

  function bindForm(form, c) {
    var keep = c ? (c.type ? c.fields || {} : legacyValues(c)) : {};
    $("#f-type", form).addEventListener("change", function (e) {
      var area = areaById(e.target.value);
      if (area) { var cur = readValues(form); Object.keys(cur).forEach(function (k) { keep[k] = cur[k]; }); }
      $("#area-box", form).hidden = $("#gen-box", form).hidden = !area;
      if (!area) return;
      $("#area-legend", form).textContent = "פרטי התיק – " + area.label;
      $("#area-fields", form).innerHTML = areaFieldsHtml(area, keep);
      var first = $("#area-fields input, #area-fields select, #area-fields textarea", form); if (first) first.focus();
    });
    form.addEventListener("change", function (e) {
      if (!e.target.matches("[data-select]")) return;
      var o = e.target.parentNode.querySelector("[data-other]");
      o.hidden = e.target.value !== OTHER; if (!o.hidden) o.focus();
    });
    form.addEventListener("click", function (e) {
      var add = e.target.closest("[data-add]");
      if (add) {
        var area = areaById($("#f-type", form).value), f = area && area.fields.filter(function (x) { return x.id === add.dataset.add; })[0];
        if (!f) return;
        var box = $(".rep", add.parentNode);
        box.insertAdjacentHTML("beforeend", groupRow(f));
        $(".rep-row:last-child input, .rep-row:last-child select", box).focus();
      }
      var del = e.target.closest(".rep-del");
      if (del) { var row = del.closest(".rep-row"), next = row.nextElementSibling || row.previousElementSibling; var grp = row.closest(".group"); row.remove(); (next ? $("input, select", next) : $("[data-add]", grp)).focus(); }
    });
  }
  function selVal(sel) {
    var o = sel.parentNode.querySelector("[data-other]");
    return sel.value === OTHER ? { value: OTHER, other: o ? o.value.trim() : "" } : sel.value;
  }
  function readValues(form) {
    var out = {};
    $$("#area-fields [data-f]", form).forEach(function (el) { out[el.dataset.f] = el.matches("[data-select]") ? selVal(el) : el.value.trim(); });
    $$("#area-fields [data-group]", form).forEach(function (g) {
      out[g.dataset.group] = $$(".rep-row", g).map(function (row) {
        var o = {}; $$("[data-k]", row).forEach(function (el) { o[el.dataset.k] = el.matches("[data-select]") ? selVal(el) : el.value.trim(); }); return o;
      }).filter(function (o) { return Object.keys(o).some(function (k) { return vText(o[k]); }); });
    });
    return out;
  }
  function readForm(form) {
    var out = { type: $("#f-type", form).value, fields: readValues(form) };
    $$("#gen-box [name]", form).forEach(function (el) { out[el.name] = el.value.trim(); });
    if (out.openedAt) out.openedAt = fromLocal(out.openedAt, "12:00");
    return out;
  }
  function validate(form) {
    var bad = $$("[required]", form).filter(function (el) { return !el.closest("[hidden]") && !el.value.trim(); });
    $$("[aria-invalid]", form).forEach(function (el) { el.removeAttribute("aria-invalid"); });
    if (bad.length) { bad.forEach(function (el) { el.setAttribute("aria-invalid", "true"); }); bad[0].focus(); toast("נא למלא את שדות החובה (*).", true); return false; }
    return true;
  }
  function parties(c) { // older cases kept the other side as text
    var opp = (c.opponents && c.opponents.length) ? c.opponents : (c.matter && c.matter.opponent ? [{ name: c.matter.opponent, idNum: "" }] : []);
    var law = c.oppLawyer || { name: "", phone: "", email: "" };
    if (!law.name && c.matter && c.matter.opponentLawyer) law = { name: c.matter.opponentLawyer, phone: law.phone || "", email: law.email || "" };
    return { extraClients: c.extraClients || [], opponents: opp, oppLawyer: law };
  }

  function newView() {
    setNav("list"); state.current = null; state.importJob = null;
    document.title = "תיק חדש | מערכת ניהול תיקים";
    loadingView();
    loadConfig().then(function () {
      main('<a class="back" href="#/">' + icon("back", 16) + "חזרה לתיקים</a><div class=\"page-head\"><h1>פתיחת תיק חדש</h1></div>" +
        '<section class="ai-box" aria-labelledby="ai-h"><h2 id="ai-h">' + icon("doc", 20) + ' פתיחת תיק מחוזה סרוק</h2>' +
        '<p>העלו חוזה או מסמך (PDF או תמונה, עד 20MB). המערכת תקרא אותו, תבחר תחום, תמלא את השדות ותזהה תאריכים חשובים. אתם בודקים ומאשרים לפני שהתיק נפתח.</p>' +
        '<div class="drop" id="ai-drop"><div class="drop-row"><label class="btn btn-dark" for="ai-file" style="cursor:pointer">בחירת קובץ</label><input id="ai-file" type="file" accept="application/pdf,image/*" class="sr-only"><span class="muted">או גררו לכאן</span></div></div>' +
        '<div id="ai-status" class="ai-status" role="status" aria-live="polite"></div></section>' +
        '<p class="or-sep"><span>או מלאו ידנית</span></p>' +
        caseForm());
      var f = $("#cf");
      bindForm(f);
      bindImport(f);
      f.addEventListener("submit", function (e) {
        e.preventDefault();
        if (!validate(f)) return;
        var b = $("button[type=submit]", f); b.disabled = true; b.textContent = "שומר…";
        var job = state.importJob, picked = $$("#ai-dates input[type=checkbox]:checked", f).map(function (cb) { return state.importDates[+cb.value]; });
        api("POST", "", readForm(f)).then(function (j) {
          var id = j.case.id, steps = Promise.resolve();
          if (job) steps = steps.then(function () { return api("POST", "/" + id + "/docs/from-import", { job: job, category: "הסכם" }); }).catch(function () { toast("התיק נפתח, אבל צירוף החוזה נכשל – העלו אותו בלשונית מסמכים.", true); });
          picked.forEach(function (d) { steps = steps.then(function () { return api("POST", "/" + id + "/hearings", { title: d.title, date: fromLocal(d.date, d.time || "09:00"), note: d.quote ? "מתוך החוזה: " + d.quote : "" }); }).catch(function () {}); });
          return steps.then(function () {
            toast("נפתח תיק " + String(id).padStart(4, "0"));
            state.current = null; state.importJob = null;
            location.hash = "#/case/" + id;
          });
        }).catch(function (err) { b.disabled = false; b.textContent = "פתיחת התיק"; if (err.message !== "login") toast(errText(err), true); });
      });
    }).catch(errorView);
  }

  // ---------- open a case from a scanned contract (AI) ----------
  var AI_ERR = { too_large: "הקובץ גדול מ-20MB.", bad_type: "אפשר להעלות PDF או תמונה (JPG, PNG).", no_api_key: "קריאת חוזים עדיין לא הוגדרה בשרת (חסר מפתח AI).", file_rejected: "לא הצלחתי לקרוא את הקובץ. נסו PDF אחר או סריקה ברורה יותר.", bad_output: "הקריאה לא הצליחה. נסו שוב.", failed: "הקריאה לא הצליחה. נסו שוב.", start_failed: "לא הצלחתי להתחיל את הקריאה. נסו שוב." };
  function aiStatus(html, cls) { var el = $("#ai-status"); if (el) { el.innerHTML = html; el.className = "ai-status " + (cls || ""); } }
  function bindImport(form) {
    var drop = $("#ai-drop");
    ["dragenter", "dragover"].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
    ["dragleave", "drop"].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
    drop.addEventListener("drop", function (e) { if (e.dataTransfer.files[0]) runImport(e.dataTransfer.files[0], form); });
    $("#ai-file").addEventListener("change", function (e) { if (e.target.files[0]) runImport(e.target.files[0], form); e.target.value = ""; });
  }
  function runImport(file, form) {
    var type = file.type || (/\.pdf$/i.test(file.name) ? "application/pdf" : "");
    if (file.size > MAX_FILE) return aiStatus(esc(AI_ERR.too_large), "err");
    if (!/^(application\/pdf|image\/(jpeg|png|webp|gif))$/.test(type)) return aiStatus(esc(AI_ERR.bad_type), "err");
    $("#ai-file").disabled = true;
    var fail = function (e) { $("#ai-file").disabled = false; aiStatus(esc(AI_ERR[e && e.message] || errText(e)), "err"); };
    aiStatus('<progress max="1" value="0"></progress> מעלה את ' + esc(file.name) + "…");
    api("POST", "/import", { name: file.name, size: file.size, type: type }).then(function (j) {
      var job = j.job, i = 0;
      var next = function () {
        if (i >= job.chunks) return api("POST", "/import/" + job.id + "/run");
        var start = i * CHUNK, part = file.slice(start, Math.min(file.size, start + CHUNK)), idx = i++;
        return putPath("/api/cases/import/" + job.id + "/chunks/" + idx, part, function (loaded) { var pr = $("#ai-status progress"); if (pr) pr.value = (start + loaded) / file.size; }).then(next);
      };
      return next().then(function () { return poll(job.id, form, Date.now()); });
    }).catch(fail);
  }
  function poll(id, form, t0) {
    var secs = Math.round((Date.now() - t0) / 1000);
    aiStatus('<span class="spinner" aria-hidden="true"></span> קורא את החוזה… ' + (secs > 4 ? '<span class="muted">(' + secs + " שניות – חוזה סרוק יכול לקחת עד דקה או שתיים)</span>" : ""));
    return new Promise(function (r) { setTimeout(r, 2500); }).then(function () { return api("GET", "/import/" + id); }).then(function (j) {
      if (j.job.status === "done") return applyImport(j.job, form);
      if (j.job.status === "error") { var er = new Error(j.job.error || "failed"); er.detail = j.job.errorDetail; throw er; }
      if (j.job.status === "queued" && Date.now() - t0 > 60e3) { var eq = new Error("start_failed"); eq.detail = "background function did not start"; throw eq; }
      if (Date.now() - t0 > 6 * 60e3) throw new Error("failed");
      if (!document.body.contains(form)) return; // left the page
      return poll(id, form, t0);
    }).catch(function (e) { $("#ai-file") && ($("#ai-file").disabled = false); aiStatus(esc(AI_ERR[e.message] || errText(e)) + (e.detail ? '<br><small class="muted ltr">' + esc(e.detail) + "</small>" : ""), "err"); });
  }
  function applyImport(job, form) {
    var r = job.result || {}, area = areaById(r.areaId);
    $("#ai-file").disabled = false;
    if (!area) return aiStatus("לא הצלחתי לזהות לאיזה תחום שייך המסמך. בחרו תחום ומלאו ידנית." + (r.summary ? "<br>" + esc(r.summary) : ""), "err");
    state.importJob = job.id; state.importDates = r.dates || [];
    $("#f-type", form).value = area.id;
    $("#area-box", form).hidden = $("#gen-box", form).hidden = false;
    $("#area-legend", form).textContent = "פרטי התיק – " + area.label;
    $("#area-fields", form).innerHTML = areaFieldsHtml(area, r.fields || {});
    (r.uncertain || []).forEach(function (fid) {
      var el = $('#area-fields [data-f="' + fid + '"]', form), box = el ? el.closest(".field") : $('#area-fields [data-group="' + fid + '"]', form);
      if (!box) return;
      box.classList.add("ai-check");
      box.insertAdjacentHTML("beforeend", '<span class="ai-flag">' + icon("note", 14) + " לבדוק – לא בטוח</span>");
    });
    var desc = $("#f-desc", form);
    if (desc && !desc.value.trim() && (r.summary || r.documentType)) desc.value = [r.documentType, r.summary, r.notes].filter(Boolean).join("\n");
    var old = $("#ai-dates", form); if (old) old.remove();
    if (state.importDates.length) {
      $("#gen-box", form).insertAdjacentHTML("beforebegin", '<fieldset id="ai-dates"><legend>תאריכים חשובים שזוהו בחוזה</legend><p class="muted" style="margin-top:0">המסומנים יתווספו כמועדים בתיק (ויופיעו ב"מועדים קרובים" ובמייל היומי).</p>' +
        state.importDates.map(function (d, i) {
          return '<label class="ai-date"><input type="checkbox" value="' + i + '"' + (d.date >= todayKey() ? " checked" : "") + '><span><b>' + fDay(d.date + "T12:00:00Z") + (d.time ? " · " + esc(d.time) : "") + "</b> – " + esc(d.title) + (d.quote ? '<br><span class="muted">"' + esc(d.quote) + '"</span>' : "") + "</span></label>";
        }).join("") + "</fieldset>");
    }
    var n = (r.uncertain || []).length;
    aiStatus("✓ " + esc(r.documentType || "המסמך") + " נקרא. התחום: <b>" + esc(area.label) + "</b>. " + (n ? "סימנתי " + n + " שדות לבדיקה. " : "") + "בדקו את הפרטים למטה ולחצו \"פתיחת התיק\". החוזה יצורף למסמכי התיק.", "ok");
    $("#area-box", form).scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- settings: areas and their fields (admins) ----------
  var draft = null, selArea = 0;
  function settingsView() {
    setNav("settings"); state.current = null;
    document.title = "תחומים ושדות | מערכת ניהול תיקים";
    loadingView();
    loadConfig(true).then(function () {
      if (!state.canEditConfig) return main('<div class="empty">רק מנהל/ת יכול/ה לערוך תחומים ושדות.</div>');
      draft = JSON.parse(JSON.stringify(state.config)); selArea = Math.min(selArea, draft.areas.length - 1);
      renderSettings();
    }).catch(errorView);
  }
  var nid = function (p) { return p + Math.random().toString(36).slice(2, 8); };
  function typeOptions(cur, allowGroup) {
    return Object.keys(state.fieldTypes).filter(function (k) { return allowGroup || k !== "group"; }).map(function (k) { return '<option value="' + k + '"' + (k === cur ? " selected" : "") + ">" + esc(state.fieldTypes[k]) + "</option>"; }).join("");
  }
  function roleOptions(cur) { return Object.keys(state.roles).map(function (k) { return '<option value="' + k + '"' + (k === (cur || "") ? " selected" : "") + ">" + esc(state.roles[k]) + "</option>"; }).join(""); }
  function optionsEditor(path, f) {
    return '<div class="opts"><span class="lbl">ערכים לבחירה</span>' + (f.options || []).map(function (o, i) {
      return '<div class="opt-row"><label class="sr-only" for="o-' + path + "-" + i + '">ערך ' + (i + 1) + '</label><input class="inp" id="o-' + path + "-" + i + '" data-path="' + path + '" data-opt="' + i + '" value="' + esc(o) + '"><button class="iconbtn" type="button" data-act="del-opt" data-path="' + path + '" data-i="' + i + '" aria-label="מחיקת הערך ' + esc(o) + '">' + icon("x", 16) + "</button></div>";
    }).join("") + '<button class="btn btn-sm" type="button" data-act="add-opt" data-path="' + path + '">+ הוספת ערך</button>' +
      '<p class="hint">ערך בשם "אחר" פותח בטופס שדה טקסט לפירוט.</p></div>';
  }
  function fieldEditor(f, path, i, count, isSub) {
    var lbl = isSub ? "שדה בקבוצה" : "שדה";
    return '<div class="fe' + (isSub ? " fe-sub" : "") + '" data-fe="' + path + '">' +
      '<div class="fe-row">' +
      '<div class="field"><label for="fl-' + path + '">שם ה' + lbl + '</label><input class="inp" id="fl-' + path + '" data-path="' + path + '" data-prop="label" value="' + esc(f.label) + '"></div>' +
      '<div class="field"><label for="ft-' + path + '">סוג השדה</label><select class="inp" id="ft-' + path + '" data-path="' + path + '" data-prop="type">' + typeOptions(f.type, !isSub) + "</select></div>" +
      '<div class="field"><label for="fr-' + path + '">תפקיד</label><select class="inp" id="fr-' + path + '" data-path="' + path + '" data-prop="role">' + roleOptions(f.role) + "</select></div>" +
      (isSub || f.type === "group" ? "" : '<label class="chk"><input type="checkbox" data-path="' + path + '" data-prop="required"' + (f.required ? " checked" : "") + "> חובה</label>") +
      '<div class="fe-act">' +
      '<button class="iconbtn" type="button" data-act="up" data-path="' + path + '"' + (i === 0 ? " disabled" : "") + ' aria-label="הזזה למעלה: ' + esc(f.label) + '" title="למעלה">▲</button>' +
      '<button class="iconbtn" type="button" data-act="down" data-path="' + path + '"' + (i === count - 1 ? " disabled" : "") + ' aria-label="הזזה למטה: ' + esc(f.label) + '" title="למטה">▼</button>' +
      '<button class="iconbtn" type="button" data-act="del" data-path="' + path + '" aria-label="מחיקת ה' + lbl + ": " + esc(f.label) + '" title="מחיקה">' + icon("trash", 16) + "</button></div></div>" +
      (f.type === "select" ? optionsEditor(path, f) : "") +
      (f.type === "group" ? '<div class="subs"><span class="lbl">השדות בכל שורה (כפתור + בטופס מוסיף שורה)</span>' + (f.sub || []).map(function (s, j) { return fieldEditor(s, path + ".sub." + j, j, f.sub.length, true); }).join("") +
        '<button class="btn btn-sm" type="button" data-act="add-sub" data-path="' + path + '">+ הוספת שדה לקבוצה</button></div>' : "") +
      "</div>";
  }
  function renderSettings() {
    var a = draft.areas[selArea];
    main('<div class="page-head"><h1>תחומים ושדות</h1><button class="btn btn-dark" type="button" id="cfg-save">שמירת ההגדרות</button></div>' +
      '<p class="muted" style="margin-top:-8px">כאן מגדירים את התחומים, ואילו שדות יופיעו בטופס התיק בכל תחום. שינוי לא מוחק מידע מתיקים קיימים.</p>' +
      '<div class="cfg"><nav class="cfg-areas" aria-label="תחומים"><ul>' + draft.areas.map(function (x, i) {
        return '<li><button type="button" data-area="' + i + '"' + (i === selArea ? ' aria-current="true"' : "") + ">" + esc(x.label || "(ללא שם)") + '<span class="n">' + x.fields.length + "</span></button></li>";
      }).join("") + '</ul><button class="btn btn-sm" type="button" data-act="add-area">+ תחום חדש</button></nav>' +
      '<section class="cfg-main panel" aria-labelledby="cfg-h">' + (a ?
        '<div class="panel-h"><h2 id="cfg-h">' + esc(a.label || "תחום חדש") + '</h2><button class="btn btn-sm btn-danger" type="button" data-act="del-area">מחיקת התחום</button></div><div class="panel-b">' +
        '<div class="field" style="max-width:420px"><label for="area-label">שם התחום</label><input class="inp" id="area-label" data-area-label value="' + esc(a.label) + '"></div>' +
        '<h3 class="sub-h">השדות בטופס</h3>' + (a.fields.length ? a.fields.map(function (f, i) { return fieldEditor(f, String(i), i, a.fields.length, false); }).join("") : '<p class="muted">עוד אין שדות.</p>') +
        '<button class="btn" type="button" data-act="add-field">+ הוספת שדה</button></div>' : '<div class="panel-b">אין תחומים.</div>') +
      "</section></div>");
    var root = $("#main");
    $("#cfg-save").addEventListener("click", saveSettings);
    root.addEventListener("input", onSettingsInput);
    root.addEventListener("change", onSettingsInput);
    root.addEventListener("click", onSettingsClick);
  }
  function getAt(path) { // "2" or "2.sub.1" → { list, i, obj }
    var a = draft.areas[selArea], parts = path.split(".sub."), list = a.fields, obj = list[+parts[0]], i = +parts[0];
    if (parts.length > 1) { list = obj.sub; i = +parts[1]; obj = list[i]; }
    return { list: list, i: i, obj: obj };
  }
  function onSettingsInput(e) {
    var t = e.target;
    if (t.hasAttribute("data-area-label")) { draft.areas[selArea].label = t.value; var b = $('[data-area="' + selArea + '"]'); if (b) b.firstChild.textContent = t.value || "(ללא שם)"; $("#cfg-h").textContent = t.value || "תחום חדש"; return; }
    if (!t.dataset.path) return;
    var at = getAt(t.dataset.path);
    if (t.dataset.opt != null) { at.obj.options[+t.dataset.opt] = t.value; return; }
    var prop = t.dataset.prop; if (!prop) return;
    if (prop === "required") at.obj.required = t.checked;
    else if (prop === "type") {
      if (e.type !== "change") return;
      at.obj.type = t.value;
      if (t.value === "select" && !at.obj.options) at.obj.options = [""];
      if (t.value === "group" && !at.obj.sub) at.obj.sub = [{ id: nid("f_"), label: "שם", type: "text" }];
      rerender(t.id);
    } else at.obj[prop] = t.value;
  }
  function rerender(focusId) { var y = window.scrollY; renderSettings(); window.scrollTo(0, y); var el = focusId && document.getElementById(focusId); if (el) el.focus(); }
  function onSettingsClick(e) {
    var ab = e.target.closest("[data-area]");
    if (ab) { selArea = +ab.dataset.area; return rerender(); }
    var b = e.target.closest("[data-act]"); if (!b) return;
    var a = draft.areas[selArea], act = b.dataset.act, at = b.dataset.path != null ? getAt(b.dataset.path) : null;
    if (act === "add-area") { draft.areas.push({ id: nid("a_"), label: "תחום חדש", fields: [] }); selArea = draft.areas.length - 1; rerender("area-label"); $("#area-label").select(); }
    else if (act === "del-area") {
      if (draft.areas.length < 2) return toast(ERR.no_areas, true);
      if (!confirm('למחוק את התחום "' + a.label + '"? תיקים קיימים בתחום הזה יישארו, אבל לא ניתן יהיה לערוך את השדות שלהם עד שתבחרו להם תחום אחר.')) return;
      draft.areas.splice(selArea, 1); selArea = 0; rerender();
    }
    else if (act === "add-field") { a.fields.push({ id: nid("f_"), label: "", type: "text", required: false, role: "" }); rerender("fl-" + (a.fields.length - 1)); }
    else if (act === "add-sub") { at.obj.sub.push({ id: nid("f_"), label: "", type: "text", role: "" }); rerender("fl-" + b.dataset.path + ".sub." + (at.obj.sub.length - 1)); }
    else if (act === "del") { if (!confirm('למחוק את השדה "' + (at.obj.label || "") + '"? המידע שכבר נשמר בתיקים לא יימחק.')) return; at.list.splice(at.i, 1); rerender(); }
    else if (act === "up" || act === "down") {
      var j = at.i + (act === "up" ? -1 : 1); if (j < 0 || j >= at.list.length) return;
      var tmp = at.list[at.i]; at.list[at.i] = at.list[j]; at.list[j] = tmp;
      var np = b.dataset.path.replace(/(\d+)$/, String(j)); rerender(); var nb = $('[data-act="' + act + '"][data-path="' + np + '"]'); (nb && !nb.disabled ? nb : $('[data-path="' + np + '"]')).focus();
    }
    else if (act === "add-opt") { (at.obj.options = at.obj.options || []).push(""); rerender("o-" + b.dataset.path + "-" + (at.obj.options.length - 1)); }
    else if (act === "del-opt") { at.obj.options.splice(+b.dataset.i, 1); rerender(); }
  }
  function saveSettings() {
    var bad = [];
    draft.areas.forEach(function (a) {
      if (!a.label.trim()) bad.push("תחום בלי שם");
      a.fields.forEach(function (f) {
        if (!f.label.trim()) bad.push("שדה בלי שם בתחום " + a.label);
        if (f.type === "select" && !(f.options || []).some(function (o) { return o.trim(); })) bad.push('לשדה "' + f.label + '" אין ערכים לבחירה');
        if (f.type === "group" && !(f.sub || []).some(function (s) { return s.label.trim(); })) bad.push('בקבוצה "' + f.label + '" אין שדות');
      });
    });
    if (bad.length) return toast(bad[0], true);
    var b = $("#cfg-save"); b.disabled = true; b.textContent = "שומר…";
    api("PUT", "/config", { areas: draft.areas }).then(function (j) {
      state.config = j.config; draft = JSON.parse(JSON.stringify(j.config)); b.disabled = false; b.textContent = "שמירת ההגדרות"; rerender(); toast("ההגדרות נשמרו");
    }).catch(function (err) { b.disabled = false; b.textContent = "שמירת ההגדרות"; toast(errText(err), true); });
  }

  // ---------- case page ----------
  function caseView(id, tab) {
    setNav("list");
    if (tab) state.tab = tab;
    if (!state.current || state.current.id !== id) { state.tab = tab || "timeline"; state.evFilter = "all"; loadingView(); }
    else renderCase();
    api("GET", "/" + id).then(function (j) { state.current = j.case; renderCase(); }).catch(errorView);
  }
  function refreshCase() {
    var c = state.current; if (!c) return;
    api("GET", "/" + c.id).then(function (j) { if (state.current && state.current.id === j.case.id && j.case.updatedAt !== state.current.updatedAt) { state.current = j.case; renderCase(true); } }).catch(function () {});
  }
  function setCase(j, msg) { state.current = j.case; renderCase(true); if (msg) toast(msg); }

  function renderCase(keepFocus) {
    var c = state.current;
    var no = String(c.id).padStart(4, "0");
    var D = c.display || null, cl = c.client || {}, mt = c.matter || {};
    var heading = D ? D.name || D.clientName || "ללא שם" : c.name || cl.name || "ללא לקוח";
    document.title = "תיק " + no + " – " + heading + " | מערכת ניהול תיקים";
    var readyDocs = c.docs.filter(function (d) { return d.status === "ready"; });
    var openH = c.hearings.filter(function (h) { return !h.done; });
    var fact = function (l, v, cls) { return v ? "<div><dt>" + l + '</dt><dd class="' + (cls || "") + '">' + v + "</dd></div>" : ""; };
    var tel = (cl.phone || "").replace(/[^\d+]/g, "");
    var tabs = [["timeline", "השתלשלות"], ["docs", "מסמכים", readyDocs.length], ["hearings", "דיונים ומועדים", openH.length], ["details", "פרטי התיק"]];
    var active = document.activeElement && document.activeElement.id;
    main(
      '<a class="back" href="#/">' + icon("back", 16) + "חזרה לתיקים</a>" +
      '<section class="case-top" aria-labelledby="case-h"><div class="case-title"><span class="case-no">תיק ' + no + '</span><h1 id="case-h">' + esc(heading) + (D ? ' <span class="muted" style="font-weight:300">· ' + esc(D.areaLabel) + "</span>" : c.title ? ' <span class="muted" style="font-weight:300">· ' + esc(c.title) + "</span>" : "") + "</h1>" +
      '<label class="sr-only" for="cst">סטטוס התיק</label><select id="cst">' + Object.keys(STATUSES).map(function (k) { return '<option value="' + k + '"' + (c.status === k ? " selected" : "") + ">" + STATUSES[k] + "</option>"; }).join("") + "</select></div>" +
      '<dl class="facts">' +
      (D ? typedFacts(c) : (c.name ? fact("לקוח", esc(cl.name)) : "") + fact("את מי מייצגים", esc(repLabel(c))) + fact("תחום", esc(mt.area)) +
        fact("טלפון", tel ? '<a href="tel:' + esc(tel) + '" class="ltr">' + esc(cl.phone) + "</a>" : "") +
        fact("דוא\"ל", cl.email ? '<a href="mailto:' + esc(cl.email) + '" class="ltr">' + esc(cl.email) + "</a>" : "") +
        fact("ת.ז. / ח.פ.", esc(cl.idNum), "ltr") + fact("בית משפט", esc(mt.court)) + fact("מספר הליך", esc(mt.procNum), "ltr") + partyFacts(c)) +
      fact("עו\"ד אחראי/ת", esc(c.lawyer)) +
      fact("נפתח", fDate(c.openedAt)) +
      (openH[0] ? fact("מועד קרוב", '<span class="due' + (isSoon(nextOpen(c).date) ? " soon" : "") + '">' + fDate(nextOpen(c).date) + " · " + esc(nextOpen(c).title) + "</span>") : "") +
      "</dl></section>" +
      '<div class="tabs" role="tablist" aria-label="חלקי התיק">' + tabs.map(function (t) { return '<button role="tab" id="tab-' + t[0] + '" aria-controls="panel" aria-selected="' + (state.tab === t[0]) + '" tabindex="' + (state.tab === t[0] ? 0 : -1) + '" data-tab="' + t[0] + '">' + t[1] + (t[2] ? '<span class="n">' + t[2] + "</span>" : "") + "</button>"; }).join("") + "</div>" +
      '<div id="panel" role="tabpanel" aria-labelledby="tab-' + state.tab + '"></div>'
    );
    $("#cst").addEventListener("change", function (e) {
      api("PATCH", "/" + c.id, { status: e.target.value }).then(function (j) { setCase(j, "הסטטוס עודכן"); }).catch(function (err) { toast(errText(err), true); renderCase(); });
    });
    var tabBtns = $$(".tabs button");
    tabBtns.forEach(function (b, i) {
      b.addEventListener("click", function () { state.tab = b.dataset.tab; history.replaceState(null, "", "#/case/" + c.id + "/" + state.tab); renderCase(); $("#tab-" + state.tab).focus(); });
      b.addEventListener("keydown", function (e) {
        var d = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0;
        if (d) { e.preventDefault(); tabBtns[(i + d + tabBtns.length) % tabBtns.length].click(); }
      });
    });
    ({ timeline: renderTimeline, docs: renderDocs, hearings: renderHearings, details: renderDetails })[state.tab](c);
    if (keepFocus && active && document.getElementById(active)) document.getElementById(active).focus();
  }
  // Facts for a case with an area: every filled field, in the area's order (+ values of fields since removed)
  function fmtVal(type, v) {
    var t = vText(v); if (!t) return "";
    if (type === "phone") { var d = t.replace(/[^\d+]/g, ""); return '<a href="tel:' + esc(d) + '" class="ltr">' + esc(t) + "</a>"; }
    if (type === "email") return '<a href="mailto:' + esc(t) + '" class="ltr">' + esc(t) + "</a>";
    if (type === "date") return fDate(t + "T12:00:00Z");
    if (type === "idnum" || type === "number") return '<span class="ltr">' + esc(t) + "</span>";
    return esc(t);
  }
  function typedFacts(c) {
    var area = areaById(c.type), vals = c.fields || {}, out = '<div><dt>תחום</dt><dd>' + esc(c.display.areaLabel) + "</dd></div>";
    var fields = area ? area.fields : [];
    fields.forEach(function (f) {
      var v = vals[f.id], html = "";
      if (f.type === "group") html = (v || []).map(function (row) { return (f.sub || []).map(function (s) { return fmtVal(s.type, row[s.id]); }).filter(Boolean).join(" · "); }).filter(Boolean).join("<br>");
      else html = fmtVal(f.type, v);
      if (!html || (f.role === "title" && f.type !== "group")) return;
      out += '<div' + (f.type === "group" || f.type === "textarea" ? ' class="wide"' : "") + "><dt>" + esc(f.label) + "</dt><dd>" + html + "</dd></div>";
    });
    return out;
  }
  function partyFacts(c) {
    var P = parties(c);
    var tel = function (p) { var t = (p || "").replace(/[^\d+]/g, ""); return t ? ' · <a href="tel:' + esc(t) + '" class="ltr">' + esc(p) + "</a>" : ""; };
    var person = function (x) { return esc(x.name || "—") + (x.idNum ? ' <span class="muted ltr">(' + esc(x.idNum) + ")</span>" : "") + tel(x.phone); };
    var dd = function (l, html) { return html ? "<div><dt>" + l + "</dt><dd>" + html + "</dd></div>" : ""; };
    return dd("לקוחות נוספים", P.extraClients.map(person).join("<br>")) +
      dd("הצד השני", P.opponents.map(person).join("<br>")) +
      dd("ב\"כ הצד השני", P.oppLawyer.name || P.oppLawyer.phone || P.oppLawyer.email ? esc(P.oppLawyer.name) + tel(P.oppLawyer.phone) + (P.oppLawyer.email ? '<br><a href="mailto:' + esc(P.oppLawyer.email) + '" class="ltr">' + esc(P.oppLawyer.email) + "</a>" : "") : "");
  }
  function nextOpen(c) { return c.hearings.filter(function (h) { return !h.done; }).sort(function (a, b) { return a.date.localeCompare(b.date); }).filter(function (h) { return new Date(h.date).getTime() > Date.now() - 12 * 3600e3; })[0] || c.hearings.filter(function (h) { return !h.done; })[0]; }

  // ---- timeline ----
  function evGroup(t) { return t === "status" || t === "edit" || t === "created" ? "change" : t; }
  function renderTimeline(c) {
    var p = $("#panel");
    var docById = {}; c.docs.forEach(function (d) { docById[d.id] = d; });
    var counts = { all: c.events.length }; c.events.forEach(function (e) { var g = evGroup(e.type); counts[g] = (counts[g] || 0) + 1; });
    var evs = c.events.filter(function (e) { return state.evFilter === "all" || evGroup(e.type) === state.evFilter; })
      .slice().sort(function (a, b) { return (b.date && b.type === "update" ? b.date : b.at).localeCompare(a.date && a.type === "update" ? a.date : a.at); });
    var lastMonth = "";
    p.innerHTML =
      '<form class="composer" id="upd"><label class="lbl" for="upd-t">הוספת עדכון לתיק</label><textarea class="inp" id="upd-t" placeholder="מה קרה בתיק? שיחה עם הלקוח, הגשה, תשובה מהצד השני…"></textarea>' +
      '<div class="composer-row"><label for="upd-d">תאריך האירוע</label><input id="upd-d" type="date" value="' + todayKey() + '"><button class="btn btn-dark" type="submit">הוספה לציר הזמן</button></div></form>' +
      '<div class="filters" role="group" aria-label="סינון ציר הזמן">' + Object.keys(EV).filter(function (k) { return k === "all" || counts[k]; }).map(function (k) { return '<button class="chip" type="button" data-ev="' + k + '" aria-pressed="' + (state.evFilter === k) + '">' + EV[k] + " (" + (counts[k] || 0) + ")</button>"; }).join("") + "</div>" +
      (evs.length ? '<ol class="tl" aria-label="השתלשלות התיק">' + evs.map(function (e) {
        var when = e.type === "update" && e.date ? e.date : e.at;
        var m = fMonth(when), head = "";
        if (m !== lastMonth) { head = '<li class="tl-month" aria-hidden="true">' + m + "</li>"; lastMonth = m; }
        var ref = "";
        if ((e.type === "doc" || e.type === "note") && e.ref && docById[e.ref] && docById[e.ref].status === "ready") ref = '<div class="tl-ref">' + (e.type === "note" ? "הערה על " : "") + '<button type="button" data-doc="' + esc(e.ref) + '">' + esc(docById[e.ref].name) + "</button></div>";
        else if (e.type === "note" && e.refName) ref = '<div class="tl-ref muted">הערה על ' + esc(e.refName) + " (נמחק)</div>";
        if (e.type === "hearing" && e.date) ref = '<div class="tl-ref muted">מועד: ' + fDateTime(e.date) + "</div>";
        var ic = e.type === "edit" ? "edit" : e.type;
        return head + '<li class="tl-item" data-t="' + e.type + '"><span class="tl-dot">' + icon(ic) + '</span><div class="tl-card">' +
          '<div class="tl-text">' + (e.type === "doc" || e.type === "hearing" || e.type === "note" ? esc(e.type === "note" ? e.text : e.text) : esc(e.text)) + "</div>" + ref +
          '<div class="tl-meta"><span>' + (e.type === "update" && e.date ? fDate(e.date) : fDateTime(e.at)) + "</span><span>" + esc(e.by) + "</span>" +
          (e.type === "update" ? '<button class="iconbtn" type="button" data-del-ev="' + esc(e.id) + '" aria-label="מחיקת העדכון" title="מחיקה">' + icon("trash", 16) + "</button>" : "") + "</div></div></li>";
      }).join("") + "</ol>" : '<div class="empty">אין אירועים בסינון הזה.</div>');

    $("#upd").addEventListener("submit", function (e) {
      e.preventDefault();
      var t = $("#upd-t").value.trim(); if (!t) return $("#upd-t").focus();
      var b = $("#upd button"); b.disabled = true;
      api("POST", "/" + c.id + "/updates", { text: t, date: fromLocal($("#upd-d").value, "12:00") }).then(function (j) { setCase(j, "העדכון נוסף"); }).catch(function (err) { b.disabled = false; toast(errText(err), true); });
    });
    $$("[data-ev]", p).forEach(function (b) { b.addEventListener("click", function () { state.evFilter = b.dataset.ev; renderTimeline(state.current); }); });
    $$("[data-doc]", p).forEach(function (b) { b.addEventListener("click", function () { openDoc(b.dataset.doc); }); });
    $$("[data-del-ev]", p).forEach(function (b) {
      b.addEventListener("click", function () {
        if (!confirm("למחוק את העדכון?")) return;
        api("DELETE", "/" + c.id + "/updates/" + b.dataset.delEv).then(function (j) { setCase(j, "העדכון נמחק"); }).catch(function (err) { toast(errText(err), true); });
      });
    });
  }

  // ---- documents ----
  var uploads = []; // { name, progress, error, caseId }
  function renderDocs(c) {
    var p = $("#panel");
    var docs = c.docs.filter(function (d) { return d.status === "ready"; }).sort(function (a, b) { return b.uploadedAt.localeCompare(a.uploadedAt); });
    p.innerHTML =
      '<div class="drop" id="drop"><p>גררו קבצים לכאן, או בחרו מהמחשב (עד 20MB לקובץ)</p><div class="drop-row">' +
      '<label class="sr-only" for="up-cat">סוג המסמך</label><select id="up-cat"><option value="">סוג המסמך (לא חובה)</option>' + CATEGORIES.map(function (x) { return "<option>" + esc(x) + "</option>"; }).join("") + "</select>" +
      '<label class="btn btn-dark" for="up-file" style="cursor:pointer">בחירת קבצים</label><input id="up-file" type="file" multiple class="sr-only"></div></div>' +
      '<ul class="uploads" id="uploads" aria-live="polite"></ul>' +
      (docs.length ? '<ul class="docs">' + docs.map(function (d) {
        var e = ext(d.name), cls = /^(png|jpe?g|gif|webp|heic)$/.test(e) ? "img" : e;
        return '<li><button class="doc" type="button" data-doc="' + esc(d.id) + '"><span class="doc-ic ' + esc(cls) + '" aria-hidden="true">' + esc(e || "קובץ") + '</span><span class="doc-main"><span class="doc-name">' + esc(d.name) + "</span> " + (d.category ? '<span class="cat">' + esc(d.category) + "</span>" : "") +
          '<span class="doc-meta" style="display:block">' + fDateTime(d.uploadedAt) + " · " + esc(d.uploadedBy) + " · " + fSize(d.size) + "</span></span>" +
          (d.notes.length ? '<span class="doc-notes">' + d.notes.length + " הערות</span>" : "") + "</button></li>";
      }).join("") + "</ul>" : '<div class="empty">עוד אין מסמכים בתיק.</div>');
    renderUploads();
    var drop = $("#drop");
    ["dragenter", "dragover"].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
    ["dragleave", "drop"].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
    drop.addEventListener("drop", function (e) { uploadFiles(c.id, e.dataTransfer.files); });
    $("#up-file").addEventListener("change", function (e) { uploadFiles(c.id, e.target.files); e.target.value = ""; });
    $$("[data-doc]", p).forEach(function (b) { b.addEventListener("click", function () { openDoc(b.dataset.doc); }); });
  }
  function renderUploads() {
    var ul = $("#uploads"); if (!ul) return;
    var mine = uploads.filter(function (u) { return state.current && u.caseId === state.current.id; });
    ul.innerHTML = mine.map(function (u) {
      return "<li><div>" + esc(u.name) + (u.error ? ' – <span class="err">' + esc(u.error) + "</span>" : u.done ? " – הועלה ✓" : " – " + Math.round(u.progress * 100) + "%") + "</div>" + (u.done || u.error ? "" : '<progress max="1" value="' + u.progress + '"></progress>') + "</li>";
    }).join("");
  }
  function uploadFiles(caseId, fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    var cat = $("#up-cat") ? $("#up-cat").value : "";
    var chain = Promise.resolve();
    files.forEach(function (file) {
      var u = { name: file.name, progress: 0, caseId: caseId };
      uploads.push(u);
      if (file.size > MAX_FILE) { u.error = "הקובץ גדול מ-20MB"; return; }
      if (!file.size) { u.error = "הקובץ ריק"; return; }
      chain = chain.then(function () { return uploadOne(caseId, file, cat, u); });
    });
    renderUploads();
    chain.then(function () {
      api("GET", "/" + caseId).then(function (j) { if (state.current && state.current.id === caseId) setCase(j); });
      setTimeout(function () { uploads = uploads.filter(function (u) { return !u.done; }); renderUploads(); }, 4000);
    });
  }
  function uploadOne(caseId, file, cat, u) {
    return api("POST", "/" + caseId + "/docs", { name: file.name, size: file.size, type: file.type || "application/octet-stream", category: cat }).then(function (j) {
      var doc = j.doc, i = 0;
      var next = function () {
        if (i >= doc.chunks) return api("POST", "/" + caseId + "/docs/" + doc.id + "/complete");
        var start = i * CHUNK, part = file.slice(start, Math.min(file.size, start + CHUNK)), idx = i++;
        return putChunk(caseId, doc.id, idx, part, function (loaded) { u.progress = (start + loaded) / file.size; renderUploads(); }).then(next);
      };
      return next();
    }).then(function () { u.done = true; u.progress = 1; renderUploads(); })
      .catch(function (e) { u.error = errText(e); renderUploads(); });
  }

  // ---- document window ----
  var viewerUrl = null;
  function openDoc(docId) {
    var c = state.current, d = c.docs.find(function (x) { return x.id === docId; });
    if (!d) return;
    var dlg = $("#dlg");
    dlg.className = "dlg wide";
    var e = ext(d.name);
    var renderSide = function () {
      var dd = state.current.docs.find(function (x) { return x.id === docId; }) || d;
      $("#v-notes").innerHTML = "<h3>הערות (" + dd.notes.length + ")</h3>" + (dd.notes.length ? dd.notes.map(function (n) {
        return '<div class="note"><p>' + esc(n.text) + '</p><div class="tl-meta"><span>' + fDateTime(n.at) + "</span><span>" + esc(n.by) + '</span><button class="iconbtn" type="button" data-del-note="' + esc(n.id) + '" aria-label="מחיקת ההערה">' + icon("trash", 15) + "</button></div></div>";
      }).join("") : '<p class="muted">אין הערות עדיין.</p>');
      $$("[data-del-note]", dlg).forEach(function (b) {
        b.addEventListener("click", function () {
          if (!confirm("למחוק את ההערה?")) return;
          api("DELETE", "/" + c.id + "/docs/" + docId + "/notes/" + b.dataset.delNote).then(function (j) { state.current = j.case; renderSide(); toast("ההערה נמחקה"); }).catch(function (err) { toast(errText(err), true); });
        });
      });
    };
    dlg.innerHTML =
      '<div class="dlg-h"><h2 id="dlg-title">' + esc(d.name) + '</h2><button class="btn btn-sm" type="button" id="v-open">' + icon("open", 16) + 'פתיחה בחלון</button><button class="btn btn-sm" type="button" id="v-dl">' + icon("download", 16) + 'הורדה</button><button class="iconbtn" type="button" id="v-close" aria-label="סגירה">' + icon("x", 20) + "</button></div>" +
      '<div class="viewer"><div class="viewer-doc" id="v-doc"><p class="nopreview">טוען את המסמך…</p></div>' +
      '<div class="viewer-side"><div class="viewer-info">' +
      '<div class="row"><span class="muted">הועלה:</span> ' + fDateTime(d.uploadedAt) + " · " + esc(d.uploadedBy) + " · " + fSize(d.size) + "</div>" +
      '<div class="row"><label for="v-cat" class="muted">סוג:</label><select id="v-cat" class="inp" style="min-height:34px;width:auto;padding:2px 8px"><option value="">—</option>' + CATEGORIES.map(function (x) { return "<option" + (x === d.category ? " selected" : "") + ">" + esc(x) + "</option>"; }).join("") + "</select>" +
      '<button class="linkbtn" type="button" id="v-rename" style="font-size:14px">שינוי שם</button><button class="linkbtn" type="button" id="v-del" style="font-size:14px;color:var(--red)">מחיקת המסמך</button></div></div>' +
      '<div class="notes" id="v-notes"></div>' +
      '<form class="note-add" id="v-form"><label class="lbl" for="v-note">הערה חדשה למסמך</label><textarea class="inp" id="v-note" placeholder="לדוגמה: חסר עמוד 3, לבקש מהלקוח חתימה…"></textarea><button class="btn btn-dark" type="submit">הוספת הערה</button></form>' +
      "</div></div>";
    renderSide();
    dlg.showModal();
    var blobP = fetchFile(c.id, d);
    blobP.then(function (blob) {
      if (viewerUrl) URL.revokeObjectURL(viewerUrl);
      viewerUrl = URL.createObjectURL(blob);
      var box = $("#v-doc"); if (!box) return;
      if (d.type === "application/pdf" || e === "pdf") box.innerHTML = '<iframe title="' + esc(d.name) + '" src="' + viewerUrl + '"></iframe>';
      else if (/^image\//.test(d.type)) box.innerHTML = '<img src="' + viewerUrl + '" alt="' + esc(d.name) + '">';
      else if (/^text\//.test(d.type)) blob.text().then(function (t) { box.innerHTML = '<pre style="background:#fff;margin:0;padding:16px;width:100%;height:100%;overflow:auto;white-space:pre-wrap">' + esc(t) + "</pre>"; });
      else box.innerHTML = '<div class="nopreview"><p>אין תצוגה מקדימה לקובץ מסוג ' + esc(e.toUpperCase() || "זה") + '.</p><button class="btn" type="button" id="v-dl2">הורדת הקובץ</button></div>';
      var b2 = $("#v-dl2"); if (b2) b2.addEventListener("click", download);
    }).catch(function () { var box = $("#v-doc"); if (box) box.innerHTML = '<p class="nopreview">לא הצלחתי לטעון את המסמך.</p>'; });
    function download() {
      blobP.then(function () { var a = document.createElement("a"); a.href = viewerUrl; a.download = d.name; document.body.appendChild(a); a.click(); a.remove(); });
    }
    $("#v-dl").addEventListener("click", download);
    $("#v-open").addEventListener("click", function () { var w = window.open("", "_blank"); blobP.then(function () { if (w) w.location = viewerUrl; }); });
    $("#v-close").addEventListener("click", function () { dlg.close(); });
    $("#v-cat").addEventListener("change", function (ev) { api("PATCH", "/" + c.id + "/docs/" + docId, { category: ev.target.value }).then(function (j) { state.current = j.case; toast("עודכן"); }).catch(function (err) { toast(errText(err), true); }); });
    $("#v-rename").addEventListener("click", function () {
      var cur = (state.current.docs.find(function (x) { return x.id === docId; }) || d).name;
      var n = prompt("שם חדש למסמך:", cur); if (!n || !n.trim() || n.trim() === cur) return;
      api("PATCH", "/" + c.id + "/docs/" + docId, { name: n.trim() }).then(function (j) { state.current = j.case; $("#dlg-title").textContent = n.trim(); toast("השם שונה"); }).catch(function (err) { toast(errText(err), true); });
    });
    $("#v-del").addEventListener("click", function () {
      if (!confirm("למחוק את המסמך \"" + d.name + "\"? לא ניתן לשחזר אותו.")) return;
      api("DELETE", "/" + c.id + "/docs/" + docId).then(function () { dlg.close(); return api("GET", "/" + c.id); }).then(function (j) { setCase(j, "המסמך נמחק"); }).catch(function (err) { toast(errText(err), true); });
    });
    $("#v-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var t = $("#v-note").value.trim(); if (!t) return $("#v-note").focus();
      var b = $("#v-form button"); b.disabled = true;
      api("POST", "/" + c.id + "/docs/" + docId + "/notes", { text: t }).then(function (j) { state.current = j.case; $("#v-note").value = ""; b.disabled = false; renderSide(); toast("ההערה נוספה"); var n = $("#v-notes"); n.scrollTop = n.scrollHeight; })
        .catch(function (err) { b.disabled = false; toast(errText(err), true); });
    });
    dlg.addEventListener("close", function onClose() { dlg.removeEventListener("close", onClose); renderCase(); }, { once: true });
  }

  // ---- hearings ----
  function renderHearings(c) {
    var p = $("#panel");
    var now = Date.now() - 12 * 3600e3;
    var list = c.hearings.slice().sort(function (a, b) { return a.date.localeCompare(b.date); });
    var future = list.filter(function (h) { return !h.done && new Date(h.date).getTime() >= now; });
    var past = list.filter(function (h) { return h.done || new Date(h.date).getTime() < now; }).reverse();
    var item = function (h) {
      var d = new Date(h.date);
      return '<div class="hearing' + (h.done ? " done" : "") + '"><div class="h-date"><b>' + d.toLocaleDateString("he-IL", { timeZone: TZ, day: "numeric" }) + "</b><span>" + d.toLocaleDateString("he-IL", { timeZone: TZ, month: "short", year: "2-digit" }) + "</span></div>" +
        '<div class="h-main"><div class="h-t">' + esc(h.title) + '</div><div class="muted" style="font-size:14px">' + fDay(h.date) + " · " + fTime(h.date) + (h.place ? " · " + esc(h.place) : "") + "</div>" + (h.note ? '<div style="font-size:14px;margin-top:4px;white-space:pre-wrap">' + esc(h.note) + "</div>" : "") + "</div>" +
        '<div class="h-actions"><label><input type="checkbox" data-done="' + esc(h.id) + '"' + (h.done ? " checked" : "") + "> בוצע</label>" +
        '<button class="iconbtn" type="button" data-del-h="' + esc(h.id) + '" aria-label="מחיקת המועד ' + esc(h.title) + '">' + icon("trash", 16) + "</button></div></div>";
    };
    p.innerHTML =
      '<form class="composer" id="hf"><div class="grid3">' +
      '<div class="field"><label for="h-title">מה? *</label><input id="h-title" list="dl-h" placeholder="דיון, הגשת כתב הגנה…" required><datalist id="dl-h"><option value="דיון"><option value="דיון קדם משפט"><option value="דיון הוכחות"><option value="מועד הגשה"><option value="פגישה עם הלקוח"><option value="חתימה"><option value="גישור"></datalist></div>' +
      '<div class="field"><label for="h-date">תאריך *</label><input id="h-date" type="date" required></div>' +
      '<div class="field"><label for="h-time">שעה</label><input id="h-time" type="time" value="09:00"></div></div>' +
      '<div class="grid2"><div class="field"><label for="h-place">מקום</label><input id="h-place" placeholder="בית משפט השלום חיפה, אולם 3"></div>' +
      '<div class="field"><label for="h-note">הערה</label><input id="h-note"></div></div>' +
      '<button class="btn btn-dark" type="submit">הוספת מועד</button></form>' +
      (future.length ? '<h2 class="day-h">מועדים קרובים</h2>' + future.map(item).join("") : '<div class="empty" style="margin-bottom:16px">אין מועדים עתידיים.</div>') +
      (past.length ? '<h2 class="day-h" style="margin-top:26px">עברו / בוצעו</h2>' + past.map(item).join("") : "");
    $("#hf").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = $("#hf"); if (!validate(f)) return;
      var b = $("button[type=submit]", f); b.disabled = true;
      api("POST", "/" + c.id + "/hearings", { title: $("#h-title").value.trim(), date: fromLocal($("#h-date").value, $("#h-time").value), place: $("#h-place").value.trim(), note: $("#h-note").value.trim() })
        .then(function (j) { setCase(j, "המועד נוסף"); }).catch(function (err) { b.disabled = false; toast(errText(err), true); });
    });
    $$("[data-done]", p).forEach(function (cb) { cb.addEventListener("change", function () { api("PATCH", "/" + c.id + "/hearings/" + cb.dataset.done, { done: cb.checked }).then(function (j) { setCase(j); }).catch(function (err) { toast(errText(err), true); }); }); });
    $$("[data-del-h]", p).forEach(function (b) { b.addEventListener("click", function () { if (!confirm("למחוק את המועד?")) return; api("DELETE", "/" + c.id + "/hearings/" + b.dataset.delH).then(function (j) { setCase(j, "המועד נמחק"); }).catch(function (err) { toast(errText(err), true); }); }); });
  }

  // ---- details ----
  function renderDetails(c) {
    var p = $("#panel");
    if (!state.config) { p.innerHTML = '<p class="muted">טוען…</p>'; return loadConfig().then(function () { if (state.tab === "details") renderDetails(state.current); }).catch(errorView); }
    var no = String(c.id).padStart(4, "0");
    p.innerHTML = caseForm(c) +
      '<div class="danger-zone"><h3>מחיקת התיק</h3><p style="margin:0 0 10px">המחיקה כוללת את כל המסמכים, ההערות וההשתלשלות, ולא ניתן לשחזר אותה. לסגירת תיק שהטיפול בו הסתיים – שנו את הסטטוס ל"סגור".</p>' +
      '<button class="btn btn-danger" type="button" id="del-case">מחיקת תיק ' + no + "</button></div>";
    var f = $("#cf");
    bindForm(f, c);
    $("a.btn", f).addEventListener("click", function (e) { e.preventDefault(); state.tab = "timeline"; renderCase(); });
    f.addEventListener("submit", function (e) {
      e.preventDefault(); if (!validate(f)) return;
      var b = $("button[type=submit]", f); b.disabled = true;
      api("PATCH", "/" + c.id, readForm(f)).then(function (j) { state.tab = "timeline"; setCase(j, "הפרטים נשמרו"); }).catch(function (err) { b.disabled = false; toast(errText(err), true); });
    });
    $("#del-case").addEventListener("click", function () {
      var typed = prompt("למחיקה סופית של התיק וכל המסמכים, הקלידו את מספר התיק (" + no + "):");
      if (typed == null) return;
      api("DELETE", "/" + c.id, { confirm: typed.trim() }).then(function () { state.current = null; toast("התיק נמחק"); location.hash = "#/"; }).catch(function (err) { toast(errText(err), true); });
    });
  }
})();
