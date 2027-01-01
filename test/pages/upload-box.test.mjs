#!/usr/bin/env node
/*
 * upload-box.test.mjs - XLS-12702. Every page that is meant to have an upload
 * box gets one, and loading it raises no script error.
 *
 * The list comes from the tree, never typed by hand: any page that loads a
 * page.js (a tool or guide page) is meant to show the box (a file input in #xfa-panel). A page
 * that loads the shared shell.js but no page.js must be named in NO_BOX below
 * with a reason. Every page that loads a local script is also opened and must
 * raise no script error.
 *
 * Why it exists: 92 Shopify guide pages loaded page.js without the shared
 * shopify-import.js that page.js calls, so page.js threw and the box never
 * appeared; nothing in CI opened those pages.
 *
 * Hermetic: a local static server and a real headless browser. Every request
 * that leaves the machine is aborted (the box is built on load, no API call is
 * needed). Pages run in parallel.
 *
 * Run:  node test/pages/upload-box.test.mjs
 * Exit 0 = all pages good - 1 = a page failed - 2 = could not run.
 */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, normalize, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CONCURRENCY = 8;
const BOX = "#xfa-panel input[type=file]";

// Pages that load shell.js but no page.js, and so are meant to have no box.
// Allowed by name only, each with its reason.
const NO_BOX = {
  "importable/export-shopify-products/index.html":
    "export page: the export reads the store directly, there is no file to upload (see scripts/dod-shopify-export-pages.py)",
  "importable/export-shopify-collections/index.html":
    "export page: Shopify has no collection export; the page sends people to the authenticated export, no file to upload",
  "importable/metafields-store-move-references/index.html":
    "explainer page: says 'no upload required to read it'; it loads shell.js for the shared header only",
};

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8", ".csv": "text/csv; charset=utf-8",
};

async function walk(dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git" || e.name === "test") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) await walk(p, out);
    else if (e.name === "index.html") out.push(p);
  }
  return out;
}

// Either quote style, so a page written with single quotes is still read.
const SRC = /<script\b[^>]*\bsrc=(?:"([^"]+)"|'([^']+)')/g;
const PANEL = /\bid=(?:"xfa-panel"|'xfa-panel')/;

async function classify() {
  const pages = [];
  for (const f of (await walk(ROOT)).sort()) {
    const html = await readFile(f, "utf8");
    const rel = relative(ROOT, f).split("\\").join("/");
    const srcs = [...html.matchAll(SRC)].map((m) => m[1] || m[2]);
    const local = srcs.filter((s) => s.startsWith("/") && !s.startsWith("//"));
    pages.push({
      rel,
      url: "/" + rel.replace(/index\.html$/, ""),
      local,
      wantsBox: local.some((s) => /(^|\/)page\.js$/.test(s)),
      usesShell: local.includes("/tools/shell.js"),
      hasPanel: PANEL.test(html),
    });
  }
  return pages;
}

function staticServer() {
  return createServer(async (req, res) => {
    try {
      let p = decodeURIComponent((req.url || "/").split("?")[0]);
      if (p.endsWith("/")) p += "index.html";
      const full = normalize(join(ROOT, p));
      if (!full.startsWith(ROOT) || !existsSync(full)) { res.statusCode = 404; return res.end("not found"); }
      res.setHeader("Content-Type", MIME[full.slice(full.lastIndexOf("."))] || "application/octet-stream");
      res.end(await readFile(full));
    } catch { res.statusCode = 500; res.end("err"); }
  });
}

async function check(browser, base, pg) {
  const problems = [];
  const ctx = await browser.newContext();
  await ctx.route((u) => u.hostname !== "127.0.0.1", (r) => r.abort());
  const page = await ctx.newPage();
  page.on("pageerror", (e) => problems.push("script error: " + e.message));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (u.hostname === "127.0.0.1" && r.status() >= 400) problems.push(`HTTP ${r.status()} for ${u.pathname}`);
  });
  try {
    await page.goto(base + pg.url, { waitUntil: "domcontentloaded", timeout: 30000 });
    if (pg.wantsBox) {
      // One file input (#xfa-file), or two for the compare page's two drop zones.
      await page.locator(BOX).first().waitFor({ state: "attached", timeout: 1500 }).catch(() => {});
      if ((await page.locator(BOX).count()) === 0) problems.push("no upload box (a file input in #xfa-panel) on the page");
      // XLS-13737: each file input has its own name (axe skips a hidden input, so the attribute is read).
      const unnamed = await page.locator(BOX).evaluateAll((els) => els.filter((e) => !(e.getAttribute("aria-label") || "").trim()).length);
      if (unnamed) problems.push(`${unnamed} file input(s) with no aria-label`);
    }
  } catch (e) {
    problems.push("could not open: " + e.message.split("\n")[0]);
  }
  await ctx.close();
  return problems;
}

const pages = await classify();
const failures = [];

// Tree rules first: a shell page with no page.js must be named with a reason,
// and a name in the list must still be such a page.
for (const pg of pages) {
  if (pg.usesShell && !pg.wantsBox && !NO_BOX[pg.rel]) failures.push([pg.rel, ["loads shell.js but no page.js and is not named in NO_BOX"]]);
}
// A page with the upload panel in its markup must load a page.js; a page that
// lost its script lines would otherwise be skipped and pass by not being opened.
for (const pg of pages) {
  if (pg.hasPanel && !pg.wantsBox) failures.push([pg.rel, ['has id="xfa-panel" but loads no page.js']]);
}
for (const name of Object.keys(NO_BOX)) {
  const pg = pages.find((p) => p.rel === name);
  if (!pg || pg.wantsBox) failures.push([name, ["named in NO_BOX but is gone or now loads a page.js"]]);
}

const toOpen = pages.filter((p) => p.local.length > 0);
let browser, server;
let opened = 0;
try {
  server = staticServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
  let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < toOpen.length) {
      const pg = toOpen[next++];
      const problems = await check(browser, base, pg);
      opened += 1;
      if (problems.length) failures.push([pg.rel, problems]);
    }
  }));
} catch (e) {
  console.error("could not run:", e.message);
  process.exit(2);
} finally {
  if (browser) await browser.close();
  if (server) server.close();
}

// The run must not pass by opening nothing: it opens at least every panel page.
const panelPages = pages.filter((p) => p.hasPanel).length;
if (opened < panelPages) failures.push(["(whole run)", [`opened ${opened} pages but ${panelPages} pages have id="xfa-panel"`]]);
const boxPages = pages.filter((p) => p.wantsBox).length;
console.log(`pages in tree: ${pages.length} - opened (load a local script): ${opened} - meant to have a box: ${boxPages} - named no-box: ${Object.keys(NO_BOX).length}`);
failures.sort((a, b) => a[0].localeCompare(b[0]));
for (const [rel, probs] of failures) console.log(`FAIL ${rel}\n     ${probs.join("\n     ")}`);
console.log(`${failures.length} page(s) failed, ${opened - failures.length} good`);
process.exit(failures.length ? 1 : 0);
