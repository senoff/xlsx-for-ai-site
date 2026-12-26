#!/usr/bin/env node
/* XLS-13152. The developers page says how a store connects Google Sheets, imports from a Sheet and writes rows into one. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, snapshot } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = (page.match(/<h3 id="store-sheets">[\s\S]*?(?=<h3\b)/) || [""])[0];
run([
  ["the store Google Sheets section covers connect, import and export", () =>
    ["<code>shopify_google_connect</code>", "<code>xlsx_intake_rows</code>", '<code>source: "gsheets"</code>', "<code>shopify_sheet_write</code>", "<code>next_row</code>", "never overwrites"]
      .filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`)],
  ["the tools snapshot knows the two new tools", () =>
    ["shopify_google_connect", "shopify_sheet_write"].filter((t) => !JSON.stringify(snapshot).includes(`"${t}"`)).map((t) => `snapshot is missing ${t}`)],
]);
