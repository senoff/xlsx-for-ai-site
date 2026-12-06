#!/usr/bin/env node
/*
 * add-operator-footer.mjs — XLS-12034. Puts the operator line on the footer's copyright line of
 * every served page, so a reviewer can match our legal name to the domain:
 *
 *   xlsx-for-ai is a product of Freman Works LLC.
 *
 * Pages: the same walk as scripts/validate-site.mjs (whole tree, skipping dot dirs, node_modules,
 * scripts, test), minus redirect stubs and minus importable/** (the shop pages never carry it).
 * The line goes inside the footer's copyright <div> after a <br>, so it takes the footer's own
 * muted text style and the footer layout keeps the same number of blocks.
 *
 * Idempotent: a page that already carries the line is left alone; a clean re-run writes nothing.
 * Exits 1, naming the page, when an in-scope page has no footer copyright div to anchor on.
 * New pages from scripts/gen-gs-articles.py already carry the line (its FOOTER holds it).
 *
 * Usage: node scripts/add-operator-footer.mjs
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LINE = "xlsx-for-ai is a product of Freman Works LLC.";
const SKIP_DIRS = new Set(["node_modules", "scripts", "test"]);

function findHtml(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".")) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (!SKIP_DIRS.has(name)) findHtml(full, out);
    } else if (name.endsWith(".html")) out.push(full);
  }
  return out;
}

const isRedirectStub = (html) => /<meta\b[^>]*\bhttp-equiv\s*=\s*["']refresh["']/i.test(html);
// The copyright div inside the footer: <div>&copy; ...</div> or <div>© ...</div>.
const COPYRIGHT = /(<footer\b[^>]*>[\s\S]*?<div>(?:&copy;|©)[^<]*)(<\/div>)/i;

let changed = 0, already = 0;
const missing = [];
for (const full of findHtml(ROOT).sort()) {
  const rel = relative(ROOT, full).split(sep).join("/");
  if (rel.startsWith("importable/")) continue;
  const html = readFileSync(full, "utf8");
  if (isRedirectStub(html)) continue;
  if (html.includes(LINE)) { already++; continue; }
  if (!COPYRIGHT.test(html)) { missing.push(rel); continue; }
  writeFileSync(full, html.replace(COPYRIGHT, `$1<br>${LINE}$2`));
  changed++;
}
for (const m of missing) console.error(`FAIL ${m}: no footer copyright <div> to put the operator line on`);
console.log(`operator footer: ${changed} page(s) updated, ${already} already carry the line, ${missing.length} without an anchor`);
process.exit(missing.length ? 1 : 0);
