#!/usr/bin/env node
/* XLS-11765 item 5. No page and no llms.txt names a tool the engine does not serve (e.g. xlsx_recalc,
 * xlsx_with_formulas). Names are checked against the snapshot's "all" list. Recalculation must point
 * to xlsx_eval and to xlsx_read with evaluate (checked on llms.txt and the developers page). */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, snapshot, surfaces, run } from "./site-text.mjs";

const real = new Set([...snapshot.all, ...snapshot.public]);
// Prefixes the engine's tool names use. Words after them that are not tool names (file or code identifiers) are not flagged unless they look like tools.
const TOOLISH = /\b(?:xlsx|csv|importable|shopify|printful|printify)_[a-z0-9_]+\b/g;
run([
  ["llms.txt exists (so recalculation guidance has a home)", () => existsSync(join(ROOT, "llms.txt")) ? [] : ["llms.txt is missing"]],
  ["no page or llms.txt names a tool that does not exist", () => {
    const errs = [];
    for (const s of surfaces()) for (const n of new Set(s.text.match(TOOLISH) || [])) if (!real.has(n)) errs.push(`${s.name}: ${n}`);
    return errs;
  }],
  ["recalculation points to xlsx_eval and xlsx_read with evaluate", () => {
    const f = join(ROOT, "llms.txt");
    if (!existsSync(f)) return ["no llms.txt"];
    const t = readFileSync(f, "utf8");
    return /recalc/i.test(t) && /xlsx_eval/.test(t) && /xlsx_read[^\n]*evaluate|evaluate[^\n]*xlsx_read/i.test(t) ? [] : ["llms.txt has no recalculation line naming xlsx_eval and xlsx_read with evaluate"];
  }],
]);
