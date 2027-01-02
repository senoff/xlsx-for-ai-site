#!/usr/bin/env node
/* XLS-14246 (site half of XLS-13902 and XLS-13695). The developers page says what menus_write_step and metafields_write_step do. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
const para = (page.match(/<p>Store writes\.[\s\S]*?<\/p>/) || [""])[0];
const M = "menus_write_step turns a planned menu into the Shopify call you send yourself.";
const F = "metafields_write_step turns a planned metafield into the Shopify call you send yourself.";
run([
  ["the Store writes paragraph says what menus_write_step does", () => [
    ...(section.includes(M) ? [] : [`section is missing: ${M}`]),
    ...(para.includes(`In <code>shopify_store_ops</code>, ${M}`) ? [] : ["Store writes paragraph is missing the menus_write_step sentence"]),
  ]],
  ["the Store writes paragraph says what metafields_write_step does", () => [
    ...(section.includes(F) ? [] : [`section is missing: ${F}`]),
    ...(para.includes(`${M} ${F}`) ? [] : ["Store writes paragraph is missing the metafields_write_step sentence after the menus one"]),
  ]],
]);
