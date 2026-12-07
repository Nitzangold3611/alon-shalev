import { langOf, prefix } from "../../../lib/lang.mjs";
export default {
  layout: "post.njk",
  eleventyComputed: {
    lang: (d) => langOf(d.page.inputPath),
    permalink: (d) => (d.title ? `${prefix(langOf(d.page.inputPath))}/blog/${d.page.fileSlug}/` : false),
  },
};
