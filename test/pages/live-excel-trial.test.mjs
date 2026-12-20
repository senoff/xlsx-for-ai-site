#!/usr/bin/env node
/* XLS-12799: the Excel trial pane, run in a headless browser against a stand-in for Office.js.
 * Cases: write, undo, cell taken, busy cell, old Excel, not inside Excel. Plus: not linked, noindex, not in sitemap. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { ROOT } from "./site-text.mjs";

const html = readFileSync(join(ROOT, "live-excel-trial/index.html"), "utf8");
const fails = [];
const check = (name, ok, got) => { if (!ok) fails.push(`${name}: got ${JSON.stringify(got)}`); console.log(`${ok ? "ok  " : "FAIL"} ${name}`); };

// Stand-in for Office.js. It behaves like the real one where it matters: a range property read before it was
// loaded AND synced throws; a set write drops the loaded copy; set names and versions are compared the way Office does
// (1.2 is older than 1.20); focus() throws where ExcelApiDesktop 1.1 is missing; clear() with no argument also wipes formats.
const stub = `
window.__cell = window.__init ?? ""; window.__fmt = true; window.__runs = []; window.__selected = null; window.__focused = 0;
const max = window.__max ?? { ExcelApi: [1, 20], ExcelApiDesktop: [1, 1] };
const sup = (n, v) => { const m = max[n]; const [a, b] = String(v).split(".").map(Number); return !!m && (m[0] > a || (m[0] === a && m[1] >= b)); };
window.Office = { HostType: { Excel: "Excel" }, onReady: f => Promise.resolve(f({ host: window.__host ?? "Excel" })).then(() => {}),
  context: { requirements: { isSetSupported: sup } } };
window.__fail = [];
const hit = op => window.__fail.filter(e => e.op === op && ++e.c === (e.n ?? 1))[0];
const boom = op => Object.assign(new Error("injected " + op), { code: "Injected" });
window.Excel = { run: async (opts, fn) => {
  window.__runs.push(opts); if (window.__busy || hit("run")) { const e = new Error("busy"); e.code = "InvalidOperation"; throw e; }
  let pending = [], queue = [], snap = {};
  const need = k => { if (!(k in snap)) throw new Error("PropertyNotLoaded: " + k); return snap[k]; };
  const r = { load(p) { if (hit("load")) throw boom("load"); pending.push(...String(p).split(",").map(x => x.trim())); },
    select() { if (hit("select")) throw boom("select"); window.__selected = "C48"; },
    clear(arg) { if (hit("clear")) throw boom("clear"); queue.push(() => { window.__cell = ""; if (arg !== "Contents") window.__fmt = false; }); },
    get formulas() { return [[need("formulas")]]; },
    set formulas(v) { if (hit("set")) throw boom("set"); queue.push(() => { window.__cell = v[0][0]; }); delete snap.formulas; delete snap.values; },
    get values() { return [[need("values")]]; } };
  const now = { formulas: () => window.__cell, values: () => window.__cell.startsWith("=SUM") ? 1081 : window.__cell };
  const ctx = { sync: async () => {
      const bad = hit("sync"); if (bad && bad.mode !== "after") { if (bad.then) window.__cell = bad.then; throw boom("sync"); }
      queue.splice(0).forEach(f => f()); if (bad) { if (bad.then) window.__cell = bad.then; throw boom("sync"); }
      for (const k of pending) snap[k] = now[k](); pending = []; },
    workbook: { focus() { if (hit("focus")) throw boom("focus"); if (!sup("ExcelApiDesktop", "1.1")) throw new Error("ApiNotFound"); window.__focused++; },
      worksheets: { getActiveWorksheet: () => ({ getRange: () => r }) } } };
  return fn(ctx);
} };`;

const browser = await chromium.launch();
process.on("unhandledRejection", e => { console.error("FAIL (no answer in the pane): " + String(e.message).split("\n")[0]); process.exit(1); });
async function open(init) {
  const page = await browser.newPage(); page.setDefaultTimeout(3000);
  const sent = [];
  await page.route("**/*", route => {
    const u = route.request().url();
    if (u.includes("appsforoffice.microsoft.com")) return route.fulfill({ contentType: "text/javascript", body: stub });
    if (u === "https://pane.test/") return route.fulfill({ contentType: "text/html", body: html });
    sent.push(u); return route.abort();
  });
  await page.addInitScript(i => Object.assign(window, i), init);
  await page.goto("https://pane.test/");
  await page.waitForFunction(() => document.getElementById("out").textContent !== "Starting.");
  return { page, sent, text: () => page.textContent("#out") };
}

try {
let t = await open({});
await t.page.click("#w"); await t.page.waitForFunction(() => /Changed/.test(out.textContent));
let s = await t.text();
check("write: says what changed and the ms", /C48 was empty, now =SUM\(C2:C47\), which shows 1081\. Took \d+ ms/.test(s), s);
check("write: cell holds the formula and is selected", await t.page.evaluate(() => __cell === "=SUM(C2:C47)" && __selected === "C48"), 0);
check("write: one grouped run", await t.page.evaluate(() => __runs.length === 1 && __runs[0].mergeUndoGroup === true), 0);
await t.page.click("#u"); await t.page.waitForFunction(() => /Cleared/.test(out.textContent));
check("undo: cell empty again", await t.page.evaluate(() => __cell === ""), 0);
check("undo: grouped", await t.page.evaluate(() => __runs[1].mergeUndoGroup === true), 0);
check("nothing is requested beyond the page and Office.js", t.sent.length === 0, t.sent);
check("write and undo each returned focus to the sheet", await t.page.evaluate(() => __focused) === 2, 0);
check("formatting kept through write and undo (clear Contents only)", await t.page.evaluate(() => __fmt === true), 0);
check("no 'click a cell' advice when focus is returned", !/click any cell/.test(await t.text()), await t.text());

// undo refuses when the user changed the cell afterwards
await t.page.click("#w"); await t.page.waitForFunction(() => /Changed/.test(out.textContent));
await t.page.evaluate(() => { __cell = "7"; });
await t.page.click("#u"); await t.page.waitForFunction(() => /left it alone|left alone/.test(out.textContent));
check("undo: refuses after the cell was changed", await t.page.evaluate(() => __cell === "7"), 0);

t = await open({ __init: "=SUM(C2:C47)" });
await t.page.click("#u"); await t.page.waitForFunction(() => /not what I wrote/.test(out.textContent));
check("undo: a matching formula the pane did not write is left alone", await t.page.evaluate(() => __cell === "=SUM(C2:C47)"), await t.text());

t = await open({ __init: "hello" });
await t.page.click("#w"); await t.page.waitForFunction(() => /already holds/.test(out.textContent));
check("taken: says so and keeps the value", /C48 already holds hello/.test(await t.text()) && await t.page.evaluate(() => __cell === "hello"), await t.text());

t = await open({ __busy: true });
await t.page.click("#w"); await t.page.waitForFunction(() => /typing in a cell/.test(out.textContent));
check("busy: says what to do, cell untouched", /press Enter or Esc/.test(await t.text()) && await t.page.evaluate(() => __cell === ""), await t.text());

t = await open({ __max: { ExcelApi: [1, 19] } });
check("old Excel: says Undo button here", /older than .*ExcelApi 1\.20.*Undo button here/.test(await t.text()) && /click any cell first/.test(await t.text()), await t.text());
await t.page.click("#w"); await t.page.waitForFunction(() => /Changed/.test(out.textContent));
check("old Excel: run is not grouped and the reply says to use the button", await t.page.evaluate(() => __runs[0].mergeUndoGroup === false) && /Use the Undo button here/.test(await t.text()), await t.text());
check("old Excel: no focus call, says to click a cell then Cmd+Z", await t.page.evaluate(() => __focused === 0) && /click any cell first, then press Cmd\+Z/.test(await t.text()), await t.text());
await t.page.click("#u"); await t.page.waitForFunction(() => /Cleared/.test(out.textContent));
check("old Excel: undo works and also says to click a cell", await t.page.evaluate(() => __cell === "" && __focused === 0) && /click any cell first/.test(await t.text()), await t.text());

t = await open({ __max: { ExcelApi: [1, 20] } });
await t.page.click("#w"); await t.page.waitForFunction(() => /Changed/.test(out.textContent));
check("grouped undo but no desktop focus: works, says click a cell first", await t.page.evaluate(() => __focused === 0 && __runs[0].mergeUndoGroup === true) && /click any cell first/.test(await t.text()), await t.text());

// XLS-12799 round 2: make every Office call the pane makes throw, one at a time, for both buttons, and for the read-back too.
// The words must match what C48 really holds. "before" = Excel drops the queued write; "after" = it lands, then the call throws.
const F = "=SUM(C2:C47)", W = "Excel did not take", NC = /Nothing was changed/;
const cases = [];
for (const [name, f, ok] of [["run", [{ op: "run" }]], ["load", [{ op: "load" }]], ["sync 1", [{ op: "sync" }]], ["set formula", [{ op: "set" }]], ["select", [{ op: "select" }]],
  ["load values", [{ op: "load", n: 2 }]], ["sync 2 dropped", [{ op: "sync", n: 2 }]], ["sync 2 landed", [{ op: "sync", n: 2, mode: "after" }]],
  ["sync 2 dropped, user typed 9", [{ op: "sync", n: 2, then: "9" }]], ["focus", [{ op: "focus" }], true]]) cases.push({ b: "w", name, f, ok });
for (const [name, f, ok] of [["run", [{ op: "run" }]], ["load", [{ op: "load" }]], ["sync 1", [{ op: "sync" }]], ["clear", [{ op: "clear" }]], ["select", [{ op: "select" }]],
  ["sync 2 dropped", [{ op: "sync", n: 2 }]], ["sync 2 landed", [{ op: "sync", n: 2, mode: "after" }]], ["sync 2 dropped, user typed 9", [{ op: "sync", n: 2, then: "9" }]], ["focus", [{ op: "focus" }], true]]) cases.push({ b: "u", name, f, ok });
for (const b of ["w", "u"]) for (const [name, f] of [["run", [{ op: "run" }, { op: "run", n: 2 }]], ["set/clear", [{ op: b === "w" ? "set" : "clear" }, { op: "load", n: 2 }]],
  ["sync 2 landed", [{ op: "sync", n: 2, mode: "after" }, { op: "sync", n: 3 }]]]) cases.push({ b, name: name + " + read-back fails", f, noRead: true });
for (const c of cases) {
  const tag = `${c.b === "w" ? "write" : "undo"} fails at ${c.name}`;
  try {
    const t = await open({}); const p = t.page;
    if (c.b === "u") { await p.click("#w"); await p.waitForFunction(() => /Changed/.test(out.textContent)); }
    await p.evaluate(f => { window.__fail = f.map(e => ({ ...e, c: 0 })); out.textContent = "WAIT"; }, c.f);
    await p.click("#" + c.b); await p.waitForFunction(() => out.textContent !== "WAIT");
    const s = await t.text(), cell = await p.evaluate(() => __cell);
    let ok, why = "";
    if (c.ok) { ok = /Changed 1 cell|Cleared/.test(s) && /click any cell first, then press Cmd\+Z/.test(s) && !s.includes(W); why = "focus failure must not be an error"; }
    else if (c.noRead) { ok = /do not know/.test(s) && /look at C48/.test(s) && !NC.test(s) && !/is empty|holds/.test(s); why = "unreadable: say so, claim nothing"; }
    else { ok = (cell === "" ? /C48 is empty/.test(s) : cell === F ? /holds our total/.test(s) : s.includes("C48 holds " + cell)) && (!NC.test(s) || (c.b === "w" && cell === "")) && !/do not know/.test(s); why = "words match the cell (" + JSON.stringify(cell) + ")"; }
    check(`${tag}: ${why}`, ok, { cell, s });
  } catch (e) { check(`${tag}: pane answers`, false, String(e.message).split("\n")[0]); }
}

// XLS-12799 round 3: one failure must not make the pane forget what it wrote, nor clear a person's own value.
const press = async (page, b, f = []) => { await page.evaluate(f => { window.__fail = f.map(e => ({ ...e, c: 0 })); out.textContent = "WAIT"; }, f);
  await page.click("#" + b); await page.waitForFunction(() => out.textContent !== "WAIT"); return page.textContent("#out"); };
const again = [];
for (const [n, f] of [["run", [{ op: "run" }]], ["load", [{ op: "load" }]], ["sync 1", [{ op: "sync" }]], ["clear", [{ op: "clear" }]], ["select", [{ op: "select" }]], ["sync 2 dropped", [{ op: "sync", n: 2 }]]])
  again.push([`undo fails once at ${n}, then Undo works`, async p => { await press(p, "w"); await press(p, "u", f); await press(p, "u"); return [await p.evaluate(() => __cell), ""]; }]);
for (const [n, f] of [["sync 1", [{ op: "sync" }]], ["run", [{ op: "run" }]]])
  again.push([`second Write fails at ${n}, then Undo works`, async p => { await press(p, "w"); await press(p, "w", f); await press(p, "u"); return [await p.evaluate(() => __cell), ""]; }]);
again.push(["write lands, call fails, read-back fails, then Undo works", async p => { await press(p, "w", [{ op: "sync", n: 2, mode: "after" }, { op: "run", n: 2 }]); await press(p, "u"); return [await p.evaluate(() => __cell), ""]; }]);
again.push(["person typed 9 after a failed Undo: Undo leaves it", async p => { await press(p, "w"); await press(p, "u", [{ op: "sync", n: 2, then: "9" }]); await press(p, "u"); return [await p.evaluate(() => __cell), "9"]; }]);
again.push(["person's own value, failed Write: Undo leaves it", async p => { await p.evaluate(() => { __cell = "hello"; }); await press(p, "w", [{ op: "run" }]); await press(p, "u"); return [await p.evaluate(() => __cell), "hello"]; }]);
again.push(["person's own value typed during a failed Write: Undo leaves it", async p => { await press(p, "w", [{ op: "sync", n: 2, then: "9" }]); await press(p, "u"); return [await p.evaluate(() => __cell), "9"]; }]);
for (const [name, fn] of again) { try { const t = await open({}); const [got, want] = await fn(t.page); check(name, got === want, got); } catch (e) { check(name + ": pane answers", false, String(e.message).split("\n")[0]); } }

t = await open({ __host: "Word", __noExcel: true });
check("outside Excel: says to open it in Excel", /inside Excel/.test(await t.text()), await t.text());
} catch (e) { console.error("FAIL (no answer in the pane): " + String(e.message).split("\n")[0]); await browser.close(); process.exit(1); }
await browser.close();

// not linked, noindex, not in sitemap, no server link in the page
const pages = []; (function walk(d) { for (const n of readdirSync(d)) { if (["node_modules", ".git", "live-excel-trial"].includes(n)) continue; const p = join(d, n); statSync(p).isDirectory() ? walk(p) : /\.(html|xml|txt|js|mjs)$/.test(n) && pages.push(p); } })(ROOT);
const linked = pages.filter(p => !p.includes("/test/") && !p.includes("/scripts/") && /live-excel-trial/.test(readFileSync(p, "utf8")));
check("no other page links to it", linked.length === 0, linked);
check("noindex", /<meta name="robots" content="[^"]*noindex/.test(html), 0);
check("not in sitemap", !/live-excel-trial/.test(readFileSync(join(ROOT, "sitemap.xml"), "utf8")), 0);
check("no fetch, XHR, beacon or form in the page", !/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|<form|<img|<link/.test(html), 0);
if (fails.length) { console.error(fails.join("\n")); process.exit(1); }
