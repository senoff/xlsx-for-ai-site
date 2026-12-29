#!/usr/bin/env node
/* XLS-13595. The developers page says how to goal seek, right after the workbook-on-the-fly paragraph. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const next = (page.match(/<p><strong>Building a workbook on the fly\.<\/strong>[\s\S]*?<\/p>\s*(<p>[\s\S]*?<\/p>)/) || [])[1] || "";
const got = visibleText(next).replace(/\s+([:,.])/g, "$1").trim();
const want = "Goal seek. To find the input that makes a total reach a target, pass GOALSEEK(total_cell, input_cell, target) " +
  "in formulas: xlsx_eval recalculates the workbook for each try and answers the input value, or #NUM! when none is found.";
run([
  ["the developers page says how to goal seek", () => (got === want ? [] : [`paragraph after "on the fly" is: ${got}`])],
]);
