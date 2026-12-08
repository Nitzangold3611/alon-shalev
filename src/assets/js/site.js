const TT = window.T || {};
(() => {
  // Header: scrolled state + mobile menu
  const header = document.querySelector("[data-header]");
  const toggle = document.querySelector("[data-nav-toggle]");
  const onScroll = () => header && header.classList.toggle("is-scrolled", window.scrollY > 40);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });
  if (toggle) {
    toggle.addEventListener("click", () => {
      const open = header.classList.toggle("nav-open");
      toggle.setAttribute("aria-expanded", String(open));
      document.body.style.overflow = open ? "hidden" : "";
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && header.classList.contains("nav-open")) toggle.click();
    });
  }

  // Hero slider
  const slider = document.querySelector("[data-slider]");
  if (slider) {
    const slides = [...slider.querySelectorAll(".hero-slide")];
    const dots = [...slider.querySelectorAll("[data-slide-to]")];
    const pauseBtn = slider.querySelector("[data-slide-pause]");
    const ms = (parseFloat(slider.dataset.interval) || 6) * 1000;
    slider.style.setProperty("--slide-ms", ms + "ms");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let i = 0, timer = null, userPaused = reduce || document.documentElement.classList.contains("a11y-nomotion"), hoverPaused = false;

    const show = (n) => {
      i = (n + slides.length) % slides.length;
      slides.forEach((s, k) => {
        const on = k === i;
        s.classList.toggle("is-active", on);
        s.setAttribute("aria-hidden", on ? "false" : "true");
        s.tabIndex = on ? 0 : -1;
      });
      dots.forEach((d, k) => d.setAttribute("aria-selected", k === i ? "true" : "false"));
      restart();
    };
    const restart = () => {
      clearInterval(timer);
      // retrigger progress animation
      dots.forEach((d) => { d.style.animation = "none"; d.offsetHeight; d.style.animation = ""; });
      if (!userPaused && !hoverPaused && slides.length > 1) timer = setInterval(() => show(i + 1), ms);
    };
    const setPaused = (p) => {
      userPaused = p;
      slider.classList.toggle("is-paused", p);
      if (pauseBtn) {
        pauseBtn.setAttribute("aria-pressed", String(p));
        pauseBtn.setAttribute("aria-label", p ? (TT.play || "הפעלת החלפה אוטומטית") : (TT.pause || "עצירת החלפה אוטומטית"));
      }
      restart();
    };
    slider.querySelector("[data-slide-next]")?.addEventListener("click", () => show(i + 1));
    slider.querySelector("[data-slide-prev]")?.addEventListener("click", () => show(i - 1));
    pauseBtn?.addEventListener("click", () => setPaused(!userPaused));
    dots.forEach((d) => d.addEventListener("click", () => show(+d.dataset.slideTo)));
    slider.addEventListener("mouseenter", () => { hoverPaused = true; slider.classList.add("is-paused"); restart(); });
    slider.addEventListener("mouseleave", () => { hoverPaused = false; slider.classList.toggle("is-paused", userPaused); restart(); });
    slider.addEventListener("focusin", () => { hoverPaused = true; restart(); });
    slider.addEventListener("focusout", () => { hoverPaused = false; restart(); });
    // swipe
    let x0 = null;
    slider.addEventListener("touchstart", (e) => (x0 = e.touches[0].clientX), { passive: true });
    slider.addEventListener("touchend", (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 45) show((dx > 0) === (document.dir === "rtl") ? i + 1 : i - 1); // RTL: swipe right → next; LTR: swipe left → next
      x0 = null;
    });
    document.addEventListener("a11y-motion", (e) => { if (e.detail.stop) setPaused(true); });
    setPaused(userPaused);
    show(0);
  }

  // Blog filter
  const filter = document.querySelector(".filter");
  if (filter) {
    const cards = [...document.querySelectorAll("[data-posts] .post-card")];
    filter.addEventListener("click", (e) => {
      const b = e.target.closest("[data-filter]");
      if (!b) return;
      filter.querySelectorAll("[data-filter]").forEach((x) => {
        x.classList.toggle("is-active", x === b);
        x.setAttribute("aria-pressed", x === b ? "true" : "false");
      });
      cards.forEach((c) => (c.hidden = !!b.dataset.filter && c.dataset.area !== b.dataset.filter));
    });
  }

  // Share: copy link + native share
  document.querySelectorAll("[data-copy]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const msg = btn.parentElement.querySelector(".copy-msg");
      try { await navigator.clipboard.writeText(btn.dataset.copy); if (msg) msg.textContent = (TT.copied || "הקישור הועתק"); }
      catch { if (msg) msg.textContent = btn.dataset.copy; }
      setTimeout(() => msg && (msg.textContent = ""), 2500);
    })
  );
  document.querySelectorAll("[data-share]").forEach((btn) => {
    if (!navigator.share) return;
    btn.hidden = false;
    btn.addEventListener("click", () => navigator.share({ title: btn.dataset.title, url: btn.dataset.url }).catch(() => {}));
  });

  // Long bios: clamp with "read more"
  document.querySelectorAll("[data-clamp]").forEach((el) => {
    if (el.textContent.trim().length < 380) return;
    el.classList.add("is-clamped");
    const b = document.createElement("button");
    b.type = "button"; b.className = "bio-toggle"; b.textContent = (TT.readMore || "קרא/י עוד"); b.setAttribute("aria-expanded", "false");
    b.addEventListener("click", () => {
      const open = el.classList.toggle("is-clamped") === false;
      b.textContent = open ? (TT.readLess || "הצג פחות") : (TT.readMore || "קרא/י עוד");
      b.setAttribute("aria-expanded", String(open));
    });
    el.after(b);
  });
})();

/* Show changes made in the CMS without a manual refresh:
   when the tab comes back into view the page reloads itself if a newer build is live;
   while the page is open, a small notice offers to refresh (no surprise reload while reading). */
(() => {
  const mine = document.querySelector('meta[name="build"]')?.content;
  if (!mine || !window.fetch) return;
  let noticeShown = false;
  const latest = () => fetch("/version.json", { cache: "no-store" }).then((r) => r.json()).then((j) => j.build).catch(() => null);
  const busy = () => {
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
    if (document.body.classList.contains("cb-open")) return true;
    return [...document.querySelectorAll("form input:not([type=hidden]):not([type=checkbox]), form textarea")].some((f) => f.value.trim());
  };
  const notice = () => {
    if (noticeShown) return;
    noticeShown = true;
    const n = document.createElement("div");
    n.className = "update-notice";
    n.setAttribute("role", "status");
    n.innerHTML = (TT.updated || "האתר עודכן.") + ' <button type="button">' + (TT.refresh || "רענון") + "</button>";
    n.querySelector("button").addEventListener("click", () => location.reload());
    document.body.appendChild(n);
  };
  const check = async (fromFocus) => {
    const b = await latest();
    if (!b || b === mine) return;
    if (fromFocus && !busy()) location.reload();
    else notice();
  };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(true); });
  setInterval(() => { if (document.visibilityState === "visible") check(false); }, 60000);
})();

/* Press page: play videos in place (loaded only on click) and enlarge clippings */
(() => {
  document.querySelectorAll(".press-play[data-embed]").forEach((b) => {
    b.addEventListener("click", () => {
      const f = document.createElement("iframe");
      f.src = b.dataset.embed;
      f.title = b.dataset.title || "video";
      f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
      f.allowFullscreen = true;
      f.className = "press-frame";
      b.replaceWith(f);
      f.focus();
    });
  });
  const dlg = document.querySelector(".press-dialog");
  if (!dlg || !dlg.showModal) return;
  const body = dlg.querySelector(".press-dialog-body");
  let opener = null;
  document.querySelectorAll(".press-zoom").forEach((b) => {
    b.addEventListener("click", () => {
      opener = b;
      body.innerHTML = "";
      const img = document.createElement("img");
      img.src = b.dataset.src; img.alt = b.dataset.title || "";
      body.appendChild(img);
      dlg.showModal();
    });
  });
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener("close", () => { if (opener) opener.focus(); });
})();


/* Contact forms: send the inquiry to /api/lead (saved for the admin + emailed to the office).
   If that fails, the form is submitted normally to Netlify Forms, so the inquiry is not lost. */
(() => {
  document.querySelectorAll("form.contact-form").forEach((form) => {
    form.addEventListener("submit", async (e) => {
      if (form.dataset.fallback) return; // second try: let the browser post it to Netlify Forms
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const btn = form.querySelector("[type=submit]");
      if (btn) btn.disabled = true;
      const data = Object.fromEntries(new FormData(form));
      data.consent = !!form.querySelector("[name=consent]")?.checked;
      data.form = "contact";
      try {
        const res = await fetch("/api/lead", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
        if (!res.ok) throw new Error(String(res.status));
        location.href = form.getAttribute("action") || "/thanks/";
      } catch {
        form.dataset.fallback = "1";
        if (btn) btn.disabled = false;
        form.submit();
      }
    });
  });
})();
