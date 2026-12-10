// Case areas ("תחומים") and the fields each area's case form has. Managed by admins in the case
// system (#/settings) and stored in the "cases" Blobs store under "config".
//
// Field: { id, label, type, required, role, options[], sub[] }
//   type  – text | textarea | number | date | phone | email | idnum | select | group
//   role  – "" | "title" (shown as the case name) | "client" (client name – list, emails, search)
//   options – for "select" (an option named "אחר" also opens a free-text box)
//   sub   – for "group": the row's fields (no nested groups); the form shows "+" to add rows

export const FIELD_TYPES = {
  text: "טקסט קצר",
  textarea: "טקסט ארוך",
  number: "מספר",
  date: "תאריך",
  phone: "טלפון",
  email: "דוא\"ל",
  idnum: "ת.ז. / ח.פ.",
  select: "רשימת בחירה",
  group: "קבוצת שדות עם כפתור +",
};
export const ROLES = { "": "רגיל", title: "שם התיק", client: "שם הלקוח" };
export const OTHER = "אחר";

export const DEFAULT_CONFIG = {
  areas: [
    {
      id: "realestate",
      label: "מקרקעין / נדל\"ן",
      fields: [
        { id: "name", label: "שם התיק (כתובת הנכס)", type: "text", required: true, role: "title" },
        { id: "represent", label: "את מי מייצגים", type: "select", required: true, options: ["רוכש", "מוכר", "רוכש+מוכר", "שוכר", "אחר"] },
        { id: "clients", label: "פרטי הלקוח", type: "group", sub: [
          { id: "name", label: "שם מלא", type: "text", role: "client" },
          { id: "idNum", label: "ת.ז.", type: "idnum" },
          { id: "phone", label: "טלפון", type: "phone" },
        ] },
        { id: "oppLawyers", label: "עו\"ד הצד השני", type: "group", sub: [
          { id: "name", label: "שם", type: "text" },
          { id: "phone", label: "טלפון", type: "phone" },
          { id: "email", label: "דוא\"ל", type: "email" },
        ] },
        { id: "opponents", label: "הצד השני בתיק", type: "group", sub: [
          { id: "name", label: "שם", type: "text" },
          { id: "idNum", label: "ת.ז.", type: "idnum" },
        ] },
      ],
    },
    {
      id: "insolvency",
      label: "חדלות פירעון",
      fields: [
        { id: "clientName", label: "שם מלא של הלקוח", type: "text", required: true, role: "title" },
        { id: "idNum", label: "ת.ז.", type: "idnum" },
        { id: "email", label: "דוא\"ל", type: "email" },
        { id: "phone", label: "טלפון", type: "phone" },
        { id: "procNum", label: "מספר הליך", type: "text" },
        { id: "trusteeNum", label: "מספר תיק ממונה", type: "text" },
      ],
    },
  ],
};

const str = (v, max = 300) => String(v == null ? "" : v).trim().slice(0, max);
const rid = (p) => p + Math.random().toString(36).slice(2, 8);
const okId = (v) => typeof v === "string" && /^[A-Za-z][\w-]{0,40}$/.test(v);

function cleanField(f, { allowGroup }) {
  if (!f || typeof f !== "object") return null;
  const label = str(f.label, 120);
  if (!label) return null;
  let type = FIELD_TYPES[f.type] ? f.type : "text";
  if (type === "group" && !allowGroup) type = "text";
  const out = { id: okId(f.id) ? f.id : rid("f_"), label, type, required: !!f.required, role: ROLES[f.role] != null ? f.role : "" };
  if (type === "select") out.options = [...new Set((Array.isArray(f.options) ? f.options : []).map((o) => str(o, 80)).filter(Boolean))].slice(0, 60);
  if (type === "group") {
    out.sub = uniqueIds((Array.isArray(f.sub) ? f.sub : []).map((x) => cleanField(x, { allowGroup: false })).filter(Boolean).slice(0, 12));
    out.required = false;
  }
  return out;
}
function uniqueIds(list) {
  const seen = new Set();
  return list.map((x) => { while (seen.has(x.id)) x.id = rid("f_"); seen.add(x.id); return x; });
}

export function sanitizeConfig(input) {
  const areas = uniqueIds((Array.isArray(input && input.areas) ? input.areas : []).slice(0, 40).map((a) => {
    const label = str(a && a.label, 80);
    if (!label) return null;
    return { id: okId(a.id) ? a.id : rid("a_"), label, fields: uniqueIds((Array.isArray(a.fields) ? a.fields : []).map((f) => cleanField(f, { allowGroup: true })).filter(Boolean).slice(0, 80)) };
  }).filter(Boolean));
  if (!areas.length) throw new Error("no_areas");
  return { areas };
}

export async function getConfig(store) {
  return (await store.get("config", { type: "json" })) || structuredClone(DEFAULT_CONFIG);
}
export async function saveConfig(store, input, by) {
  const cfg = { ...sanitizeConfig(input), updatedAt: new Date().toISOString(), updatedBy: by };
  await store.setJSON("config", cfg);
  return cfg;
}
export const findArea = (cfg, id) => (cfg.areas || []).find((a) => a.id === id) || null;

// ---------- case values ----------
function cleanValue(f, v) {
  switch (f.type) {
    case "textarea": return str(v, 5000);
    case "number": { const s = str(v, 40).replace(/[^\d.,-]/g, ""); return s; }
    case "date": { const s = str(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ""; }
    case "select": {
      const val = str(v && typeof v === "object" ? v.value : v, 80);
      const other = str(v && typeof v === "object" ? v.other : "", 200);
      if (!val) return "";
      return val === OTHER ? { value: OTHER, other } : val;
    }
    case "group": {
      const rows = (Array.isArray(v) ? v : []).slice(0, 40).map((row) => {
        const o = {};
        for (const s of f.sub || []) o[s.id] = cleanValue(s, row && row[s.id]);
        return o;
      });
      return rows.filter((r) => Object.values(r).some((x) => x && (typeof x !== "object" || x.value)));
    }
    default: return str(v, 300);
  }
}

/** Keep only the area's fields, cleaned by type. Values of fields that are no longer defined are kept. */
export function pickValues(area, input, prev = {}) {
  const out = { ...prev };
  for (const f of area.fields) if (input && f.id in input) out[f.id] = cleanValue(f, input[f.id]);
  return out;
}

export const valueText = (v) => (v && typeof v === "object" && !Array.isArray(v) ? (v.value === OTHER && v.other ? v.other : v.value) : v == null ? "" : String(v));

/** Fields that are required but empty → their labels. */
export function missingRequired(area, values) {
  return area.fields.filter((f) => f.required && f.type !== "group" && !valueText(values[f.id])).map((f) => f.label);
}

/** What the list, emails and search need from a case – computed when it is saved. */
export function display(area, values) {
  const titles = [], clients = [], words = [], firstSelect = [];
  for (const f of area.fields) {
    const v = values[f.id];
    if (f.type === "group") {
      for (const row of v || []) for (const s of f.sub || []) {
        const t = valueText(row[s.id]);
        if (!t) continue;
        words.push(t);
        if (s.type === "phone") words.push(t.replace(/\D/g, ""));
        if (s.role === "title") titles.push(t);
        if (s.role === "client") clients.push(t);
      }
      continue;
    }
    const t = valueText(v);
    if (!t) continue;
    words.push(t);
    if (f.type === "phone") words.push(t.replace(/\D/g, ""));
    if (f.role === "title") titles.push(t);
    if (f.role === "client") clients.push(t);
    if (f.type === "select" && !firstSelect.length) firstSelect.push(f.label + ": " + t);
  }
  return {
    areaId: area.id,
    areaLabel: area.label,
    name: titles.join(" · "),
    clientName: clients.join(", "),
    sub: [clients.length && titles.length ? clients.join(", ") : "", firstSelect[0] || ""].filter(Boolean).join(" · "),
    text: [area.label, ...words].join(" | ").slice(0, 20000),
  };
}

/** Labels of the fields whose values changed (for the case timeline). */
export function changedLabels(area, before = {}, after = {}) {
  return area.fields.filter((f) => JSON.stringify(before[f.id] ?? "") !== JSON.stringify(after[f.id] ?? "")).map((f) => f.label);
}
