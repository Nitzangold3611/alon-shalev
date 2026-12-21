// Open a case from a scanned contract: the file is uploaded in chunks to the "case-imports" store,
// a background function sends it to Claude, which picks the area, fills that area's fields and
// lists important dates. The office reviews everything in the new-case form before saving.
//
// Store "case-imports":
//   job/<id>          { id, status: uploading|queued|running|done|error, name, size, type, chunks, token, by, result, error, createdAt }
//   file/<id>/<i>     the file's bytes (≤4MB chunks)
// Jobs and files are deleted when the case is opened from them, or after 3 days.

import { CHUNK, MAX_FILE } from "./cases.mjs";
import { valueText } from "./case-areas.mjs";

export const IMPORT_TYPES = /^(application\/pdf|image\/(jpeg|png|webp|gif))$/;
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const jobKey = (id) => `job/${id}`;
const fileKey = (id, i) => `file/${id}/${i}`;

export async function startImport(store, { name, size, type }, by) {
  size = Number(size);
  if (!name || !(size > 0)) return { error: "bad_file" };
  if (size > MAX_FILE) return { error: "too_large" };
  if (!IMPORT_TYPES.test(type || "")) return { error: "bad_type" };
  const job = { id: rid(), status: "uploading", name: String(name).slice(0, 200), size, type, chunks: Math.ceil(size / CHUNK), token: rid() + rid(), by, createdAt: new Date().toISOString() };
  await store.setJSON(jobKey(job.id), job);
  return { job: publicJob(job) };
}

export const publicJob = (j) => j && { id: j.id, status: j.status, name: j.name, size: j.size, type: j.type, chunks: j.chunks, result: j.result || null, error: j.error || null, errorDetail: j.errorDetail || null, createdAt: j.createdAt, startedAt: j.startedAt || null };

export async function getJob(store, id) {
  return /^[a-z0-9]{8,40}$/.test(id || "") ? store.get(jobKey(id), { type: "json" }) : null;
}

export async function putImportChunk(store, id, i, bytes) {
  const job = await getJob(store, id);
  if (!job) return { error: "not_found" };
  if (job.status !== "uploading") return { error: "closed" };
  if (!(i >= 0 && i < job.chunks) || !bytes.byteLength || bytes.byteLength > CHUNK) return { error: "bad_chunk" };
  await store.set(fileKey(id, i), bytes);
  return { ok: true };
}

/** All chunks there → status "queued" and returns the job (with its token, for the background call). */
export async function queueImport(store, id) {
  const job = await getJob(store, id);
  if (!job) return { error: "not_found" };
  if (job.status === "uploading") {
    const { blobs } = await store.list({ prefix: `file/${id}/` });
    if (blobs.length !== job.chunks) return { error: "incomplete" };
  } else if (job.status !== "error") return { job }; // already running / done
  job.status = "queued"; job.error = null;
  await store.setJSON(jobKey(id), job);
  return { job };
}

export async function readImportFile(store, job) {
  const parts = [];
  for (let i = 0; i < job.chunks; i++) {
    const buf = await store.get(fileKey(job.id, i), { type: "arrayBuffer" });
    if (!buf) throw new Error("missing_chunk");
    parts.push(Buffer.from(buf));
  }
  return Buffer.concat(parts);
}

export async function deleteImport(store, id) {
  const { blobs } = await store.list({ prefix: `file/${id}/` });
  await Promise.all(blobs.map((b) => store.delete(b.key)));
  await store.delete(jobKey(id));
}

export async function cleanupOldImports(store, maxAgeMs = 3 * 864e5) {
  const { blobs } = await store.list({ prefix: "job/" });
  for (const b of blobs) {
    const job = await store.get(b.key, { type: "json" });
    if (job && Date.now() - new Date(job.createdAt).getTime() > maxAgeMs) await deleteImport(store, job.id);
  }
}

// ---------- the prompt ----------
function describeField(f, indent = "") {
  let line = `${indent}- "${f.id}": ${f.label} [${f.type}]`;
  if (f.role === "title") line += " (this is the case name)";
  if (f.role === "client") line += " (client name)";
  if (f.type === "select") line += ` – one of: ${(f.options || []).map((o) => JSON.stringify(o)).join(", ")}`;
  if (f.type === "date") line += " – format YYYY-MM-DD";
  if (f.type === "group") line += " – an ARRAY of rows (one per person/item); each row is an object with:\n" + (f.sub || []).map((s) => describeField(s, indent + "    ")).join("\n");
  return line;
}

export function buildPrompt(cfg, today) {
  const areas = cfg.areas.map((a) => `AREA "${a.id}" – ${a.label}\n${a.fields.map((f) => describeField(f)).join("\n")}`).join("\n\n");
  return `You are a careful paralegal at an Israeli law firm (Alon Shalev & Co.). Read the attached scanned document (usually a Hebrew contract or legal document) and prepare a NEW CASE for the firm's case system.

The case system has these areas, each with its own fields:

${areas}

Instructions:
1. Choose the single best area for this document ("areaId"). If none fits, use the closest and say so in "notes".
2. Fill that area's fields from the document. Use the exact field ids. Copy names, ID numbers (ת.ז./ח.פ.), phone numbers, emails and addresses EXACTLY as written – never invent or guess digits. Leave a field out if the document does not contain it.
3. For "select" fields use exactly one of the listed options. If none fits and "אחר" is an option, use {"value":"אחר","other":"<short description>"}.
4. Our firm is the client's lawyer. Decide from the document which party the firm most likely represents; if the document does not make it clear, still fill your best guess but list the field in "uncertain".
5. Put in "uncertain" every field id whose value you are not sure about (hard to read, ambiguous, guessed).
6. List the important dates and deadlines in the document in "dates": signing, possession/handover (מסירה), payment dates, deadlines for permits/approvals/registration, option or termination dates, hearings. Each: {"title": short Hebrew description, "date": "YYYY-MM-DD", "time": "HH:MM" or null, "quote": the short phrase from the document it comes from}. If a date is relative ("within 30 days of signing") and the base date is known, compute it and say so in the title. Today is ${today}.
7. "summary": 2–4 sentences in Hebrew describing the document (parties, property/subject, price and key terms).
8. "documentType": a short Hebrew name for the document (e.g. "הסכם מכר דירה").

Answer with ONE JSON object only, no other text:
{"areaId": "...", "documentType": "...", "fields": {...}, "uncertain": ["fieldId", ...], "dates": [...], "summary": "...", "notes": "..."}`;
}

export function parseModelJSON(text) {
  const s = String(text || "");
  const start = s.indexOf("{"), end = s.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("bad_model_output");
  return JSON.parse(s.slice(start, end + 1));
}

/** Keep only what the form understands. */
export function cleanResult(cfg, raw) {
  const area = cfg.areas.find((a) => a.id === raw.areaId) || null;
  const out = { areaId: area ? area.id : "", documentType: String(raw.documentType || "").slice(0, 120), summary: String(raw.summary || "").slice(0, 2000), notes: String(raw.notes || "").slice(0, 1000), fields: {}, uncertain: [], dates: [] };
  if (area) {
    for (const f of area.fields) {
      const v = raw.fields && raw.fields[f.id];
      if (v == null || v === "") continue;
      if (f.type === "group") {
        const rows = (Array.isArray(v) ? v : [v]).filter((r) => r && typeof r === "object").slice(0, 20).map((r) => Object.fromEntries((f.sub || []).filter((s) => r[s.id] != null).map((s) => [s.id, s.type === "select" ? r[s.id] : String(valueText(r[s.id])).slice(0, 300)])));
        if (rows.length) out.fields[f.id] = rows;
      } else if (f.type === "select") out.fields[f.id] = typeof v === "object" ? { value: String(v.value || ""), other: String(v.other || "") } : String(v);
      else out.fields[f.id] = String(valueText(v)).slice(0, f.type === "textarea" ? 5000 : 300);
    }
    out.uncertain = (Array.isArray(raw.uncertain) ? raw.uncertain : []).filter((id) => area.fields.some((f) => f.id === id));
  }
  out.dates = (Array.isArray(raw.dates) ? raw.dates : []).filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date || "")).slice(0, 30)
    .map((d) => ({ title: String(d.title || "מועד").slice(0, 200), date: d.date, time: /^\d{2}:\d{2}$/.test(d.time || "") ? d.time : "", quote: String(d.quote || "").slice(0, 300) }));
  return out;
}

export async function callClaude({ apiKey, model, prompt, file, type, fetchImpl = fetch }) {
  const source = { type: "base64", media_type: type, data: file.toString("base64") };
  const content = [type === "application/pdf" ? { type: "document", source } : { type: "image", source }, { type: "text", text: prompt }];
  const res = await fetchImpl("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: 8000, messages: [{ role: "user", content }] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error("anthropic_" + res.status); e.detail = (data.error && data.error.message) || ""; throw e; }
  const text = (data.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
  return { text, usage: data.usage || null };
}
