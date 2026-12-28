#!/usr/bin/env node
/* XLS-8224. The developers page states the store move tool. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
run([
  ["the store-import section states the store move tool", () =>
    ["shopify_migrate_products", "options.destination_handles", "held_exists", "never connects to or changes a store"]
      .filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`)],
]);
