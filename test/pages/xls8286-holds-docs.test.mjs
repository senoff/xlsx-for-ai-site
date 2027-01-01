#!/usr/bin/env node
/* XLS-14139 (site half of XLS-8286). The developers page says what _meta.holds carries. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
run([
  ["the store-import section says what _meta.holds carries", () =>
    ["_meta.holds", "Held: N rows (codes).", "unmapped_field", "do not write a held row", "no holds key"]
      .filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`)],
]);
