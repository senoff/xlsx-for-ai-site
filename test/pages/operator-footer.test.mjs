#!/usr/bin/env node
/*
 * operator-footer.test.mjs — XLS-12034 (owner 12-06). Every xlsx-for-ai page names its operator
 * in the footer with one exact line, so a reviewer can match our legal name to the domain:
 *
 *   xlsx-for-ai is a product of Fremen Works LLC.
 *
 * (Fremen: F-R-E-M-E-N.) Which pages: every served .html page, found the way
 * scripts/validate-site.mjs finds them (whole tree, skipping dot dirs, node_modules, scripts,
 * test), minus the redirect stubs (meta http-equiv="refresh", the same test validate-site and
 * gen-sitemap use) and minus importable/** (the shop pages), which must NOT carry the line.
 *
 * Fails, naming the page, when a page:
 *   - lacks the line;
 *   - has it more than once;
 *   - has it outside a <footer> element;
 *   - is an importable/ page and has it at all;
 *   - misspells the name (the old a-for-e spelling, or "Freeman Works").
 * A self-check runs the rules on made-up pages first, so a checker that passes everything goes red.
 *
 * Run: node test/pages/operator-footer.test.mjs   (npm test runs it too). Exit 0 = pass, 1 = fail.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LINE = "xlsx-for-ai is a product of Fremen Works LLC.";
const SKIP_DIRS = new Set(["node_modules", "scripts", "test"]); // as validate-site.mjs

function findHtml(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".")) continue;
    const full = join(dir, name);
    let st;
    try { st = statSync(full); } catch { continue; }
    if (st.isDirectory()) {
      if (!SKIP_DIRS.has(name)) findHtml(full, out);
    } else if (name.endsWith(".html")) out.push(full);
  }
  return out;
}

const isRedirectStub = (html) => /<meta\b[^>]*\bhttp-equiv\s*=\s*["']refresh["']/i.test(html);

// Plain text: comments, scripts and styles gone, tags gone, common entities folded, whitespace collapsed.
function text(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    // a tag between a word and its full stop ("LLC</a>.") leaves a stray space
    .replace(/ \./g, ".");
}

const count = (hay, needle) => hay.split(needle).length - 1;

function footerHtml(html) {
  const out = [];
  const stripped = html.replace(/<!--[\s\S]*?-->/g, " ");
  for (const m of stripped.matchAll(/<footer\b[^>]*>([\s\S]*?)<\/footer\s*>/gi)) out.push(m[1]);
  return out;
}

// Problems for one page (empty = clean). page is the repo-relative path, used in every message.
export function footerProblems(page, html, { importable }) {
  const bad = [];
  const all = count(text(html), LINE);
  if (/Free?man\s+Works/i.test(html)) bad.push(`${page}: misspells the operator (it is "Fremen Works")`);
  if (importable) {
    if (all > 0) bad.push(`${page}: importable/ page carries the operator line (leave the shop pages untouched)`);
    return bad;
  }
  const inFooter = footerHtml(html).reduce((n, f) => n + count(text(f), LINE), 0);
  if (all === 0) bad.push(`${page}: lacks the operator line "${LINE}"`);
  if (all > 1) bad.push(`${page}: has the operator line ${all} times (want once)`);
  if (all > inFooter) bad.push(`${page}: has the operator line outside a <footer>`);
  return bad;
}

// ---- self-check: the rules must catch each failure on made-up pages ----------------------------
const page = (body) => `<!doctype html><html><head><title>t</title></head><body><h1>t</h1>${body}</body></html>`;
const SELF = [
  ["line in footer is clean", page(`<footer><p>${LINE}</p></footer>`), false, 0],
  ["line split by a link and newline is clean", page(`<footer>xlsx-for-ai is a product of\n  <a href="/">Fremen Works LLC</a>.</footer>`), false, 0],
  ["no line reddens", page(`<footer><p>other</p></footer>`), false, 1],
  ["line twice in footer reddens", page(`<footer><p>${LINE}</p><p>${LINE}</p></footer>`), false, 1],
  ["line outside footer reddens", page(`<main><p>${LINE}</p></main><footer></footer>`), false, 1],
  ["line only in a comment reddens", page(`<footer><!-- ${LINE} --></footer>`), false, 1],
  ["Freeman spelling reddens", page(`<footer><p>xlsx-for-ai is a product of Freeman Works LLC.</p></footer>`), false, 2],
  ["Freman spelling reddens", page(`<footer><p>xlsx-for-ai is a product of Freman Works LLC.</p></footer>`), false, 2],
  ["importable page without line is clean", page(`<footer><p>shop</p></footer>`), true, 0],
  ["importable page with line reddens", page(`<footer><p>${LINE}</p></footer>`), true, 1],
];
let selfBad = 0;
for (const [name, html, importable, want] of SELF) {
  const got = footerProblems("self", html, { importable }).length;
  if (got !== want) { selfBad++; console.error(`FAIL self-check "${name}": ${got} problem(s), want ${want}`); }
}
if (selfBad) process.exit(1);

// ---- the real pages -----------------------------------------------------------------------------
const failures = [];
let checked = 0, shop = 0, stubs = 0;
for (const full of findHtml(ROOT).sort()) {
  const rel = relative(ROOT, full).split(sep).join("/");
  const html = readFileSync(full, "utf8");
  const importable = rel.startsWith("importable/");
  if (!importable && isRedirectStub(html)) { stubs++; continue; }
  if (importable) shop++; else checked++;
  failures.push(...footerProblems(rel, html, { importable }));
}

if (checked === 0) {
  console.error("FAIL no pages found; refusing to report a green");
  process.exit(1);
}
if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f}`);
  console.error(`operator-footer: ${failures.length} failure(s) over ${checked} pages (+${shop} importable, ${stubs} redirect stubs skipped)`);
  process.exit(1);
}
console.log(`PASS ${checked} pages carry "${LINE}" once, in the footer; ${shop} importable pages do not; ${stubs} redirect stubs skipped`);
