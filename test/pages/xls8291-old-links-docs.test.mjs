#!/usr/bin/env node
/* XLS-14141 (site half of XLS-8291). The developers page says what old links, _meta.derived and existing_redirects do. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
const missing = (wanted) => wanted.filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`);
run([
  ["the store-import section says what old links, _meta.derived and existing_redirects do", () =>
    missing(["Old URL", "_meta.derived", "existing_redirects", "redirect_collision", "skip writing it", "are three paths"])],
]);
