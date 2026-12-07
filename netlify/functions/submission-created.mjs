// Runs automatically on every verified (non-spam) Netlify form submission:
// saves the inquiry for the admin's "פניות" screen and emails the office through Resend.
import { getStore } from "@netlify/blobs";
import { toLead, saveLead, sendLeadEmail } from "../../lib/leads.mjs";
import site from "../../src/_data/site.json" with { type: "json" };

const env = (k) => (process.env[k] || "").trim();

export default async (req) => {
  let payload;
  try { ({ payload } = await req.json()); } catch { return; }
  if (!payload) return;
  const lead = toLead(payload);
  const he = site.he || {};

  try {
    await saveLead(getStore("leads"), lead);
  } catch (e) {
    console.error("leads: save failed", e);
  }

  try {
    const r = await sendLeadEmail(lead, {
      apiKey: env("RESEND_API_KEY"),
      from: env("NOTIFY_FROM") || `${he.nameEn || "Website"} <onboarding@resend.dev>`,
      to: env("NOTIFY_TO") || he.email,
      siteName: he.name,
      siteUrl: env("URL") || he.url,
    });
    if (r.skipped) console.warn("leads: RESEND_API_KEY not set, email skipped");
  } catch (e) {
    console.error("leads: email failed", e.message);
  }
};
