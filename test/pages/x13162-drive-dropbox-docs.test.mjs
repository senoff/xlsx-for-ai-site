#!/usr/bin/env node
/* XLS-13162 XLS-13219. The developers page states the Drive and Dropbox store calls. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
run([
  ["the store-import section states the Drive and Dropbox calls", () =>
    ["shopify_drive_list", "shopify_drive_fetch", "shopify_drive_push", "shopify_dropbox_list", "shopify_dropbox_fetch",
      "shopify_dropbox_push", "store_ref", "store_app_only", "access_token", "/mcp/claude"]
      .filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`)],
]);
