// Inquiries ("פניות") from the site's forms: saved in Netlify Blobs and announced by email (Resend).
// Shared by netlify/functions/lead/lead.mjs (new inquiry from the site forms) and
// netlify/functions/leads/leads.mjs (the admin's inquiries screen).

export const STATUSES = { new: "חדשה", open: "בטיפול", done: "טופלה" };
const FORMS = { contact: "טופס יצירת קשר", chatbot: "העוזר הדיגיטלי (צ'אט)", testimonial: "המלצה" };
const LANGS = { he: "עברית", en: "אנגלית", ru: "רוסית" };

const str = (v, max = 4000) => (v == null ? "" : String(v)).trim().slice(0, max);

// Netlify form submission payload → our inquiry record
export function toLead(payload = {}, now = new Date()) {
  const d = payload.data || {};
  const created = payload.created_at ? new Date(payload.created_at) : now;
  const id = created.getTime().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  return {
    id,
    form: str(payload.form_name || d["form-name"] || "contact", 40),
    name: str(d.name, 200),
    phone: str(d.phone, 60),
    email: str(d.email, 200),
    area: str(d.area, 200),
    message: str(d.message, 6000),
    transcript: str(d.transcript, 12000),
    page: str(d.page || payload.data?.referrer, 300),
    lang: ["he", "en", "ru"].includes(d.lang) ? d.lang : "he",
    createdAt: created.toISOString(),
    status: "new",
    note: "",
  };
}

// Keys sort by time: newest first when reversed
const keyOf = (lead) => lead.createdAt.replace(/[:.]/g, "-") + "_" + lead.id;

export async function saveLead(store, lead) {
  await store.setJSON(keyOf(lead), lead);
  return lead;
}

export async function listLeads(store, limit = 500) {
  const { blobs } = await store.list();
  const keys = blobs.map((b) => b.key).sort().reverse().slice(0, limit);
  const items = await Promise.all(keys.map((k) => store.get(k, { type: "json" }).then((v) => (v ? { ...v, _key: k } : null))));
  return items.filter(Boolean);
}

async function findKey(store, id) {
  const { blobs } = await store.list();
  const hit = blobs.find((b) => b.key.endsWith("_" + id));
  return hit && hit.key;
}

export async function updateLead(store, id, patch = {}) {
  const key = await findKey(store, id);
  if (!key) return null;
  const lead = await store.get(key, { type: "json" });
  if (patch.status && STATUSES[patch.status]) lead.status = patch.status;
  if (typeof patch.note === "string") lead.note = patch.note.slice(0, 4000);
  lead.updatedAt = new Date().toISOString();
  await store.setJSON(key, lead);
  return lead;
}

export async function deleteLead(store, id) {
  const key = await findKey(store, id);
  if (!key) return false;
  await store.delete(key);
  return true;
}

// ── Email ──────────────────────────────────────────────
const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nl2br = (s = "") => esc(s).replace(/\n/g, "<br>");

export function leadEmail(lead, { siteName = "האתר", siteUrl = "" } = {}) {
  const formName = FORMS[lead.form] || lead.form;
  const subject = `פנייה חדשה מהאתר – ${lead.name || "ללא שם"}${lead.form === "chatbot" ? " (צ'אט)" : ""}`;
  const tel = lead.phone.replace(/[^\d+]/g, "");
  const wa = tel.replace(/^0/, "972").replace(/^\+/, "");
  const rows = [
    ["שם", esc(lead.name)],
    ["טלפון", lead.phone ? `<a href="tel:${esc(tel)}" dir="ltr">${esc(lead.phone)}</a> · <a href="https://wa.me/${esc(wa)}">וואטסאפ</a>` : ""],
    ["דוא\"ל", lead.email ? `<a href="mailto:${esc(lead.email)}">${esc(lead.email)}</a>` : ""],
    ["נושא", esc(lead.area)],
    ["הודעה", nl2br(lead.message)],
    ["מקור", esc(formName) + (lead.lang !== "he" ? ` · ${LANGS[lead.lang]}` : "")],
    ["עמוד", lead.page ? `<span dir="ltr">${esc(lead.page)}</span>` : ""],
  ].filter((r) => r[1]);
  const admin = siteUrl ? `${siteUrl.replace(/\/$/, "")}/admin/leads/#${lead.id}` : "";
  const html = `<!doctype html><html dir="rtl" lang="he"><body style="margin:0;background:#f6f4f1;font-family:Arial,Helvetica,sans-serif;color:#111">
<div style="max-width:600px;margin:0 auto;padding:24px">
  <div style="background:#111;color:#fff;padding:18px 22px;font-size:18px;font-weight:bold">${esc(siteName)} · פנייה חדשה</div>
  <table role="presentation" style="width:100%;background:#fff;border-collapse:collapse;font-size:15px;line-height:1.6">
    ${rows.map(([k, v]) => `<tr><td style="padding:10px 22px;border-bottom:1px solid #eee;color:#666;width:90px;vertical-align:top">${k}</td><td style="padding:10px 22px;border-bottom:1px solid #eee">${v}</td></tr>`).join("")}
  </table>
  ${lead.transcript ? `<div style="background:#fff;margin-top:12px;padding:16px 22px;font-size:14px;line-height:1.6"><b>תמליל השיחה עם העוזר הדיגיטלי</b><br><br>${nl2br(lead.transcript)}</div>` : ""}
  ${admin ? `<p style="text-align:center;margin:22px 0"><a href="${esc(admin)}" style="background:#111;color:#fff;text-decoration:none;padding:12px 22px;display:inline-block">לצפייה בפנייה באזור הניהול</a></p>` : ""}
  <p style="color:#888;font-size:12px;text-align:center">הודעה אוטומטית מהאתר. אפשר להשיב למייל הזה כדי לענות ישירות לפונה${lead.email ? "" : " (לא השאיר/ה דוא\"ל)"}.</p>
</div></body></html>`;
  const text = rows.map(([k, v]) => `${k}: ${v.replace(/<[^>]+>/g, "")}`).join("\n") + (lead.transcript ? `\n\nתמליל:\n${lead.transcript}` : "") + (admin ? `\n\n${admin}` : "");
  return { subject, html, text };
}

export async function sendLeadEmail(lead, { apiKey, from, to, siteName, siteUrl, fetchImpl = fetch }) {
  if (!apiKey || !to) return { skipped: true };
  const { subject, html, text } = leadEmail(lead, { siteName, siteUrl });
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      from,
      to: to.split(",").map((s) => s.trim()).filter(Boolean),
      reply_to: lead.email || undefined,
      subject,
      html,
      text,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`resend ${res.status}: ${body.slice(0, 300)}`);
  }
  return { sent: true };
}

// ── Testimonials sent through the public link (/testimonial/), waiting for approval ──
export function toPendingTestimonial(body = {}, now = new Date()) {
  const name = str(body.name, 120), text = str(body.text, 2000);
  if (!name || text.length < 10) return { error: "missing_fields" };
  if (body.consent !== true) return { error: "no_consent" };
  let photo = "";
  if (body.photo) {
    const p = String(body.photo);
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p)) return { error: "bad_photo" };
    if (p.length > 600000) return { error: "photo_too_big" };
    photo = p;
  }
  return {
    item: {
      id: now.getTime().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
      name, role: str(body.role, 160), text, photo,
      lang: ["he", "en", "ru"].includes(body.lang) ? body.lang : "he",
      createdAt: now.toISOString(),
    },
  };
}

export async function sendEmail({ apiKey, from, to, subject, html, text, replyTo, fetchImpl = fetch }) {
  if (!apiKey || !to) return { skipped: true };
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: to.split(",").map((s) => s.trim()).filter(Boolean), reply_to: replyTo || undefined, subject, html, text }),
  });
  if (!res.ok) throw new Error(`resend ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
  return { sent: true };
}

export function testimonialEmail(t, { siteName = "האתר", siteUrl = "" } = {}) {
  const admin = siteUrl ? `${siteUrl.replace(/\/$/, "")}/admin/#/collections/testimonials` : "";
  const subject = `המלצה חדשה ממתינה לאישור – ${t.name}`;
  const html = `<!doctype html><html dir="rtl" lang="he"><body style="margin:0;background:#f6f4f1;font-family:Arial,Helvetica,sans-serif;color:#111">
<div style="max-width:600px;margin:0 auto;padding:24px">
  <div style="background:#111;color:#fff;padding:18px 22px;font-size:18px;font-weight:bold">${esc(siteName)} · המלצה חדשה</div>
  <div style="background:#fff;padding:20px 22px;font-size:15px;line-height:1.7">
    <p style="margin:0 0 6px"><b>${esc(t.name)}</b>${t.role ? ` · ${esc(t.role)}` : ""}</p>
    <p style="margin:0;white-space:pre-wrap">${nl2br(t.text)}</p>
    ${t.photo ? '<p style="color:#666;font-size:13px">צורפה תמונה.</p>' : ""}
  </div>
  ${admin ? `<p style="text-align:center;margin:22px 0"><a href="${esc(admin)}" style="background:#111;color:#fff;text-decoration:none;padding:12px 22px;display:inline-block">לאישור או מחיקה באזור הניהול</a></p>` : ""}
  <p style="color:#888;font-size:12px;text-align:center">ההמלצה לא מוצגת באתר עד שמאשרים אותה.</p>
</div></body></html>`;
  const text = `${t.name}${t.role ? " · " + t.role : ""}\n\n${t.text}\n\n${admin}`;
  return { subject, html, text };
}
