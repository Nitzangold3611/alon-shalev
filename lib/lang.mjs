// Language of a content file, from its folder: src/<type>/<lang>/<slug>.md
export const langOf = (inputPath = "") => (inputPath.match(/\/(he|en|ru)\/[^/]+$/) || [, "he"])[1];
export const prefix = (lang) => (lang === "he" ? "" : "/" + lang);
