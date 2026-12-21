// Case management – data layer (Netlify Blobs). Used by netlify/functions/cases.
//
// Store "cases":
//   case/<n>      one JSON per case (fields, documents + notes, hearings, timeline)
//   index         { last, cases: { <n>: summary } } – the list + search text, kept in step
// Store "case-files":
//   <n>/<docId>/<i>  the document's bytes, in chunks of up to 4MB
// Writes use etags (onlyIfMatch / onlyIfNew) so two people saving at once never overwrite
// each other.

import { findArea, pickValues, missingRequired, display, changedLabels } from "./case-areas.mjs";

export const STATUSES = { open: "פתוח", pending: "ממתין", closed: "סגור" };
export const REPRESENT = { seller: "מוכר", buyer: "רוכש", both: "מוכר+רוכש", rent: "שכירות", other: "אחר" };
export const representLabel = (c) => (c.represent === "other" && c.representOther ? c.representOther : REPRESENT[c.represent] || "");
export const CHUNK = 4 * 1024 * 1024;
export const MAX_FILE = 20 * 1024 * 1024;
const MAX_TEXT = 5000;

const CLIENT_FIELDS = ["name", "idNum", "phone", "email", "address"];
const MATTER_FIELDS = ["area", "court", "procNum", "opponent", "opponentLawyer"];
const LABELS = {
  name: "שם התיק", title: "נושא התיק", represent: "את מי מייצגים", representOther: "את מי מייצגים", status: "סטטוס", lawyer: "עו\"ד אחראי/ת", description: "תיאור",
  "client.name": "שם הלקוח", "client.idNum": "ת.ז./ח.פ.", "client.phone": "טלפון", "client.email": "דוא\"ל", "client.address": "כתובת",
  extraClients: "לקוחות נוספים", opponents: "הצד השני", oppLawyer: "ב\"כ הצד השני",
  "matter.area": "תחום", "matter.court": "בית משפט / ערכאה", "matter.procNum": "מספר הליך", "matter.opponent": "צד שכנגד", "matter.opponentLawyer": "ב\"כ הצד שכנגד",
};

export const caseNo = (n) => String(n).padStart(4, "0");
const now = () => new Date().toISOString();
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clean = (v, max = 300) => String(v == null ? "" : v).replace(/\s+$/g, "").slice(0, max);

const pickList = (arr, keys, max = 20) =>
  (Array.isArray(arr) ? arr : []).slice(0, max)
    .map((x) => Object.fromEntries(keys.map((k) => [k, clean(x && x[k], 200)])))
    .filter((x) => keys.some((k) => x[k]));
export const EXTRA_CLIENT_FIELDS = ["name", "idNum", "phone"];
export const OPPONENT_FIELDS = ["name", "idNum"];
export const OPP_LAWYER_FIELDS = ["name", "phone", "email"];

/** Older cases kept the other side as plain text in matter.opponent / matter.opponentLawyer. */
export function withParties(c) {
  const out = { ...c, extraClients: c.extraClients || [], opponents: c.opponents || [], oppLawyer: c.oppLawyer || { name: "", phone: "", email: "" } };
  if (!out.opponents.length && c.matter && c.matter.opponent) out.opponents = [{ name: c.matter.opponent, idNum: "" }];
  if (!out.oppLawyer.name && c.matter && c.matter.opponentLawyer) out.oppLawyer = { ...out.oppLawyer, name: c.matter.opponentLawyer };
  return out;
}

function pickFields(src = {}) {
  const out = {};
  if ("extraClients" in src) out.extraClients = pickList(src.extraClients, EXTRA_CLIENT_FIELDS);
  if ("opponents" in src) out.opponents = pickList(src.opponents, OPPONENT_FIELDS);
  if (src.oppLawyer) out.oppLawyer = Object.fromEntries(OPP_LAWYER_FIELDS.map((k) => [k, clean(src.oppLawyer[k], 200)]));
  if ("name" in src) out.name = clean(src.name, 200);
  if ("title" in src) out.title = clean(src.title, 200);
  if ("represent" in src) out.represent = REPRESENT[src.represent] ? src.represent : "";
  if ("representOther" in src) out.representOther = clean(src.representOther, 120);
  if ("lawyer" in src) out.lawyer = clean(src.lawyer, 100);
  if ("description" in src) out.description = clean(src.description, MAX_TEXT);
  if ("status" in src && STATUSES[src.status]) out.status = src.status;
  if (src.client) { out.client = {}; for (const k of CLIENT_FIELDS) if (k in src.client) out.client[k] = clean(src.client[k], 200); }
  if (src.matter) { out.matter = {}; for (const k of MATTER_FIELDS) if (k in src.matter) out.matter[k] = clean(src.matter[k], 200); }
  return out;
}

// ---------- dates & search ----------
function dateForms(iso) {
  if (!iso) return [];
  const d = new Date(iso);
  if (isNaN(d)) return [];
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric", year: "numeric" }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t).value;
  const D = g("day"), M = g("month"), Y = g("year");
  return [`${D}.${M}.${Y}`, `${D}.${M}.${Y.slice(2)}`, `${M}.${Y}`];
}

export function normalize(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[֑-ׇ]/g, "") // niqqud
    .replace(/[״"'׳`]/g, "")
    .replace(/(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/g, (m, y, mo, d) => `${+d}.${+mo}.${y}`)
    .replace(/(?<!\d)(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})(?!\d)/g, (m, d, mo, y) => `${+d}.${+mo}.${y}`)
    .replace(/(?<!\d)(\d{1,2})[\/.](\d{4})(?!\d)/g, (m, mo, y) => `${+mo}.${y}`)
    .replace(/(?<![\d.])(\d{1,2})[\/.](\d{1,2})(?![\d.\/])/g, (m, d, mo) => `${+d}.${+mo}`)
    .replace(/\s+/g, " ")
    .trim();
}

export function searchText(c) {
  c = withParties(c);
  const parts = [
    c.display && c.display.text,
    ...c.extraClients.flatMap((x) => [x.name, x.idNum, x.phone, (x.phone || "").replace(/\D/g, "")]),
    ...c.opponents.flatMap((x) => [x.name, x.idNum]),
    c.oppLawyer.name, c.oppLawyer.phone, c.oppLawyer.email,
    caseNo(c.id), String(c.id), c.name, c.title, representLabel(c), c.lawyer, c.description, STATUSES[c.status],
    ...CLIENT_FIELDS.map((k) => c.client && c.client[k]),
    ...MATTER_FIELDS.map((k) => c.matter && c.matter[k]),
    ...dateForms(c.openedAt), ...dateForms(c.closedAt),
  ];
  for (const h of c.hearings || []) parts.push(h.title, h.place, h.note, ...dateForms(h.date));
  for (const d of c.docs || []) {
    if (d.status !== "ready") continue;
    parts.push(d.name, d.category, ...dateForms(d.uploadedAt));
    for (const n of d.notes || []) parts.push(n.text);
  }
  for (const e of c.events || []) if (e.type === "update") parts.push(e.text, ...dateForms(e.date || e.at));
  // keep the digits of phone / id numbers searchable without separators
  if (c.client && c.client.phone) parts.push(c.client.phone.replace(/\D/g, ""));
  return normalize(parts.filter(Boolean).join(" | ")).slice(0, 30000);
}

export function matches(summary, q) {
  const words = normalize(q).split(" ").filter(Boolean);
  if (!words.length) return true;
  // dates are normalised to d.m.yyyy without leading zeros – normalise query words the same way
  const text = summary.text || "";
  return words.every((w) => text.includes(w));
}

export function nextHearing(c, from = Date.now()) {
  return (c.hearings || [])
    .filter((h) => !h.done && new Date(h.date).getTime() >= from - 12 * 3600e3)
    .sort((a, b) => a.date.localeCompare(b.date))[0] || null;
}

export function summarize(c) {
  const nh = nextHearing(c);
  return {
    id: c.id, no: caseNo(c.id), status: c.status, lawyer: c.lawyer || "",
    ...(c.display
      ? { name: c.display.name, title: "", represent: "", clientName: c.display.clientName, clientPhone: "", area: c.display.areaLabel, areaId: c.display.areaId, sub: c.display.sub, procNum: "" }
      : { name: c.name || "", title: c.title || "", represent: representLabel(c),
          clientName: [c.client && c.client.name, ...(c.extraClients || []).map((x) => x.name)].filter(Boolean).join(", "), clientPhone: (c.client && c.client.phone) || "",
          area: (c.matter && c.matter.area) || "", procNum: (c.matter && c.matter.procNum) || "" }),
    openedAt: c.openedAt, updatedAt: c.updatedAt,
    docs: (c.docs || []).filter((d) => d.status === "ready").length,
    nextHearing: nh ? { date: nh.date, title: nh.title, place: nh.place || "" } : null,
    hearings: (c.hearings || []).filter((h) => !h.done).map((h) => ({ id: h.id, date: h.date, title: h.title, place: h.place || "" })),
    text: searchText(c),
  };
}

// ---------- storage helpers ----------
async function mutate(store, key, fn, { create = false } = {}) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const cur = await store.getWithMetadata(key, { type: "json" });
    if (!cur && !create) return null;
    const next = await fn(cur ? cur.data : null);
    if (next === undefined) return cur ? cur.data : null;
    const res = await store.setJSON(key, next, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
    if (!res || res.modified !== false) return next;
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 120));
  }
  throw new Error("conflict");
}

const caseKey = (id) => `case/${id}`;

async function writeIndex(store, c, { remove = false } = {}) {
  await mutate(store, "index", (idx) => {
    idx = idx || { last: 0, cases: {} };
    if (remove) delete idx.cases[c.id];
    else { idx.cases[c.id] = summarize(c); idx.last = Math.max(idx.last || 0, c.id); }
    return idx;
  }, { create: true });
}

export async function getIndex(store) {
  return (await store.get("index", { type: "json" })) || { last: 0, cases: {} };
}

export async function listCases(store, { q = "", status = "" } = {}) {
  const idx = await getIndex(store);
  return Object.values(idx.cases)
    .filter((s) => (!status || (status === "active" ? s.status !== "closed" : s.status === status)) && matches(s, q))
    .sort((a, b) => b.id - a.id)
    .map(({ text, ...s }) => s);
}

export async function getCase(store, id) {
  return store.get(caseKey(id), { type: "json" });
}

function event(by, type, text, extra = {}) {
  return { id: rid(), at: now(), by, type, text, ...extra };
}

export async function createCase(store, input, by, cfg) {
  const f = pickFields(input);
  let typed = null;
  if (input.type) {
    const area = cfg && findArea(cfg, input.type);
    if (!area) return { error: "bad_area" };
    const values = pickValues(area, input.fields || {});
    const missing = missingRequired(area, values);
    if (missing.length) return { error: "missing", fields: missing };
    typed = { type: area.id, fields: values, display: display(area, values) };
  }
  const idx = await getIndex(store);
  let id = (idx.last || 0) + 1;
  for (let tries = 0; tries < 50; tries++, id++) {
    const c = {
      id, name: f.name || "", title: f.title || "", represent: f.represent || "", representOther: f.represent === "other" ? f.representOther || "" : "", status: f.status || "open", lawyer: f.lawyer || "", description: f.description || "",
      client: { ...Object.fromEntries(CLIENT_FIELDS.map((k) => [k, ""])), ...(f.client || {}) },
      matter: { ...Object.fromEntries(MATTER_FIELDS.map((k) => [k, ""])), ...(f.matter || {}) },
      extraClients: f.extraClients || [], opponents: f.opponents || [], oppLawyer: f.oppLawyer || { name: "", phone: "", email: "" },
      openedAt: input.openedAt && !isNaN(new Date(input.openedAt)) ? new Date(input.openedAt).toISOString() : now(),
      closedAt: null, createdAt: now(), updatedAt: now(), createdBy: by,
      docs: [], hearings: [], events: [],
      ...(typed || {}),
    };
    c.events.push(event(by, "created", `נפתח תיק ${caseNo(id)}` + (typed ? ` – ${typed.display.areaLabel}` : "")));
    const res = await store.setJSON(caseKey(id), c, { onlyIfNew: true });
    if (res && res.modified === false) continue; // number taken – try the next one
    await writeIndex(store, c);
    return { case: c };
  }
  throw new Error("no_case_number");
}

/** Apply fn(caseObj) → truthy to save. Keeps updatedAt + the index in step. */
export async function updateCase(store, id, fn) {
  let changed = false;
  const c = await mutate(store, caseKey(id), (cur) => {
    if (!cur) return undefined;
    const copy = structuredClone(cur);
    const r = fn(copy);
    if (r === false) return undefined;
    copy.updatedAt = now();
    changed = true;
    return copy;
  });
  if (c && changed) await writeIndex(store, c);
  return c;
}

export async function editCase(store, id, input, by, cfg) {
  const f = pickFields(input);
  let error = null;
  const res = await updateCase(store, id, (c) => {
    const changes = [];
    if (input.type || input.fields) {
      const area = cfg && findArea(cfg, input.type || c.type);
      if (!area) { error = { error: "bad_area" }; return false; }
      const values = pickValues(area, input.fields || {}, c.fields || {});
      const missing = missingRequired(area, values);
      if (missing.length) { error = { error: "missing", fields: missing }; return false; }
      if (c.type !== area.id) changes.push({ path: "type", label: "התחום (" + area.label + ")" });
      for (const l of changedLabels(area, c.fields || {}, values)) changes.push({ path: "field", label: l });
      c.type = area.id; c.fields = values; c.display = display(area, values);
    }
    const set = (path, obj, k, v) => { if ((obj[k] || "") !== v) { changes.push({ path, from: obj[k] || "", to: v }); obj[k] = v; } };
    if (f.represent && f.represent !== "other") f.representOther = "";
    for (const k of ["name", "title", "represent", "representOther", "lawyer", "description"]) if (k in f) set(k, c, k, f[k]);
    for (const k of Object.keys(f.client || {})) set("client." + k, c.client, k, f.client[k]);
    for (const k of Object.keys(f.matter || {})) set("matter." + k, c.matter, k, f.matter[k]);
    const cur = withParties(c);
    for (const k of ["extraClients", "opponents", "oppLawyer"]) {
      if (!(k in f)) continue;
      if (JSON.stringify(cur[k]) !== JSON.stringify(f[k])) changes.push({ path: k, from: cur[k], to: f[k] });
      c[k] = f[k];
    }
    // the structured fields replace the old free-text ones
    if ("opponents" in f && c.matter.opponent) c.matter.opponent = "";
    if ("oppLawyer" in f && c.matter.opponentLawyer) c.matter.opponentLawyer = "";
    if (f.status && f.status !== c.status) {
      c.events.push(event(by, "status", `סטטוס: ${STATUSES[c.status]} ← ${STATUSES[f.status]}`, { from: c.status, to: f.status }));
      c.status = f.status;
      c.closedAt = f.status === "closed" ? now() : null;
    }
    if (input.openedAt && !isNaN(new Date(input.openedAt))) {
      const iso = new Date(input.openedAt).toISOString();
      if (iso.slice(0, 10) !== (c.openedAt || "").slice(0, 10)) { changes.push({ path: "openedAt", from: c.openedAt, to: iso }); c.openedAt = iso; }
    }
    const fieldChanges = changes.filter((x) => x.path !== "description");
    if (fieldChanges.length) c.events.push(event(by, "edit", "עודכנו פרטי התיק: " + [...new Set(fieldChanges.map((x) => x.label || LABELS[x.path] || "תאריך פתיחה"))].join(", "), { changes: fieldChanges }));
    if (changes.some((x) => x.path === "description")) c.events.push(event(by, "edit", "עודכן תיאור התיק"));
    if (!changes.length && !f.status) return false;
  });
  return error || { case: res };
}

export async function deleteCase(store, files, id) {
  const c = await getCase(store, id);
  if (!c) return false;
  const { blobs } = await files.list({ prefix: `${id}/` });
  await Promise.all(blobs.map((b) => files.delete(b.key)));
  await store.delete(caseKey(id));
  await writeIndex(store, c, { remove: true });
  return true;
}

// ---------- timeline updates ----------
export function addUpdate(store, id, { text, date }, by) {
  const t = clean(text, MAX_TEXT).trim();
  if (!t) return Promise.resolve(null);
  const d = date && !isNaN(new Date(date)) ? new Date(date).toISOString() : null;
  return updateCase(store, id, (c) => { c.events.push(event(by, "update", t, { date: d })); });
}

export function deleteUpdate(store, id, eventId) {
  return updateCase(store, id, (c) => {
    const i = c.events.findIndex((e) => e.id === eventId && e.type === "update");
    if (i < 0) return false;
    c.events.splice(i, 1);
  });
}

// ---------- hearings / deadlines ----------
function pickHearing(h = {}) {
  const out = {};
  if (h.date && !isNaN(new Date(h.date))) out.date = new Date(h.date).toISOString();
  for (const k of ["title", "place", "note"]) if (k in h) out[k] = clean(h[k], k === "note" ? 1000 : 200);
  if ("done" in h) out.done = !!h.done;
  return out;
}

export function addHearing(store, id, input, by) {
  const h = pickHearing(input);
  if (!h.date || !h.title) return Promise.resolve(null);
  return updateCase(store, id, (c) => {
    const item = { id: rid(), title: h.title, date: h.date, place: h.place || "", note: h.note || "", done: false, createdBy: by, createdAt: now() };
    c.hearings.push(item);
    c.events.push(event(by, "hearing", `נקבע מועד: ${item.title}`, { ref: item.id, date: item.date }));
  });
}

export function editHearing(store, id, hid, input, by) {
  const h = pickHearing(input);
  return updateCase(store, id, (c) => {
    const item = c.hearings.find((x) => x.id === hid);
    if (!item) return false;
    const was = item.done;
    Object.assign(item, h);
    if ("done" in h && h.done !== was) c.events.push(event(by, "hearing", (h.done ? "בוצע: " : "סומן כלא בוצע: ") + item.title, { ref: hid, date: item.date }));
    else if (h.date) c.events.push(event(by, "hearing", `עודכן מועד: ${item.title}`, { ref: hid, date: item.date }));
  });
}

export function deleteHearing(store, id, hid, by) {
  return updateCase(store, id, (c) => {
    const i = c.hearings.findIndex((x) => x.id === hid);
    if (i < 0) return false;
    const [item] = c.hearings.splice(i, 1);
    c.events.push(event(by, "hearing", `בוטל מועד: ${item.title}`, { date: item.date }));
  });
}

// ---------- documents ----------
const SAFE_TYPE = /^[\w.+-]+\/[\w.+-]+$/;

export async function startDoc(store, id, { name, size, type, category }, by) {
  size = Number(size);
  if (!name || !(size > 0)) return { error: "bad_file" };
  if (size > MAX_FILE) return { error: "too_large" };
  const doc = {
    id: rid(), name: clean(name, 200), size, type: SAFE_TYPE.test(type || "") ? type : "application/octet-stream",
    category: clean(category, 80), chunks: Math.ceil(size / CHUNK), status: "uploading",
    uploadedAt: now(), uploadedBy: by, notes: [],
  };
  const c = await updateCase(store, id, (cc) => { cc.docs.push(doc); });
  return c ? { doc } : { error: "not_found" };
}

export async function putChunk(store, files, id, docId, i, bytes) {
  const c = await getCase(store, id);
  const doc = c && c.docs.find((d) => d.id === docId);
  if (!doc) return { error: "not_found" };
  if (doc.status !== "uploading") return { error: "closed" };
  if (!(i >= 0 && i < doc.chunks) || !bytes.byteLength || bytes.byteLength > CHUNK) return { error: "bad_chunk" };
  await files.set(`${id}/${docId}/${i}`, bytes);
  return { ok: true };
}

export async function finishDoc(store, files, id, docId, by) {
  const c0 = await getCase(store, id);
  const doc0 = c0 && c0.docs.find((d) => d.id === docId);
  if (!doc0) return { error: "not_found" };
  const { blobs } = await files.list({ prefix: `${id}/${docId}/` });
  if (blobs.length !== doc0.chunks) return { error: "incomplete" };
  const c = await updateCase(store, id, (cc) => {
    const d = cc.docs.find((x) => x.id === docId);
    if (!d || d.status === "ready") return false;
    d.status = "ready";
    d.uploadedAt = now();
    cc.events.push(event(by, "doc", `הועלה מסמך: ${d.name}`, { ref: d.id }));
  });
  return { doc: c && c.docs.find((d) => d.id === docId) };
}

export function editDoc(store, id, docId, input, by) {
  return updateCase(store, id, (c) => {
    const d = c.docs.find((x) => x.id === docId);
    if (!d) return false;
    const old = d.name;
    if (input.name && clean(input.name, 200) !== d.name) { d.name = clean(input.name, 200); c.events.push(event(by, "doc", `שם המסמך שונה: ${old} ← ${d.name}`, { ref: d.id })); }
    if ("category" in input) d.category = clean(input.category, 80);
  });
}

export async function deleteDoc(store, files, id, docId, by) {
  let removed = null;
  const c = await updateCase(store, id, (cc) => {
    const i = cc.docs.findIndex((x) => x.id === docId);
    if (i < 0) return false;
    [removed] = cc.docs.splice(i, 1);
    if (removed.status === "ready") cc.events.push(event(by, "doc", `נמחק מסמך: ${removed.name}`));
  });
  if (!removed) return false;
  const { blobs } = await files.list({ prefix: `${id}/${docId}/` });
  await Promise.all(blobs.map((b) => files.delete(b.key)));
  return !!c;
}

export function addDocNote(store, id, docId, text, by) {
  const t = clean(text, MAX_TEXT).trim();
  if (!t) return Promise.resolve(null);
  return updateCase(store, id, (c) => {
    const d = c.docs.find((x) => x.id === docId);
    if (!d) return false;
    const note = { id: rid(), text: t, by, at: now() };
    d.notes.push(note);
    c.events.push(event(by, "note", t, { ref: d.id, refName: d.name, noteId: note.id }));
  });
}

export function deleteDocNote(store, id, docId, noteId) {
  return updateCase(store, id, (c) => {
    const d = c.docs.find((x) => x.id === docId);
    if (!d) return false;
    const i = d.notes.findIndex((n) => n.id === noteId);
    if (i < 0) return false;
    d.notes.splice(i, 1);
    c.events = c.events.filter((e) => e.noteId !== noteId);
  });
}

export async function readDocStream(store, files, id, docId) {
  const c = await getCase(store, id);
  const doc = c && c.docs.find((d) => d.id === docId && d.status === "ready");
  if (!doc) return null;
  let i = 0;
  const stream = new ReadableStream({
    async pull(ctrl) {
      if (i >= doc.chunks) return ctrl.close();
      const buf = await files.get(`${id}/${docId}/${i++}`, { type: "arrayBuffer" });
      if (!buf) return ctrl.error(new Error("missing_chunk"));
      ctrl.enqueue(new Uint8Array(buf));
    },
  });
  return { doc, stream };
}

// ---------- reminders ----------
export async function upcomingHearings(store, { days = 7, from = Date.now() } = {}) {
  const idx = await getIndex(store);
  const until = from + days * 864e5;
  const out = [];
  for (const s of Object.values(idx.cases)) {
    if (s.status === "closed") continue;
    for (const h of s.hearings || []) {
      const t = new Date(h.date).getTime();
      if (t >= from - 12 * 3600e3 && t <= until) out.push({ ...h, caseId: s.id, no: s.no, caseName: s.name, caseTitle: s.title, clientName: s.clientName, lawyer: s.lawyer });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Attach an uploaded import file (case-imports store) to a case as a ready document. */
export async function attachImport(store, files, imports, id, job, { category = "", by } = {}) {
  const doc = {
    id: rid(), name: job.name, size: job.size, type: job.type, category: clean(category, 80), chunks: job.chunks,
    status: "ready", uploadedAt: now(), uploadedBy: by, notes: [],
  };
  for (let i = 0; i < job.chunks; i++) {
    const buf = await imports.get(`file/${job.id}/${i}`, { type: "arrayBuffer" });
    if (!buf) return { error: "missing_chunk" };
    await files.set(`${id}/${doc.id}/${i}`, buf);
  }
  const c = await updateCase(store, id, (cc) => {
    cc.docs.push(doc);
    cc.events.push(event(by, "doc", `הועלה מסמך: ${doc.name} (נקרא אוטומטית לפתיחת התיק)`, { ref: doc.id }));
  });
  return c ? { case: c, doc } : { error: "not_found" };
}
