#!/usr/bin/env node
/* XLS-14156 (site half of XLS-13328). The developers page says how one product is exported over several calls. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
run([
  ["the store-import section says how one product is exported over several calls", () =>
    ["A product with many variants can be exported over several calls.", "_meta.truncated", "variantsContinued: true",
      "_meta.continued", "invalid-record"]
      .filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`)],
]);
