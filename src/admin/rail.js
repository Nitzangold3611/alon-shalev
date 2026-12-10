/* Persistent admin menu ("סרגל"), shown on every admin screen: lists, editor, media and the inquiries page.
   Used by /admin/ (loaded from cms-custom.js) and by /admin/leads/. */
(function () {
  if (window.AsRail) return;
  var inCMS = location.pathname.replace(/\/+$/, "/") === "/admin/";
  var base = inCMS ? "" : "/admin/";
  var ITEMS = [
    { id: "leads", href: "/admin/leads/", label: "פניות מהאתר", icon: "📥", area: "leads" },
    { id: "cases", href: "/cases/", label: "מערכת ניהול תיקים", icon: "🗂️", area: "cases" },
    { id: "case-areas", href: "/cases/#/settings", label: "תחומים ושדות לתיקים", icon: "🧩", area: "admin" },
    { sep: "תוכן האתר", area: "content" },
    { id: "blog", href: base + "#/collections/blog", label: "מאמרים (בלוג)", icon: "📰", area: "content" },
    { id: "practice", href: base + "#/collections/practice", label: "תחומי התמחות וסליידר", icon: "⚖️", area: "content" },
    { id: "team", href: base + "#/collections/team", label: "צוות המשרד", icon: "👥", area: "content" },
    { id: "testimonials", href: base + "#/collections/testimonials", label: "ממליצים", icon: "💬", area: "content" },
    { id: "ask", href: "#", label: "קישור לבקשת המלצה", icon: "🔗", ask: true, area: "content" },
    { id: "press", href: base + "#/collections/press", label: "מהתקשורת", icon: "🗞️", area: "content" },
    { id: "settings", href: base + "#/collections/settings", label: "הגדרות ועמוד הבית", icon: "⚙️", area: "content" },
    { id: "pages", href: base + "#/collections/pages", label: "עמודים משפטיים", icon: "📄", area: "content" },
    { id: "media", href: inCMS ? "#" : "/admin/", label: "תמונות וקבצים", icon: "🖼️", media: true, area: "content" },
    { sep: "" },
    { id: "users", href: "/admin/users/", label: "משתמשים והרשאות", icon: "🔐", area: "admin" },
    { id: "site", href: "/", label: "צפייה באתר", icon: "🌐", ext: true },
  ];

  var css = document.createElement("style");
  css.textContent = [
    ":root{--as-rail:250px}",
    ".as-rail{position:fixed;z-index:400;top:0;bottom:0;right:0;width:var(--as-rail);background:#111;color:#fff;display:flex;flex-direction:column;direction:rtl;font:15px/1.4 system-ui,-apple-system,'Segoe UI',Arial,sans-serif;box-shadow:-6px 0 24px rgba(0,0,0,.12)}",
    ".as-rail-logo{display:block;padding:20px 22px 14px}.as-rail-logo img{display:block;width:100%;max-width:170px;height:auto}",
    ".as-rail form{margin:0 14px 10px}.as-rail input{width:100%;box-sizing:border-box;height:38px;padding:0 12px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.1);color:#fff;font:inherit;border-radius:4px}",
    ".as-rail input::placeholder{color:rgba(255,255,255,.55)}",
    ".as-rail nav{flex:1;overflow-y:auto;padding:0 10px 14px}",
    ".as-rail ul{list-style:none;margin:0;padding:0}",
    ".as-rail .sep{color:rgba(255,255,255,.5);font-size:12px;font-weight:600;padding:14px 12px 6px}",
    ".as-rail .sep:empty{padding:8px 0;border-top:1px solid rgba(255,255,255,.12);margin-top:8px}",
    ".as-rail a{display:flex;align-items:center;gap:10px;color:rgba(255,255,255,.85);text-decoration:none;padding:11px 12px;border-radius:4px;font-weight:500;margin:1px 0}",
    ".as-rail a:hover{background:rgba(255,255,255,.1);color:#fff}",
    ".as-rail a[aria-current=page]{background:#fff;color:#111;font-weight:600}",
    ".as-rail a:focus-visible{outline:3px solid #6aa8ff;outline-offset:1px}",
    ".as-rail .ic{width:22px;text-align:center;flex:none}",
    ".as-rail .badge{margin-inline-start:auto;min-width:22px;padding:0 7px;border-radius:11px;background:#b3261e;color:#fff;font-size:12px;line-height:22px;text-align:center;font-weight:700}",
    ".as-rail .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}",
    ".as-rail-toggle{display:none}",
    // narrow screens: the menu becomes a drawer opened from a button
    "@media (max-width:900px){:root{--as-rail:0px}.as-rail{width:270px;transform:translateX(100%);transition:transform .25s}.as-rail.open{transform:none}",
    ".as-rail-toggle{display:flex;align-items:center;gap:6px;position:fixed;z-index:401;bottom:16px;right:16px;background:#111;color:#fff;border:0;padding:11px 16px;font:600 15px system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.3);direction:rtl}}",
  ].join("");
  document.head.appendChild(css);

  var rail = document.createElement("aside");
  rail.className = "as-rail";
  rail.setAttribute("aria-label", "תפריט הניהול");
  rail.id = "as-rail";
  rail.innerHTML =
    '<a class="as-rail-logo" href="' + (inCMS ? "#/" : "/admin/") + '" aria-label="ראשי – ניהול האתר"><img src="/assets/brand/logo-full-white.svg" alt=""></a>' +
    '<form role="search"><label class="sr" for="as-rail-q">חיפוש בתוכן</label><input id="as-rail-q" type="search" placeholder="חיפוש בתוכן…"></form>' +
    "<nav><ul>" + ITEMS.map(function (it) {
      var ar = it.area ? ' data-area="' + it.area + '"' : "";
      if (it.sep != null) return '<li class="sep"' + ar + ">" + it.sep + "</li>";
      return '<li' + ar + '><a data-id="' + it.id + '" href="' + it.href + '"' + (it.ext ? ' target="_blank" rel="noopener"' : "") + '><span class="ic" aria-hidden="true">' + it.icon + "</span><span>" + it.label + "</span>" + (it.ext ? '<span class="sr"> (נפתח בלשונית חדשה)</span>' : "") + "</a></li>";
    }).join("") + "</ul></nav>";

  var toggle = document.createElement("button");
  toggle.type = "button"; toggle.className = "as-rail-toggle";
  toggle.setAttribute("aria-controls", "as-rail"); toggle.setAttribute("aria-expanded", "false");
  toggle.innerHTML = '<span aria-hidden="true">☰</span> תפריט';
  toggle.addEventListener("click", function () { var o = rail.classList.toggle("open"); toggle.setAttribute("aria-expanded", String(o)); });
  rail.addEventListener("click", function (e) {
    var a = e.target.closest("a"); if (!a) return;
    rail.classList.remove("open"); toggle.setAttribute("aria-expanded", "false");
    if (a.dataset.id === "ask") { e.preventDefault(); askLinks(a); return; }
    // Decap's media library is a window opened from its top bar, not a page
    if (a.dataset.id === "media" && inCMS) {
      e.preventDefault();
      var btn = [].find.call(document.querySelectorAll("[class*='AppHeader'] button, [class*='AppHeader'] a"), function (b) { return /מדיה|Media/.test(b.textContent); });
      if (btn) btn.click();
    }
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && rail.classList.contains("open")) { rail.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); toggle.focus(); } });

  rail.querySelector("form").addEventListener("submit", function (e) {
    e.preventDefault();
    var q = rail.querySelector("input").value.trim();
    if (q) location.href = base + "#/search/" + encodeURIComponent(q);
  });

  // Popover with the public testimonial links (one per language) and copy buttons
  function askLinks(anchor) {
    var old = document.getElementById("as-ask"); if (old) { old.remove(); return; }
    var origin = location.origin;
    var links = [["עברית", origin + "/testimonial/"], ["אנגלית", origin + "/en/testimonial/"], ["רוסית", origin + "/ru/testimonial/"]];
    var box = document.createElement("div");
    box.id = "as-ask"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "קישור לבקשת המלצה");
    box.style.cssText = "position:fixed;z-index:450;top:120px;right:calc(var(--as-rail,250px) + 12px);width:min(420px,calc(100vw - 24px));background:#fff;color:#111;border:1px solid #111;box-shadow:0 18px 50px rgba(0,0,0,.25);padding:18px;direction:rtl;font:15px/1.5 system-ui,sans-serif";
    box.innerHTML = '<p style="margin:0 0 10px;font-weight:700">קישור לבקשת המלצה</p><p style="margin:0 0 12px;color:#555;font-size:14px">שלחו ללקוח את הקישור (בוואטסאפ או במייל). ההמלצה תגיע לכאן, לרשימת "ממליצים", ותופיע באתר רק אחרי שתאשרו אותה.</p>' +
      links.map(function (l) { return '<div style="display:flex;gap:8px;align-items:center;margin:6px 0"><span style="width:56px;font-size:13px;color:#555">' + l[0] + '</span><input readonly value="' + l[1] + '" dir="ltr" style="flex:1;min-width:0;padding:7px 9px;border:1px solid #bbb;font:13px monospace"><button type="button" data-copy="' + l[1] + '" style="border:1px solid #111;background:#111;color:#fff;padding:7px 12px;cursor:pointer;font:600 13px system-ui">העתקה</button></div>'; }).join("") +
      '<div style="text-align:left;margin-top:10px"><button type="button" data-close style="border:1px solid #111;background:#fff;padding:7px 14px;cursor:pointer">סגירה</button></div>';
    document.body.appendChild(box);
    box.querySelector("button[data-copy]").focus();
    box.addEventListener("click", function (e) {
      var c = e.target.closest("[data-copy]");
      if (c) { (navigator.clipboard ? navigator.clipboard.writeText(c.dataset.copy) : Promise.reject()).then(function () { c.textContent = "הועתק ✓"; setTimeout(function () { c.textContent = "העתקה"; }, 1800); }, function () { c.previousElementSibling.select(); }); }
      if (e.target.closest("[data-close]")) { box.remove(); anchor.focus(); }
    });
    box.addEventListener("keydown", function (e) { if (e.key === "Escape") { box.remove(); anchor.focus(); } });
  }

  function markActive() {
    var id = "";
    if (/^\/admin\/leads\/?/.test(location.pathname)) id = "leads";
    else if (/^\/admin\/users\/?/.test(location.pathname)) id = "users";
    else {
      var m = /^#\/collections\/([^/?]*)/.exec(location.hash);
      if (m) id = m[1];
    }
    rail.querySelectorAll("a[data-id]").forEach(function (a) {
      if (a.dataset.id === id) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }

  function setBadge(n, id) {
    var a = rail.querySelector('a[data-id="' + (id || "leads") + '"]');
    if (!a) return;
    var b = a.querySelector(".badge");
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement("span"); b.className = "badge"; a.appendChild(b); }
    b.innerHTML = n + '<span class="sr"> ' + (id === "testimonials" ? "ממתינות לאישור" : "חדשות") + "</span>";
  }

  /* Show only the areas this user may use (roles from Netlify Identity; no roles = everything).
     The server enforces the same rules – this only tidies the menu. */
  function roles() {
    var u = window.netlifyIdentity && netlifyIdentity.currentUser();
    var r = (u && u.app_metadata && u.app_metadata.roles) || [];
    return r.filter(function (x) { return /^(admin|content|leads|cases)$/.test(x); });
  }
  function can(area) { var r = roles(); return !r.length || r.indexOf("admin") > -1 || r.indexOf(area) > -1; }
  function applyRoles() {
    rail.querySelectorAll("[data-area]").forEach(function (li) { li.hidden = !can(li.dataset.area); });
  }

  function mount() {
    if (document.getElementById("as-rail")) return;
    document.body.appendChild(rail);
    document.body.appendChild(toggle);
    document.documentElement.classList.add("has-as-rail");
    markActive();
    applyRoles();
    if (window.netlifyIdentity && netlifyIdentity.on) { netlifyIdentity.on("init", applyRoles); netlifyIdentity.on("login", applyRoles); }
  }
  window.addEventListener("hashchange", markActive);
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);

  window.AsRail = { setBadge: setBadge, refresh: markActive, can: can };
})();
