#!/usr/bin/env node
/*
 * validate-site.mjs — the MECHANICAL pre-merge gate for the static site.
 *
 * This is the graded surface xlsx-merge's door reads: it runs before merge, on
 * the PR's own tree, and needs no live deploy. It is deliberately NOT the DoD.
 * The DoD (dod-*.py / dod-page-walk.mjs) is a post-deploy live probe and proves
 * a tool actually ran; this proves the tree it is about to merge is not broken:
 *
 *   1. HTML structure — every page has a doctype, a single <html>/<head>/<title>
 *      and exactly one <h1>, and its <head>-critical tags are balanced. A page
 *      that lost its </head> or shipped two <h1>s is a RED here, not a surprise
 *      in production.
 *   2. Internal links resolve — every site-local href/src (root-relative or
 *      relative; external http(s)/mailto/tel/data/# are out of scope) points at
 *      a file that exists on disk, with "/foo/" resolved to foo/index.html.
 *   3. Referenced assets exist — the stylesheet/script/image a page pulls in
 *      must be present in the tree. (A stricter restatement of #2 for the tags
 *      whose absence silently breaks the page rather than a link.)
 *
 *   4. Retention wording (XLS-12686) — pages and scripts make no promise about
 *      what is stored, kept, deleted or discarded, or for how long, and none
 *      that the work stays in the browser; they may say the original file isn't
 *      changed. White space, entities and string joints are normalised first;
 *      only sentences about the visitor's file count. Applies to the page HTML
 *      and to every local script it loads.
 *
 *   5. Page information (XLS-13931) — an indexable page (not a redirect stub,
 *      not noindex) has exactly one non-blank meta description; no page's <head>
 *      ends early, has two canonicals or holds JSON-LD that does not parse.
 *   6. Duplicate descriptions (XLS-13931) — no two indexable pages share one,
 *      except those listed in known-duplicate-descriptions.json. An entry that
 *      is no longer true is an error, so the list only shrinks.
 *
 * Sitemap freshness is asserted by the workflow (regenerate + `git diff
 * --exit-code sitemap.xml`), not here, because gen-sitemap.mjs already owns that
 * logic and re-implementing it would be a second answer that can drift.
 *
 * Usage:  node scripts/validate-site.mjs            # validate the whole tree
 *         node scripts/validate-site.mjs --selftest # prove every check reddens
 *         node scripts/validate-site.mjs --prune-known # drop stale known duplicates (never adds)
 *
 * Exit 0 = clean · 1 = validation error(s) found · 2 = the runner itself failed
 * (bad args, no pages found — never a silent green).
 *
 * Falsifiability: --selftest runs each check against a page broken in exactly
 * the way that check must catch and requires each to redden. A validator that
 * cannot fail is not a gate.
 */
import { readdirSync, statSync, existsSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join, resolve, relative, extname, sep } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), ".."));

// Directories that are not part of the served page tree.
//
// This MUST stay a subset of what gen-sitemap.mjs skips (currently
// {node_modules, .git, scripts, logo}). A dir the sitemap generator walks but
// this validator skips is a page that ships in sitemap.xml yet is never
// structurally checked — clean-data/ and large-files/ each have a real served
// index.html the sitemap lists, so they are NOT skipped here. (.git/.github are
// already excluded by the leading-dot rule in findHtml; test/ holds no pages.)
const SKIP_DIRS = new Set(["node_modules", "scripts", "test"]);
const KNOWN = join(ROOT, "scripts", "known-duplicate-descriptions.json");

// ---------------------------------------------------------------------------
// Tree walk — every index.html plus any top-level *.html (index, privacy, etc.)
// ---------------------------------------------------------------------------
function findHtml(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".") && name !== ".") continue;
    const full = join(dir, name);
    let st;
    try { st = statSync(full); } catch { continue; }
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(name)) continue;
      findHtml(full, out);
    } else if (name.endsWith(".html")) {
      out.push(full);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Extraction helpers (regex, not a DOM — no dep, and enough for these checks).
// Attribute values are matched in single OR double quotes.
// ---------------------------------------------------------------------------
const ATTR = (tag, attr) =>
  new RegExp(`<${tag}\\b[^>]*?\\b${attr}\\s*=\\s*["']([^"']*)["']`, "gi");

function attrValues(html, tag, attr) {
  const re = ATTR(tag, attr);
  const out = [];
  let m;
  while ((m = re.exec(html)) !== null) out.push(m[1]);
  return out;
}

function countTag(html, tag) {
  const m = html.match(new RegExp(`<${tag}\\b`, "gi"));
  return m ? m.length : 0;
}

// The <head> inner HTML, or "" if there is no head. Used to count the document
// <title> without also counting a <title> inside an inline SVG in the body (SVG
// accessibility titles are legal and would otherwise false-red "expected 1
// <title>, found 2"). Absence of a head is reported by its own structural check.
function headSection(html) {
  const m = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
  return m ? m[1] : "";
}

// ---------------------------------------------------------------------------
// CHECK 1 — HTML structure
// ---------------------------------------------------------------------------
// A redirect stub (<meta http-equiv="refresh">) is a "Moved" page: valid doctype/
// head/title/body but deliberately no <h1> and no content. Holding it to the
// content-heading rule would be a guard stricter than the page it guards — a
// false red on every PR that merely touches the tree. It still gets the
// structural + link checks; only the single-<h1> content rule is waived.
function isRedirectStub(html) {
  return /<meta\b[^>]*\bhttp-equiv\s*=\s*["']refresh["']/i.test(html);
}

// XLS-13547: a raw " inside a quoted value ends it early and leaves junk attributes.
const HEAD_TAG = /<(?:meta|link)(?:\s+[a-z_:][-\w:.]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/iy;
function checkHeadTags(html, errs) {
  for (const m of html.matchAll(/<(?:meta|link)\b/gi)) {
    HEAD_TAG.lastIndex = m.index;
    if (!HEAD_TAG.test(html)) errs.push(`broken attribute quoting: ${html.slice(m.index, m.index + 90)}`);
  }
  const outside = html.replace(/<head\b[^>]*>[\s\S]*?<\/head>/i, "");
  if (/<meta\b[^>]*\bname=["']description["']|<link\b[^>]*\brel=["']canonical["']/i.test(outside))
    errs.push("description or canonical outside <head>");
}

function checkStructure(html, errs) {
  if (!/<!doctype html>/i.test(html)) errs.push("missing <!doctype html>");
  if (countTag(html, "html") !== 1) errs.push(`expected exactly 1 <html>, found ${countTag(html, "html")}`);
  if (countTag(html, "head") !== 1) errs.push(`expected exactly 1 <head>, found ${countTag(html, "head")}`);
  if (!/<\/head>/i.test(html)) errs.push("missing </head>");
  if (countTag(html, "body") !== 1) errs.push(`expected exactly 1 <body>, found ${countTag(html, "body")}`);
  if (!/<\/body>/i.test(html)) errs.push("missing </body>");
  const titles = countTag(headSection(html), "title");
  if (titles !== 1) errs.push(`expected exactly 1 <title> in <head>, found ${titles}`);
  if (!isRedirectStub(html)) {
    const h1 = countTag(html, "h1");
    if (h1 !== 1) errs.push(`expected exactly 1 <h1>, found ${h1}`);
  }
  checkHeadTags(html, errs);
}

// ---------------------------------------------------------------------------
// CHECK 2/3 — internal links + referenced assets resolve to a file on disk
// ---------------------------------------------------------------------------
function isExternal(url) {
  return /^(?:https?:)?\/\//i.test(url)   // http(s):// and protocol-relative //
    || /^(?:mailto:|tel:|data:|javascript:)/i.test(url)
    || url.startsWith("#")
    || url.trim() === "";
}

// Resolve a site-local URL to the file that must exist. Returns an absolute path
// or null if the URL is external / an anchor (not our concern).
function resolveLocal(url, pageFile, root = ROOT) {
  if (isExternal(url)) return null;
  let u = url.split("#")[0].split("?")[0];
  if (u === "") return null;
  // A link may percent-encode on-disk characters (e.g. "%20"); decode before the
  // existence check or a real file reads as missing (a false red). Malformed
  // escapes are left as-is rather than throwing.
  try { u = decodeURI(u); } catch { /* keep raw */ }
  const base = u.startsWith("/") ? root : dirname(pageFile);
  const rel = u.startsWith("/") ? u.slice(1) : u;
  let p = resolve(base, rel);
  // "/tools/" (or a dir with no extension) resolves to its index.html.
  if (u.endsWith("/")) return join(p, "index.html");
  return p;
}

function existsResolved(p) {
  if (existsSync(p)) {
    // A directory reference without a trailing slash still serves its index.html.
    try { if (statSync(p).isDirectory()) return existsSync(join(p, "index.html")); } catch { /* fallthrough */ }
    return true;
  }
  // Extensionless path that is really a directory index (e.g. "/tools/foo").
  if (!extname(p) && existsSync(join(p, "index.html"))) return true;
  // Extensionless path GH Pages serves via clean-URL routing as "<p>.html"
  // (e.g. a link to "/tools/convert" served by tools/convert.html). Adding this
  // only turns a would-be false red green — it never rejects a link that the
  // exact-path or directory-index branch already accepted.
  if (!extname(p) && existsSync(p + ".html")) return true;
  return false;
}

// Drop comment blocks and the BODIES of <script>/<style> (keeping the opening
// tags, so <script src> is still extracted) before scanning for links. Without
// this, a literal `href="..."` inside inline JS or a comment would be treated as
// a real link and could false-red. Same rule the DoD probe's NOISE_RE applies.
function stripNoise(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi, "$1$2")
    .replace(/(<style\b[^>]*>)[\s\S]*?(<\/style>)/gi, "$1$2");
}

function checkLinks(rawHtml, pageFile, errs, root = ROOT) {
  const html = stripNoise(rawHtml);
  const refs = [
    ...attrValues(html, "a", "href").map((u) => ["a href", u]),
    ...attrValues(html, "link", "href").map((u) => ["link href", u]),
    ...attrValues(html, "script", "src").map((u) => ["script src", u]),
    ...attrValues(html, "img", "src").map((u) => ["img src", u]),
  ];
  for (const [where, url] of refs) {
    const p = resolveLocal(url, pageFile, root);
    if (p === null) continue;              // external / anchor
    // A "../" chain can resolve ABOVE the site root. GitHub Pages cannot serve
    // anything outside the repo, so such a link is broken in production — but a
    // bare existence check would false-GREEN it if the escaped path happens to
    // exist on the CI runner's filesystem. Reject it as broken here, before the
    // filesystem is consulted at all.
    if (p !== root && !p.startsWith(root + sep)) {
      errs.push(`${where} "${url}" resolves outside the site root (${relative(ROOT, p)})`);
      continue;
    }
    if (!existsResolved(p)) errs.push(`${where} "${url}" -> ${relative(ROOT, p)} does not exist`);
  }
}

// ---------------------------------------------------------------------------
// CHECK 4 — retention wording (XLS-12686)
// ---------------------------------------------------------------------------
// Pages and scripts make NO promise about what is stored or for how long, and
// none that the work happens only in the browser. What may be said: the
// visitor's original is not changed. Only sentences about the visitor's file
// count, so "An .xlsx file never stores macros" and "Shopify reads the row and
// discards it" pass. Text is normalised first (comments out, inline tags and
// entities folded, white space and string-concatenation joints collapsed) so a
// wrapped line or a "&nbsp;" cannot hide a phrase.
const SUBJECT_FILE = String.raw`(?:your|the) (?:uploaded )?(?:files?|workbooks?|spreadsheets?|data|exports?|uploads?|originals?)`;
const RETENTION_BANNED = [
  [new RegExp(String.raw`\b(?:we|it|this tool|the tool|the page|nothing)\s+(?:never|do not|does not|don't|doesn't|did not|didn't)\s+(?:store|save|retain)\b(?!\s+workbooks\s+for debugging\b)`, "i"), "we never store"],
  [new RegExp(String.raw`\b${SUBJECT_FILE}\s+(?:(?:is|are|was|were|will be|gets?)\s+)?(?:never|not)\s+(?:stored|kept|saved|retained)\b(?!\s+as\s+text\b)`, "i"), "your file is never stored"],
  [/\bnever\s+(?:be\s+)?(?:changed|modified|touched|opened|run)(?:,?\s+(?:\w+,?\s+)?(?:or|and)\s+(?:never\s+)?)(?:stored|saved|kept)\b/i, "never changed or stored"],
  [/\bnothing(?: from [a-z' ]{2,30}?)?(?: (?:is|was|gets|ever|is ever|was ever))? (?:stored|saved)\b/i, "nothing stored"],
  [/\bin memory\b[^.!?]{0,60}\b(?:never stor(?:ed|es)|not stored|(?:then |and )?discard(?:ed|s))\b/i, "read in memory, never stored / discarded"],
  [new RegExp(String.raw`\bdiscard(?:s|ed)?\s+${SUBJECT_FILE}\b|\b${SUBJECT_FILE}\s+(?:is|are|was|were|gets?)\s+(?:\w+\s+)?discarded\b`, "i"), "discards your file"],
  [/\bwithin (?:the|an|one) hour\b/i, "within the hour"],
  [/\b(?:any|our) (?:temporary )?cop(?:y|ies)\b[^.!?]{0,40}\bdeleted\b/i, "any copy is deleted"],
  [/\bentirely\s+(?:in|inside)\s+(?:your|the)\s+browser\b/i, "entirely in your browser"],
  [/\b(?:files?|workbooks?|data|spreadsheets?|it|them)\s+never\s+leaves\s+(?:your|the)\s+(?:computer|device|browser|machine)\b|\bnothing\s+(?:ever\s+)?leaves\s+(?:your|the)\s+(?:computer|device|browser|machine)\b/i, "never leaves your computer"],
  [/\bfor free in your browser\b/i, "for free in your browser"],
  // XLS-12687: the installed package reads the file from disk and sends its bytes to our server, so no page may
  // say the work is local, that there is no upload, or that the file stays on the visitor's machine.
  [/\bno upload at all\b/i, "no upload at all"],
  [/\bno file ever leav(?:ing|es)\b/i, "no file ever leaving"],
  [/\bruns? locally\b/i, "Runs locally"],
  [/\bno upload,? no browser\b/i, "no upload, no browser"],
  [/\bskip the upload entirely\b/i, "skip the upload entirely"],
  [/\bnothing(?: is| gets| was| ever| is ever)? uploaded\b/i, "nothing is uploaded"],
  // "We don't keep your file" and "Your file is deleted after an hour" are retention promises like the rest.
  [new RegExp(String.raw`\b(?:we|it|this tool|the tool|the page|nothing)\s+(?:never|do not|does not|don't|doesn't|did not|didn't)\s+(?:keep|hold)\s+(?:any\s+|a\s+)?(?:cop(?:y|ies)\s+of\s+)?(?:(?:your|the)\s+)?(?:uploaded\s+)?(?:files?|workbooks?|spreadsheets?|data|exports?|uploads?|originals?)\b`, "i"), "we don't keep your file"],
  [new RegExp(String.raw`\b${SUBJECT_FILE}\s+(?:is|are|will be|gets?)\s+(?:\w+\s+)?(?:deleted|removed|erased)\s+(?:after|within)\s+(?:an?|one|1|the)\s+hour\b`, "i"), "your file is deleted after an hour"],
];

// Fold a page or script into one run of plain words.
function normaliseWording(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/?(?:b|i|em|strong|code|a|span|u|small|mark|abbr)\b[^>]*>/gi, "")
    .replace(/&nbsp;|&#160;|&#xa0;|\u00a0|\u202f/gi, " ")
    .replace(/&(?:rsquo|lsquo|#8217|#x2019|#39|apos);|[\u2018\u2019]/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .replace(/\\n/g, " ")
    .replace(/["']\s*\+\s*["']/g, "")
    .replace(/\s+/g, " ");
}

function checkRetentionWording(rawHtml, pageFile, errs, root = ROOT) {
  const sources = [["page", normaliseWording(rawHtml)]];
  for (const url of attrValues(stripNoise(rawHtml), "script", "src")) {
    const p = resolveLocal(url, pageFile, root);
    if (p === null || extname(p) !== ".js" || !existsSync(p)) continue;
    if (p !== root && !p.startsWith(root + sep)) continue;
    // Code comments are not public text: drop /* */ blocks and whole-line // comments.
    const code = readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
    sources.push([relative(root, p), normaliseWording(code)]);
  }
  for (const [where, text] of sources) {
    for (const [re, label] of RETENTION_BANNED) {
      const m = text.match(re);
      if (m) errs.push(`${where}: says "${m[0]}" (${label}); make no promise about storage, time or the browser. Say only that the original file isn't changed`);
    }
  }
}

// ---------------------------------------------------------------------------
// CHECK 5 — page information (XLS-13931)
// ---------------------------------------------------------------------------
const HEAD_ELEMENTS = new Set(["title", "meta", "link", "script", "style", "base", "noscript", "template"]);
// A whole tag, quoted values included, so a "<" or ">" inside a value is not markup.
const ANY_TAG = /<\/?([a-z][\w-]*)(?:"[^"]*"|'[^']*'|[^"'<>])*>/gi;

// Each value is read to its own closing quote, so an apostrophe does not cut it short.
function tagAttrs(tag) {
  const attrs = {};
  for (const m of tag.replace(/^<[\w-]+/, "").matchAll(/([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g))
    attrs[m[1].toLowerCase()] ??= m[2] ?? m[3] ?? m[4] ?? "";
  return attrs;
}

function tagsNamed(html, name) {
  return [...html.matchAll(ANY_TAG)]
    .filter((m) => m[0][1] !== "/" && m[1].toLowerCase() === name)
    .map((m) => tagAttrs(m[0]));
}

const NAMED_ENTITIES = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };
function decodeText(text) {
  return text
    .replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (whole, e) => {
      if (e[0] !== "#") return NAMED_ENTITIES[e.toLowerCase()];
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    })
    .replace(/\s+/g, " ")
    .trim();
}

// Returns the page's description when it is indexable and has exactly one, else null.
function checkPageInfo(rawHtml, errs) {
  const clean = stripNoise(rawHtml);
  // The bodies of these may hold anything without ending the head.
  const head = headSection(clean).replace(/(<(title|noscript|template)\b[^>]*>)[\s\S]*?(<\/\2>)/gi, "$1$3");

  const stray = [...head.matchAll(ANY_TAG)].find((m) => m[0][1] !== "/" && !HEAD_ELEMENTS.has(m[1].toLowerCase()));
  const text = head.replace(ANY_TAG, "").trim();
  if (stray) errs.push(`<head> ends early at ${stray[0].slice(0, 60)}`);
  else if (text) errs.push(`<head> ends early at the text "${text.slice(0, 60)}"`);

  const canonicals = tagsNamed(head, "link").filter((a) => (a.rel || "").toLowerCase() === "canonical").length;
  if (canonicals > 1) errs.push(`expected at most 1 canonical link, found ${canonicals}`);

  // From the raw page: stripNoise drops script bodies.
  for (const m of rawHtml.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if ((tagAttrs(m[1]).type || "").toLowerCase() !== "application/ld+json") continue;
    try { JSON.parse(m[2].trim()); } catch (e) { errs.push(`JSON-LD does not parse: ${e.message}`); }
  }

  if (isRedirectStub(clean)) return null;
  if (tagsNamed(clean, "meta").some((a) => (a.name || "").toLowerCase() === "robots" && /noindex/i.test(a.content || ""))) return null;
  const descriptions = tagsNamed(head, "meta").filter((a) => (a.name || "").toLowerCase() === "description");
  if (descriptions.length === 0) { errs.push("no meta description in <head>"); return null; }
  if (descriptions.length > 1) { errs.push(`expected 1 meta description, found ${descriptions.length} meta descriptions`); return null; }
  const description = decodeText(descriptions[0].content || "");
  if (!description) { errs.push("blank meta description"); return null; }
  return description;
}

// ---------------------------------------------------------------------------
// CHECK 6 — duplicate descriptions (XLS-13931)
// ---------------------------------------------------------------------------
// byText: description -> URLs of the indexable pages that have it. known: the same
// shape, the duplicates that existed when the check landed.
function checkDuplicates(byText, known) {
  const pageErrors = new Map();
  for (const [text, urls] of byText) {
    if (urls.length < 2) continue;
    const listed = new Set(Object.hasOwn(known, text) ? known[text] : []);
    const unlisted = urls.filter((u) => !listed.has(u));
    if (!unlisted.length) continue;
    const some = (list) => list.slice(0, 3).join(", ") + (list.length > 3 ? ` and ${list.length - 3} more` : "");
    for (const url of urls)
      pageErrors.set(url, `duplicate description, also on ${some(urls.filter((u) => u !== url))} (not listed as known: ${some(unlisted)})`);
  }
  const stale = [];
  for (const [text, urls] of Object.entries(known)) {
    const now = byText.get(text) || [];
    for (const url of urls) if (now.length < 2 || !now.includes(url)) stale.push({ text, url });
  }
  return { pageErrors, stale };
}

// A missing list is an empty one; a list that cannot be read is never a green.
function readKnown(file) {
  if (!existsSync(file)) return {};
  try {
    const known = JSON.parse(readFileSync(file, "utf8"));
    if (!known || Array.isArray(known) || typeof known !== "object" || !Object.values(known).every(Array.isArray))
      throw new Error('expected {"description": ["/url/", ...]}');
    return known;
  } catch (e) {
    console.error(`validate-site: cannot read ${relative(ROOT, file)}: ${e.message}`);
    process.exit(2);
  }
}

function writeKnown(file, known, stale) {
  const gone = new Set(stale.map(({ text, url }) => JSON.stringify([text, url])));
  const kept = Object.keys(known).sort()
    .map((text) => [text, [...new Set(known[text])].filter((url) => !gone.has(JSON.stringify([text, url]))).sort()])
    .filter(([, urls]) => urls.length);
  writeFileSync(file, JSON.stringify(Object.fromEntries(kept), null, 2) + "\n");
}

function pageUrl(file) {
  return "/" + relative(ROOT, file).split(sep).join("/").replace(/(^|\/)index\.html$/, "$1");
}

// ---------------------------------------------------------------------------
// Driver
// ---------------------------------------------------------------------------
function validateFile(file) {
  const html = readFileSync(file, "utf8");
  const errs = [];
  // Both checks run on the noise-stripped body so a structural tag written inside
  // a comment or a <script>/<style> string (e.g. `"<html>"` in inline JS, or an
  // example `<h1>` in a doc comment) is not counted as real markup. checkLinks
  // also strips internally; the second pass is idempotent.
  const clean = stripNoise(html);
  checkStructure(clean, errs);
  checkLinks(clean, file, errs);
  checkRetentionWording(html, file, errs);
  const description = checkPageInfo(html, errs);
  return { errs, description };
}

function runAll({ prune = false } = {}) {
  const files = findHtml(ROOT);
  if (files.length === 0) {
    console.error("validate-site: no .html pages found — refusing to report a green.");
    process.exit(2);
  }
  const pages = files.map((file) => ({ file, url: pageUrl(file), ...validateFile(file) }));
  const byText = new Map();
  for (const { url, description } of pages) {
    if (description === null) continue;
    if (!byText.has(description)) byText.set(description, []);
    byText.get(description).push(url);
  }
  let known = readKnown(KNOWN);
  if (prune) {
    writeKnown(KNOWN, known, checkDuplicates(byText, known).stale);
    known = readKnown(KNOWN);
  }
  const { pageErrors, stale } = checkDuplicates(byText, known);
  let bad = 0;
  for (const { file, url, errs } of pages) {
    if (pageErrors.has(url)) errs.push(pageErrors.get(url));
    if (errs.length) {
      bad++;
      console.error(`\n✗ ${relative(ROOT, file)}`);
      for (const e of errs) console.error(`    - ${e}`);
    }
  }
  if (stale.length) {
    console.error(`\n✗ ${relative(ROOT, KNOWN)}`);
    for (const { text, url } of stale) console.error(`    - stale entry ${url} for "${text.slice(0, 60)}"`);
    console.error("    run `node scripts/validate-site.mjs --prune-known` and commit the list");
  }
  console.log(`\nvalidate-site: ${files.length} page(s) scanned, ${bad} with errors.`);
  process.exit(bad || stale.length ? 1 : 0);
}

// ---------------------------------------------------------------------------
// Self-test — every check must redden on a page broken exactly for it.
// ---------------------------------------------------------------------------
function selftest() {
  // Hermetic: the self-test proves the validator's LOGIC, so it must not depend
  // on live repo assets (a PR that renames /tools/shell.css must red the real
  // pages, not the self-test). Fixtures live in an OS temp dir with RELATIVE
  // links resolved against a temp anchor page, and are removed at the end.
  const fix = mkdtempSync(join(tmpdir(), "validate-site-selftest-"));
  writeFileSync(join(fix, "shell.css"), "/* ok */");
  writeFileSync(join(fix, "shell.js"), "// ok");
  mkdirSync(join(fix, "sub"), { recursive: true });
  writeFileSync(join(fix, "sub", "index.html"), "<!doctype html><title>t</title><h1>t</h1>");
  // A real .html file reachable by its extensionless clean URL ("page2" -> page2.html).
  writeFileSync(join(fix, "page2.html"), "<!doctype html><title>t</title><h1>t</h1>");
  const anchorFile = join(fix, "index.html");

  const good = `<!doctype html><html lang="en"><head><title>ok</title>
    <link rel="stylesheet" href="shell.css"></head>
    <body><h1>ok</h1><a href="sub/">tools</a>
    <script src="shell.js"></script></body></html>`;

  const mutate = (fn) => { const errs = []; const clean = stripNoise(fn(good)); checkStructure(clean, errs); checkLinks(clean, anchorFile, errs, fix); checkRetentionWording(fn(good), anchorFile, errs, fix); return errs; };
  const cases = [
    ["good page is clean", () => good, 0],
    ["missing doctype", (h) => h.replace(/<!doctype html>/i, ""), 1],
    ["two <h1>", (h) => h.replace("</body>", "<h1>extra</h1></body>"), 1],
    ["missing </head>", (h) => h.replace("</head>", ""), 1],
    ["no title", (h) => h.replace(/<title>.*?<\/title>/i, ""), 1],
    ["dead relative href", (h) => h.replace('href="sub/"', 'href="sub/does-not-exist/"'), 1],
    ["dead asset src", (h) => h.replace('src="shell.js"', 'src="nope.js"'), 1],
    ["dead stylesheet", (h) => h.replace('href="shell.css"', 'href="nope.css"'), 1],
    // Exercises the ROOT-relative branch (u.startsWith("/") -> resolve against
    // ROOT). Hermetic: the inserted path cannot exist in the repo, so it reddens
    // regardless of tree contents.
    ["dead root-relative href", (h) => h.replace("</body>", '<a href="/no-such-dir-xyz123/">x</a></body>'), 1],
    // The redirect-stub exemption: a "Moved" page with no <h1> is clean...
    ["redirect stub without h1 is clean",
      () => `<!doctype html><html lang="en"><head><meta http-equiv="refresh" content="0; url=/x/"><title>Moved</title></head><body><a href="sub/">go</a></body></html>`, 0],
    // ...but the exemption must not leak: a NON-redirect page still needs its h1.
    ["non-redirect without h1 still reddens",
      () => good.replace("<h1>ok</h1>", ""), 1],
    // Noise strip: a dead link inside a <script> body or a comment is not a real
    // link and must not red.
    ["dead href inside <script> body is ignored",
      (h) => h.replace("</body>", '<script>var s = \'<a href="/no-such-xyz/">\';</script></body>'), 0],
    ["dead href inside comment is ignored",
      (h) => h.replace("</body>", '<!-- <a href="/no-such-xyz/">x</a> --></body>'), 0],
    // Clean-URL routing: an extensionless link to a real .html file is clean...
    ["extensionless link resolves to .html",
      (h) => h.replace('href="sub/"', 'href="page2"'), 0],
    // ...but the fallback must not green a link with no backing file at all.
    ["extensionless link with no .html still reddens",
      (h) => h.replace('href="sub/"', 'href="page404"'), 1],
    // A "../" chain that climbs above the site root is broken on GH Pages and
    // must red here, not silently pass on a filesystem hit outside the tree.
    ["link escaping site root reddens",
      (h) => h.replace('href="sub/"', 'href="../../escape-xyz/"'), 1],
    // Structure counts run on the stripped body: a structural tag written inside
    // a comment or a script string must not inflate the count (would false-red
    // "expected exactly 1" without the strip).
    ["<h1> inside a comment is not counted",
      (h) => h.replace("</body>", "<!-- <h1>doc example</h1> --></body>"), 0],
    ["<html> inside a script string is not counted",
      (h) => h.replace("</body>", '<script>var x = "<html>";</script></body>'), 0],
    // The document <title> is counted in <head> only: a legal <title> inside an
    // inline SVG in the body must not trip the "exactly 1 <title>" rule.
    ["<title> inside inline SVG in body is not counted",
      (h) => h.replace("<h1>ok</h1>", '<h1>ok</h1><svg aria-hidden="false"><title>icon</title></svg>'), 0],
    // CHECK 4 — retention wording (XLS-12686, round 2). Every banned promise reddens, however it is
    // wrapped; sentences that are not about the visitor's file stay clean.
    ["retention: 'never stored' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Free · your file is never stored</p>"), 1],
    ["retention: 'nothing stored' reddens (meta)",
      (h) => h.replace("</head>", '<meta name="description" content="Free, nothing stored."></head>'), 1],
    ["retention: 'Nothing is stored' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Nothing is stored.</p>"), 1],
    ["retention: 'then discarded' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Read in memory, then discarded.</p>"), 1],
    ["retention: 'never leaves your computer' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>The data never leaves your computer.</p>"), 1],
    ["retention: 'never leaves your machine' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>The data never leaves your machine.</p>"), 1],
    ["retention: 'entirely in your browser' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>We read it entirely in your browser.</p>"), 1],
    ["retention: 'entirely in the browser' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>It runs entirely in the browser.</p>"), 1],
    ["retention: 'never stored' split across two lines reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Your file is read in memory and\n        never\n        stored.</p>"), 1],
    ["retention: 'never&nbsp;stored' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Your file is never&nbsp;stored.</p>"), 1],
    ["retention: 'never stored' split by an inline tag reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Your file is <b>never</b> <code>stored</code>.</p>"), 1],
    ["retention: 'We never store your file' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>We never store your file.</p>"), 1],
    ["retention: 'We do not store your file' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>We do not store your file.</p>"), 1],
    ["retention: 'Your file is not stored' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Your file is not stored.</p>"), 1],
    ["retention: 'Nothing from your file was stored' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Nothing from your file was stored.</p>"), 1],
    ["retention: 'any temporary copy is deleted within the hour' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Any temporary copy is deleted within the hour.</p>"), 1],
    ["retention: 'within the hour' split across lines reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>It is gone within\n  the hour.</p>"), 1],
    ["retention: 'any copy is deleted' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Free, any copy is deleted soon.</p>"), 1],
    ["retention: 'never changed or stored' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Your original file is never changed or stored.</p>"), 1],
    ["retention: 'nothing is saved' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>It reads the file, nothing is saved.</p>"), 1],
    ["retention: 'in memory and discarded' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>It was read in memory and discarded.</p>"), 1],
    ["retention: 'for free in your browser' reddens",
      (h) => h.replace("<h1>ok</h1>", '<h1>ok</h1><script type="application/ld+json">{"description":"convert it for free in your browser"}</script>'), 1],
    ["retention: a banned promise in a loaded script reddens",
      (h) => { writeFileSync(join(fix, "bad.js"), 'var t = "Your file is processed in memory and never stored.";'); return h.replace('src="shell.js"', 'src="bad.js"'); }, 1],
    ["retention: a banned promise split by string concatenation in a script reddens",
      (h) => { writeFileSync(join(fix, "bad2.js"), 'var t = "Your file is read in memory, " +\n  "and never stored.";'); return h.replace('src="shell.js"', 'src="bad2.js"'); }, 1],
    ["retention: a banned phrase in a script comment is ignored",
      (h) => { writeFileSync(join(fix, "ok.js"), '// the file simply never stored a result\n/* never stored */\nvar t = "fine";'); return h.replace('src="shell.js"', 'src="ok.js"'); }, 0],
    ["retention: 'An .xlsx file never stores macros' is clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>An .xlsx file never stores macros.</p>"), 0],
    ["retention: 'leading zeros were never stored in the file' is clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>The leading zeros were never stored in the file.</p>"), 0],
    ["retention: 'Shopify reads the row and discards it' is clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Shopify reads the row and discards it.</p>"), 0],
    ["retention: 'empty or stored as plain values' is clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>A sheet that is empty or stored as plain values.</p>"), 0],
    ["retention: 'the local path never leaves your machine' is clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>The client sends bytes only; the local path never leaves your machine.</p>"), 0],
    ["retention: 'Shopify silently discarded every row' is clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Shopify processed the file and silently discarded every row.</p>"), 0],
    ["retention: 'nothing is kept' for a strict-privacy API request is clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Nothing is kept when the request carries the strict header.</p>"), 0],
    ["retention: 'Nothing leaves your computer' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Nothing ever leaves your computer.</p>"), 1],
    ["retention: unrelated 'stored as text' is clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Fix numbers stored as text.</p>"), 0],
    // XLS-12687: promises about uploading and local running. The package sends the file to our server.
    ["upload promise: 'no upload at all' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Want this inside your AI agent, on your own machine, with no upload at all?</p>"), 1],
    ["upload promise: 'no upload at all' split across lines reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>on your own machine, with no\n   upload\n   at all?</p>"), 1],
    ["upload promise: 'no file ever leaving it' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Do this on your own machine, with no file ever leaving it.</p>"), 1],
    ["upload promise: 'no file ever leaving' split by an inline tag reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>with <b>no</b> file&nbsp;<em>ever</em> leaving it.</p>"), 1],
    ["upload promise: 'no upload, no browser' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Your agent runs it on every file, no upload, no browser, right where the file is made.</p>"), 1],
    ["upload promise: 'Prefer to skip the upload entirely?' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Prefer to skip the upload\n  entirely? Install it.</p>"), 1],
    ["upload promise: 'Runs locally' reddens (meta)",
      (h) => h.replace("</head>", '<meta name="description" content="Clean messy data. Runs locally. Free."></head>'), 1],
    ["upload promise: 'Runs locally' reddens (heading)",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><h2>Runs locally, for your AI agent</h2>"), 1],
    ["upload promise: 'Runs locally' reddens (structured data)",
      (h) => h.replace("</head>", '<script type="application/ld+json">{"description":"It runs locally on your machine"}</script></head>'), 1],
    ["upload promise: 'Runs&#32;locally' as a numeric entity reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Runs&#32;locally. Free.</p>"), 1],
    ["upload promise: 'Runs locally' in a loaded script reddens",
      (h) => { writeFileSync(join(fix, "bad3.js"), 'var t = "Runs " +\n  "locally.";'); return h.replace('src="shell.js"', 'src="bad3.js"'); }, 1],
    ["upload promise: 'Nothing is uploaded to a website' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Nothing is uploaded to a website and you paste no API key.</p>"), 1],
    ["retention: 'We don't keep your file' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>We don't keep your file.</p>"), 1],
    ["retention: 'We don&rsquo;t keep your file' (entity) reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>We don&rsquo;t keep your file.</p>"), 1],
    ["retention: 'We do not keep copies of workbooks' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>We do not keep copies of workbooks.</p>"), 1],
    ["retention: 'Your file is deleted after an hour' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Your file is deleted after an hour.</p>"), 1],
    ["retention: 'Your file is deleted after\n an hour' split across lines reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Your file is deleted after\n   an hour.</p>"), 1],
    ["retention: 'The data is not saved as text' is clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>The data is not saved as text, so leading zeros survive.</p>"), 0],
    ["retention: 'We do not save workbooks for debugging' is clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>We do not save workbooks for debugging, whether a request fails or succeeds.</p>"), 0],
    ["retention: 'We never store your file, not even for debugging.' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>We never store your file, not even for debugging.</p>"), 1],
    ["retention: 'We do not save your workbook, for debugging or anything else.' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>We do not save your workbook, for debugging or anything else.</p>"), 1],
    ["retention: 'Your file is never saved as we only read it in memory.' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Your file is never saved as we only read it in memory.</p>"), 1],
    ["retention: 'Your workbook is not stored as a copy anywhere.' reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Your workbook is not stored as a copy anywhere.</p>"), 1],
    ["retention: 'We do not save workbooks.' (no debugging scope) still reddens",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>We do not save workbooks.</p>"), 1],
    ["upload wording: 'It sends the file to our server for you.' is clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Want to do this from your AI, without this page? It sends the file to our server for you.</p>"), 0],
    ["upload wording: 'the local path never leaves your machine' is still clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>The path on your computer is not sent. Free.</p>"), 0],
    ["retention: the true wording is clean",
      (h) => h.replace("<h1>ok</h1>", "<h1>ok</h1><p>Free · your original isn't changed. Your file isn't changed. It was read in memory.</p>"), 0],
    // XLS-13547: a raw " inside an attribute value ends it early; description and canonical belong in <head>.
    ["raw quote inside a meta value reddens",
      (h) => h.replace("</head>", '<meta name="description" content="the "x" error"></head>'), 1],
    ["&quot; inside a meta value is clean",
      (h) => h.replace("</head>", '<meta name="description" content="the &quot;x&quot; error"></head>'), 0],
    ["canonical outside <head> reddens",
      (h) => h.replace("</body>", '<link rel="canonical" href="sub/"></body>'), 1],
  ];
  // XLS-13931: these run on a page with a description of their own; `good` has none.
  const described = good.replace("</head>", '<meta name="description" content="A page."></head>');
  const inHead = (tag) => () => described.replace("</head>", `${tag}</head>`);
  const info = (fn) => () => { const errs = []; checkPageInfo(fn(), errs); return errs; };
  const ld = (body) => inHead(`<script type="application/ld+json">${body}</script>`);
  const canonical = '<link rel="canonical" href="sub/">';
  const listedText = (urls, known) => () => {
    const { pageErrors, stale } = checkDuplicates(new Map([["Same.", urls]]), known);
    return [...pageErrors.values(), ...stale];
  };
  const both = { "Same.": ["/a/", "/b/"] };
  const infoCases = [
    ["page info: one description is clean", info(() => described), 0],
    ["page info: no description reddens", info(() => good), 1],
    ["page info: blank description reddens", info(() => described.replace('content="A page."', 'content=" "')), 1],
    ["page info: a <div> in <head> reddens", info(inHead("<div></div>")), 1],
    ["page info: a <noscript> image in <head> is clean", info(inHead('<noscript><img src="x"></noscript>')), 0],
    ["page info: one canonical is clean", info(inHead(canonical)), 0],
    ["page info: two canonicals redden", info(inHead(canonical + canonical)), 1],
    ["page info: JSON-LD that parses is clean", info(ld('{"a":1}')), 0],
    ["page info: JSON-LD that does not parse reddens", info(ld('{"a":1,}')), 1],
    ["duplicates: an unlisted pair reddens", listedText(["/a/", "/b/"], {}), 1],
    ["duplicates: a listed pair is clean", listedText(["/a/", "/b/"], both), 0],
    ["duplicates: a third page with a listed text reddens", listedText(["/a/", "/b/", "/c/"], both), 1],
    ["duplicates: a stale URL reddens", listedText(["/a/", "/b/"], { "Same.": ["/a/", "/b/", "/gone/"] }), 1],
    ["duplicates: a group down to one page reddens", listedText(["/a/"], both), 1],
  ];
  let proven = 0, vacuous = 0, wrong = 0;
  try {
    const runs = [...cases.map(([name, fn, want]) => [name, () => mutate(fn), want]), ...infoCases];
    for (const [name, errors, wantAtLeast] of runs) {
      const n = errors().length;
      if (wantAtLeast === 0) {
        if (n === 0) { proven++; console.log(`  ✓ ${name}: clean as expected`); }
        else { wrong++; console.error(`  ✗ ${name}: expected clean, got ${n} error(s)`); }
      } else {
        if (n >= wantAtLeast) { proven++; console.log(`  ✓ ${name}: reddened (${n})`); }
        else { vacuous++; console.error(`  ✗ ${name}: expected >=1 error, got ${n} (VACUOUS)`); }
      }
    }
  } finally {
    rmSync(fix, { recursive: true, force: true });
  }
  console.log(`\nselftest: ${proven} proven / ${vacuous} vacuous / ${wrong} wrong.`);
  process.exit(vacuous || wrong ? 1 : 0);
}

const arg = process.argv[2];
if (arg === "--selftest") selftest();
else if (arg === "--prune-known") runAll({ prune: true });
else if (arg && arg !== "") { console.error(`validate-site: unknown arg "${arg}"`); process.exit(2); }
else runAll();
