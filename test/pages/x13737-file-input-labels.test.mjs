#!/usr/bin/env node
/*
 * x13737-file-input-labels.test.mjs - XLS-13737 (Rubric 1B). Every file input that
 * tools/shell.js draws carries its own aria-label, and picking files still works by
 * click, Enter, Space and drop on a single-file page and on the compare page.
 * The attribute itself is read: a hidden input passes an axe run without a name.
 * upload-box.test.mjs checks the same attribute on every page that has a box.
 *
 * Hermetic: a local static server, a real headless browser, stand-in API answers.
 * Run: node test/pages/x13737-file-input-labels.test.mjs
 * Exit 0 = all pass, 1 = a case failed, 2 = could not run.
 */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, normalize } from "node:path";
import { ROOT, run } from "./site-text.mjs";

const SINGLE = "/tools/convert-excel-to-csv/";
const DUAL = "/tools/compare/";
const fx = (n) => join(ROOT, "test/fixtures/pages", n);
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };

const server = createServer(async (req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p.endsWith("/")) p += "index.html";
  const full = normalize(join(ROOT, p));
  try {
    if (!full.startsWith(ROOT)) throw new Error("outside");
    const body = await readFile(full);
    res.setHeader("Content-Type", MIME[full.slice(full.lastIndexOf("."))] || "application/octet-stream");
    res.end(body);
  } catch { res.statusCode = 404; res.end(); }
});

let browser;
try {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  browser = await chromium.launch();
} catch (e) { console.error("could not run:", e.message); process.exit(2); }
const base = `http://127.0.0.1:${server.address().port}`;

// A fresh visitor. The two API routes get stand-in answers; anything else leaving the machine is aborted.
async function visit(path, fn) {
  const ctx = await browser.newContext();
  const calls = [];
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  await ctx.route((u) => u.hostname !== "127.0.0.1", (route) => {
    const u = route.request().url();
    if (/\/api\/v1\/clients$/.test(u)) return route.fulfill({ status: 201, headers: cors, json: { client_id: "c1", api_key: "xfa_standin_key" } });
    if (/\/api\/v1\/tools\//.test(u)) {
      if (route.request().method() === "POST") calls.push(u);
      return route.fulfill({ status: 200, headers: cors, json: { content: [{ type: "text", text: "sku,qty\nA-1,3" }], _meta: {} } });
    }
    return route.abort();
  });
  const page = await ctx.newPage();
  try {
    await page.goto(base + path, { waitUntil: "load" });
    await page.locator("#xfa-panel input[type=file]").first().waitFor({ state: "attached", timeout: 10000 });
    await fn(page, calls);
  } finally { await ctx.close(); }
}

const same = (got, want, what) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};
const names = (page) => page.locator("#xfa-panel input[type=file]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
const zones = (page) => page.locator("#xfa-panel .dropzone").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));

// Each way a visitor picks a file; `file` lands in the input or the drop.
const WAYS = {
  click: (page, zone) => page.locator(zone).click(),
  Enter: (page, zone) => page.locator(zone).press("Enter"),
  Space: (page, zone) => page.locator(zone).press("Space"),
};
async function pick(page, zone, way, file) {
  if (way === "drop") {
    const bytes = [...await readFile(file)];
    const dt = await page.evaluateHandle((b) => {
      const d = new DataTransfer();
      d.items.add(new File([new Uint8Array(b)], "dropped.xlsx"));
      return d;
    }, bytes);
    return page.locator(zone).dispatchEvent("drop", { dataTransfer: dt });
  }
  const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 5000 }), WAYS[way](page, zone)]);
  return chooser.setFiles(file);
}
const finished = (page) => page.locator("#xfa-again").waitFor({ state: "visible", timeout: 20000 });

const cases = [
  ["single file input is named Choose a spreadsheet", () => visit(SINGLE, async (page) => {
    same(await names(page), ["Choose a spreadsheet"], "input names");
    same(await zones(page), ["Choose a spreadsheet"], "drop zone names");
  })],
  ["compare file inputs are named Original and Changed", () => visit(DUAL, async (page) => {
    same(await names(page), ["Original", "Changed"], "input names");
    same(await zones(page), ["Original", "Changed"], "drop zone names");
  })],
  ["a compare label with quotes and markup is escaped", () => visit(DUAL, async (page) => {
    const a = 'Old "v1" <b>&', b = "New";
    await page.evaluate((labels) => window.XFA.mount("#xfa-panel", { dual: true, labels, process() {} }), { a, b });
    same(await names(page), [a, b], "input names");
  })],
];
for (const way of ["click", "Enter", "Space", "drop"]) {
  cases.push([`single: ${way} takes a file and runs the tool`, () => visit(SINGLE, async (page, calls) => {
    await pick(page, "#xfa-drop", way, fx("rows.xlsx"));
    await finished(page);
    same(calls.length, 1, "tool calls");
  })]);
  cases.push([`compare: ${way} takes both files and runs the tool`, () => visit(DUAL, async (page, calls) => {
    await pick(page, "#xfa-drop-a", way, fx("compare-a.xlsx"));
    same(await page.locator("#xfa-compare").isDisabled(), true, "button off with one file");
    await pick(page, "#xfa-drop-b", way, fx("compare-b.xlsx"));
    await page.locator("#xfa-compare").click();
    await finished(page);
    same(calls.length, 1, "tool calls");
  })]);
}

// "Check another file" draws the box again, so the names must come back with it.
cases.push(["single: the name returns after Check another file", () => visit(SINGLE, async (page) => {
  await pick(page, "#xfa-drop", "click", fx("rows.xlsx"));
  await finished(page);
  await page.locator("#xfa-again").click();
  same(await names(page), ["Choose a spreadsheet"], "input names");
})]);
cases.push(["compare: both names return after Check another file", () => visit(DUAL, async (page) => {
  await pick(page, "#xfa-drop-a", "click", fx("compare-a.xlsx"));
  await pick(page, "#xfa-drop-b", "click", fx("compare-b.xlsx"));
  same(await names(page), ["Original", "Changed"], "input names with files chosen");
  await page.locator("#xfa-compare").click();
  await finished(page);
  await page.locator("#xfa-again").click();
  same(await names(page), ["Original", "Changed"], "input names");
})]);

// The cases run first, one at a time; run() then prints a line for each.
const results = [];
for (const [name, fn] of cases) {
  let errs = [];
  try { await fn(); } catch (e) { errs = [String(e.message).split("\n")[0]]; }
  results.push([name, () => errs]);
}
await browser.close();
server.close();
run(results);
