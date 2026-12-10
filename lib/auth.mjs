// Who is calling, and which areas they may use. Shared by all admin-only functions.
//
// Roles are stored on the Netlify Identity user (app_metadata.roles) and managed from
// /admin/users/. Areas:
//   admin   – everything, including managing users
//   content – the site's content admin (Decap), AI translation, approving testimonials
//   leads   – inquiries from the site
//   cases   – the case management system (cases.as-lawoffice.co.il)
// A user with no roles at all is a legacy account from before roles existed and keeps full
// access until an admin assigns roles. (Netlify invites made directly from the Netlify UI
// also start without roles.)

export const AREAS = {
  admin: "מנהל/ת – כל האזורים וניהול משתמשים",
  content: "ניהול תוכן האתר",
  leads: "פניות מהאתר",
  cases: "מערכת ניהול תיקים",
};

export function rolesOf(user) {
  const r = user && user.app_metadata && user.app_metadata.roles;
  return Array.isArray(r) ? r.filter((x) => AREAS[x]) : [];
}

export function can(user, area) {
  if (!user) return false;
  const roles = rolesOf(user);
  if (!roles.length) return true; // legacy account – full access until roles are assigned
  return roles.includes("admin") || roles.includes(area);
}

/** Returns the logged-in Identity user (fresh from the Identity server) or null. */
export async function currentUser(req, fetchImpl = fetch) {
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/.test(auth)) return null;
  try {
    const res = await fetchImpl(new URL(req.url).origin + "/.netlify/identity/user", { headers: { authorization: auth } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export const displayName = (u) => (u && ((u.user_metadata && u.user_metadata.full_name) || u.email)) || "";

export const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });

/** Gate for a function: returns { user } or { response } (401/403). */
export async function requireArea(req, area, fetchImpl) {
  const user = await currentUser(req, fetchImpl);
  if (!user) return { response: json(401, { error: "not_logged_in" }) };
  if (!can(user, area)) return { response: json(403, { error: "forbidden" }) };
  return { user };
}
