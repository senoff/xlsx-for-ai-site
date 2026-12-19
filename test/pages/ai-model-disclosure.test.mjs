#!/usr/bin/env node
/*
 * ai-model-disclosure.test.mjs — XLS-12687.
 *
 * Pages say when text from a visitor's file goes to an AI model, and stop saying the installed
 * package keeps the file on the machine (it sends the file to our server). Facts, read from the
 * server code on origin/main on 2026-12-19:
 *   - xlsx_redact (the call remove-personal-data and get-ready-safely make) sends the text of every cell
 *     that has a letter, every cell note and the column headings to Claude to find names and addresses unless the caller sends X-XFA-Privacy: strict.
 *   - Four Shopify import tools ask Claude to match columns: products, collections, redirects and
 *     product metafields. They send the headers plus a few sample values with the letters and numbers hidden. Inventory,
 *     variant metafields, the metafield safe re-import and fix-shopify-products never call a model.
 *
 * Run: node test/pages/ai-model-disclosure.test.mjs   (npm test runs it too). Exit 0 = pass, 1 = fail.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, findHtml, rel, visibleText, run } from "./site-text.mjs";

const read = (p) => readFileSync(join(ROOT, p), "utf8");
const text = (p) => visibleText(read(p));
const fold = (s) => s.replace(/&nbsp;/g, " ").replace(/&(?:rsquo|#39|#8217);|[\u2018\u2019]/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

const NAMES = "To find names and addresses, we send the text in your cells, notes and pictures to an AI model, Claude, made by Anthropic.";
const PERSONAL = "We find emails, phone numbers and ID numbers by their shape. " + NAMES + " It can miss some, so look over the safe copy before you share it.";
const MATCH = "To match your columns, we send the column headers, and a few sample values with the letters and numbers hidden, to an AI model, Claude, made by Anthropic.";
const SCRIPT_LINE = "Names and addresses can be missed. Look over the safe copy before you share it.";
const LINK = /<a\b[^>]*href="\/privacy\/"[^>]*>\s*What we send and keep\s*<\/a>/i;

const MODEL_PAGES = [
  "importable/bulk-upload-shopify-metafields/index.html",
  "importable/import-shopify-collections/index.html",
  "importable/import-shopify-products/index.html",
  "importable/import-shopify-redirects/index.html",
];
const NO_MODEL_PAGES = [
  "importable/fix-shopify-products/index.html",
  "importable/import-shopify-inventory/index.html",
  "importable/import-shopify-metafields/index.html",
  "importable/import-shopify-variant-metafields/index.html",
];

run([
  ["remove-personal-data and get-ready-safely say names and addresses go to an AI model, and link to /privacy/", () => {
    const errs = [];
    for (const p of ["tools/remove-personal-data/index.html", "tools/get-ready-safely/index.html"]) {
      const h = read(p);
      if (!text(p).includes(PERSONAL)) errs.push(`${p}: missing the names-and-addresses passage`);
      if (!LINK.test(h)) errs.push(`${p}: no "What we send and keep" link to /privacy/`);
      if (/pattern-based/i.test(h)) errs.push(`${p}: still says detection is pattern-based`);
    }
    for (const p of ["tools/remove-personal-data/page.js", "tools/get-ready-safely/page.js"]) {
      const j = fold(read(p));
      if (!j.includes(SCRIPT_LINE)) errs.push(`${p}: ledger line missing`);
      if (/aren't auto-detected/i.test(j)) errs.push(`${p}: still says names are not detected`);
    }
    return errs;
  }],
  ["upload-to-chatgpt page says it next to the upload button and in the FAQ answer", () => {
    const p = "tools/remove-personal-data/upload-to-chatgpt-without-leaking-data/index.html";
    const h = fold(read(p));
    const errs = [];
    const panelAt = h.indexOf('id="xfa-panel"');
    const visibleAt = h.indexOf(NAMES, panelAt);
    if (panelAt < 0 || visibleAt < 0 || visibleAt - panelAt > 600) errs.push(`${p}: sentence is not right after the upload panel`);
    if (!/"text":\s*"[^"]*To find names and addresses, we send the text in your cells, notes and pictures to an AI model, Claude, made by Anthropic\./.test(h)) errs.push(`${p}: FAQ answer lacks the sentence`);
    if (!LINK.test(read(p))) errs.push(`${p}: no "What we send and keep" link`);
    return errs;
  }],
  ["the four Shopify tools that ask an AI model to match columns say so, and link to /privacy/", () => {
    const errs = [];
    for (const p of MODEL_PAGES) {
      if (!text(p).includes(MATCH)) errs.push(`${p}: missing the column-matching sentence`);
      if (!LINK.test(read(p))) errs.push(`${p}: no "What we send and keep" link`);
    }
    return errs;
  }],
  ["the four Shopify tools that never call a model do not claim they do", () => {
    const errs = [];
    for (const p of NO_MODEL_PAGES) if (/AI model, Claude/.test(text(p))) errs.push(`${p}: says text goes to an AI model but the tool never calls one`);
    return errs;
  }],
  ["no page says the package runs on your machine with no upload; the install line says it sends the file", () => {
    const errs = [];
    const files = findHtml();
    let n = 0;
    for (const f of files) {
      const t = fold(readFileSync(f, "utf8"));
      if (/on your own machine, with no upload at all|with no file ever leaving it|Runs locally|can clean a workbook on your own machine|no upload, no browser|skip the upload entirely/i.test(t)) errs.push(`${rel(f)}: still promises local running`);
      if (t.includes("Want to do this from your AI, without this page?") || t.includes("Want to do these from your AI, without this page?")) {
        n++;
        if (!/without this page\? (?:Install|It sends)/.test(t) || !t.includes("It sends the file to our server for you.")) errs.push(`${rel(f)}: install line lacks "It sends the file to our server for you."`);
      }
    }
    if (n !== 24) errs.push(`expected the new install line on 24 pages, found ${n}`);
    return errs;
  }],
  ["tools index and clean-data say the file goes to our server", () => {
    const errs = [], ti = text("tools/index.html"), cd = text("clean-data/index.html");
    if (!ti.includes("to do any of this without opening a web page. It sends the file to our server for you.")) errs.push("tools/index.html: new sentence missing");
    if (!cd.includes("Works from your AI agent")) errs.push("clean-data: heading not reworded");
    if (!cd.includes("can clean a workbook for you. It sends the file to our server.")) errs.push("clean-data: paragraph does not say the file goes to our server");
    if (/within the hour|deleted within/i.test(cd)) errs.push("clean-data: promises a deletion time");
    if (!/You sign in with Google once/.test(cd)) errs.push("clean-data: sign-in sentence dropped, but the package still needs sign-in (4.3.3)");
    return errs;
  }],
  ["privacy page: no offline fallback, debugging wording, sample values", () => {
    const errs = [], t = text("privacy/index.html");
    if (/offline fallback/i.test(t)) errs.push("still mentions an offline fallback");
    if (/We do not keep copies of workbooks/.test(t)) errs.push("old no-capture sentence is back");
    if (!t.includes("We do not save workbooks for debugging, whether a request fails or succeeds.")) errs.push("debugging sentence missing");
    if (!/send the column headers and, from the columns we can't match ourselves, a few sample values with the letters and numbers hidden, to match columns/.test(t)) errs.push('"a few sample values" wording missing');
    if (/masked sample/i.test(t)) errs.push('"masked samples" is back');
    if (/short (?:pieces|candidate)/i.test(t)) errs.push("still says short pieces / short candidate text");
    if (!t.includes("the text in cells, notes and pictures, and the column headings")) errs.push("privacy page does not say the text in cells, notes and pictures, and the column headings, are sent");
    if (/only the part of the file that job needs|When part of a file goes/i.test(t)) errs.push("still says only part of the file goes to the AI model");
    if (!t.includes("When text from a file goes to an AI model.")) errs.push("AI-model heading not reworded");
    if (/non-fallback/i.test(t)) errs.push("still says non-fallback");
    if (!/travel to our server for every tool call/.test(t)) errs.push('"for every tool call" missing');
    return errs;
  }],
  ["no page says what goes to the AI model is short or small", () => {
    const errs = [];
    for (const f of findHtml()) {
      const t = fold(readFileSync(f, "utf8")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
      if (/short (?:pieces|candidate|strings?|snippets?)|small (?:pieces|snippets?) of text/i.test(t)) errs.push(`${rel(f)}: calls what goes to the AI model short or small`);
    }
    return errs;
  }],
  ["filter-rows and open-excel say what really happens", () => {
    const errs = [];
    if (/nothing was sent to the server yet/i.test(read("tools/filter-rows/page.js"))) errs.push("filter-rows still says nothing was sent");
    const t = text("tools/convert-excel-to-csv/open-excel-without-microsoft-office/index.html");
    if (!t.includes("We convert the first sheet")) errs.push("open-excel does not say it converts the first sheet");
    if (/You pick which sheet|pick the one you want to convert/i.test(t + read("tools/convert-excel-to-csv/open-excel-without-microsoft-office/index.html"))) errs.push("open-excel still says you pick the sheet");
    return errs;
  }],
]);
