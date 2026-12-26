#!/usr/bin/env node
/* XLS-13263. The developers page says a menus plan lists the links that would be removed. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
run([
  ["the store-import section states the menus removal preview", () =>
    ["links that would be removed"]
      .filter((s) => !section.includes(s) || !page.includes(s)).map((s) => `section is missing: ${s}`)],
]);
