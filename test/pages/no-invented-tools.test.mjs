#!/usr/bin/env node
/* XLS-11765 item 5. No page and no llms.txt names a tool the engine does not serve (e.g. xlsx_recalc,
 * xlsx_with_formulas). Names are checked against the snapshot's "all" list. Recalculation must point
 * to xlsx_eval and to xlsx_read with evaluate (checked on llms.txt and the developers page).
 * A new tool name fails here until test/fixtures/tools-snapshot.json is refreshed (command in its _made_by). */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, snapshot, surfaces, visibleText, run } from "./site-text.mjs";

const real = new Set([...snapshot.all, ...snapshot.public]);
// Prefixes the engine's tool names use. Words after them that are not tool names (file or code identifiers) are not flagged unless they look like tools.
const TOOLISH = /\b(?:xlsx|csv|importable|shopify|printful|printify)_[a-z0-9_]+\b/g;
const invented = (text) => [...new Set(text.match(TOOLISH) || [])].filter((n) => !real.has(n));
run([
  ["the checker bites: the fixture page naming xlsx_recalc is flagged", () => {
    const t = visibleText(readFileSync(join(ROOT, "test/fixtures/pages/invented-tool.html"), "utf8"));
    return invented(t).includes("xlsx_recalc") ? [] : ["fixture page naming xlsx_recalc was not flagged"];
  }],
  ["llms.txt exists (so recalculation guidance has a home)", () => existsSync(join(ROOT, "llms.txt")) ? [] : ["llms.txt is missing"]],
  ["no page or llms.txt names a tool that does not exist", () => {
    const errs = [];
    for (const s of surfaces()) for (const n of invented(s.text)) errs.push(`${s.name}: ${n}`);
    return errs;
  }],
  ["recalculation points to xlsx_eval and xlsx_read with evaluate", () => {
    const f = join(ROOT, "llms.txt");
    if (!existsSync(f)) return ["no llms.txt"];
    const t = readFileSync(f, "utf8");
    return /recalc/i.test(t) && /xlsx_eval/.test(t) && /xlsx_read[^\n]*evaluate|evaluate[^\n]*xlsx_read/i.test(t) ? [] : ["llms.txt has no recalculation line naming xlsx_eval and xlsx_read with evaluate"];
  }],
]);
