/* Public testimonial form (/testimonial/): resizes the photo in the browser, sends JSON to /api/testimonials */
(() => {
  const form = document.querySelector("[data-tform]");
  if (!form) return;
  const M = JSON.parse(form.dataset.msg || "{}");
  const msg = form.querySelector(".tform-msg");
  const fileInput = form.querySelector("#tf-photo");
  const preview = form.querySelector(".tform-preview");
  let photo = "";

  // Shrink to max 480px, JPEG – keeps the upload small (~50–120 KB)
  const resize = (file) => new Promise((ok, bad) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 480, s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); bad(new Error("img")); };
    img.src = url;
  });

  fileInput.addEventListener("change", async () => {
    msg.textContent = ""; photo = "";
    const f = fileInput.files[0];
    if (!f) { preview.hidden = true; return; }
    try {
      photo = await resize(f);
      preview.querySelector("img").src = photo;
      preview.hidden = false;
    } catch { msg.textContent = M.badPhoto; fileInput.value = ""; preview.hidden = true; }
  });
  form.querySelector("[data-remove-photo]").addEventListener("click", () => {
    photo = ""; fileInput.value = ""; preview.hidden = true; fileInput.focus();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = new FormData(form);
    const name = (d.get("name") || "").trim(), text = (d.get("text") || "").trim();
    if (!name || text.length < 10) { msg.textContent = M.needFields; (name ? form.text : form.name).focus(); return; }
    if (!form.consent.checked) { msg.textContent = M.needConsent; form.consent.focus(); return; }
    msg.textContent = "";
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true; const label = btn.textContent; btn.textContent = M.sending;
    try {
      const res = await fetch("/api/testimonials", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, role: (d.get("role") || "").trim(), text, photo, consent: true, lang: form.dataset.lang, website: d.get("website") || "" }),
      });
      if (res.status === 429) throw new Error("many");
      if (!res.ok) throw new Error(String(res.status));
      const done = document.querySelector(".tform-done");
      done.textContent = M.done; done.hidden = false; form.hidden = true; done.focus();
    } catch (err) {
      msg.textContent = err.message === "many" ? M.tooMany : M.fail;
      btn.disabled = false; btn.textContent = label;
    }
  });
})();
