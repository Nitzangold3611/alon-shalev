import { langOf } from "../../lib/lang.mjs";
export default {
  permalink: false,
  eleventyComputed: { lang: (d) => langOf(d.page.inputPath) },
};
