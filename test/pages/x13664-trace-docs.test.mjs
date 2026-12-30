#!/usr/bin/env node
/* XLS-13664. The developers page says how to trace a cell, right after the per-cell formulas paragraph. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const next = (page.match(/<p><strong>Per-cell formulas\.<\/strong>[\s\S]*?<\/p>\s*(<p>[\s\S]*?<\/p>)/) || [])[1] || "";
const got = visibleText(next).replace(/\s+([:,.])/g, "$1").trim();
const want = "Trace a cell. Send options.trace with one cell, such as Sheet1!B5, to xlsx_formulas: it lists every cell and range that cell's formula reads directly. When it does not follow a formula in full, it says so and lists no cells.";
run([
  ["the developers page says how to trace a cell", () => (got === want ? [] : [`paragraph after "Per-cell formulas." is: ${got.slice(0, 120) || "missing"}`])],
]);
