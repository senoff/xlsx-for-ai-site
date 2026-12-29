#!/usr/bin/env node
/* XLS-13547. Nine pages' description tags hold the whole sentence: no raw " inside content="...". */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run } from "./site-text.mjs";

const KEYS = ["description", "og:description", "twitter:description"];
// [page folder, expected value once &quot; is decoded]
const PAGES = [
  ["importable/fix-shopify-products/handle-cant-be-blank",
    `Shopify's "Handle can't be blank" error means a product row is missing its URL slug. Here's why blank Handle rows appear in a valid-looking file, and how to fix them.`],
  ["importable/fix-shopify-products/illegal-quoting-in-line-2",
    `Shopify's "Illegal quoting in line 2" error almost always means a quote mark is in the wrong place in your CSV. Here's what broke and how to fix it without rewriting every row by hand.`],
  ["importable/import-shopify-inventory/shopify-says-import-was-successful-but-stock-didn-t-change",
    `Shopify reported the inventory import as successful, but the quantities didn't move. "Successful" means the file parsed — it doesn't mean every row found its SKU.`],
  ["importable/import-shopify-inventory/what-s-the-difference-between-on-hand-current-and-on-hand-new-in-the",
    `Shopify's inventory export has two "On hand" columns — one is a read-only snapshot, the other is what actually gets written back on upload. Here's which is which.`],
  ["importable/import-shopify-products/my-product-descriptions-vendor-tags-got-wiped-after-import-blank",
    `Descriptions, vendor, and tags disappeared after a routine update upload. A blank cell in Shopify's update CSV means "clear this field," not "leave it as is."`],
  ["importable/import-shopify-products/shopify-is-ignoring-my-inventory-quantity-column-multi-location",
    `On multi-location stores, Shopify's inventory CSV needs one quantity column per location, named after that exact location. A generic "Quantity" column or the wrong export template gets silently ignored.`],
  ["importable/import-shopify-redirects/shopify-csv-redirect-should-i-use-the-full-url-or-just-the-path",
    `Shopify's redirect CSV treats "Redirect from" and "Redirect to" differently: from must be a relative path on your store, while to may be a path or a full external URL. Using the wrong form breaks the import.`],
  ["tools/clean-export/blank-rows-i-can-t-delete-in-excel-the-spreadsheet-scrolls-forever",
    `Excel's "used range" tracks the furthest cell ever touched by formatting or data — clearing cell contents doesn't shrink it. That's why a sheet with only a few real rows can still scroll on for hundreds of thousands.`],
  ["tools/clean-export/dates-won-t-sort-in-the-right-order-in-excel-dates-stored-as-text-fix",
    `Dates imported as text sort alphabetically, not chronologically — so "1/9/2026" can land after "1/10/2026" because Excel is comparing characters, not calendar dates.`],
];
// The handle page's meta description is a different sentence on purpose: it only has to be well formed.
const OWN_META = "importable/fix-shopify-products/handle-cant-be-blank";

function pageErrors(dir, want) {
  const html = readFileSync(join(ROOT, dir, "index.html"), "utf8");
  const errs = [];
  for (const key of KEYS) {
    const lines = html.split(/\r?\n/).filter((l) => new RegExp(`<meta (?:name|property)="${key}"`).test(l));
    if (lines.length !== 1) { errs.push(`${key}: expected 1 tag, found ${lines.length}`); continue; }
    const m = lines[0].match(new RegExp(`^\\s*<meta (?:name|property)="${key}" content="([^"]*)">\\s*$`));
    if (!m) { errs.push(`${key}: broken tag: ${lines[0].slice(0, 120)}`); continue; }
    if (key === "description" && dir === OWN_META) continue;
    const got = m[1].replaceAll("&quot;", '"');
    if (got !== want) errs.push(`${key}: reads "${got}"`);
  }
  const canonical = html.search(/<link\b[^>]*\brel="canonical"/);
  const headEnd = html.indexOf("</head>");
  if (canonical < 0 || headEnd < 0 || canonical > headEnd) errs.push("canonical is not inside <head>");
  return errs;
}

function selftestErrors() {
  let out;
  try {
    out = execFileSync(process.execPath, [join(ROOT, "scripts/validate-site.mjs"), "--selftest"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) {
    return [`--selftest exit ${e.status}: ${String(e.stderr).trim().slice(0, 300)}`];
  }
  return ["raw quote inside a meta value reddens", "&quot; inside a meta value is clean", "canonical outside <head> reddens"]
    .filter((name) => !out.includes(name)).map((name) => `self-test has no case: ${name}`);
}

run([
  ...PAGES.map(([dir, want]) => [`${dir.split("/").pop()} descriptions whole`, () => pageErrors(dir, want)]),
  ["validator self-test covers raw quotes", selftestErrors],
]);
