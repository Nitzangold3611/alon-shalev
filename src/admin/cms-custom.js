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

  // Decap is loaded with CMS_MANUAL_INIT so the wording above is registered before it starts
  if (window.CMS_MANUAL_INIT) CMS.init();
})();
