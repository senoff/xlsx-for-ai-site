#!/usr/bin/env node
/*
 * x13973-broken-links-guides.test.mjs: XLS-13973 (the other five of XLS-13519).
 * Each of the other five broken-links guides answers its own question first, shows a real engine run, asks the questions
 * as headings and links to the tool. The tool script, hub and shell.css checks stay in x13519-broken-links-guides.test.mjs.
 * Engine lines and tool replies are copied from a run of the engine at e91bfa77 on small sample workbooks (12-28).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const DIR = "tools/fix-broken-links";
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&");
const plain = (s) => unescape(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

const froze = (...cells) => cells.map((c) => `source_deleted_freeze: xl/worksheets/sheet1.xml: ${c}: formula → cached value`);
const FROZE3 = froze("B2", "B3", "B4");
const MISSING_LINE = "linked cells turned into saved values: 1. Left as they were, because a saved value is missing: 1 (Main!B3). " +
  "They get their numbers from Budget 2026.xlsx, which should be in the same folder as this workbook. Put that file back there, or in Excel " +
  "choose Data > Workbook Links > More Commands (...) > Change source to point to where it is now. Then check that these cells show the " +
  "right values, save, and send it again.";
const NAME_LINE = '{"name":"TravelBudget","scope":"wb","formula":"[1]Plan!$B$4","current_status":"broken_unknown"}';
const RECORD = /still carried its record of the other file/;

// answer: what the top of the page must say. shows: lines in the run's code blocks. says: the limit the page must own up to.
// proof: the card's prod proof string.
const GUIDES = {
  "excel-links-broken-after-moving-to-sharepoint-or-a-shared-drive": {
    answer: [/Change source/, /last values Excel saved/],
    shows: ["https://contoso.sharepoint.com/sites/finance/Shared%20Documents/Budget%202026.xlsx", "70250 (still a formula)", ...FROZE3],
    says: [RECORD], proof: "contoso.sharepoint.com" },
  "ref-error-in-excel-after-removing-an-external-link-how-to-fix-it": {
    answer: [/keeps #REF!/, /restoring the formula/],
    shows: ["[1]Plan!#REF!", ...froze("B2", "B3")],
    says: [/errors included/], proof: "keeps <code>#REF!</code>" },
  "don-t-display-the-alert-and-don-t-update-automatic-links-what-this": {
    answer: [/removes no link/, /old values with no warning/],
    shows: [...FROZE3],
    says: [RECORD, /Startup Prompt/], proof: "Startup Prompt" },
  "i-received-a-spreadsheet-with-broken-links-i-don-t-understand-how-to": {
    answer: [/Don.t Update/, /ask the sender/],
    shows: ["left as it was (no saved value)", MISSING_LINE, ...froze("B2")],
    says: [], proof: "left as it was (no saved value)" },
  "this-workbook-contains-links-to-one-or-more-external-sources-that": {
    answer: [/do not update the links/, /not a virus scan/],
    shows: ["Named range TravelBudget", NAME_LINE, "(no actions)"],
    says: [/named range was still in the copy/, /changes cell formulas only/], proof: "(no actions)" },
};

const html = Object.fromEntries(Object.keys(GUIDES).map((s) => [s, read(DIR, s, "index.html")]));
const each = (fn) => () => Object.entries(GUIDES).flatMap(([s, g]) => fn(html[s], g).map((e) => `${s}: ${e}`));
const prose = (h) => h.match(/<div class="prose">([\s\S]*?)\n  <\/div>/)?.[1] ?? "";
const lede = (h) => plain(h.match(/<p class="lede">([\s\S]*?)<\/p>/)?.[1] ?? "");
const questions = (h) => [...prose(h).matchAll(/<h2>((?:(?!<\/h2>)[\s\S])*?\?)<\/h2>\s*<p>([\s\S]*?)<\/p>/g)]
  .map((m) => [plain(m[1]), plain(m[2])]).filter(([q]) => !/our engine/i.test(q));
const faq = (h) => JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]).mainEntity
  .map((e) => [plain(e.name), plain(e.acceptedAnswer.text)]);

const must = (where, text, ...w) => w.filter((x) => !text.includes(x)).map((x) => `${where} lacks "${x}"`);
const mustNot = (where, text, re) => (re.test(text) ? [`${where} says "${text.match(re)[0]}"`] : []);

run([
  ["each guide gives its own answer at the top", each((h, g) => g.answer.filter((re) => !re.test(lede(h))).map((re) => `top of page lacks ${re}`))],
  ["each guide's search description is the start of that answer", each((h) => {
    const d = [...h.matchAll(/<meta (?:name="description"|property="og:description"|name="twitter:description") content="([^"]*)"/g)].map((m) => plain(m[1]));
    const start = (d[0] ?? "").replace(/…$/, "");
    return d.length === 3 && new Set(d).size === 1 && start && d[0].length <= 156 && lede(h).startsWith(start) && !/Seeing this message/.test(d[0])
      ? [] : [`description "${(d[0] ?? "").slice(0, 60)}"`];
  })],
  ["each guide shows its engine run word for word", each((h, g) => {
    const code = [...prose(h).matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map((m) => unescape(m[1])).join("\n");
    return must("code blocks", code, ...g.shows);
  })],
  ["each guide says what the fix leaves behind", each((h, g) => g.says.filter((re) => !re.test(plain(prose(h)))).map((re) => `page lacks ${re}`))],
  ["each guide asks its questions as headings, the same ones its FAQ data carries", each((h) => {
    const q = questions(h);
    return q.length >= 3 && JSON.stringify(q) === JSON.stringify(faq(h)) ? [] : [`${q.length} question headings; FAQ data differs or too few`];
  })],
  ["each guide links to the tool in its text", each((h) => (prose(h).includes('href="/tools/fix-broken-links/"') ? [] : ["no tool link"]))],
  ["each guide carries the line the prod proof looks for", each((h, g) => must("page", h, g.proof))],
  ["no template text or overclaim is left on the five XLS-13973 guides", each((h) => mustNot("page", visibleText(h),
    /a stray character|a wrong delimiter|[Mm]ore specific than it looks|points at a specific problem|fully dereferencing/))],
]);
