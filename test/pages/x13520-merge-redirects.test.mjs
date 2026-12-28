#!/usr/bin/env node
/*
 * x13520-merge-redirects.test.mjs: XLS-13520, merge batch 1. Five summarize template guides are folded into
 * their hub: each old address holds an instant refresh page to the hub, redirects.txt lists them, the sitemap
 * and our own links no longer name them, and the hub answers their five questions.
 *
 * GitHub Pages cannot send a 301, so the refresh pages are the redirect. Keep them and the lines in
 * redirects.txt until at least 2028-01-31. A later batch adds lines to redirects.txt; they are checked too.
 *
 * Run: node test/pages/x13520-merge-redirects.test.mjs   (npm test runs it too). Exit 0 = pass, 1 = fail.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, findHtml, rel, run } from "./site-text.mjs";

const BASE = "https://xlsx-for-ai.dev";
const HUB = "/tools/summarize/";
const SLUGS = [
  "add-up-a-column-in-excel-how-to-get-the-total-without-a-formula",
  "count-blank-empty-cells-in-a-column-find-missing-data",
  "count-unique-values-in-a-column-how-many-different-things-are-there",
  "find-the-highest-and-lowest-value-in-a-column-max-and-min",
  "count-how-many-rows-entries-are-in-a-spreadsheet",
];
const OLD = SLUGS.map((s) => `${HUB}${s}/`);
const ANSWERS = [
  "<li><strong>Add up a column without a formula:</strong> drop your file in above; each column that holds only numbers shows its total.</li>",
  "<li><strong>Count blank cells:</strong> the downloaded <code>.csv</code> has a Blanks column with the number of empty cells in every column.</li>",
  "<li><strong>Count different values:</strong> the downloaded <code>.csv</code> has a Unique column with the number of different values in every column.</li>",
  "<li><strong>Highest and lowest value:</strong> each number column shows its range, from the lowest to the highest.</li>",
  "<li><strong>Count rows:</strong> the result shows the row count, and each column shows how many values it holds.</li>",
];

const read = (path) => {
  const f = join(ROOT, path);
  return existsSync(f) ? readFileSync(f, "utf8") : null;
};
const lines = (read("redirects.txt") ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
const listed = lines.filter((l) => !l.startsWith("#")).map((l) => l.split(/\s+/));
// The five, plus whatever a later batch lists.
const gone = [...new Set([...OLD, ...listed.map(([from]) => from)])];

const stub = (to) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Moved | xlsx-for-ai</title>
<meta http-equiv="refresh" content="0; url=${BASE}${to}">
<link rel="canonical" href="${BASE}${to}">
</head>
<body>
<p>This page has moved to <a href="${BASE}${to}">${BASE}${to}</a>.</p>
</body>
</html>`;

function listCheck() {
  if (read("redirects.txt") === null) return ["redirects.txt is missing"];
  const errs = OLD.filter((from) => !lines.includes(`${from} ${HUB}`)).map((from) => `redirects.txt lacks the line "${from} ${HUB}"`);
  const dated = lines.some((l) => l.startsWith("#") && ["2026-12-28", "XLS-13520", "Keep until at least 2028-01-31"].every((w) => l.includes(w)));
  if (!dated) errs.push('redirects.txt lacks a comment line with "2026-12-28", "XLS-13520" and "Keep until at least 2028-01-31"');
  return errs;
}

function stubCheck() {
  if (!listed.length) return ["redirects.txt is missing or lists no address"];
  const errs = [];
  for (const [from, to, ...rest] of listed) {
    if (rest.length || !/^\/.+\/$/.test(from) || !/^\/(.+\/)?$/.test(to ?? "")) {
      errs.push(`redirects.txt line is not "/old/ /target/": ${[from, to, ...rest].join(" ")}`);
      continue;
    }
    const page = read(`${from.slice(1)}index.html`);
    if (page === null) { errs.push(`${from} has no index.html`); continue; }
    const target = read(`${to.slice(1)}index.html`);
    if (target === null || /http-equiv\s*=\s*["']refresh["']/i.test(target)) errs.push(`${from} points at ${to}, which is not a page`);
    if (!page.includes(`content="0; url=${BASE}${to}"`)) errs.push(`${from} has no instant refresh to ${to}`);
    if (!page.includes(`<link rel="canonical" href="${BASE}${to}">`)) errs.push(`${from} has no canonical naming ${to}`);
    if (/noindex/i.test(page)) errs.push(`${from} carries noindex`);
    if (page.includes("view.js")) errs.push(`${from} loads view.js`);
    if (page.trimEnd() !== stub(to)) errs.push(`${from} holds more or other than the plain moved page`);
  }
  return errs;
}

function sitemapCheck() {
  const locs = new Set([...(read("sitemap.xml") ?? "").matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/g)].map((m) => m[1]));
  const errs = gone.filter((from) => locs.has(BASE + from)).map((from) => `sitemap.xml still lists ${from}`);
  if (!locs.has(BASE + HUB)) errs.push(`sitemap.xml does not list the hub ${HUB}`);
  return errs;
}

// Relative, root and full links all resolve to one path; a folder, its no-slash form and its index.html are one address.
const address = (href, page) => {
  let u;
  try { u = new URL(href, `${BASE}/${page}`); } catch { return null; }
  if (u.host !== new URL(BASE).host) return null;
  return u.pathname.replace(/index\.html$/, "").replace(/\/?$/, "/");
};

function linkCheck() {
  const old = new Set(gone);
  const errs = [];
  for (const f of findHtml()) {
    for (const m of readFileSync(f, "utf8").matchAll(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      const to = address(m[1] ?? m[2], rel(f));
      if (old.has(to)) errs.push(`${rel(f)} links to ${to}`);
    }
  }
  const llms = read("llms.txt") ?? "";
  for (const from of gone) if (llms.includes(from.slice(0, -1))) errs.push(`llms.txt names ${from}`);
  return errs;
}

function hubCheck() {
  const squash = (s) => s.replace(/\s+/g, " ").replace(/> </g, "><").trim();
  const html = squash(read("tools/summarize/index.html") ?? "");
  const block = squash(`<h2>Quick answers</h2>\n<ul>\n${ANSWERS.join("\n")}\n</ul>\n<h2>Your original file is safe</h2>`);
  const errs = ANSWERS.filter((li) => !html.includes(squash(li))).map((li) => `the hub lacks: ${li}`);
  if (!html.includes(block)) errs.push('the hub lacks the "Quick answers" list, in order, directly before "Your original file is safe"');
  return errs;
}

run([
  ["redirects.txt lists the five old addresses under a dated keep-until comment", listCheck],
  ["every address in redirects.txt is an instant refresh page to its target", stubCheck],
  ["the sitemap drops the old addresses and keeps the hub", sitemapCheck],
  ["no page or llms.txt links to an old address", linkCheck],
  ["the summarize hub carries the five quick answers", hubCheck],
]);
