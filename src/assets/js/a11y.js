/* Accessibility menu — settings are kept per browser (localStorage) and applied
   early by the inline script in base.njk to avoid a flash. */
(() => {
  const root = document.querySelector("[data-a11y]");
  if (!root) return;
  const html = document.documentElement;
  const KEY = "as-a11y";
  const SIZES = [100, 115, 130, 150];
  const launcher = root.querySelector(".a11y-launcher");
  const panel = root.querySelector(".a11y-panel");
  const sizeOut = root.querySelector("[data-a11y-size-value]");
  const toggles = [...root.querySelectorAll("[data-a11y-toggle]")];

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };
  let state = load();

  const apply = () => {
    const lvl = Math.max(0, Math.min(SIZES.length - 1, state.size | 0));
    html.style.fontSize = lvl ? SIZES[lvl] + "%" : "";
    sizeOut.textContent = SIZES[lvl] + "%";
    toggles.forEach((b) => {
      const k = b.dataset.a11yToggle, on = !!state[k];
      html.classList.toggle("a11y-" + k, on);
      b.setAttribute("aria-pressed", String(on));
    });
    const f = [];
    if (state.invert) f.push("invert(1) hue-rotate(180deg)");
    if (state.gray) f.push("grayscale(1)");
    html.style.filter = f.join(" ");
    document.dispatchEvent(new CustomEvent("a11y-motion", { detail: { stop: !!state.nomotion } }));
  };

  const open = () => { panel.hidden = false; launcher.setAttribute("aria-expanded", "true"); panel.querySelector("button").focus(); };
  const close = (refocus = true) => { panel.hidden = true; launcher.setAttribute("aria-expanded", "false"); if (refocus) launcher.focus(); };

  launcher.addEventListener("click", () => (panel.hidden ? open() : close()));
  root.querySelector("[data-a11y-close]").addEventListener("click", () => close());
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) close(); });
  document.addEventListener("click", (e) => { if (!panel.hidden && !root.contains(e.target)) close(false); });

  root.querySelectorAll("[data-a11y-size]").forEach((b) => b.addEventListener("click", () => {
    state.size = Math.max(0, Math.min(SIZES.length - 1, (state.size | 0) + +b.dataset.a11ySize));
    save(state); apply();
  }));
  toggles.forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.a11yToggle;
    state[k] = !state[k];
    if (k === "contrast" && state[k]) state.invert = false;
    if (k === "invert" && state[k]) state.contrast = false;
    save(state); apply();
  }));
  root.querySelector("[data-a11y-reset]").addEventListener("click", () => { state = {}; save(state); apply(); });

  apply();
})();
