#!/usr/bin/env node
/* XLS-8283. The developers page says importable_entities returns the store coverage map. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
run([
  ["the store-import section says where the coverage map is", () =>
    /importable_entities\b.*\bsource_platform\b.*_meta\.coverage\b/.test(section) ? [] : ["section does not say it"]],
]);
