#!/usr/bin/env node
/* XLS-13648. The XLS-13378 page-count script is gone: no page, generator or script carries it. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, findHtml, rel, run } from "./site-text.mjs";

const API = "https://api.xlsx-for-ai.dev";
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const all = findHtml().map((f) => ({ name: rel(f), html: readFileSync(f, "utf8") }));

// The pages where the beacon was the only use of the API host.
const BEACON_ONLY = [
  ...["clean-data", "developers", "docs", "google-sheets-to-excel", "large-files", "privacy", "support", "terms", "tools"],
  ...["", "arrayformula-not-working-in-excel", "csv-columns-wrong-semicolon-delimiter", "dynamic-array-spill-broke-in-excel",
    "googlefinance-not-working-in-excel", "huge-empty-rows-columns-in-export", "importrange-not-working-in-excel",
    "named-function-error-in-excel", "notes-comments-lost-converting-to-excel", "numbers-dates-change-converting-to-excel",
    "query-function-not-working-in-excel", "sheets-only-functions-break-in-excel", "xludf-dummyfunction-name-error-in-excel"]
    .map((s) => (s ? `google-sheets/${s}` : "google-sheets")),
].map((d) => `${d}/index.html`).concat("index.html");

// null when the text has no such directive.
const directive = (csp, name) => {
  const d = csp.split(";").map((s) => s.trim().split(/\s+/)).find(([k]) => k === name);
  return d ? d.slice(1) : null;
};
const pageCsp = (html) => (html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i) || [])[1];

run([
  ["no page names /view.js", () =>
    !all.length ? ["no pages found"] : all.filter((p) => p.html.includes("/view.js")).map((p) => `${p.name}: names /view.js`)],
  ["the beacon script, its adder and the generator's beacon lines are gone", () => {
    const errs = ["view.js", "scripts/add-view-beacon.mjs"].filter((f) => existsSync(join(ROOT, f))).map((f) => `${f} exists`);
    const gen = read("scripts/gen-gs-articles.py");
    if (gen.includes("/view.js")) errs.push("gen-gs-articles.py names /view.js");
    // The CSP is a parenthesised run of Python string pieces; join them.
    const block = (gen.match(/^CSP\s*=\s*\(([\s\S]*?)\)$/m) || [])[1];
    if (!block) return [...errs, "gen-gs-articles.py: no CSP = (...) block found"];
    const csp = [...block.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("");
    if (csp.includes("api.xlsx-for-ai.dev")) errs.push("gen-gs-articles.py CSP names api.xlsx-for-ai.dev");
    for (const name of ["script-src", "connect-src"])
      if (!(directive(csp, name) || []).includes("'self'")) errs.push(`gen-gs-articles.py CSP: ${name} lacks 'self'`);
    return errs;
  }],
  ["the privacy page drops the page-views section and keeps website analytics", () => {
    const html = read("privacy/index.html"), errs = [];
    for (const gone of ["Website page views", "counts each page view"])
      if (html.includes(gone)) errs.push(`privacy: still says "${gone}"`);
    if (!html.includes("<h2>Website analytics</h2>")) errs.push("privacy: lost <h2>Website analytics</h2>");
    return errs;
  }],
  ["the API host leaves only the pages where the beacon was its one use", () => {
    const errs = [];
    for (const name of BEACON_ONLY) {
      const csp = pageCsp(read(name));
      const connect = csp ? directive(csp, "connect-src") : null;
      if (!connect) { errs.push(`${name}: no CSP connect-src`); continue; }
      if (connect.includes(API)) errs.push(`${name}: connect-src still lists ${API}`);
      for (const keep of ["'self'", "https://www.googletagmanager.com", "https://*.google-analytics.com", "https://*.google.com"])
        if (!connect.includes(keep)) errs.push(`${name}: connect-src lost ${keep}`);
    }
    // The web tools' shell calls the API, so every page that loads it keeps the host.
    const tools = all.filter((p) => p.html.includes('src="/tools/shell.js"'));
    if (!tools.some((p) => p.name === "importable/metafields-store-move-references/index.html"))
      errs.push("metafields-store-move-references no longer loads /tools/shell.js");
    for (const p of tools) {
      const csp = pageCsp(p.html);
      if (csp && !(directive(csp, "connect-src") || []).includes(API)) errs.push(`${p.name}: loads /tools/shell.js but connect-src lacks ${API}`);
    }
    return errs;
  }],
]);
