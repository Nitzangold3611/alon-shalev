// /api/cases – case management system (cases.as-lawoffice.co.il). Users with the "cases" area only.
//
//   GET    /api/cases?q=&status=            list (+ search by any word, name, number, date)
//   GET    /api/cases/upcoming?days=14      upcoming hearings / deadlines across cases
//   GET    /api/cases/config                areas + their fields   (PUT: admins only)
//   POST   /api/cases/import                { name, size, type }  open a case from a scanned contract (AI)
//   PUT    /api/cases/import/:jid/chunks/:i raw bytes
//   POST   /api/cases/import/:jid/run       start reading (background function)
//   GET    /api/cases/import/:jid           status + suggested case
//   DELETE /api/cases/import/:jid
//   POST   /api/cases/:id/docs/from-import  { job, category }  attach the contract to the new case
//   POST   /api/cases                       new case  → { case }
//   GET    /api/cases/:id                   full case
//   PATCH  /api/cases/:id                   edit fields / status
//   DELETE /api/cases/:id   { confirm }     delete case + its files (confirm = case number)
//   POST   /api/cases/:id/updates           { text, date? }   timeline update
//   DELETE /api/cases/:id/updates/:eid
//   POST   /api/cases/:id/hearings          { title, date, place?, note? }
//   PATCH  /api/cases/:id/hearings/:hid     { done? , ... }
//   DELETE /api/cases/:id/hearings/:hid
//   POST   /api/cases/:id/docs              { name, size, type, category } → { doc } (start upload)
//   PUT    /api/cases/:id/docs/:did/chunks/:i   raw bytes (≤4MB)
//   POST   /api/cases/:id/docs/:did/complete
//   GET    /api/cases/:id/docs/:did/file    the file (streamed)
//   PATCH  /api/cases/:id/docs/:did         { name?, category? }
//   DELETE /api/cases/:id/docs/:did
//   POST   /api/cases/:id/docs/:did/notes   { text }
//   DELETE /api/cases/:id/docs/:did/notes/:nid
import { getStore } from "@netlify/blobs";
import { requireArea, displayName, json } from "../../../lib/auth.mjs";
import * as C from "../../../lib/cases.mjs";
import { getConfig, saveConfig, FIELD_TYPES, ROLES } from "../../../lib/case-areas.mjs";
import { can } from "../../../lib/auth.mjs";
import * as I from "../../../lib/case-import.mjs";

export const config = { path: ["/api/cases", "/api/cases/*"] };

const stores = () => ({
  store: getStore({ name: "cases", consistency: "strong" }),
  files: getStore({ name: "case-files", consistency: "strong" }),
  imports: getStore({ name: "case-imports", consistency: "strong" }),
});

export default async (req) => {
  const gate = await requireArea(req, "cases");
  if (gate.response) return gate.response;
  const by = displayName(gate.user);
  const { store, files, imports } = stores();
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/cases\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const m = req.method;
  const body = async () => (m === "GET" ? {} : await req.json().catch(() => ({})));
  const caseOr404 = (c) => (c ? json(200, { case: c }) : json(404, { error: "not_found" }));

  try {
    if (!parts.length) {
      if (m === "GET") return json(200, { cases: await C.listCases(store, { q: url.searchParams.get("q") || "", status: url.searchParams.get("status") || "" }) });
      if (m === "POST") {
        const r = await C.createCase(store, await body(), by, await getConfig(store));
        return r.error ? json(400, r) : json(201, r);
      }
      return json(405, { error: "method_not_allowed" });
    }
    if (parts[0] === "config") {
      if (m === "GET") return json(200, { config: await getConfig(store), types: FIELD_TYPES, roles: ROLES, canEdit: can(gate.user, "admin") });
      if (m === "PUT") {
        if (!can(gate.user, "admin")) return json(403, { error: "forbidden" });
        try { return json(200, { config: await saveConfig(store, await body(), by) }); }
        catch (e) { if (e.message === "no_areas") return json(400, { error: "no_areas" }); throw e; }
      }
      return json(405, { error: "method_not_allowed" });
    }
    if (parts[0] === "import") {
      const [, jid, act, idx] = parts;
      if (!jid && m === "POST") { const r = await I.startImport(imports, await body(), by); return r.error ? json(400, r) : json(201, r); }
      if (jid && act === "chunks" && m === "PUT") {
        if (Number(req.headers.get("content-length") || 0) > C.CHUNK) return json(413, { error: "chunk_too_large" });
        const r = await I.putImportChunk(imports, jid, Number(idx), await req.arrayBuffer());
        return r.error ? json(r.error === "not_found" ? 404 : 400, r) : json(200, r);
      }
      if (jid && act === "run" && m === "POST") {
        const r = await I.queueImport(imports, jid);
        if (r.error) return json(r.error === "not_found" ? 404 : 400, r);
        if (r.job.status === "queued") {
          const bg = await fetch(new URL("/.netlify/functions/cases-extract-background", req.url), { method: "POST", body: JSON.stringify({ id: jid, token: r.job.token }) }).catch((e) => ({ ok: false, status: e.message }));
          if (!bg.ok && bg.status !== 202) { console.error("import: background start failed", bg.status); return json(502, { error: "start_failed" }); }
        }
        return json(202, { job: I.publicJob(r.job) });
      }
      if (jid && !act && m === "GET") { const j = await I.getJob(imports, jid); return j ? json(200, { job: I.publicJob(j) }) : json(404, { error: "not_found" }); }
      if (jid && !act && m === "DELETE") { await I.deleteImport(imports, jid); return json(200, { ok: true }); }
      return json(404, { error: "not_found" });
    }
    if (parts[0] === "upcoming" && m === "GET") {
      const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 14, 1), 120);
      return json(200, { hearings: await C.upcomingHearings(store, { days }) });
    }

    const id = Number(parts[0]);
    if (!Number.isInteger(id) || id < 1) return json(404, { error: "not_found" });
    const [, sec, sub, act, actId] = parts;

    if (!sec) {
      if (m === "GET") return caseOr404(await C.getCase(store, id));
      if (m === "PATCH") {
        const r = await C.editCase(store, id, await body(), by, await getConfig(store));
        if (r.error) return json(400, r);
        return caseOr404(r.case || (await C.getCase(store, id)));
      }
      if (m === "DELETE") {
        const b = await body();
        if (String(b.confirm || "").replace(/^0+/, "") !== String(id)) return json(400, { error: "confirm_required" });
        return (await C.deleteCase(store, files, id)) ? json(200, { ok: true }) : json(404, { error: "not_found" });
      }
    }

    if (sec === "updates") {
      if (m === "POST" && !sub) { const b = await body(); return caseOr404(await C.addUpdate(store, id, b, by)); }
      if (m === "DELETE" && sub) return caseOr404(await C.deleteUpdate(store, id, sub));
    }

    if (sec === "hearings") {
      if (m === "POST" && !sub) return caseOr404(await C.addHearing(store, id, await body(), by));
      if (m === "PATCH" && sub) return caseOr404(await C.editHearing(store, id, sub, await body(), by));
      if (m === "DELETE" && sub) return caseOr404(await C.deleteHearing(store, id, sub, by));
    }

    if (sec === "docs" && sub === "from-import" && m === "POST") {
      const b = await body();
      const job = await I.getJob(imports, b.job);
      if (!job || job.status !== "done") return json(404, { error: "not_found" });
      const r = await C.attachImport(store, files, imports, id, job, { category: b.category, by });
      if (r.error) return json(r.error === "not_found" ? 404 : 400, r);
      await I.deleteImport(imports, job.id);
      return json(200, { case: r.case });
    }
    if (sec === "docs") {
      if (!sub) {
        if (m === "POST") {
          const r = await C.startDoc(store, id, await body(), by);
          return r.error ? json(r.error === "not_found" ? 404 : 400, r) : json(201, r);
        }
      } else if (!act) {
        if (m === "PATCH") return caseOr404(await C.editDoc(store, id, sub, await body(), by));
        if (m === "DELETE") return (await C.deleteDoc(store, files, id, sub, by)) ? json(200, { ok: true }) : json(404, { error: "not_found" });
      } else if (act === "chunks" && m === "PUT") {
        const len = Number(req.headers.get("content-length") || 0);
        if (len > C.CHUNK) return json(413, { error: "chunk_too_large" });
        const r = await C.putChunk(store, files, id, sub, Number(actId), await req.arrayBuffer());
        return r.error ? json(r.error === "not_found" ? 404 : 400, r) : json(200, r);
      } else if (act === "complete" && m === "POST") {
        const r = await C.finishDoc(store, files, id, sub, by);
        return r.error ? json(r.error === "not_found" ? 404 : 400, r) : json(200, r);
      } else if (act === "file" && m === "GET") {
        const r = await C.readDocStream(store, files, id, sub);
        if (!r) return json(404, { error: "not_found" });
        const fname = encodeURIComponent(r.doc.name);
        return new Response(r.stream, {
          headers: {
            "content-type": r.doc.type,
            "content-length": String(r.doc.size),
            "content-disposition": `${url.searchParams.get("download") ? "attachment" : "inline"}; filename*=UTF-8''${fname}`,
            "cache-control": "private, no-store",
            "x-robots-tag": "noindex",
            "x-content-type-options": "nosniff",
          },
        });
      } else if (act === "notes") {
        if (m === "POST" && !actId) { const b = await body(); return caseOr404(await C.addDocNote(store, id, sub, b.text, by)); }
        if (m === "DELETE" && actId) return caseOr404(await C.deleteDocNote(store, id, sub, actId));
      }
    }
    return json(404, { error: "not_found" });
  } catch (e) {
    console.error("cases api:", m, url.pathname, e);
    return json(e.message === "conflict" ? 409 : 500, { error: e.message === "conflict" ? "conflict" : "server_error" });
  }
};
