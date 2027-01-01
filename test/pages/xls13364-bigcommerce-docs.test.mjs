#!/usr/bin/env node
/* XLS-13364 (site lines of XLS-8304, 8305, 8306). The developers page says how a BigCommerce store is read. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
run([
  ["the store-import section says how a BigCommerce store is read", () =>
    ["Reading a BigCommerce store.", "store_hash", "BigCommerce also reads customers and orders",
      "BigCommerce pages and articles are read too", "source_platform set to bigcommerce"]
      .filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`)],
]);
