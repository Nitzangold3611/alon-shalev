// /api/lead – the site's forms (contact + chatbot) send inquiries here directly:
// saved for the admin's "פניות" screen (Netlify Blobs) and emailed to the office (Resend).
// The forms fall back to a plain Netlify Forms post if this endpoint fails, so nothing is lost.
import { getStore } from "@netlify/blobs";
import { toLead, saveLead, sendLeadEmail } from "../../../lib/leads.mjs";
import site from "../../../src/_data/site.json" with { type: "json" };

const env = (k) => (process.env[k] || "").trim();
const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

const hits = new Map();
function limited(ip, max = 10, windowMs = 60 * 60 * 1000) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}

export default async (req, context) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  let body;
  try { body = await req.json(); } catch { return json(400, { error: "bad_json" }); }
  if (body["bot-field"]) return json(200, { ok: true }); // honeypot
  const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || "unknown";
  if (limited(ip)) return json(429, { error: "too_many" });
  if (!String(body.name || "").trim() || !String(body.phone || "").trim()) return json(400, { error: "missing_fields" });
  if (!body.consent) return json(400, { error: "no_consent" });

  const form = body.form === "chatbot" ? "chatbot" : "contact";
  const lead = toLead({ form_name: form, data: body });
  const he = site.he || {};

  try {
    await saveLead(getStore("leads"), lead);
  } catch (e) {
    console.error("lead: save failed", e);
    return json(500, { error: "save_failed" });
  }
  let email = "skipped";
  try {
    const r = await sendLeadEmail(lead, {
      apiKey: env("RESEND_API_KEY"),
      from: env("NOTIFY_FROM") || `${he.nameEn || "Website"} <onboarding@resend.dev>`,
      to: env("NOTIFY_TO") || he.email,
      siteName: he.name,
      siteUrl: env("URL") || he.url,
    });
    email = r.sent ? "sent" : "skipped";
    if (r.skipped) console.warn("lead: RESEND_API_KEY not set, email skipped");
  } catch (e) {
    email = "failed";
    console.error("lead: email failed", e.message);
  }
  console.log("lead: saved", lead.id, form, "email:", email);
  return json(200, { ok: true });
};

export const config = { path: "/api/lead" };
