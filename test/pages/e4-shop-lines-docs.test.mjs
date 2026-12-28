#!/usr/bin/env node
/* XLS-13152, XLS-13224. The developers page states the Sheet write tool and how discount rows are numbered. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
run([
  ["the store-import section states the shop lines", () =>
    ["shopify_sheet_write", "every sourceRowIndex counts the rows you send"]
      .filter((s) => !section.includes(s) || !page.includes(s)).map((s) => `section is missing: ${s}`)],
]);
