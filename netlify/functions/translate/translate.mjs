// /api/translate – translates Hebrew site content to English or Russian with Claude.
// Used by the "תרגום עם AI" button in the admin (src/admin/cms-custom.js).
// Only logged-in admin users (Netlify Identity) can call it; the API key stays on the server.
//
// Request:  POST { to: "en" | "ru", items: { key: string | array | object } }
//           header Authorization: Bearer <Netlify Identity JWT>
// Response: { items: { same keys, translated } }  or  { error }

const MODEL = (process.env.TRANSLATE_MODEL || "claude-haiku-5-5").trim();
const FALLBACK_MODEL = "claude-sonnet-5-5";
const MAX_INPUT = 12000; // characters per request; the admin splits long pages into parts

const LANGS = {
  en: {
    name: "English",
    glossary: `- אלון שלו ושות' → Alon Shalev & Co.
- תמ"א 38 → TAMA 38; פינוי בינוי → Pinui-Binui; מחיר למשתכן → "Mechir LaMishtaken" (add "subsidized housing" in brackets the first time)
- זיכרון דברים → memorandum of understanding; נסח טאבו → Land Registry extract (Tabu); הוצאה לפועל → enforcement proceedings
- ייפוי כוח מתמשך → lasting power of attorney; צו ירושה → inheritance order; צו קיום צוואה → probate order
- ארנונה → municipal tax (arnona); היטל השבחה → betterment levy; בית משפט השלום → Magistrates' Court
- Use American English spelling.`,
  },
  ru: {
    name: "Russian",
    glossary: `- אלון שלו ושות' → «Алон Шалев и партнёры»
- תמ"א 38 → ТАМА 38; פינוי בינוי → «пинуй-бинуй»; מחיר למשתכן → «Мехир ле-миштакен» (при первом упоминании добавить «льготное жильё» в скобках)
- זיכרון דברים → предварительное соглашение («зихрон дварим»); נסח טאבו → выписка из Земельного кадастра («табу»); הוצאה לפועל → исполнительное производство
- ייפוי כוח מתמשך → длительная доверенность; צו ירושה → приказ о наследовании; צו קיום צוואה → приказ о вступлении завещания в силу
- ארנונה → муниципальный налог («арнона»); היטל השבחה → налог на улучшение; בית משפט השלום → мировой суд
- Use «ёлочки» quotes and the letter ё where standard.`,
  },
};

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

// The caller must be a logged-in admin user of this site
async function isAdmin(req) {
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/.test(auth)) return false;
  try {
    const origin = new URL(req.url).origin;
    const res = await fetch(origin + "/.netlify/identity/user", { headers: { authorization: auth } });
    return res.ok;
  } catch {
    return false;
  }
}

const system = (lang) => `You translate the website of an Israeli law office from Hebrew to ${LANGS[lang].name}.

Rules:
- You receive a JSON object. Return a JSON object with exactly the same keys and the same structure (arrays stay arrays, objects keep their keys), with every Hebrew text value translated. Return only the JSON, no explanations and no code fences.
- Keep Markdown formatting exactly (headings, lists, bold, links, blockquotes, line breaks). Translate link text, keep link URLs.
- Keep unchanged: template tags like {{ s.email }} or {{ coordinatorPhone | telHref }}, HTML tags and attributes, URLs, email addresses, phone numbers, dates and numbers.
- A link to a page of this site that starts with "/" (for example /practice/real-estate/ or /contact/) gets the language prefix: /${lang}/practice/real-estate/. Do not change links that start with http or #.
- Professional, clear and warm legal-website tone. Accurate legal terminology; do not add or remove information.
- For Israeli legal and real-estate terms that have no exact equivalent, use the accepted term and, the first time, a short transliteration or explanation.
- Values that are empty strings stay empty.

Glossary:
${LANGS[lang].glossary}`;

function parseJSON(text) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(t);
}

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  if (!(await isAdmin(req))) return json(401, { error: "not_logged_in" });

  let body;
  try { body = await req.json(); } catch { return json(400, { error: "bad_json" }); }
  const to = body?.to;
  const items = body?.items;
  if (!LANGS[to] || !items || typeof items !== "object" || Array.isArray(items)) return json(400, { error: "bad_request" });
  const input = JSON.stringify(items);
  if (input.length > MAX_INPUT) return json(413, { error: "too_long" });

  const key = (process.env.ANTHROPIC_API_KEY || "").trim();
  if (!key) return json(503, { error: "ANTHROPIC_API_KEY is not set" });

  const call = (model) =>
    fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model,
        max_tokens: 8000,
        system: system(to),
        messages: [{ role: "user", content: input }],
      }),
    });

  try {
    let res = await call(MODEL);
    if (!res.ok && [404, 429, 500, 529].includes(res.status) && MODEL !== FALLBACK_MODEL) res = await call(FALLBACK_MODEL);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.error("translate: anthropic", res.status, JSON.stringify(err).slice(0, 300));
      return json(502, { error: "anthropic_" + res.status, message: err?.error?.message || "" });
    }
    const data = await res.json();
    const text = (data.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
    let out;
    try { out = parseJSON(text); } catch { return json(502, { error: "bad_model_output" }); }
    // keep only the keys that were asked for
    const clean = {};
    for (const k of Object.keys(items)) if (k in out) clean[k] = out[k];
    return json(200, { items: clean });
  } catch (e) {
    console.error("translate:", e);
    return json(502, { error: "function_error", message: String(e?.message || e).slice(0, 200) });
  }
};

export const config = { path: "/api/translate" };
