#!/usr/bin/env node
/* XLS-11765 item 5b (owner rules). Public text (every page, plus llms.txt) says "over 350" for the Excel function
 * count, gives no other function count, and never names .xls, .xlsb or .ods (owner 11-23: old formats stay out
 * of public text, size-limit lines included). llms.txt must carry "over 350". */
import { surfaces, run } from "./site-text.mjs";

run([
  ["llms.txt says \"over 350\" Excel functions", () => {
    const l = surfaces().find((s) => s.name === "llms.txt");
    return l && /over 350 (Excel )?functions/i.test(l.text) ? [] : ["llms.txt missing or lacks \"over 350 ... functions\""];
  }],
  ["no function count other than \"over 350\"", () => {
    const errs = [];
    for (const s of surfaces()) for (const m of s.text.matchAll(/(\b(?:over|more than|about|nearly)\s+)?(\d{3,}\+?)\s+(?:Excel\s+|built-in\s+)?functions/gi))
      if (!(/^over$/i.test((m[1] || "").trim()) && m[2] === "350")) errs.push(`${s.name}: "${m[0].trim()}"`);
    return errs;
  }],
  ["no page or llms.txt names .xls, .xlsb or .ods", () => {
    const errs = [];
    for (const s of surfaces()) { const h = new Set((s.text.match(/\.(?:xls|xlsb|ods)(?![a-z0-9])/gi) || []).map((x) => x.toLowerCase())); if (h.size) errs.push(`${s.name}: ${[...h].join(" ")}`); }
    return errs;
  }],
]);
