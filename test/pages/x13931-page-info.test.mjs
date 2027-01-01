#!/usr/bin/env node
/* XLS-13931. The site check fails on broken page information and on a new duplicate meta description. */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, run } from "./site-text.mjs";

const LIST = "scripts/known-duplicate-descriptions.json";
const meta = (d) => `<meta name="description" content="${d}">`;
const page = (head, body = "") =>
  `<!doctype html><html lang="en"><head><title>t</title>${head}</head><body><h1>t</h1>${body}</body></html>\n`;
const SAME = "Two pages that say exactly the same thing.";

// A tiny site holding a copy of the validator: one page per key, plus the known list when given.
function site(pages, known) {
  const dir = mkdtempSync(join(tmpdir(), "x13931-"));
  mkdirSync(join(dir, "scripts"));
  copyFileSync(join(ROOT, "scripts/validate-site.mjs"), join(dir, "scripts/validate-site.mjs"));
  for (const [name, html] of Object.entries(pages)) {
    mkdirSync(join(dir, name), { recursive: true });
    writeFileSync(join(dir, name, "index.html"), html);
  }
  if (known) writeFileSync(join(dir, LIST), JSON.stringify(known, null, 2) + "\n");
  return dir;
}
function check(dir, ...args) {
  try {
    const out = execFileSync(process.execPath, [join(dir, "scripts/validate-site.mjs"), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { status: 0, out };
  } catch (e) {
    return { status: e.status, out: String(e.stdout) + String(e.stderr) };
  }
}
function expect(r, status, names = []) {
  const errs = r.status === status ? [] : [`exit ${r.status}, want ${status}: ${r.out.trim().slice(-300)}`];
  for (const n of names) if (!r.out.includes(n)) errs.push(`output does not name "${n}"`);
  return errs;
}
function once(pages, known, status, names) {
  const dir = site(pages, known);
  try { return expect(check(dir), status, names); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const good = page(meta("A page of its own.") + '<link rel="canonical" href="https://xlsx-for-ai.dev/good/">');
const red = (html, says) => () => once({ good, bad: html }, null, 1, ["bad/index.html", says]);
const pair = { a: page(meta(SAME)), b: page(meta(SAME)) };

function pruneErrors() {
  const dir = site(pair, { [SAME]: ["/a/", "/b/", "/gone/"], "A text no page has.": ["/a/"] });
  try {
    const errs = expect(check(dir), 1, ["known-duplicate-descriptions.json", "--prune-known", "/gone/"]);
    errs.push(...expect(check(dir, "--prune-known"), 0));
    errs.push(...expect(check(dir), 0));
    const list = existsSync(join(dir, LIST)) ? JSON.parse(readFileSync(join(dir, LIST), "utf8")) : null;
    if (JSON.stringify(list) !== JSON.stringify({ [SAME]: ["/a/", "/b/"] })) errs.push(`list after prune: ${JSON.stringify(list)}`);
    return errs;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
// --prune-known never adds: an unlisted pair stays red and stays out of the list.
function pruneAddsNothingErrors() {
  const dir = site(pair, {});
  try {
    const errs = expect(check(dir, "--prune-known"), 1, ["a/index.html", "b/index.html"]);
    const text = existsSync(join(dir, LIST)) ? readFileSync(join(dir, LIST), "utf8").trim() : "no file";
    if (text !== "{}") errs.push(`list gained: ${text}`);
    return errs;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

run([
  ["two clean pages pass", () => once({ good, other: page(meta("Another page.")) }, null, 0)],
  ["no description reddens", red(page(""), "no meta description")],
  ["blank description reddens", red(page(meta(" &#32; ")), "blank meta description")],
  ["two descriptions redden", red(page(meta("One.") + meta("Two.")), "2 meta descriptions")],
  ["a <div> in head reddens", red(page("<div>x</div>" + meta("Bad head.")), "<head> ends early")],
  ["text in head reddens", red(page("stray words" + meta("Bad head.")), "<head> ends early")],
  ["two canonicals redden", red(page(meta("Bad head.") + '<link rel="canonical" href="/good/"><link rel="canonical" href="/bad/">'), "canonical")],
  ["JSON-LD that does not parse reddens", red(page(meta("Bad data.") + '<script type="application/ld+json">{"a":1,}</script>'), "JSON-LD")],
  ["a copied description names both pages", () => once(pair, null, 1, ["a/index.html", "b/index.html", "duplicate description"])],
  ["the same text written with an entity is a copy", () => once({ a: page(meta("Read &amp; write.")), b: page(meta("Read &#38;\n write.")) }, null, 1, ["duplicate description"])],
  ["descriptions that differ after an apostrophe pass", () => once({ a: page(meta("Here's one answer.")), b: page(meta("Here's another answer.")) }, null, 0)],
  ["a listed pair passes", () => once(pair, { [SAME]: ["/a/", "/b/"] }, 0)],
  ["a third page with a listed text reddens", () => once({ ...pair, c: page(meta(SAME)) }, { [SAME]: ["/a/", "/b/"] }, 1, ["c/index.html", "/c/"])],
  ["a stale entry reddens and --prune-known removes it", pruneErrors],
  ["--prune-known adds nothing", pruneAddsNothingErrors],
  ["redirect stubs and noindex pages need no description", () => once({
    good,
    moved: '<!doctype html><html lang="en"><head><meta http-equiv="refresh" content="0; url=/good/"><title>Moved</title></head><body></body></html>\n',
    hidden: page('<meta name="robots" content="noindex">'),
  }, null, 0)],
  ["the real tree passes", () => expect(check(ROOT), 0)],
]);
