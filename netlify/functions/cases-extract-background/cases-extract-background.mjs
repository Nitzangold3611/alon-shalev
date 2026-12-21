// Background function (up to 15 minutes): reads an uploaded contract with Claude and stores the
// suggested case (area, field values, dates) on the import job. Started by /api/cases/import/:id/run
// (POST /api/cases-extract-run with the job's one-time token); the browser polls /api/cases/import/:id.
import { getStore } from "@netlify/blobs";
import { getConfig } from "../../../lib/case-areas.mjs";
import { getJob, readImportFile, buildPrompt, callClaude, parseModelJSON, cleanResult, cleanupOldImports } from "../../../lib/case-import.mjs";

const MODELS = () => [process.env.EXTRACT_MODEL, "claude-sonnet-5-5", "claude-opus-5-5"].filter(Boolean);

export const config = { background: true, path: "/api/cases-extract-run" };

export default async (req) => {
  let body = {};
  try { body = await req.json(); } catch {}
  const imports = getStore({ name: "case-imports", consistency: "strong" });
  const cases = getStore({ name: "cases", consistency: "strong" });
  const job = await getJob(imports, body.id);
  if (!job || !body.token || body.token !== job.token || job.status !== "queued") return;

  const save = (patch) => imports.setJSON(`job/${job.id}`, Object.assign(job, patch));
  await save({ status: "running", startedAt: new Date().toISOString() });
  try {
    const apiKey = (process.env.ANTHROPIC_API_KEY || "").trim();
    if (!apiKey) throw new Error("no_api_key");
    const cfg = await getConfig(cases);
    const file = await readImportFile(imports, job);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
    const prompt = buildPrompt(cfg, today);
    let out = null, lastErr = null;
    for (const model of MODELS()) {
      try { out = await callClaude({ apiKey, model, prompt, file, type: job.type }); out.model = model; break; }
      catch (e) { lastErr = e; console.error("extract:", model, e.message, e.detail || ""); if (!/^anthropic_(404|400|529|500|503)$/.test(e.message)) break; }
    }
    if (!out) throw lastErr || new Error("failed");
    const result = cleanResult(cfg, parseModelJSON(out.text));
    console.log("extract: done", job.id, out.model, JSON.stringify(out.usage || {}));
    await save({ status: "done", result, model: out.model, finishedAt: new Date().toISOString() });
  } catch (e) {
    console.error("extract: error", job.id, e.message, e.detail || "");
    await save({
      status: "error",
      error: e.message === "no_api_key" ? "no_api_key" : /anthropic_4(00|13)/.test(e.message) ? "file_rejected" : e.message === "bad_model_output" || e instanceof SyntaxError ? "bad_output" : "failed",
      errorDetail: String(e.message + (e.detail ? ": " + e.detail : "")).slice(0, 300),
    });
  }
  try { await cleanupOldImports(imports); } catch {}
};
