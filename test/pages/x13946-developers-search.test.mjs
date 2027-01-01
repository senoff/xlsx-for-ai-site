#!/usr/bin/env node
/*
 * x13946-developers-search.test.mjs: XLS-13946 bite 1, search upgrade of /developers/.
 * The page answers "what is this and how does my agent call it" first: a search-facing title and H1, one
 * 50-155 character description, an answer-first lede (the tool count stays where plan-wording.test.mjs pins it), numbered steps, one keyless engine
 * call with the live reply word for word (recorded 2027-01-01, engine 2.0.0, test/fixtures/x13946/,
 * content[0].text only), question headings that equal its FAQ data, and every existing section kept.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run } from "./site-text.mjs";

const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
  .replace(/&rsquo;/g, "\u2019").replace(/&mdash;/g, "\u2014").replace(/&amp;/g, "&");
const plain = (s) => unescape(s.replace(/<li>/g, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const page = read("developers", "index.html");
const head = page.split("</head>")[0] ?? "";
const body = page.split("<main>")[1] ?? "";
const fixture = read("test/fixtures/x13946", "list-sheets.txt").replace(/\n+$/, "");
const SAMPLE = "https://xlsx-for-ai.dev/importable/bulk-upload-shopify-metafields/metafields-apparel-basics.xlsx";
const blocks = [...body.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map((m) => unescape(m[1]));
// Question sections: an h2 ending in "?" and everything up to the next h2. The engine-run section is not a question for the FAQ.
const sections = [...body.matchAll(/<h2 id="([^"]+)">([^<]*\?)<\/h2>\n([\s\S]*?)(?=\n*<h2[ >])/g)]
  .map((m) => ({ id: m[1], q: plain(m[2]), a: m[3] })).filter((s) => !/our engine/i.test(s.q));
const ld = [...head.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const faq = ld.find((o) => o["@type"] === "FAQPage");
const ledes = [...body.matchAll(/<p class="lede">([\s\S]*?)<\/p>/g)].map((m) => plain(m[1]));
const at = (s) => body.indexOf(s);

run([
  ["title, one H1, canonical", () => [
    head.includes("<title>Spreadsheet API for AI agents — xlsx-for-ai</title>") || "title",
    (body.match(/<h1>/g) || []).length === 1 && body.includes("<h1>Spreadsheet API for AI agents.</h1>") || "h1",
    head.includes('<link rel="canonical" href="https://xlsx-for-ai.dev/developers/">') || "canonical",
  ].filter((x) => x !== true)],
  ["one description, 50-155 characters, no price or count", () => {
    const d = [...head.matchAll(/<meta name="description" content="([^"]*)">/g)].map((m) => unescape(m[1]));
    if (d.length !== 1) return [`${d.length} descriptions`];
    return [d[0].length >= 50 && d[0].length <= 155 || `length ${d[0].length}`, !/\$|\d+ tools/.test(d[0]) || "price or tool count",
      /AI agent/.test(d[0]) && /no key/.test(d[0]) || "does not name AI agents and no key"].filter((x) => x !== true);
  }],
  ["the answer comes first: the lede says what it is, how it is called and that answers need no key", () => {
    const l = ledes[0] ?? "";
    return [/hosted spreadsheet engine/, /HTTP or MCP/, /nothing to install/, /no key/].filter((r) => !r.test(l)).map((r) => `lede lacks ${r}`);
  }],
  ["numbered steps are the first section, before the existing No key needed section", () => {
    const s = sections[0];
    if (!s || s.id !== "call-from-an-agent") return ["first question section is not call-from-an-agent"];
    const steps = (s.a.match(/<li>/g) || []).length;
    return [/^<ol>/.test(s.a) || "not a numbered list", steps === 4 || `${steps} steps, not 4`,
      ...["call-from-an-agent", "sample-call", "mcp-server", "need-a-key", "file-size"].map((id) =>
        (at(`<h2 id="${id}">`) >= 0 && at(`<h2 id="${id}">`) < at('<h2 id="no-key">')) || `${id} is not before No key needed`)].filter((x) => x !== true);
  }],
  ["the engine reply is shown word for word after the keyless call that made it", () => {
    const i = blocks.indexOf(fixture), call = blocks[i - 1] ?? "";
    if (i < 0) return ["recorded reply not shown as recorded"];
    if (/\n(True|False) \d+$/.test(fixture) || /^\{/.test(fixture)) return ["fixture is not content[0].text"];
    return [call.includes("https://api.xlsx-for-ai.dev/api/v1/tools/xlsx_list_sheets") || "call is not xlsx_list_sheets",
      call.includes(`"file_url":"${SAMPLE}"`) || "call is not on the public sample", call.includes("jq -r '.content[0].text'") || "call does not print content[0].text",
      call.includes("X-XFA-Agent: my-agent") || "call does not name its agent",
      !/Authorization|Bearer|api_key/i.test(call) || "call carries a key"].filter((x) => x !== true);
  }],
  ["at least four question headings, and the FAQ data is exactly those questions and answers", () => {
    if (sections.length < 4) return [`${sections.length} question headings`];
    const want = sections.map((s) => [s.q, plain(s.a)]);
    const got = (faq?.mainEntity ?? []).map((e) => [e.name, e.acceptedAnswer?.text]);
    return JSON.stringify(got) === JSON.stringify(want) ? [] : ["FAQPage mainEntity differs from the question headings"];
  }],
  ["the answers state the MCP address, the no-key rule and the real file limits", () => {
    const t = Object.fromEntries(sections.map((s) => [s.id, plain(s.a)]));
    return [/https:\/\/api\.xlsx-for-ai\.dev\/mcp/.test(t["mcp-server"] ?? "") || "mcp-server lacks the address",
      /no key/.test(t["need-a-key"] ?? "") && /per-IP limits/.test(t["need-a-key"] ?? "") || "need-a-key lacks the rule or its limit",
      /\.xlsx file up to 100 MB/.test(t["file-size"] ?? "") && /\.csv file up to 200 MB/.test(t["file-size"] ?? "") || "file-size lacks the limits"]
      .filter((x) => x !== true);
  }],
  ["every existing section and the no-key sentence are kept, and every in-page link lands", () => {
    const ids = ["copy-status", "no-key", "no-key-samples", "login", "plans", "claude-code-plugin", "claude-code-npm", "connector", "codex",
      "gemini-cli", "gemini-api", "gemini-enterprise", "file-handoff", "when-to-call", "store-import", "chunk-resume", "pii-deferred", "resumable-uploads"];
    const links = [...body.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    return [...ids.filter((id) => !page.includes(`id="${id}"`)).map((id) => `section ${id} missing`),
      ...(body.includes("Agents can call the API with no key") ? [] : ["no-key sentence missing"]),
      ...links.filter((id) => !page.includes(`id="${id}"`)).map((id) => `link #${id} lands nowhere`)];
  }],
]);
