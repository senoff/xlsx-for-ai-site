#!/usr/bin/env node
/* XLS-13234. The developers page says which inventory sheets shopify_import_plan takes (engine 218c3f7a). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = (page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0];
const SENTENCE = "It takes a long-form inventory export, a Variant SKU column or a single count column as sent.";
run([
  ["the store-import section says which inventory sheets are taken", () =>
    section.includes(SENTENCE) ? [] : ["section is missing the sentence"]],
]);
