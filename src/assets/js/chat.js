(() => {
  const panel = document.getElementById("cb-panel");
  const launcher = document.querySelector("[data-cb-open]");
  if (!panel || !launcher) return;

  const log = panel.querySelector("[data-cb-log]");
  const form = panel.querySelector("[data-cb-form]");
  const input = panel.querySelector("#cb-text");
  const chips = panel.querySelector("[data-cb-chips]");
  const KEY = "as-chat-v1" + (window.LANG && window.LANG !== "he" ? "-" + window.LANG : "");
  let history = [];      // {role, content}
  let busy = false;
  let leadShown = false;

  // ---- persistence (per tab) ----
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(history.slice(-30))); } catch (e) {} };
  const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || "[]"); } catch (e) { return []; } };

  // ---- rendering ----
  const L = (k) => (window.T && window.T[k]) || k;
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Light formatting: links, **bold**, line breaks
  const fmt = (s) =>
    esc(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, (u) => {
        // Links to this site: short Hebrew label; external links: isolated LTR text
        let same = false, label = u;
        try { const x = new URL(u.replace(/&amp;/g, "&")); same = x.hostname === location.hostname || /alon-shalev\.netlify\.app|as-lawoffice\.co\.il/.test(x.hostname); } catch (e) {}
        if (same) return '<a href="' + u + '">' + L('chatPage') + '</a>';
        return '<a href="' + u + '" target="_blank" rel="noopener" dir="ltr">' + label + '</a>';
      })
      .replace(/\n/g, "<br>");

  function bubble(role, text) {
    const el = document.createElement("div");
    el.className = "cb-msg cb-" + (role === "user" ? "user" : "bot");
    el.innerHTML = fmt(text);
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }
  function typing(on) {
    let t = log.querySelector(".cb-typing");
    if (on && !t) {
      t = document.createElement("div");
      t.className = "cb-msg cb-bot cb-typing";
      t.setAttribute("aria-label", L('typing'));
      t.innerHTML = "<span></span><span></span><span></span>";
      log.appendChild(t);
      log.scrollTop = log.scrollHeight;
    } else if (!on && t) t.remove();
  }

  // ---- open / close ----
  function open() {
    panel.hidden = false;
    launcher.setAttribute("aria-expanded", "true");
    document.body.classList.add("cb-open");
    if (!log.childElementCount) {
      bubble("bot", panel.dataset.welcome);
      history.forEach((m) => bubble(m.role, m.content));
      if (history.length) chips.hidden = true;
    }
    setTimeout(() => input.focus(), 50);
  }
  function close() {
    panel.hidden = true;
    launcher.setAttribute("aria-expanded", "false");
    document.body.classList.remove("cb-open");
    launcher.focus();
  }
  launcher.addEventListener("click", () => (panel.hidden ? open() : close()));
  panel.querySelector("[data-cb-close]").addEventListener("click", close);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) close(); });

  // ---- sending ----
  async function send(text) {
    text = (text || "").trim();
    if (!text || busy) return;
    busy = true;
    chips.hidden = true;
    bubble("user", text);
    history.push({ role: "user", content: text });
    save();
    input.value = "";
    autosize();
    typing(true);
    let reply, handoff = false;
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history, lang: window.LANG || "he" }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.error) console.warn("chatbot error:", JSON.stringify(data.error));
      reply = data.reply || L('chatError');
      handoff = !!data.handoff || !res.ok;
    } catch (e) {
      reply = L('offline');
      handoff = true;
    }
    typing(false);
    bubble("bot", reply);
    history.push({ role: "assistant", content: reply });
    save();
    busy = false;
    if (handoff) showLead();
    input.focus();
  }
  form.addEventListener("submit", (e) => { e.preventDefault(); send(input.value); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input.value); }
  });
  function autosize() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 120) + "px"; }
  input.addEventListener("input", autosize);

  chips.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-handoff")) { chips.hidden = true; showLead(true); }
    else send(b.dataset.q);
  });

  // ---- handoff: contact form inside the chat ----
  function showLead(force) {
    if (leadShown && !force) return;
    leadShown = true;
    const old = log.querySelector(".cb-lead");
    if (old) old.remove();
    const lastQ = [...history].reverse().find((m) => m.role === "user");
    const id = "cbl" + Date.now();
    const box = document.createElement("form");
    box.className = "cb-lead";
    box.noValidate = true;
    box.innerHTML = `
      <p class="cb-lead-title">${L("leadTitle")}</p>
      <label for="${id}n">${L("name")}</label><input id="${id}n" name="name" autocomplete="name" required>
      <label for="${id}p">${L("phone")}</label><input id="${id}p" name="phone" type="tel" inputmode="tel" autocomplete="tel" dir="ltr" required>
      <label for="${id}e">${L("email")}</label><input id="${id}e" name="email" type="email" autocomplete="email" dir="ltr">
      <label for="${id}m">${L("help")}</label><textarea id="${id}m" name="message" rows="2"></textarea>
      <div class="cb-check"><input id="${id}c" name="consent" type="checkbox" required><label for="${id}c">${L("consent")}</label></div>
      <p class="cb-err" role="alert"></p>
      <button type="submit" class="cb-send">${L("leadSend")}</button>
      <div class="cb-alt"><a href="${panel.dataset.tel}">${L("call")} <span dir="ltr">${esc(panel.dataset.phone)}</span></a><a href="${panel.dataset.wa}" target="_blank" rel="noopener">WhatsApp</a></div>`;
    log.appendChild(box);
    if (lastQ) box.querySelector("textarea").value = lastQ.content;
    log.scrollTop = log.scrollHeight;
    box.querySelector("input").focus();

    box.addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = box.querySelector(".cb-err");
      const f = new FormData(box);
      if (!f.get("name").trim() || !f.get("phone").trim()) { err.textContent = L('needNamePhone'); return; }
      if (!box.querySelector("[name=consent]").checked) { err.textContent = L('needConsent'); return; }
      err.textContent = "";
      const btn = box.querySelector(".cb-send");
      btn.disabled = true; btn.textContent = L('sending');
      const transcript = history.map((m) => (m.role === "user" ? L("visitor") + ": " : L("bot") + ": ") + m.content).join("\n\n");
      const params = new URLSearchParams({
        "form-name": "chatbot",
        name: f.get("name"), phone: f.get("phone"), email: f.get("email") || "",
        message: f.get("message") || "", transcript: transcript.slice(0, 8000),
        page: location.pathname, consent: "✓", lang: window.LANG || "he",
      });
      try {
        // our endpoint saves the inquiry and emails the office; Netlify Forms is the fallback
        let res = await fetch("/api/lead", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...Object.fromEntries(params), form: "chatbot", consent: true }) }).catch(() => null);
        if (!res || (!res.ok && res.status !== 400)) res = await fetch("/", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: params.toString() });
        if (!res.ok) throw new Error(res.status);
        box.remove();
        bubble("bot", L("thanks"));
        history.push({ role: "assistant", content: L("thanks") });
        save();
      } catch (e2) {
        btn.disabled = false; btn.textContent = L('leadSend');
        err.textContent = L('failed');
      }
    });
  }

  history = load();
})();
