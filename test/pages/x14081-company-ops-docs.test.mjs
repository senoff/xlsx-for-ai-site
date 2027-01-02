#!/usr/bin/env node
/* XLS-14081. The developers page says the company lists page to the end and names the four served ops. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
const missing = (wanted) => wanted.filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`);
run([
  ["the store-import section says the company lists page to the end", () =>
    missing(["Company locations, contacts, catalogs and store credit page to the end."])],
  ["the store-import section names the four served company ops", () =>
    missing(["company_locations_page", "company_contacts_page", "company_location_catalogs_page", "customer_store_credit_accounts_page"])],
  ["the page never names the unserved store credit op", () =>
    page.includes("customer_store_credit_page") ? ["page says customer_store_credit_page"] : []],
]);
