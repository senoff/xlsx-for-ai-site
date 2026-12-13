#!/usr/bin/env node
/* XLS-11765 item 1. /llms.txt at the site root lists every public tool exactly once, one line each,
 * and names Google Sheets read and building an .xlsx from a live Sheet. The tool list is the snapshot in
 * test/fixtures/tools-snapshot.json (made from the engine's public-stable openapi; command inside the file). */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, snapshot, run } from "./site-text.mjs";

const f = join(ROOT, "llms.txt");
const lines = () => readFileSync(f, "utf8").split("\n");
run([
  ["llms.txt exists at the site root", () => existsSync(f) ? [] : ["llms.txt is missing"]],
  ["every public tool appears on exactly one line, once", () => {
    if (!existsSync(f)) return ["no llms.txt"];
    const errs = [];
    for (const t of snapshot.public) {
      const hit = lines().filter((l) => new RegExp(`(^|[^a-z0-9_])${t}([^a-z0-9_]|$)`).test(l));
      const n = hit.reduce((s, l) => s + l.split(t).length - 1, 0);
      if (hit.length !== 1 || n !== 1) errs.push(`${t}: ${hit.length} lines, ${n} mentions (want 1 and 1)`);
    }
    return errs;
  }],
  ["names Google Sheets read", () => existsSync(f) && /google sheets?/i.test(readFileSync(f, "utf8")) && /xlsx_read/.test(readFileSync(f, "utf8")) ? [] : ["no Google Sheets read line"]],
  ["names building an .xlsx from a live Google Sheet via xlsx_convert", () => {
    if (!existsSync(f)) return ["no llms.txt"];
    return lines().some((l) => /xlsx_convert/.test(l) && /live/i.test(l) && /google sheet/i.test(l) && /\.xlsx/.test(l)) ? [] : ["no xlsx_convert line mentioning a live Google Sheet and .xlsx"];
  }],
  ["points recalculation to xlsx_eval and xlsx_read with evaluate", () => {
    if (!existsSync(f)) return ["no llms.txt"];
    const t = readFileSync(f, "utf8");
    return /xlsx_eval/.test(t) && /xlsx_read[^\n]*evaluate|evaluate[^\n]*xlsx_read/i.test(t) ? [] : ["recalculation guidance missing"];
  }],
]);
