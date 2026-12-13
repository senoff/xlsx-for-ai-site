#!/usr/bin/env node
/* XLS-11765 item 2 (EPM ruling): /docs/ exists as a small page (docs/index.html) that links to both the
 * developers page (/developers/) and the API reference (https://api.xlsx-for-ai.dev/api/v1/reference). */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run } from "./site-text.mjs";

const f = join(ROOT, "docs/index.html");
const html = () => readFileSync(f, "utf8");
run([
  ["/docs/ exists", () => existsSync(f) ? [] : ["docs/index.html is missing"]],
  ["/docs/ links to /developers/", () => existsSync(f) && /href\s*=\s*["'](?:https:\/\/xlsx-for-ai\.dev)?\/developers\/?["'#?]/i.test(html()) ? [] : ["no link to /developers/"]],
  ["/docs/ links to the API reference", () => existsSync(f) && /href\s*=\s*["']https:\/\/api\.xlsx-for-ai\.dev\/api\/v1\/reference/i.test(html()) ? [] : ["no link to https://api.xlsx-for-ai.dev/api/v1/reference"]],
]);
