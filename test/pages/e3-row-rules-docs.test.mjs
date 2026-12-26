#!/usr/bin/env node
/* XLS-13228, XLS-13227, XLS-13225. The developers page states the translations, shop metafields and discounts row rules. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
run([
  ["the store-import section states the row rules", () =>
    ["a blank Market means shop-wide", "rows owned by another record are refused", "Automatic discounts need no Code"]
      .filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`)],
]);
