#!/usr/bin/env node
/* XLS-13942. Every real page under /tools/ links the developer page in its footer, once, and nowhere
 * else. Reads the files the site serves. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, findHtml, rel, isStub } from "./site-text.mjs";

const LINK = '<a href="/developers/">Developers</a>';
const anchors = (h) => [...h.matchAll(/<a\b[^>]*?\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => m[0]);

// What is wrong with one page's footer, or "" when it is right.
function footerFault(name, html) {
  const footer = html.replace(/<!--[\s\S]*?-->/g, " ").match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i)?.[1] ?? "";
  const links = anchors(footer.match(/<div class="links">([\s\S]*?)<\/div>/i)?.[1] ?? "");
  if (links.filter((a) => a === LINK).length !== 1) return "footer links block needs exactly one Developers link";
  const prev = name === "tools/index.html" ? '<a href="/">Home</a>' : '<a href="/tools/">Tools</a>';
  return links[links.indexOf(LINK) - 1] === prev ? "" : `Developers link is not directly after ${prev}`;
}

const pages = findHtml().map((f) => ({ name: rel(f), html: readFileSync(f, "utf8") }))
  .filter((p) => p.name.startsWith("tools/") && !isStub(p.html));
const report = (bad) => bad.length ? [`${bad.length} of ${pages.length} pages, first ${bad[0]}`] : [];

run([
  ["every real /tools/ page links /developers/ in its footer", () => {
    if (pages.length < 250) return [`only ${pages.length} pages found`];
    return report(pages.flatMap((p) => { const e = footerFault(p.name, p.html); return e ? [`${p.name}: ${e}`] : []; }));
  }],
  ["no /tools/ page links /developers/ outside the footer", () =>
    report(pages.filter((p) => p.html.split('href="/developers/"').length !== 2).map((p) => p.name))],
  ["/developers/ is a real page", () => {
    const f = join(ROOT, "developers/index.html");
    return existsSync(f) && !isStub(readFileSync(f, "utf8")) ? [] : ["developers/index.html is missing or a redirect"];
  }],
  ["negative control: a footer without the link is reported", () =>
    footerFault("tools/x/index.html", '<footer><div class="links">\n<a href="/tools/">Tools</a>\n</div></footer>') ? [] : ["not reported"]],
]);
