#!/usr/bin/env node
/* XLS-13215. The developers page lists the entities shopify_import_plan plans (engine 646a62f6). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = (page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0];
const ENTITIES = "redirects, collections, products, pages, blogs, articles, draftOrders, translations, discounts, customers, companies, menus, orders, files, inventory, shopMetafields, metaobjects";
run([
  ["the store-import section lists every planned entity", () =>
    section.includes(`<code>${ENTITIES}</code>`) ? [] : ["section is missing the entity list"]],
  ["the section says how lookups and unknown names work", () =>
    ["<code>answers</code>", "<code>location_picks</code>", "<code>unsupported-entity</code>"]
      .filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`)],
]);
