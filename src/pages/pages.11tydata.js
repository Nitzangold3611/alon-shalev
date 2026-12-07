import { langOf, prefix } from "../../lib/lang.mjs";
export default {
  layout: "page.njk",
  eleventyComputed: {
    lang: (d) => langOf(d.page.inputPath),
    permalink: (d) => (d.title ? `${prefix(langOf(d.page.inputPath))}/${d.page.fileSlug}/` : false),
  },
};
