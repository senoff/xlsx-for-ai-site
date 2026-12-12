#!/usr/bin/env node
/* XLS-11765 item 2. Either /docs/ exists (docs/index.html), or every page links to the real docs location.
 * Today the real docs location is /developers/ (the REST and MCP docs page), so the fallback is: every served
 * page (redirect stubs and importable/ shop pages excepted) links to /developers/. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, findHtml, rel, isStub, run } from "./site-text.mjs";

run([
  ["/docs/ exists, or every page links to /developers/", () => {
    if (existsSync(join(ROOT, "docs/index.html"))) return [];
    const errs = [];
    for (const f of findHtml()) {
      const r = rel(f), h = readFileSync(f, "utf8");
      if (isStub(h) || r.startsWith("importable/")) continue;
      if (!/href\s*=\s*["'](?:https:\/\/xlsx-for-ai\.dev)?\/developers\/?(?:["'#?])/i.test(h)) errs.push(`${r} does not link to /developers/`);
    }
    return errs;
  }],
]);
