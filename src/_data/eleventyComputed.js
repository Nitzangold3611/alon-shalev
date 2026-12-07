import t from "./t.js";

// Settings files keep every language in one file: { he: {...}, en: {...}, ru: {...} }.
// Hebrew is the base; a filled-in translation replaces it, an empty one falls back to Hebrew.
const pick = (obj, lang) => {
  if (!obj) return {};
  const out = { ...(obj.he || {}) };
  for (const [k, v] of Object.entries(obj[lang] || {})) {
    if (v === "" || v == null || (Array.isArray(v) && !v.length)) continue;
    out[k] = v;
  }
  return out;
};
const L = (d) => (t[d.lang] ? d.lang : "he");

export default {
  T: (d) => t[L(d)],
  pre: (d) => (L(d) === "he" ? "" : "/" + L(d)),
  s: (d) => pick(d.site, L(d)),
  h: (d) => pick(d.home, L(d)),
};
