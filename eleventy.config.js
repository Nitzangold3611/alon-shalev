export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy("src/assets");
  eleventyConfig.addPassthroughCopy("src/admin");
  eleventyConfig.addPassthroughCopy("src/cases");
  eleventyConfig.addPassthroughCopy("src/favicon.svg");
  eleventyConfig.addPassthroughCopy("src/apple-touch-icon.png");
  eleventyConfig.addPassthroughCopy("src/_redirects");
  eleventyConfig.addPassthroughCopy("src/robots.txt");

  // Decap CMS writes YAML configs; don't treat admin as templates
  eleventyConfig.ignores.add("src/admin/**");
  eleventyConfig.ignores.add("src/cases/**");

  eleventyConfig.addGlobalData("year", new Date().getFullYear());
  // Cache-busting: changes on every build so browsers fetch fresh CSS/JS after each deploy
  eleventyConfig.addGlobalData("buildId", Date.now().toString(36));

  // ── Languages: Hebrew at the root, English under /en, Russian under /ru ──
  const LANGS = ["he", "en", "ru"];
  const IS_LIVE = process.env.CONTEXT === "production";
  eleventyConfig.addGlobalData("isLive", IS_LIVE);
  eleventyConfig.addGlobalData("langs", LANGS);
  const byOrder = (a, b) => (a.data.order ?? 99) - (b.data.order ?? 99);
  // An item shows in a language only once it has a translated title/name
  const ready = (i) => !!(i.data.title || i.data.name);
  for (const l of LANGS) {
    eleventyConfig.addCollection("practice_" + l, (api) =>
      api.getFilteredByGlob(`src/practice/${l}/*.md`).filter(ready).sort(byOrder));
    eleventyConfig.addCollection("team_" + l, (api) =>
      api.getFilteredByGlob(`src/team/${l}/*.md`).filter(ready).sort(byOrder));
    // Sample testimonials (sample: true) show only on test builds, never on the live site
    eleventyConfig.addCollection("testimonials_" + l, (api) =>
      api.getFilteredByGlob(`src/testimonials/${l}/*.md`).filter((i) => ready(i) && !i.data.hidden && (!i.data.sample || !IS_LIVE)).sort(byOrder));
    eleventyConfig.addCollection("press_" + l, (api) =>
      api.getFilteredByGlob(`src/press/${l}/*.md`).filter((i) => ready(i) && !i.data.hidden && (!i.data.sample || !IS_LIVE)).sort((a, b) => b.date - a.date));
    eleventyConfig.addCollection("posts_" + l, (api) =>
      api.getFilteredByGlob(`src/blog/posts/${l}/*.md`).filter((p) => ready(p) && !p.data.draft).sort((a, b) => b.date - a.date));
  }

  // Same page in another language: strip /en or /ru and add the other prefix
  const basePath = (url = "/") => url.replace(/^\/(en|ru)(?=\/)/, "") || "/";
  const langUrl = (url, l) => (l === "he" ? "" : "/" + l) + basePath(url);
  eleventyConfig.addFilter("basePath", basePath);
  eleventyConfig.addFilter("langUrl", langUrl);
  // Languages this page exists in, as [{lang, url}] (for hreflang and the language switcher)
  eleventyConfig.addFilter("alternates", (url, all = []) => {
    const urls = new Set(all.map((i) => i.url).filter(Boolean));
    return LANGS.map((l) => ({ lang: l, url: langUrl(url, l) })).filter((a) => urls.has(a.url));
  });

  const DATE_LOCALE = { he: "he-IL", en: "en-GB", ru: "ru-RU" };
  eleventyConfig.addFilter("hebDate", (d, l = "he") =>
    new Date(d).toLocaleDateString(DATE_LOCALE[l] || "he-IL", { day: "numeric", month: "long", year: "numeric" })
  );
  eleventyConfig.addFilter("isoDate", (d) => new Date(d).toISOString().slice(0, 10));
  eleventyConfig.addFilter("telHref", (p = "") => "tel:" + String(p).replace(/[^\d+]/g, "").replace(/^0/, "+972"));
  eleventyConfig.addFilter("waHref", (num = "", text = "") =>
    "https://wa.me/" + String(num).replace(/\D/g, "") + (text ? "?text=" + encodeURIComponent(text) : "")
  );
  eleventyConfig.addFilter("videoInfo", (url = "") => {
    const u = String(url || "").trim();
    let m = u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
    if (m) return { provider: "youtube", id: m[1], embed: `https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&rel=0`, thumb: `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg` };
    m = u.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (m) return { provider: "vimeo", id: m[1], embed: `https://player.vimeo.com/video/${m[1]}?autoplay=1&dnt=1`, thumb: "" };
    return u ? { provider: "link", url: u } : null;
  });
  eleventyConfig.addFilter("setKey", (obj = {}, k, v) => ({ ...obj, [k]: v }));
  eleventyConfig.addFilter("urlencode", (s = "") => encodeURIComponent(s));
  eleventyConfig.addFilter("pad2", (n) => String(n).padStart(2, "0"));
  eleventyConfig.addFilter("absUrl", (path, base) => new URL(path || "/", base).href);
  eleventyConfig.addFilter("findBySlug", (arr = [], slug) => arr.find((i) => i.fileSlug === slug));
  eleventyConfig.addFilter("whereArea", (arr = [], slug) =>
    arr.filter((i) => (i.data.areas || []).includes(slug) || i.data.area === slug)
  );
  eleventyConfig.addFilter("withData", (arr = [], key) => arr.filter((i) => !!i.data[key]));
  eleventyConfig.addFilter("withoutData", (arr = [], key) => arr.filter((i) => !i.data[key]));
  eleventyConfig.addFilter("limit", (arr = [], n) => arr.slice(0, n));
  eleventyConfig.addFilter("excludeUrl", (arr = [], url) => arr.filter((i) => i.url !== url));

  return {
    dir: { input: "src", output: "_site", includes: "_includes", data: "_data" },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
  };
}
