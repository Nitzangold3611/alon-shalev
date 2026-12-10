/* Users & permissions screen (/admin/users/) – admins only. Talks to /api/users (netlify/functions/users).
   Each user gets the areas they may use: admin / content / leads / cases. */
(function () {
  var AREAS = { admin: "מנהל/ת – הכל + ניהול משתמשים", content: "ניהול תוכן האתר", leads: "פניות מהאתר", cases: "מערכת ניהול תיקים" };
  var ORDER = ["content", "leads", "cases", "admin"];
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var toast = function (t) { var el = $("toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { el.hidden = true; }, 3000); };
  var fDate = function (iso) { return iso ? new Date(iso).toLocaleDateString("he-IL", { day: "numeric", month: "numeric", year: "numeric" }) : ""; };
  var ERR = { forbidden: "רק מנהל/ת יכול/ה לנהל משתמשים.", exists: "כבר קיים משתמש עם הכתובת הזו.", no_roles: "יש לבחור לפחות אזור אחד.", bad_email: "כתובת הדוא\"ל אינה תקינה.", keep_own_admin: "אי אפשר להסיר מעצמך את הרשאת המנהל/ת.", cannot_delete_self: "אי אפשר למחוק את המשתמש שלך.", identity_unavailable: "שירות המשתמשים של Netlify אינו זמין." };
  var users = [], me = null;

  function api(method, body) {
    var u = window.netlifyIdentity && netlifyIdentity.currentUser();
    if (!u) return Promise.reject(new Error("login"));
    return u.jwt().then(function (t) {
      return fetch("/api/users", { method: method, headers: { authorization: "Bearer " + t, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (r.status === 401) throw new Error("login"); if (!r.ok) throw new Error(j.error || r.status); return j; });
    });
  }
  function errText(e) { return ERR[e.message] || "אירעה שגיאה (" + e.message + "). נסו שוב."; }

  function boxes(name, roles, disabledAdmin) {
    return ORDER.map(function (k) {
      return '<label><input type="checkbox" name="' + name + '" value="' + k + '"' + (roles.indexOf(k) > -1 ? " checked" : "") + (disabledAdmin && k === "admin" ? " disabled" : "") + "> " + AREAS[k] + "</label>";
    }).join("");
  }
  function checked(root, name) { return Array.prototype.map.call(root.querySelectorAll('input[name="' + name + '"]:checked'), function (i) { return i.value; }); }

  function load() {
    return api("GET").then(function (j) {
      users = j.users; me = j.me;
      $("state").hidden = true; $("app").hidden = false;
      render();
    }).catch(function (e) {
      var st = $("state"); st.hidden = false; $("app").hidden = true;
      st.innerHTML = e.message === "login" ? 'צריך להתחבר. <a href="/admin/">כניסה לאזור הניהול</a>' : esc(errText(e));
    });
  }

  function render() {
    $("users").innerHTML = users.map(function (u) {
      var self = u.id === me;
      return '<form class="user" data-id="' + esc(u.id) + '"><div class="user-h"><h3>' + (esc(u.name) || '<span class="muted">ללא שם</span>') + (self ? " (את/ה)" : "") + '</h3><span class="em">' + esc(u.email) + "</span>" +
        '<span class="meta">' + (u.confirmed ? (u.lastLogin ? "כניסה אחרונה: " + fDate(u.lastLogin) : "פעיל") : "הוזמן " + fDate(u.invitedAt) + " – טרם אישר") + "</span></div>" +
        (u.roles.length ? "" : '<div class="note">למשתמש הזה עוד לא הוגדרו הרשאות, ולכן יש לו כרגע גישה לכל האזורים. סמנו את האזורים המתאימים ושמרו.</div>') +
        '<fieldset class="areas"><legend class="sr-only">אזורים</legend>' + boxes("r-" + u.id, u.roles, self) + "</fieldset>" +
        '<div class="user-f"><button class="btn dark" type="submit">שמירת הרשאות</button>' + (self ? "" : '<button class="btn danger" type="button" data-del>הסרת המשתמש</button>') + "</div></form>";
    }).join("");
    Array.prototype.forEach.call($("users").querySelectorAll("form.user"), function (f) {
      var id = f.dataset.id, u = users.find(function (x) { return x.id === id; });
      f.addEventListener("submit", function (e) {
        e.preventDefault();
        var roles = checked(f, "r-" + id);
        if (id === me && roles.indexOf("admin") < 0) roles.push("admin");
        if (!roles.length) return toast(ERR.no_roles);
        var b = f.querySelector("button[type=submit]"); b.disabled = true;
        api("PATCH", { id: id, roles: roles }).then(function (j) { Object.assign(u, j.user); render(); toast("ההרשאות של " + (u.name || u.email) + " נשמרו"); })
          .catch(function (err) { b.disabled = false; toast(errText(err)); });
      });
      var del = f.querySelector("[data-del]");
      if (del) del.addEventListener("click", function () {
        if (!confirm("להסיר את " + (u.name || u.email) + "? המשתמש לא יוכל להתחבר יותר.")) return;
        api("DELETE", { id: id }).then(function () { users = users.filter(function (x) { return x.id !== id; }); render(); toast("המשתמש הוסר"); })
          .catch(function (err) { toast(errText(err)); });
      });
    });
  }

  $("i-areas").insertAdjacentHTML("beforeend", boxes("i-r", ["content"]));
  $("invite").addEventListener("submit", function (e) {
    e.preventDefault();
    var email = $("i-email").value.trim(), roles = checked($("invite"), "i-r");
    if (!email) { $("i-email").focus(); return toast("נא להזין כתובת דוא\"ל."); }
    if (!roles.length) return toast(ERR.no_roles);
    var b = $("invite").querySelector("button"); b.disabled = true;
    api("POST", { email: email, name: $("i-name").value.trim(), roles: roles }).then(function (j) {
      users.push(j.user); users.sort(function (a, c) { return a.email.localeCompare(c.email); });
      render(); $("invite").reset(); $("i-areas").querySelector('[value="content"]').checked = true; b.disabled = false;
      toast("נשלחה הזמנה ל-" + email);
    }).catch(function (err) { b.disabled = false; toast(errText(err)); });
  });

  function go() { if (go.done) return; go.done = true; load(); }
  if (window.netlifyIdentity) { netlifyIdentity.on("init", go); setTimeout(go, 2500); } else go();
})();
