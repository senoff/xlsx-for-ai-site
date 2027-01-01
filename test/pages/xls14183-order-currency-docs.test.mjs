#!/usr/bin/env node
/* XLS-14183. The developers page says what store_currencies does for orders. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
const missing = (wanted) => wanted.filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`);
run([
  ["the store-import section says orders in a currency the store does not take are held", () =>
    missing(["store_currencies", "order_currency_unsupported", "enabledPresentmentCurrencies"])],
]);
