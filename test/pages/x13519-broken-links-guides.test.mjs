#!/usr/bin/env node
/*
 * x13519-broken-links-guides.test.mjs: XLS-13519 (with XLS-12760).
 * Each of the ten broken-links guides answers its own question first, shows a real engine run, asks the questions
 * as headings and links to the tool; the tool's page script says only what it did.
 * Engine lines and tool replies are copied from a run of the engine at e91bfa77 on small sample workbooks (12-28).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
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
const RULES = ["[1]Plan!$B$2", "[1]Plan!$A$2:$A$4"];
const RECORD = /still carried its record of the other file/;

// answer: what the top of the page must say. shows: lines in the run's code blocks. says: the limit the page must own up to.
// proof: the card's prod proof string.
const GUIDES = {
  "excel-links-broken-after-moving-to-sharepoint-or-a-shared-drive": {
    answer: [/Change source/, /last values Excel saved/],
    shows: ["https://contoso.sharepoint.com/sites/finance/Shared%20Documents/Budget%202026.xlsx", "70250 (still a formula)", ...FROZE3],
    says: [RECORD], proof: "contoso.sharepoint.com" },
  "can-t-break-links-in-excel-button-works-but-link-comes-back": {
    answer: [/named range/, /conditional formatting/, /data validation/],
    shows: ["Named range TravelBudget", ...RULES, ...FROZE3],
    says: [/does not remove names or rules/], proof: "Named range TravelBudget" },
  "excel-break-links-button-is-greyed-out-how-to-fix-it": {
    answer: [/a protected sheet or workbook/, /Unprotect/],
    shows: ["70250 (still a formula)", ...FROZE3],
    says: [/sheet was still protected/, RECORD], proof: "a protected sheet or workbook" },
  "this-workbook-contains-links-to-other-data-sources-how-to-find-where": {
    answer: [/Ctrl\+F/, /Name Manager/],
    shows: ["Main!B4", NAME_LINE, ...RULES],
    says: [/did not list the formatting rule or the validation list/, /does not show named ranges, rules or charts/], proof: "Data validation list" },
  "source-file-was-moved-or-deleted-how-to-fix-broken-excel-links": {
    answer: [/Change source/, /last values Excel saved/],
    shows: ["file:///C:\\Finance\\2025\\Budget%202026.xlsx", MISSING_LINE, ...FROZE3],
    says: [RECORD], proof: "a saved value is missing" },
  "convert-excel-external-links-to-values-keep-the-numbers-remove-the": {
    answer: [/save a copy/, /Break links/],
    shows: ["70250 (still a formula)", ...FROZE3],
    says: [RECORD, /does not remove named ranges/, /whole column/, /OFFSET or INDIRECT/, /no saved value/], proof: "70250 (still a formula)" },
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

// The page script, run as the browser runs it: it mounts on the shared shell and is handed the two tool replies.
const textOf = (v) => (typeof v === "string" ? v : Array.isArray(v) ? v.map(textOf).join("")
  : v && typeof v === "object" ? textOf(v.code ?? v.b ?? "") : String(v ?? ""));
async function tool(refs, actions) {
  let mounted;
  vm.runInNewContext(read(DIR, "page.js"), { window: { XFA: { mount: (_, o) => { mounted = o; } } } });
  const out = await mounted.process("AA==", { filename: "s.xlsx", step: () => {}, runTool: async (name) => (name === "xlsx_healer_diagnose"
    ? { _meta: { diagnostic: { references: refs } } } : { _meta: { cure_actions_taken: actions, file_b64: "AA==" } }) });
  const findings = out.findings.map((f) => `${f.cell} ${textOf(f.why)}`).join("\n");
  const did = out.ledger.did.map(textOf).join("\n");
  const kept = out.ledger.kept.map(textOf).join("\n");
  const count = Object.fromEntries(out.summary.map((x) => [x.l.replace(/^cells? /, ""), x.n]));
  return { ...out, findingText: findings, did, kept, count, all: [out.heading, findings, did, kept, out.empty ?? ""].join("\n") };
}
const ref = (cells, source = "Budget%202026.xlsx") => ({ source_path: source, current_status: "broken_unknown", cached_value: "48200",
  consumer_locations: cells.map((c) => ({ sheet_name: "Main", cell_ref: c })) });
const frozen = await tool([ref(["B2", "B3", "B4"])], FROZE3);
const unused = await tool([ref([])], []);
const range = await tool([ref(["A2"])], ["make_standalone: complex ref hl-18a1bc28-a3d3-4608-96ba-9d51027587e3 (entire_column_reference) left unchanged; user decision required"]);
const partly = await tool([ref(["B2", "B3"])], [`source_deleted_freeze: ${MISSING_LINE}`, ...froze("B2")]);
const badName = await tool([ref(["B2"], "Sales%ZZ.xlsx")], froze("B2"));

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
  ["no template text or overclaim is left on the ten", each((h) => mustNot("page", visibleText(h),
    /a stray character|a wrong delimiter|[Mm]ore specific than it looks|points at a specific problem|fully dereferencing/))],
  ["the run's long lines wrap on a narrow screen", () =>
    (/\.prose pre\s*\{[^}]*white-space:\s*pre-wrap/.test(read("tools/shell.css")) ? [] : ["shell.css: no wrapping .prose pre rule"])],
  ["the broken-links page no longer says the file stops depending on the other one", () => {
    const h = visibleText(read(DIR, "index.html"));
    return [...mustNot("page", h, /no longer depends on a file/), ...must("page", h, "Named ranges and formatting or validation rules")];
  }],
  ["tool: every cell turned into a value is still reported as frozen, with a copy to download", () => [
    ...must("findings", frozen.findingText, "Budget 2026.xlsx", "froze"), ...(frozen.count.frozen === 3 ? [] : [`frozen count ${frozen.count.frozen}`]),
    ...(frozen.download ? [] : ["no download"]), ...must("kept", frozen.kept, "no longer auto-update")]],
  ["tool: a link no cell uses is not called too complex or frozen", () => [
    ...mustNot("result", unused.all, /too complex|froze|large range|dynamic formula|no longer (try to )?auto-update/i),
    ...must("result", unused.all, "No cell formula uses", "Budget 2026.xlsx"), ...(unused.download ? ["offers a download"] : [])]],
  ["tool: a large range is left, in plain words", () => [
    ...mustNot("result", range.all, /too complex|froze|hl-18a1bc28|entire_column|no longer (try to )?auto-update/i),
    ...must("result", range.all, "large range", "Budget 2026.xlsx"), ...must("empty", range.empty ?? "", "large range"),
    ...(range.count["left as-is"] === 1 && !range.download ? [] : ["wrong left count or a download"])]],
  ["tool: a missing saved value is told in the server's words", () => [
    ...must("ledger", partly.did, MISSING_LINE, "1 cell"), ...mustNot("result", partly.all, /too complex|We froze|source_deleted_freeze/i), ...mustNot("findings", partly.findingText, /froze/i),
    ...must("findings", partly.findingText, "Budget 2026.xlsx", "Main!B3"),
    ...(partly.count.frozen === 1 && partly.count["left as-is"] === 1 && partly.download ? [] : ["wrong counts or no download"])]],
  ["tool: a file name is shown decoded, and a bad escape as written", () => [
    ...must("findings", frozen.findingText, "Budget 2026.xlsx"), ...mustNot("findings", frozen.findingText, /%20/),
    ...must("findings", badName.findingText, "Sales%ZZ.xlsx")]],
  ["tool: the script carries the line the prod proof looks for", () => must("page.js", read(DIR, "page.js"), "No cell formula uses it")],
]);
