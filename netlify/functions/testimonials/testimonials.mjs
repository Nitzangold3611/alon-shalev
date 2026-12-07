// /api/testimonials – testimonials sent through the public link (/testimonial/).
//   POST (public)          { name, role, text, photo?, consent, lang, website (honeypot) } → saved as pending + email
//   GET  (admin)           → { items: [...] }   (pending, newest first)
//   GET  ?count=1 (admin)  → { count }
//   DELETE (admin)         { id }               (after approving or to reject)
// Pending testimonials live in Netlify Blobs, not in the (public) repository, until approved in the admin.
import { getStore } from "@netlify/blobs";
import { toPendingTestimonial, sendEmail, testimonialEmail } from "../../../lib/leads.mjs";
import site from "../../../src/_data/site.json" with { type: "json" };

const env = (k) => (process.env[k] || "").trim();
const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

const hits = new Map();
function limited(ip, max = 5, windowMs = 60 * 60 * 1000) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}

async function isAdmin(req) {
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/.test(auth)) return false;
  try {
    const res = await fetch(new URL(req.url).origin + "/.netlify/identity/user", { headers: { authorization: auth } });
    return res.ok;
  } catch { return false; }
}

export default async (req, context) => {
  const store = getStore("testimonials-pending");

  if (req.method === "POST") {
    const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || "unknown";
    let body;
    try { body = await req.json(); } catch { return json(400, { error: "bad_json" }); }
    if (body.website) return json(200, { ok: true }); // honeypot: pretend success
    if (limited(ip)) return json(429, { error: "too_many" });
    const { item, error } = toPendingTestimonial(body);
    if (error) return json(400, { error });
    try {
      await store.setJSON(item.createdAt.replace(/[:.]/g, "-") + "_" + item.id, item);
    } catch (e) {
      console.error("testimonials: save failed", e);
      return json(500, { error: "save_failed" });
    }
    const he = site.he || {};
    try {
      const { subject, html, text } = testimonialEmail(item, { siteName: he.name, siteUrl: env("URL") || he.url });
      await sendEmail({ apiKey: env("RESEND_API_KEY"), from: env("NOTIFY_FROM") || `${he.nameEn || "Website"} <onboarding@resend.dev>`, to: env("NOTIFY_TO") || he.email, subject, html, text });
    } catch (e) { console.error("testimonials: email failed", e.message); }
    return json(200, { ok: true });
  }

  if (!(await isAdmin(req))) return json(401, { error: "not_logged_in" });
  try {
    const { blobs } = await store.list();
    const keys = blobs.map((b) => b.key).sort().reverse();
    if (req.method === "GET") {
      if (new URL(req.url).searchParams.get("count")) return json(200, { count: keys.length });
      const items = (await Promise.all(keys.slice(0, 200).map((k) => store.get(k, { type: "json" })))).filter(Boolean);
      return json(200, { items });
    }
    if (req.method === "DELETE") {
      const { id } = await req.json().catch(() => ({}));
      const key = id && keys.find((k) => k.endsWith("_" + id));
      if (!key) return json(404, { error: "not_found" });
      await store.delete(key);
      return json(200, { ok: true });
    }
    return json(405, { error: "method_not_allowed" });
  } catch (e) {
    console.error("testimonials api:", e);
    return json(500, { error: "server_error" });
  }
};

export const config = { path: "/api/testimonials" };
