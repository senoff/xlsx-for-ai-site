#!/usr/bin/env node
/* XLS-13945. The study page says only what data/results.json holds: numbers, table, worked example, method and data links. */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const SLUG = "research/big-excel-files-and-out-of-date-saved-numbers";
const URL_ = `https://xlsx-for-ai.dev/${SLUG}/`;
const DIR = join(ROOT, SLUG);
const H1 = "Big Excel files and out-of-date saved numbers";
const SECTIONS = ["key-findings", "why-it-matters", "out-of-date", "big-files", "method", "limits", "data"];
const REQUIRED = ["key-findings", "out-of-date", "big-files", "method", "limits", "data"];
const HEADS = ["Median", "Quickest run", "Longest run"];
const ACTIONS = ["upload", "list_sheets", "read_rows", "find", "total", "change_cell"];
const SCRIPTS = ["make_big_files.py", "pick_files.py", "run_check.py", "run_big_files.py", "build_page.py"];
const OGL = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/";

const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : "");
const page = () => read(join(DIR, "index.html"));
const results = () => { try { return JSON.parse(read(join(DIR, "data/results.json"))); } catch { return null; } };
const n = (v) => Number(v).toLocaleString("en-US");
const section = (html, id) => html.match(new RegExp(`<section id="${id}">([\\s\\S]*?)</section>`))?.[1] || "";
const plain = (h) => visibleText(h).replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
const need = (fn) => () => {
  const h = page(), r = results();
  if (!h) return [`${SLUG}/index.html is missing`];
  if (!r) return [`${SLUG}/data/results.json is missing or not JSON`];
  return fn(h, r);
};
// RFC 4180 rows, quoted fields included.
function csv(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  const head = rows.shift() || [];
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const mid = (r) => r.big_files.find((b) => b.rows === r.settings.rows_mid);
const pct = (r) => `${((100 * r.checks.stale) / r.checks.with_formulas).toFixed(1)}%`;
const whole = (r) => r.big_files.filter((b) => ACTIONS.every((a) => b.actions[a] && "median" in b.actions[a])).map((b) => b.rows);

run([
  ["1 title, one bare H1, canonical, description", need((h) => {
    const e = [];
    if (!h.includes(`<title>Big Excel files and out-of-date saved numbers: a study — xlsx-for-ai</title>`)) e.push("title");
    if (!h.includes(`<h1>${H1}</h1>`) || (h.match(/<h1\b/g) || []).length !== 1) e.push("h1");
    if (!h.includes(`<link rel="canonical" href="${URL_}">`)) e.push("canonical");
    const d = h.match(/<meta name="description" content="([^"]*)">/)?.[1] || "";
    if (d.length < 50 || d.length > 155) e.push(`description is ${d.length} characters`);
    return e;
  })],
  ["2 lede and key findings hold only numbers from results.json", need((h, r) => {
    const e = [], c = r.checks, m = mid(r);
    const lede = plain(h.match(/<p class="lede">([\s\S]*?)<\/p>/)?.[1] || "");
    const keys = plain(section(h, "key-findings"));
    const mb = (m.file_bytes / 1e6).toFixed(1), t = m.actions.read_rows.median?.toFixed(2);
    for (const want of [`Of ${n(c.with_formulas)} public UK government workbooks`, `${n(c.stale)} (${pct(r)}) had at least one saved number that did not match what our engine calculates from its formula.`,
      `On a ${n(m.rows)}-row workbook (${mb} MB), our hosted engine read the first ${n(r.settings.read_rows)} rows in a median of ${t} seconds.`])
      if (!lede.includes(want)) e.push(`lede lacks "${want}"`);
    for (const want of [`${n(c.stale)} of ${n(c.with_formulas)}`, pct(r), n(c.formulas_no_saved_numbers), n(c.manual_calc), ...(whole(r).length ? [n(Math.max(...whole(r)))] : [])])
      if (!keys.includes(want)) e.push(`key findings lack ${want}`);
    const allowed = new Set([c.with_formulas, c.stale, c.formulas_no_saved_numbers, c.manual_calc, r.settings.read_rows, ...r.big_files.map((b) => b.rows)].map(n));
    for (const x of [pct(r).slice(0, -1), mb, t]) allowed.add(x);
    const text = `${lede} ${keys}`.replaceAll(URL_, " ").replaceAll(r.run_date, " ");
    for (const got of text.match(/\d[\d,]*(\.\d+)?/g) || []) if (!allowed.has(got.replace(/,$/, ""))) e.push(`number ${got} is not from the results`);
    return e;
  })],
  ["3 big-file table: 3 sizes x 6 actions, fixed column heads, values from the results", need((h, r) => {
    const e = [], tables = section(h, "big-files").match(/<table[\s\S]*?<\/table>/g) || [];
    if (r.big_files.map((b) => b.rows).join() !== "50000,200000,1000000") e.push("results do not hold the 3 sizes");
    if (tables.length !== 3) return [...e, `expected 3 tables, found ${tables.length}`];
    r.big_files.forEach((b, i) => {
      const rows = [...tables[i].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => plain(c[1])));
      if (rows[0]?.slice(1).join("|") !== HEADS.join("|")) e.push(`heads of table ${i + 1}: ${rows[0]?.join("|")}`);
      if (rows.length !== 7) e.push(`table ${i + 1} has ${rows.length - 1} actions`);
      ACTIONS.forEach((a, j) => {
        const v = b.actions[a], got = rows[j + 1]?.slice(1) || [];
        const ok = v && "median" in v ? got.join("|") === [v.median, v.min, v.max].map((x) => x.toFixed(2)).join("|") : got.length === 1 && /^did not finish \(.+\)$/.test(got[0]);
        if (!ok) e.push(`${b.rows} ${a}: ${got.join("|")}`);
      });
    });
    return e;
  })],
  ["4 files.csv: one row per downloaded file, with sha256 and https source", need((h, r) => {
    const rows = csv(read(join(DIR, "data/files.csv"))), e = [];
    if (!rows.length || rows.length !== r.checks.files_downloaded) e.push(`${rows.length} rows, files_downloaded ${r.checks.files_downloaded}`);
    for (const x of rows) if (!/^[0-9a-f]{64}$/.test(x.sha256 || "") || !/^https:\/\//.test(x.source_address || "")) e.push(`bad row ${x.source_address}`);
    return e;
  })],
  ["5 sections in order, last updated, licence line", need((h, r) => {
    const e = [], at = SECTIONS.map((id) => h.indexOf(`<section id="${id}">`));
    for (const id of REQUIRED) if (!section(h, id)) e.push(`section ${id} missing`);
    if (at.some((x, i) => x >= 0 && i && x < at[i - 1])) e.push("sections out of order");
    if (!h.includes(`Last updated ${r.run_date}`)) e.push("no Last updated line");
    if (!plain(h).includes("Contains public sector information licensed under the Open Government Licence v3.0.")) e.push("no licence line");
    return e;
  })],
  ["6 and 12 worked example is a position, a cell and two numbers", need((h, r) => {
    const got = [...section(h, "out-of-date").matchAll(/<p class="example">([\s\S]*?)<\/p>/g)].map((m) => plain(m[1]));
    const x = r.example;
    if (!x) return got.length ? ["page shows an example the results do not hold"] : [];
    const e = [];
    if (got.length !== 1) return ["one example paragraph expected"];
    const m = got[0].match(/sheet (\d+), cell ([A-Z]+\d+): the saved number is (\S+) and our engine calculates (\S+?)\.$/);
    if (!m || Number(m[1]) !== x.sheet || m[2] !== x.cell || m[3] !== x.saved || m[4] !== x.recalculated) e.push(`example reads "${got[0]}"`);
    if (![x.saved, x.recalculated].every((v) => Number.isFinite(Number(v)))) e.push("example values are not numbers");
    if (Object.keys(x).sort().join() !== "cell,dataset,publisher,recalculated,saved,sheet,url") e.push("example holds other fields");
    return e;
  })],
  ["7 Dataset JSON-LD", need((h, r) => {
    const raw = h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] || "";
    let d; try { d = JSON.parse(raw); } catch { return ["JSON-LD does not parse"]; }
    return d["@type"] === "Dataset" && d.dateModified === r.run_date && d.distribution?.length === 2 && raw.includes('"@type": "Dataset"') ? [] : ["JSON-LD is not the Dataset for this run"];
  })],
  ["8 no library names, no comparison words", need((h, r) => {
    let t = plain(h);
    for (const own of r.example ? [r.example.publisher, r.example.dataset, r.example.url] : []) t = t.replaceAll(own.replace(/\s+/g, " ").trim(), " ");
    return [...t.matchAll(/haris-musa|negokaz|openpyxl|exceljs|sheetjs|pandas|\b(faster|fastest|slowest|best|better|nearly|almost)\b/gi)].map((m) => `page says "${m[0]}"`);
  })],
  ["9 /large-files/ links to the study and keeps its headings", () => {
    const h = read(join(ROOT, "large-files/index.html")), e = [];
    if (!h.includes(`<a href="/${SLUG}/">a published study</a>`)) e.push("no link to the study");
    for (const t of ["The limits", "If your file is over its limit", "Still stuck?"]) if (!h.includes(`<h2>${t}</h2>`)) e.push(`h2 "${t}" gone`);
    return e;
  }],
  ["10 no internal name in any published file; scripts take the agent name from XFA_AGENT", need(() => {
    const e = [], strict = /xls1|XLS-|epm|builder|work-3|NEEDLE-13473|datastash/i;
    // Catalog text (titles, publisher names, addresses) may hold everyday words such as "house builder".
    const data = /\bxls1\d{3}|\bXLS-\d|\bepm\b|epm-|work-3|NEEDLE-13473|datastash/i;
    for (const [f, re] of [["index.html", null], ["data/results.json", data], ["data/files.csv", data], ...SCRIPTS.map((s) => [`scripts/${s}`, strict])]) {
      const t = read(join(DIR, f));
      if (!t) { e.push(`${f} missing`); continue; }
      const ex = results()?.example;
      const body = f === "index.html" && ex ? [ex.publisher, ex.dataset, ex.url].reduce((a, v) => a.replaceAll(v, " "), t) : t;
      const m = body.match(re || strict);
      if (m) e.push(`${f} holds "${m[0]}"`);
      if (/run_(check|big_files)\.py/.test(f) && !t.includes("XFA_AGENT")) e.push(`${f} does not read XFA_AGENT`);
    }
    const dir = join(DIR, "scripts");
    const extra = existsSync(dir) ? readdirSync(dir).filter((s) => !SCRIPTS.includes(s)) : [];
    return [...e, ...extra.map((s) => `unlisted script ${s}`)];
  })],
  ["11 every file is OGL, and the page links the licence", need((h) => {
    const rows = csv(read(join(DIR, "data/files.csv")));
    const e = rows.filter((x) => !["uk-ogl", "OGL-UK-3.0"].includes(x.license_id)).map((x) => `licence ${x.license_id}: ${x.source_address}`);
    if (!rows.length) e.push("no rows");
    if (!h.includes(`href="${OGL}"`)) e.push("no OGL v3 link");
    return e;
  })],
]);
