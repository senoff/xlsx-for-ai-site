#!/usr/bin/env node
/* XLS-13906 (Rubric phase 3). The homepage footer links the tools, docs and support hubs, so every guide
 * under /tools/<category>/ is at most 3 clicks from the homepage. Reads the files the site serves. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, findHtml, rel, isStub } from "./site-text.mjs";

const uncommented = (h) => h.replace(/<!--[\s\S]*?-->/g, " ");
const home = () => uncommented(readFileSync(join(ROOT, "index.html"), "utf8"));
const footer = () => home().match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i)?.[1] ?? "";
const header = () => home().match(/<header\b[^>]*>([\s\S]*?)<\/header>/i)?.[1] ?? "";
const anchors = (h) => [...h.matchAll(/<a\b[^>]*?\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => [m[1], m[2].trim()]);
const navs = () => [...footer().matchAll(/<nav\b([^>]*)>([\s\S]*?)<\/nav>/gi)].map((m) => ({
  label: m[1].match(/\baria-label="([^"]*)"/)?.[1], cls: m[1].match(/\bclass="([^"]*)"/)?.[1],
  links: anchors(m[2]), start: m.index, end: m.index + m[0].length,
}));
const same = (what, got, want) => JSON.stringify(got) === JSON.stringify(want) ? [] : [`${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`];

const HUBS = [["/tools/", "All Excel tools"], ["/docs/", "Docs"], ["/support/", "Support"]];
const SHOP = [
  ["/importable/import-shopify-products/", "Shopify: import products"],
  ["/importable/import-shopify-collections/", "Shopify: import collections"],
  ["/importable/import-shopify-inventory/", "Shopify: update inventory"],
  ["/importable/import-shopify-redirects/", "Shopify: import redirects"],
  ["/importable/fix-shopify-products/", "Shopify: fix products CSV"],
];

const pages = new Map(findHtml().map((f) => ["/" + rel(f).replace(/index\.html$/, ""), readFileSync(f, "utf8")]));
// Clicks from the homepage to every page, following local <a href> links.
function depths() {
  const depth = new Map([["/", 0]]), queue = ["/"];
  for (const from of queue) {
    const html = uncommented(pages.get(from)).replace(/<script\b[\s\S]*?<\/script>/gi, " ");
    for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(["'])(.*?)\1/gi)) {
      const u = new URL(m[2], "https://xlsx-for-ai.dev" + from);
      const to = u.pathname.replace(/index\.html$/, "");
      if (u.host !== "xlsx-for-ai.dev" || !pages.has(to) || depth.has(to)) continue;
      depth.set(to, depth.get(from) + 1); queue.push(to);
    }
  }
  return depth;
}

run([
  ['footer block "Tools and help" holds the three links, right after the Shopify block', () => {
    const all = navs(), mine = all.filter((n) => n.label === "Tools and help");
    if (mine.length !== 1) return [`${mine.length} footer blocks labelled "Tools and help", want 1`];
    const shop = all.find((n) => n.label === "Shopify import tools");
    const between = shop ? footer().slice(shop.end, mine[0].start).trim() : "no Shopify block";
    return [
      ...same("class", mine[0].cls, "links"),
      ...same("links", mine[0].links, HUBS),
      ...same("markup between the Shopify block and this one", between, ""),
      ...HUBS.filter(([h]) => !pages.has(h) || isStub(pages.get(h))).map(([h]) => `${h} is not a real page`),
    ];
  }],
  ["the Shopify footer block is unchanged", () => same("Shopify links", navs().find((n) => n.label === "Shopify import tools")?.links, SHOP)],
  ["the other footer links stay", () => ["/terms/", "/privacy/", "/clean-data/", "/google-sheets/", "/developers/",
    "https://github.com/senoff/xlsx-for-ai", "https://www.npmjs.com/package/xlsx-for-ai", "mailto:support@xlsx-for-ai.dev"]
    .filter((h) => !anchors(footer()).some((a) => a[0] === h)).map((h) => `missing ${h}`)],
  ["the header anchors stay", () => ["#why", "#features", "#demo", "#setup-slack-teams", "#tools", "/importable/", "#functions", "#docs", "/developers/"]
    .filter((h) => !anchors(header()).some((a) => a[0] === h)).map((h) => `missing ${h}`)],
  ["every /tools/ guide is within 3 clicks", () => {
    const d = depths();
    const guides = [...pages].filter(([p, h]) => /^\/tools\/[^/]+\/[^/]+\/$/.test(p) && !isStub(h)).map(([p]) => p);
    if (guides.length < 100) return [`only ${guides.length} guides found`];
    const far = guides.filter((p) => !(d.get(p) <= 3));
    return far.length ? [`${far.length} of ${guides.length} guides are deeper, first ${far[0]}`] : [];
  }],
  ["the homepage does not link the Excel trial page", () => [...home().matchAll(/<a\b[^>]*?\bhref\s*=\s*["']?([^"'\s>]*live-excel-trial[^"'\s>]*)/gi)].map((m) => `links ${m[1]}`)],
]);
