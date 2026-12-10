/* Inquiries screen: lists the form submissions saved by netlify/functions/lead/lead.mjs (/api/lead).
   Uses the same login as the content admin (Netlify Identity). */
(function () {
  var STATUSES = { new: "חדשה", open: "בטיפול", done: "טופלה" };
  var FORMS = { contact: "טופס יצירת קשר", chatbot: "צ'אט – העוזר הדיגיטלי", testimonial: "המלצה" };
  var LANGS = { en: "אנגלית", ru: "רוסית" };
  var $ = function (id) { return document.getElementById(id); };
  var leads = [], filter = "active";

  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var toast = function (t) { var el = $("toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { el.hidden = true; }, 2500); };
  var fmtDate = function (iso) { var d = new Date(iso); return d.toLocaleDateString("he-IL", { day: "numeric", month: "numeric", year: "numeric" }) + " · " + d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" }); };

  function user() { return window.netlifyIdentity && netlifyIdentity.currentUser(); }
  function api(method, body, query) {
    var u = user();
    if (!u) return Promise.reject(new Error("login"));
    return u.jwt().then(function (t) {
      return fetch("/api/leads" + (query || ""), { method: method, headers: { authorization: "Bearer " + t, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    }).then(function (r) {
      if (r.status === 401) throw new Error("login");
      return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j; });
    });
  }

  function load(quiet) {
    return api("GET").then(function (j) {
      leads = j.leads || [];
      if (window.AsRail) AsRail.setBadge(leads.filter(function (l) { return l.status === "new"; }).length);
      $("state").hidden = true; $("app").hidden = false;
      render();
      if (!quiet && location.hash) focusLead(location.hash.slice(1));
    }).catch(fail);
  }
  function fail(e) {
    var st = $("state"); st.hidden = false; $("app").hidden = true;
    if (e.message === "forbidden") st.textContent = "אין לך הרשאה לצפות בפניות. פנו למנהל/ת האתר.";
    else if (e.message === "login") st.innerHTML = 'צריך להתחבר כדי לראות את הפניות. <a href="/admin/">כניסה לאזור הניהול</a>, ואחרי הכניסה לחצו על "פניות" בתפריט.';
    else st.textContent = "לא הצלחתי לטעון את הפניות (" + e.message + "). נסו לרענן.";
  }

  function visible() {
    var q = $("q").value.trim().toLowerCase();
    return leads.filter(function (l) {
      if (filter === "active" && l.status === "done") return false;
      if (filter === "new" && l.status !== "new") return false;
      if (filter === "done" && l.status !== "done") return false;
      if (!q) return true;
      return [l.name, l.phone, l.email, l.message, l.area, l.note, l.transcript].join(" ").toLowerCase().indexOf(q) !== -1;
    });
  }

  function render() {
    var list = visible();
    var counts = { new: 0, open: 0, done: 0 };
    leads.forEach(function (l) { counts[l.status] = (counts[l.status] || 0) + 1; });
    $("summary").textContent = leads.length ? ("סה\"כ " + leads.length + " פניות · " + counts.new + " חדשות · " + counts.open + " בטיפול · " + counts.done + " טופלו") : "";
    if (!list.length) {
      $("list").innerHTML = '<div class="empty">' + (leads.length ? "אין פניות בסינון הזה." : "עוד אין פניות. פניות חדשות מהטפסים ומהצ'אט יופיעו כאן, ויישלחו גם במייל.") + "</div>";
      return;
    }
    $("list").innerHTML = list.map(card).join("");
  }

  function card(l) {
    var tel = (l.phone || "").replace(/[^\d+]/g, "");
    var wa = tel.replace(/^0/, "972").replace(/^\+/, "");
    var opts = Object.keys(STATUSES).map(function (k) { return '<option value="' + k + '"' + (k === l.status ? " selected" : "") + ">" + STATUSES[k] + "</option>"; }).join("");
    return '<article class="lead" id="lead-' + esc(l.id) + '" data-id="' + esc(l.id) + '" data-status="' + esc(l.status) + '" tabindex="-1">' +
      '<div class="lead-head"><h2 class="lead-name">' + (esc(l.name) || '<span class="muted">ללא שם</span>') + "</h2>" +
      '<span class="tag st-' + esc(l.status) + '">' + STATUSES[l.status] + "</span>" +
      '<span class="tag">' + esc(FORMS[l.form] || l.form) + "</span>" +
      (LANGS[l.lang] ? '<span class="tag">' + LANGS[l.lang] + "</span>" : "") +
      (l.area ? '<span class="tag">' + esc(l.area) + "</span>" : "") +
      '<span class="lead-date">' + fmtDate(l.createdAt) + "</span></div>" +
      '<div class="lead-body"><div class="contact">' +
      (l.phone ? '<a href="tel:' + esc(tel) + '" dir="ltr">' + esc(l.phone) + '</a><a href="https://wa.me/' + esc(wa) + '" target="_blank" rel="noopener">וואטסאפ</a>' : "") +
      (l.email ? '<a href="mailto:' + esc(l.email) + '">' + esc(l.email) + "</a>" : "") +
      (l.page ? '<span class="muted">מעמוד: <span dir="ltr">' + esc(l.page) + "</span></span>" : "") + "</div>" +
      (l.message ? '<p class="msg">' + esc(l.message) + "</p>" : "") +
      (l.transcript ? '<details><summary>תמליל השיחה עם העוזר הדיגיטלי</summary><p class="msg">' + esc(l.transcript) + "</p></details>" : "") +
      "</div>" +
      '<div class="lead-foot"><label class="sr-only" for="st-' + esc(l.id) + '">סטטוס</label><select id="st-' + esc(l.id) + '" data-act="status">' + opts + "</select>" +
      '<label class="sr-only" for="nt-' + esc(l.id) + '">הערה פנימית</label><textarea id="nt-' + esc(l.id) + '" data-act="note" rows="1" placeholder="הערה פנימית (למשל: חזרתי אליו, נקבעה פגישה)">' + esc(l.note) + "</textarea>" +
      '<button type="button" class="btn" data-act="save-note">שמירת הערה</button>' +
      '<button type="button" class="btn danger" data-act="delete">מחיקה</button></div></article>';
  }

  function focusLead(id) {
    var el = document.getElementById("lead-" + id);
    if (!el && filter !== "all") { setFilter("all"); el = document.getElementById("lead-" + id); }
    if (!el) return;
    el.scrollIntoView({ block: "center" }); el.focus(); el.classList.add("flash");
    setTimeout(function () { el.classList.remove("flash"); }, 2500);
  }
  function setFilter(f) {
    filter = f;
    document.querySelectorAll("[data-filter]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.filter === f)); });
    render();
  }
  function patch(id, body, msg) {
    return api("PATCH", Object.assign({ id: id }, body)).then(function (j) {
      leads = leads.map(function (l) { return l.id === id ? j.lead : l; });
      if (window.AsRail) AsRail.setBadge(leads.filter(function (l) { return l.status === "new"; }).length);
      toast(msg); render();
    }).catch(function (e) { toast("השמירה נכשלה (" + e.message + ")"); });
  }

  document.addEventListener("click", function (e) {
    var f = e.target.closest("[data-filter]"); if (f) return setFilter(f.dataset.filter);
    var b = e.target.closest("[data-act]"); if (!b || b.tagName === "SELECT" || b.tagName === "TEXTAREA") return;
    var id = b.closest("[data-id]").dataset.id;
    if (b.dataset.act === "save-note") patch(id, { note: b.parentNode.querySelector("[data-act=note]").value }, "ההערה נשמרה");
    if (b.dataset.act === "delete" && confirm("למחוק את הפנייה לצמיתות? אי אפשר לשחזר אותה.")) {
      api("DELETE", { id: id }).then(function () { leads = leads.filter(function (l) { return l.id !== id; }); render(); toast("הפנייה נמחקה"); }).catch(function (er) { toast("המחיקה נכשלה (" + er.message + ")"); });
    }
  });
  document.addEventListener("change", function (e) {
    if (e.target.dataset.act === "status") patch(e.target.closest("[data-id]").dataset.id, { status: e.target.value }, "הסטטוס עודכן");
  });
  $("q").addEventListener("input", render);
  $("refresh").addEventListener("click", function () { load(true).then(function () { toast("עודכן"); }); });
  $("csv").addEventListener("click", function () {
    var cols = [["createdAt", "תאריך"], ["status", "סטטוס"], ["name", "שם"], ["phone", "טלפון"], ["email", "דוא\"ל"], ["area", "נושא"], ["message", "הודעה"], ["form", "מקור"], ["lang", "שפה"], ["page", "עמוד"], ["note", "הערה"]];
    var cell = function (v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; };
    var rows = [cols.map(function (c) { return cell(c[1]); }).join(",")].concat(visible().map(function (l) {
      return cols.map(function (c) { var v = l[c[0]]; if (c[0] === "status") v = STATUSES[v]; if (c[0] === "form") v = FORMS[v] || v; if (c[0] === "createdAt") v = fmtDate(v); return cell(v); }).join(",");
    }));
    var blob = new Blob(["﻿" + rows.join("\r\n")], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "pniyot-" + new Date().toISOString().slice(0, 10) + ".csv"; a.click();
  });
  window.addEventListener("hashchange", function () { focusLead(location.hash.slice(1)); });
  setInterval(function () { if (!document.hidden && !document.querySelector("textarea:focus")) load(true); }, 60000);

  if (window.netlifyIdentity) {
    netlifyIdentity.on("init", function () { load(); });
    netlifyIdentity.init();
  } else fail(new Error("login"));
})();
