#!/usr/bin/env node
/*
 * x13943-compare-guides.test.mjs: XLS-13943 bite 1 (phase 6 refresh, cluster /tools/compare/).
 * Five compare guides lose the shared template text and each gives its own answer first, a new description that is the
 * start of that answer, a recorded run of the live engine's compare on a sample pair it offers for download, the
 * questions as headings (the same ones its FAQ data carries) and a link to the tool. Title and H1 stay.
 * Runs: xlsx_diff on api.xlsx-for-ai.dev, 2027-01-01, reply text in test/fixtures/x13943/.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const DIR = "tools/compare";
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&");
const plain = (s) => unescape(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const RUN_Q = "What did our engine do with a sample file?";

// run: fixture name (file A of the pair); b: file B; h1: unchanged heading; proof: the card's prod check string.
const GUIDES = {
  "find-names-that-are-in-one-list-but-not-the-other-excel": { run: "names-a", b: "names-b",
    h1: "Find names that are in one list but not the other (Excel)", proof: "=ISNA(MATCH(A2,List2!A:A,0))" },
  "find-duplicate-entries-across-two-excel-files": { run: "orders-a", b: "orders-b",
    h1: "Find duplicate entries across two Excel files", proof: "=ISNUMBER(MATCH(A2,Other!A:A,0))" },
  "find-rows-that-were-added-or-deleted-between-two-excel-files": { run: "stock-a", b: "stock-b",
    h1: "Find rows that were added or deleted between two Excel files", proof: "The two new rows come back as added cells" },
  "compare-two-sales-reports-in-excel": { run: "sales-a", b: "sales-b",
    h1: "Compare two sales reports in Excel", proof: "counts sheets with changes, not cells" },
  "find-what-changed-between-two-versions-of-a-spreadsheet": { run: "budget-v1", b: "budget-v2",
    h1: "Find what changed between two versions of a spreadsheet", proof: "Swap them and the new cells show as removed." },
};

const html = Object.fromEntries(Object.keys(GUIDES).map((s) => [s, read(DIR, s, "index.html")]));
const each = (fn) => () => Object.entries(GUIDES).flatMap(([s, g]) => fn(html[s], g, s).map((e) => `${s}: ${e}`));
const prose = (h) => h.match(/<div class="prose">([\s\S]*?)\n  <\/div>/)?.[1] ?? "";
const lede = (h) => plain(h.match(/<p class="lede">([\s\S]*?)<\/p>/)?.[1] ?? "");
const heads = (h) => [...prose(h).matchAll(/<h2>([\s\S]*?)<\/h2>\s*<p>([\s\S]*?)<\/p>/g)].map((m) => [plain(m[1]), plain(m[2])]);
const faq = (h) => JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]).mainEntity
  .map((e) => [plain(e.name), plain(e.acceptedAnswer.text)]);
const descs = (h) => [...h.matchAll(/<meta (?:name="description"|property="og:description"|name="twitter:description") content="([^"]*)"/g)].map((m) => plain(m[1]));

run([
  ["each guide's description is new, the same in all three tags, at most 156 characters and the start of its answer", each((h) => {
    const d = descs(h);
    return d.length === 3 && new Set(d).size === 1 && d[0].length <= 156 && lede(h).startsWith(d[0]) && !/hand it off/.test(d[0])
      ? [] : [`description "${(d[0] ?? "").slice(0, 60)}"`];
  })],
  ["each guide's answer at the top is new and its own", () => {
    const l = Object.values(html).map(lede);
    return [...(new Set(l).size === l.length ? [] : ["two guides share an answer"]),
      ...l.filter((x) => /straightforward way|hand it off/.test(x)).map((x) => `template lede "${x.slice(0, 50)}"`)];
  }],
  ["each guide shows its engine run word for word", each((h, g) => {
    const code = [...prose(h).matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map((m) => unescape(m[1]));
    const want = read("test/fixtures/x13943", `${g.run}.txt`).replace(/\n$/, "");
    return code.length === 1 && code[0] === want ? [] : ["engine run differs from its fixture"];
  })],
  ["each guide offers its sample pair for download, and both files are there", each((h, g, s) => [g.run, g.b].flatMap((f) => [
    ...(prose(h).includes(`href="/${DIR}/${s}/${f}.xlsx" download`) ? [] : [`no download link for ${f}.xlsx`]),
    ...(existsSync(join(ROOT, DIR, s, `${f}.xlsx`)) ? [] : [`${f}.xlsx missing`])]))],
  ["each guide asks its questions as headings, the same ones its FAQ data carries", each((h) => {
    const all = heads(h);
    const q = all.filter(([t]) => t !== RUN_Q);
    return all[0]?.[0] === RUN_Q && q.length >= 2 && q.every(([t]) => t.endsWith("?")) && JSON.stringify(q) === JSON.stringify(faq(h))
      ? [] : [`${q.length} question headings; first heading, a missing "?", or FAQ data differs`];
  })],
  ["each guide links to the tool in its text", each((h) => (prose(h).includes('href="/tools/compare/"') ? [] : ["no tool link"]))],
  ["each guide keeps its title and H1", each((h, g) => {
    const t = unescape(h.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? ""), h1 = unescape(h.match(/<h1>([\s\S]*?)<\/h1>/)?.[1] ?? "");
    return t === `${g.h1} | xlsx-for-ai` && h1 === g.h1 ? [] : [`title "${t}" / h1 "${h1}"`];
  })],
  ["each guide carries the line the prod check looks for", each((h, g) => (unescape(h).includes(g.proof) ? [] : [`lacks "${g.proof}"`]))],
  ["no template text is left on the five", each((h) => {
    const m = visibleText(h).match(/without fighting the spreadsheet|hand it off so you never|Once you've done it once, your agent|The short version/);
    return m ? [`says "${m[0]}"`] : [];
  })],
]);
