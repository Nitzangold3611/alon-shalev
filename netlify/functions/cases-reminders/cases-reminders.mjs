// Daily email (Sun–Fri, ~07:30 Israel time) listing hearings and deadlines from the case
// management system for today and the next 7 days. Sent only when there is something to list.
// Recipients: CASES_NOTIFY_TO, else NOTIFY_TO, else the office email from site.json.
import { getStore } from "@netlify/blobs";
import { upcomingHearings } from "../../../lib/cases.mjs";
import { sendEmail } from "../../../lib/leads.mjs";
import site from "../../../src/_data/site.json" with { type: "json" };

export const config = { schedule: "30 5 * * 0-5" };

const env = (k) => (process.env[k] || "").trim();
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (iso) => new Date(iso).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", weekday: "long", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
const dayKey = (iso) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });

export default async () => {
  const he = site.he || site;
  const apiKey = env("RESEND_API_KEY");
  const to = env("CASES_NOTIFY_TO") || env("NOTIFY_TO") || he.email;
  if (!apiKey || !to) return console.log("cases-reminders: email not configured");

  const store = getStore({ name: "cases", consistency: "strong" });
  const items = await upcomingHearings(store, { days: 7 });
  if (!items.length) return console.log("cases-reminders: nothing upcoming");

  const base = env("CASES_URL") || "https://cases.as-lawoffice.co.il";
  const today = dayKey(new Date().toISOString());
  const todayCount = items.filter((h) => dayKey(h.date) === today).length;
  const rows = items.map((h) => `
    <tr>
      <td style="padding:10px;border-bottom:1px solid #e4e1dc;white-space:nowrap;${dayKey(h.date) === today ? "font-weight:700;" : ""}">${esc(fmt(h.date))}</td>
      <td style="padding:10px;border-bottom:1px solid #e4e1dc"><strong>${esc(h.title)}</strong>${h.place ? `<br><span style="color:#666">${esc(h.place)}</span>` : ""}</td>
      <td style="padding:10px;border-bottom:1px solid #e4e1dc"><a href="${base}/#/case/${h.caseId}" style="color:#0b4fa0">תיק ${esc(h.no)}</a><br>${esc(h.caseName || h.clientName || h.caseTitle)}${h.lawyer ? `<br><span style="color:#666">${esc(h.lawyer)}</span>` : ""}</td>
    </tr>`).join("");
  const html = `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;color:#111;max-width:720px">
    <h2 style="font-weight:500">מועדים קרובים – מערכת התיקים</h2>
    <p>${todayCount ? `<strong>היום: ${todayCount} מועדים.</strong> ` : ""}סה"כ ${items.length} מועדים ב-7 הימים הקרובים.</p>
    <table style="border-collapse:collapse;width:100%">${rows}</table>
    <p style="margin-top:20px"><a href="${base}/#/upcoming" style="color:#0b4fa0">לכל המועדים במערכת</a></p></div>`;
  const text = items.map((h) => `${fmt(h.date)} – ${h.title}${h.place ? ` (${h.place})` : ""} – תיק ${h.no} ${h.clientName || ""}`).join("\n");

  await sendEmail({
    apiKey,
    from: env("NOTIFY_FROM") || `${he.nameEn || "Website"} <onboarding@resend.dev>`,
    to,
    subject: `מועדים קרובים: ${todayCount ? `${todayCount} היום, ` : ""}${items.length} השבוע`,
    html,
    text,
  });
  console.log("cases-reminders: sent", items.length);
};
