// /api/leads – the admin's inquiries screen (/admin/leads/). Logged-in admin users only.
//   GET                      → { leads: [...] }
//   GET ?count=new           → { count }
//   PATCH  { id, status?, note? }
//   DELETE { id }
import { getStore } from "@netlify/blobs";
import { listLeads, updateLead, deleteLead } from "../../../lib/leads.mjs";

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function isAdmin(req) {
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/.test(auth)) return false;
  try {
    const res = await fetch(new URL(req.url).origin + "/.netlify/identity/user", { headers: { authorization: auth } });
    return res.ok;
  } catch { return false; }
}

export default async (req) => {
  if (!(await isAdmin(req))) return json(401, { error: "not_logged_in" });
  const store = getStore("leads");
  try {
    if (req.method === "GET") {
      const leads = await listLeads(store);
      if (new URL(req.url).searchParams.get("count") === "new") return json(200, { count: leads.filter((l) => l.status === "new").length });
      return json(200, { leads: leads.map(({ _key, ...l }) => l) });
    }
    const body = await req.json().catch(() => ({}));
    if (!body.id) return json(400, { error: "missing_id" });
    if (req.method === "PATCH") {
      const lead = await updateLead(store, body.id, body);
      return lead ? json(200, { lead }) : json(404, { error: "not_found" });
    }
    if (req.method === "DELETE") return (await deleteLead(store, body.id)) ? json(200, { ok: true }) : json(404, { error: "not_found" });
    return json(405, { error: "method_not_allowed" });
  } catch (e) {
    console.error("leads api:", e);
    return json(500, { error: "server_error" });
  }
};

export const config = { path: "/api/leads" };
