#!/usr/bin/env node
/* XLS-11765 item 5b (owner rules). Public text (every page, plus llms.txt) says "over 350" for the Excel function
 * count, gives no other function count, and never pitches .xls, .xlsb or .ods (owner 11-23). Ruling: banned only in llms.txt and the home page pitch;
 * size-limit and format-fact lines on other pages are allowed. llms.txt must carry "over 350". */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, surfaces, run } from "./site-text.mjs";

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
  ["llms.txt and the home page pitch (title, meta, headings, list items) never name .xls, .xlsb or .ods", () => {
    const errs = [], re = /\.(?:xls|xlsb|ods)(?![a-z0-9])/i;
    const l = surfaces().find((x) => x.name === "llms.txt");
    if (l && re.test(l.text)) errs.push("llms.txt names an old format");
    const html = readFileSync(join(ROOT, "index.html"), "utf8");
    const pitch = [html.match(/<title>[\s\S]*?<\/title>/i)?.[0] || "", ...(html.match(/<meta\b[^>]*\bcontent\s*=\s*"[^"]*"/gi) || []).map((m) => m.replace(/^[^"]*"|"$/g, "")),
      ...(html.match(/<h[1-3]\b[\s\S]*?<\/h[1-3]>/gi) || []), ...(html.match(/<li\b[\s\S]*?<\/li>/gi) || [])].join(" ");
    if (re.test(pitch)) errs.push("index.html pitch (title/meta/headings/list items) names an old format");
    return errs;
  }],
]);
