#!/usr/bin/env node
/* XLS-13276. The developers page states the shop write contract: results, failed rows, no-op. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="shop-write">[\s\S]*?(?=<h3\b)/) || [""])[0]);
run([
  ["the shop-write section states the write contract", () =>
    ["products_write_result", '"http_status":200', "halt-all", '"total_planned_rows":5', "row_notes", "file.outcomes", "1 of 5 products", "no-op", "price cell is blank"]
      .filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`)],
]);
