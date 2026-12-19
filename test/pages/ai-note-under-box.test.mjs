#!/usr/bin/env node
/*
 * ai-note-under-box.test.mjs — XLS-12692.
 *
 * Every page that draws the upload box for a tool that sends text from the file to an AI model says so
 * right under the box, from the shared script (tools/shell.js, cfg.aiNote) with one line per tool in the
 * tool's own page.js, so 111 guide pages need no edit. Facts, read from the server code on origin/main on
 * 2026-12-19: xlsx_redact sends the text of cells, notes and pictures to Claude; the Shopify products, collections
 * and redirects importers send the column headers and a few sample values with the letters and numbers hidden; the other tools never call a model.
 * Also checks the small wording items on the same card. Run: node test/pages/ai-note-under-box.test.mjs
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { ROOT, findHtml, rel, visibleText, run } from "./site-text.mjs";

const read = (p) => readFileSync(join(ROOT, p), "utf8");
const fold = (s) => s.replace(/&nbsp;/g, " ").replace(/&(?:rsquo|#39|#8217);|[\u2018\u2019]/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

const NAMES = "To find names and addresses, we send the text in your cells, notes and pictures to an AI model, Claude, made by Anthropic.";
const MATCH = "To match your columns, we send the column headers, and a few sample values with the letters and numbers hidden, to an AI model, Claude, made by Anthropic.";
const ANY = "Some tools here send text from your file to an AI model, Claude, made by Anthropic, to find names and addresses or to match columns.";
const NOTE_BY_PAGEJS = {
  "tools/remove-personal-data/page.js": NAMES,
  "tools/get-ready-safely/page.js": NAMES,
  "importable/import-shopify-products/page.js": MATCH,
  "importable/import-shopify-collections/page.js": MATCH,
  "importable/import-shopify-redirects/page.js": MATCH,
  "importable/bulk-upload-shopify-metafields/page.js": MATCH,
  "tools/run-any-tool/page.js": ANY,
};

// A page.js path is the last /...page.js script an HTML page loads.
function pageJsOf(html) {
  const srcs = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]).filter((s) => /\/page\.js$/.test(s));
  return srcs.length ? srcs[srcs.length - 1].replace(/^\//, "") : null;
}
const boxPages = () => findHtml().map((f) => [rel(f), readFileSync(f, "utf8")]).filter(([, h]) => h.includes('id="xfa-panel"'));

// Run shell.js against a stub page and return what mount() draws in the idle state.
function drawIdle(cfg, { nextSiblingText = "", nextTag = "P" } = {}) {
  const drop = { querySelector: () => ({ addEventListener() {}, click() {} }), addEventListener() {}, classList: { add() {}, remove() {} } };
  const panel = {
    innerHTML: "",
    querySelector: () => drop,
    querySelectorAll: () => [],
    closest: (sel) => (sel === ".tool" ? { nextElementSibling: { textContent: nextSiblingText, tagName: nextTag } } : null),
    addEventListener() {},
  };
  const doc = {
    readyState: "complete", body: {}, querySelector: (s) => (s === "#xfa-panel" ? panel : null),
    getElementById: () => null, addEventListener() {}, createElement: () => ({ style: {}, setAttribute() {} }),
  };
  const win = {};
  const ctx = vm.createContext({ window: win, document: doc, console, setTimeout, clearTimeout, fetch: () => Promise.reject(new Error("no network")), localStorage: { getItem: () => null, setItem() {} }, URL, Blob, atob, btoa });
  ctx.self = ctx.globalThis = ctx;
  vm.runInContext(read("tools/shell.js"), ctx, { filename: "shell.js" });
  win.XFA.mount("#xfa-panel", cfg);
  return panel.innerHTML;
}

// Run a tool's page.js against a stub XFA and hand back the cfg it mounts.
function mountedCfg(pageJs) {
  let cfg = null;
  const ctx = vm.createContext({ window: { XFA: { mount: (_s, c) => { cfg = c; }, esc: (s) => s }, XFA_SHOPIFY: { build: (c) => { cfg = c; } } }, console });
  vm.runInContext(read(pageJs), ctx, { filename: pageJs });
  return cfg;
}

run([
  ["the shared script draws cfg.aiNote under the upload box, with the privacy link, and only when a page gives one", () => {
    const errs = [];
    const withNote = drawIdle({ accept: ".xlsx", aiNote: NAMES });
    const noNote = drawIdle({ accept: ".xlsx" });
    const dropAt = withNote.indexOf('id="xfa-drop"'), noteAt = withNote.indexOf(NAMES);
    if (dropAt < 0 || noteAt < 0 || noteAt < dropAt) errs.push("note is not drawn after the upload box");
    if (!/To find names and addresses[^<]*Anthropic\.\s*<a href="\/privacy\/">What we send and keep<\/a>/.test(withNote)) errs.push("note lacks the What we send and keep link to /privacy/");
    if (/AI model|Anthropic/.test(noNote)) errs.push("a page with no aiNote still shows an AI sentence");
    return errs;
  }],
  ["the note is not drawn twice when the page already says it right under the box", () => {
    const html = drawIdle({ accept: ".xlsx", aiNote: NAMES }, { nextSiblingText: NAMES + " What we send and keep." });
    return html.includes(NAMES) ? ["drawn a second time under a page that already shows it"] : [];
  }],
  ["a big block after the box that mentions it further down does not hide the note (remove-personal-data index)", () =>
    drawIdle({ accept: ".xlsx", aiNote: NAMES }, { nextSiblingText: "Know its limits. " + NAMES, nextTag: "DIV" }).includes(NAMES) ? [] : ["note skipped because a later block says it"]],
  ["only the tools that call a model pass an aiNote, and each says its own sentence", () => {
    const errs = [];
    for (const [p, want] of Object.entries(NOTE_BY_PAGEJS)) {
      if (!existsSync(join(ROOT, p))) { errs.push(`${p}: missing`); continue; }
      const cfg = mountedCfg(p);
      if (!cfg || cfg.aiNote !== want) errs.push(`${p}: aiNote is ${JSON.stringify(cfg && cfg.aiNote)}`);
    }
    for (const p of ["importable/fix-shopify-products/page.js", "importable/import-shopify-inventory/page.js", "importable/import-shopify-metafields/page.js", "importable/import-shopify-variant-metafields/page.js", "tools/convert-excel-to-csv/page.js", "tools/filter-rows/page.js", "tools/compare/page.js"]) {
      if (existsSync(join(ROOT, p)) && /aiNote/.test(read(p))) errs.push(`${p}: this tool never calls a model but sets aiNote`);
    }
    return errs;
  }],
  ["the Shopify page builder hands aiNote on to the shared script", () =>
    /aiNote:\s*cfg\.aiNote/.test(read("importable/shopify-import.js")) ? [] : ["importable/shopify-import.js does not pass cfg.aiNote to mount"]],
  ["every page with the box element for those tools loads shell.js and a page.js that sets the note: 117 pages (the Shopify guides do not draw the box today: see the card)", () => {
    const errs = []; let n = 0;
    for (const [p, h] of boxPages()) {
      const js = pageJsOf(h);
      if (js && NOTE_BY_PAGEJS[js] && js !== "tools/run-any-tool/page.js" && js !== "importable/bulk-upload-shopify-metafields/page.js") {
        n++;
        if (!/<script src="\/tools\/shell\.js">/.test(h)) errs.push(`${p}: does not load the shared script`);
      }
    }
    if (n !== 117) errs.push(`expected 117 pages with the box for the five tools, found ${n}`);
    return errs;
  }],
  ["no page sets the note by hand next to the box instead (one place, the shared script)", () => {
    const errs = [];
    for (const [p, h] of boxPages()) {
      if (/class="[^"]*\bai-note\b/.test(h)) errs.push(`${p}: hand-made ai-note block`);
    }
    return errs;
  }],
  ["remove-personal-data shows plain labels for names and addresses, none with underscores", () => {
    const cfg = mountedCfg("tools/remove-personal-data/page.js");
    const tokens = ["ssn_us", "credit_card", "bank_iban", "bank_acct_us", "routing_us", "government_id", "email", "phone_international", "name_person", "address_physical", "dob", "employee_id_default", "health_adjacent_terms", "financial_acct_ref", "doc_metadata_pii", "image_ocr_pii"];
    const by_type = {}; tokens.forEach((t) => { by_type[t] = 2; });
    const errs = [];
    const reply = { _meta: { sheets: 1, file_b64: "AAAA", pii_manifest: { by_type, redacted_count: 32, skipped_count: 0, locations: [] } } };
    const sync = { then: (f) => f(reply) }; // runs the page's own code now, so run() sees the result
    {
      const vmod = cfg.process("AAAA", { step() {}, filename: "x.xlsx", runTool: () => sync });
      const cells = vmod.findings.map((f) => f.cell), did = vmod.ledger.did.map((d) => d.map((x) => (typeof x === "string" ? x : x.b)).join(""));
      const want = ["Social Security numbers", "Card numbers", "Bank account numbers (IBAN)", "Bank account numbers", "Bank routing numbers", "Government ID numbers", "Email addresses", "Phone numbers", "Names", "Addresses", "Dates of birth", "Employee ID numbers", "Health-related terms", "Financial account references", "Personal info in file properties", "Personal info in images"];
      if (JSON.stringify([...cells].sort()) !== JSON.stringify([...want].sort())) errs.push(`labels are ${JSON.stringify(cells)}`);
      for (const line of ["Names: 2 masked.", "Addresses: 2 masked.", "Social Security numbers: 2 masked.", "Government ID numbers: 2 masked.", "Employee ID numbers: 2 masked."])
        if (!did.includes(line)) errs.push(`ledger lacks "${line}": ${JSON.stringify(did)}`);
      if (did.some((d) => /^Masked /.test(d))) errs.push("a ledger line still starts with Masked");
      const one = cfg.process("AAAA", { step() {}, filename: "x.xlsx", runTool: () => ({ then: (f) => f({ _meta: { sheets: 1, file_b64: "AAAA", pii_manifest: { by_type: { name_person: 1 }, redacted_count: 1, skipped_count: 0, locations: [] } } }) }) });
      const oneDid = one.ledger.did.map((d) => d.map((x) => (typeof x === "string" ? x : x.b)).join(""));
      if (!oneDid.includes("Names: 1 masked.")) errs.push(`a single find reads ${JSON.stringify(oneDid)}`);
      if (/lowerFirst/.test(read("tools/remove-personal-data/page.js"))) errs.push("lowerFirst is still in the page script");
      return errs;
    }
  }],
  ["personal-data and convert pages say it without opening a web page, and that the file goes to our server", () => {
    const errs = []; let a = 0, b = 0;
    for (const f of findHtml()) {
      const t = fold(readFileSync(f, "utf8")), p = rel(f);
      if (/no user upload step, no browser|no browser upload, no Microsoft/.test(t)) errs.push(`${p}: old wording is still there`);
      if (p.startsWith("tools/remove-personal-data/") && t.includes("run the same column-level redaction automatically, without opening a web page. It sends the file to our server for you. Wire xlsx-for-ai")) a++;
      if (p.startsWith("tools/convert-excel-to-csv/") && t.includes("run the same conversion directly, without opening a web page and with no Microsoft Office dependency.")) b++;
    }
    if (a !== 20) errs.push(`expected the new personal-data sentence on 20 pages, found ${a}`);
    if (b !== 21) errs.push(`expected the new convert sentence on 21 pages, found ${b}`);
    return errs;
  }],
  ["upload-to-chatgpt does not offer a column choice the tool does not have", () => {
    const p = "tools/remove-personal-data/upload-to-chatgpt-without-leaking-data/index.html", h = fold(read(p)), t = fold(visibleText(read(p)));
    const errs = [];
    for (const bad of [/You choose\./, /tell us which columns/i, /pick which columns/i, /your call entirely/i, /We don't auto-detect/i, /Which columns get removed/i, /you know your file/i])
      if (bad.test(h)) errs.push(`still says ${bad}`);
    if (!t.includes("We find the personal details and blank them out.")) errs.push("visible text lacks 'We find the personal details and blank them out.'");
    for (const bad of [/safe to upload anywhere/i, /never sees the real people/i, /safe-to-upload/i, /private columns/i])
      if (bad.test(h)) errs.push(`still promises a safe file: ${bad}`);
    for (const want of [
      "We blank out the personal details we find and give you a copy to look over before you upload it.",
      "but not the personal details we blanked out.",
    ]) if (!t.includes(want)) errs.push(`visible text lacks "${want}"`);
    if (!/"text":\s*"[^"]*we find the personal details, blank them out and give you a copy to look over before you upload it\./.test(h)) errs.push("first FAQ answer lacks the new sentence");
    if (!/"text":\s*"We find the personal details and blank them out\./.test(h)) errs.push("FAQ answer does not start with that sentence");
    return errs;
  }],
  ["remove-personal-data 'What it masks' says names and addresses are looked for, not only patterns", () => {
    const h = read("tools/remove-personal-data/index.html"), at = h.indexOf("<h2>What it masks</h2>"), seg = fold(h.slice(at, h.indexOf("</p>", at)));
    const errs = [];
    if (/by pattern/i.test(seg)) errs.push("still says the scan works by pattern");
    if (!/names and addresses/i.test(seg)) errs.push("does not mention names and addresses");
    return errs;
  }],
  ["privacy page: sample values come from the columns we cannot match ourselves, in plain words", () => {
    const t = fold(visibleText(read("privacy/index.html")));
    const errs = [];
    if (/masked sample/i.test(t)) errs.push("still says masked samples");
    if (!t.includes("from the columns we can't match ourselves, a few sample values with the letters and numbers hidden")) errs.push("new wording missing");
    return errs;
  }],
  ["no page or script says 'masked sample' any more", () => findHtml().map((f) => [rel(f), readFileSync(f, "utf8")]).filter(([, h]) => /masked sample/i.test(h)).map(([p]) => `${p}: still says masked samples`)
    .concat(["importable/import-shopify-products/page.js", "importable/import-shopify-collections/page.js", "importable/import-shopify-redirects/page.js", "importable/bulk-upload-shopify-metafields/page.js"].filter((p) => /masked sample/i.test(read(p))).map((p) => `${p}: still says masked samples`))],
  ["TERMS-DRAFT.md is not in the repo, so the site cannot serve it, and nothing links to it", () => {
    const errs = [];
    if (existsSync(join(ROOT, "TERMS-DRAFT.md"))) errs.push("TERMS-DRAFT.md is still in the repo");
    for (const f of findHtml()) if (/TERMS-DRAFT/.test(readFileSync(f, "utf8"))) errs.push(`${rel(f)} links to it`);
    return errs;
  }],
  ["the AI note under the box has no padlock: it uses its own plain style, not the reassure style", () => {
    const html = drawIdle({ accept: ".xlsx", aiNote: NAMES }), at = html.indexOf(NAMES), tag = html.slice(html.lastIndexOf("<div", at), at), css = read("tools/shell.css"), errs = [];
    if (/reassure/.test(tag)) errs.push(`note is drawn with the reassure class: ${tag}`);
    if (!/\bainote\b/.test(tag)) errs.push("note has no ainote class");
    if (!/\.ainote\s*\{/.test(css)) errs.push("no .ainote style");
    if (/\.ainote[^{]*::before/.test(css)) errs.push("the note style draws an icon");
    return errs;
  }],
  ["remove-personal-data 'What it masks' says a picture is replaced with a blank one, and no page claims file properties are emptied", () => {
    const h = read("tools/remove-personal-data/index.html"), at = h.indexOf("<h2>What it masks</h2>"), seg = fold(h.slice(at, h.indexOf("</p>", at)));
    const errs = [];
    if (!seg.includes("A picture that holds personal data is replaced with a blank one.")) errs.push("picture sentence missing");
    for (const f of findHtml()) if (/(?:file|document) properties are (?:emptied|blanked|wiped)|file properties are cleared|properties (?:are|get) emptied/i.test(fold(visibleText(readFileSync(f, "utf8"))))) errs.push(`${rel(f)}: claims file properties are emptied`);
    for (const p of ["tools/remove-personal-data/page.js", "tools/get-ready-safely/page.js"]) if (/properties (?:are|get) emptied/i.test(read(p))) errs.push(`${p}: claims properties are emptied`);
    return errs;
  }],
  ["an empty upload box keeps its height on phones and desktops, so the line under it does not shift the page", () => {
    const css = read("tools/shell.css").replace(/\s+/g, " "), errs = [];
    if (!/\.tool \.panel:empty \{ min-height: 470px; \}/.test(css)) errs.push("no min-height for the empty box");
    if (!/@media \(max-width: 620px\) \{ \.tool \.panel:empty \{ min-height: 640px; \} \}/.test(css)) errs.push("no taller empty box at phone width");
    return errs;
  }],
]);
