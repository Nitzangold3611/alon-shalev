// /api/users (→ /.netlify/functions/users) – manage admin users and the areas each may use.
// Admins only. Uses the Identity admin token Netlify gives classic (v1) functions, so this
// file intentionally exports `handler` rather than a v2 default export.
//
//   GET                                  → { users, areas, me }
//   POST   { email, name, roles }        invite a new user (Netlify sends the invite email)
//   PATCH  { id, roles?, name? }         change areas / name
//   DELETE { id }                        remove the user
import { AREAS, rolesOf, can } from "../../../lib/auth.mjs";

const res = (statusCode, body) => ({
  statusCode,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  body: JSON.stringify(body),
});

const cleanRoles = (r) => [...new Set((Array.isArray(r) ? r : []).filter((x) => AREAS[x]))];

const view = (u) => ({
  id: u.id,
  email: u.email,
  name: (u.user_metadata && u.user_metadata.full_name) || "",
  roles: rolesOf(u),
  confirmed: !!u.confirmed_at,
  invitedAt: u.invited_at || null,
  createdAt: u.created_at,
  lastLogin: u.last_sign_in_at || null,
});

export const handler = async (event, context) => {
  const identity = context.clientContext && context.clientContext.identity;
  const claims = context.clientContext && context.clientContext.user;
  if (!identity || !identity.token) return res(500, { error: "identity_unavailable" });
  if (!claims || !claims.sub) return res(401, { error: "not_logged_in" });

  const admin = (path, opts = {}) =>
    fetch(identity.url + path, {
      ...opts,
      headers: { authorization: `Bearer ${identity.token}`, "content-type": "application/json", ...(opts.headers || {}) },
    }).then(async (r) => {
      const text = await r.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
      if (!r.ok) { const e = new Error((data && (data.msg || data.error_description || data.error)) || `identity ${r.status}`); e.status = r.status; throw e; }
      return data;
    });

  try {
    const me = await admin(`/admin/users/${claims.sub}`);
    if (!can(me, "admin")) return res(403, { error: "forbidden" });

    const body = event.body ? JSON.parse(event.body) : {};
    switch (event.httpMethod) {
      case "GET": {
        const all = [];
        for (let page = 1; page < 20; page++) {
          const d = await admin(`/admin/users?per_page=100&page=${page}`);
          const users = (d && d.users) || [];
          all.push(...users);
          if (users.length < 100) break;
        }
        return res(200, { users: all.map(view).sort((a, b) => a.email.localeCompare(b.email)), areas: AREAS, me: me.id });
      }
      case "POST": {
        const email = String(body.email || "").trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res(400, { error: "bad_email" });
        const roles = cleanRoles(body.roles);
        if (!roles.length) return res(400, { error: "no_roles" });
        const invited = await admin("/invite", { method: "POST", body: JSON.stringify({ email }) });
        const updated = await admin(`/admin/users/${invited.id}`, {
          method: "PUT",
          body: JSON.stringify({ app_metadata: { ...(invited.app_metadata || {}), roles }, user_metadata: { ...(invited.user_metadata || {}), full_name: String(body.name || "").trim().slice(0, 80) } }),
        });
        return res(201, { user: view(updated) });
      }
      case "PATCH": {
        if (!body.id) return res(400, { error: "missing_id" });
        const u = await admin(`/admin/users/${body.id}`);
        const patch = {};
        if ("roles" in body) {
          const roles = cleanRoles(body.roles);
          if (!roles.length) return res(400, { error: "no_roles" });
          if (u.id === me.id && !roles.includes("admin")) return res(400, { error: "keep_own_admin" });
          patch.app_metadata = { ...(u.app_metadata || {}), roles };
        }
        if ("name" in body) patch.user_metadata = { ...(u.user_metadata || {}), full_name: String(body.name || "").trim().slice(0, 80) };
        const updated = await admin(`/admin/users/${u.id}`, { method: "PUT", body: JSON.stringify(patch) });
        return res(200, { user: view(updated) });
      }
      case "DELETE": {
        if (!body.id) return res(400, { error: "missing_id" });
        if (body.id === me.id) return res(400, { error: "cannot_delete_self" });
        await admin(`/admin/users/${body.id}`, { method: "DELETE" });
        return res(200, { ok: true });
      }
      default:
        return res(405, { error: "method_not_allowed" });
    }
  } catch (e) {
    console.error("users api:", e.status || "", e.message);
    if (e.status === 422 || /already/i.test(e.message)) return res(409, { error: "exists" });
    return res(e.status && e.status < 500 ? e.status : 500, { error: "server_error", detail: e.message });
  }
};
