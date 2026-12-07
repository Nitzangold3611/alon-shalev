import { langOf, prefix } from "../../lib/lang.mjs";
export default {
  layout: "practice.njk",
  eleventyComputed: {
    lang: (d) => langOf(d.page.inputPath),
    permalink: (d) => (d.title ? `${prefix(langOf(d.page.inputPath))}/practice/${d.page.fileSlug}/` : false),
  },
};
