export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy("src/assets");
  eleventyConfig.addPassthroughCopy("src/admin");
  eleventyConfig.addPassthroughCopy("src/favicon.svg");
  eleventyConfig.addPassthroughCopy("src/apple-touch-icon.png");
  eleventyConfig.addPassthroughCopy("src/_redirects");

  // Decap CMS writes YAML configs; don't treat admin as templates
  eleventyConfig.ignores.add("src/admin/**");

  eleventyConfig.addGlobalData("year", new Date().getFullYear());
  // Cache-busting: changes on every build so browsers fetch fresh CSS/JS after each deploy
  eleventyConfig.addGlobalData("buildId", Date.now().toString(36));

  const byOrder = (a, b) => (a.data.order ?? 99) - (b.data.order ?? 99);

  eleventyConfig.addCollection("practice", (api) =>
    api.getFilteredByGlob("src/practice/*.md").sort(byOrder)
  );
  eleventyConfig.addCollection("team", (api) =>
    api.getFilteredByGlob("src/team/*.md").sort(byOrder)
  );
  eleventyConfig.addCollection("posts", (api) =>
    api
      .getFilteredByGlob("src/blog/posts/*.md")
      .filter((p) => !p.data.draft)
      .sort((a, b) => b.date - a.date)
  );

  eleventyConfig.addFilter("hebDate", (d) =>
    new Date(d).toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" })
  );
  eleventyConfig.addFilter("isoDate", (d) => new Date(d).toISOString().slice(0, 10));
  eleventyConfig.addFilter("telHref", (p = "") => "tel:" + String(p).replace(/[^\d+]/g, "").replace(/^0/, "+972"));
  eleventyConfig.addFilter("waHref", (num = "", text = "") =>
    "https://wa.me/" + String(num).replace(/\D/g, "") + (text ? "?text=" + encodeURIComponent(text) : "")
  );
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
