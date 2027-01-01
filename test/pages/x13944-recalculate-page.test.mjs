#!/usr/bin/env node
/*
 * x13944-recalculate-page.test.mjs: XLS-13944 bite 1.
 * The new page /recalculate-excel-formulas-without-excel/ answers "how do I recalculate Excel formulas without Excel" first,
 * shows the live engine's replies on the two sample files word for word (recorded 2027-01-01, engine 2.0.0,
 * test/fixtures/x13944/, content[0].text only), asks its questions as headings that match its FAQ data, states its limits, offers both samples,
 * and is linked from the developers page and listed in the sitemap.
 */
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { ROOT, run } from "./site-text.mjs";

const SLUG = "recalculate-excel-formulas-without-excel";
const URL = `https://xlsx-for-ai.dev/${SLUG}/`;
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
const has = (...p) => existsSync(join(ROOT, ...p));
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
  .replace(/&rsquo;/g, "\u2019").replace(/&times;/g, "\u00d7").replace(/&amp;/g, "&");
const plain = (s) => unescape(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const fixture = (n) => read("test/fixtures/x13944", `${n}.txt`).replace(/\n+$/, "");
const SAMPLES = {
  "invoice.xlsx": "86f0c8072ebf80b489176fc4920dab2677393b9f0a2bdd9f0f1b312fe66a32c2",
  "invoice-stale.xlsx": "6b988009bfb5972e917bc8cb67284bfafc1c519d7cecb63c3dd4b163b326daf5",
};
const page = has(SLUG, "index.html") ? read(SLUG, "index.html") : "";
const head = page.split("</head>")[0] ?? "";
const metas = (attr, name) => [...head.matchAll(new RegExp(`<meta ${attr}="${name}" content="([^"]*)">`, "g"))].map((m) => unescape(m[1]));
const blocks = [...page.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map((m) => unescape(m[1]));
const questions = [...page.matchAll(/<h2>([^<]*\?)<\/h2>\s*<p>([\s\S]*?)<\/p>/g)]
  .map((m) => [plain(m[1]), plain(m[2])]).filter(([q]) => !/our engine/i.test(q));
const ld = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const faq = ld.find((o) => o["@type"] === "FAQPage");

run([
  ["the page exists", () => (page ? [] : [`${SLUG}/index.html missing`])],
  ["title, H1, canonical", () => [
    /<title>Recalculate Excel formulas without Excel — xlsx-for-ai<\/title>/.test(head) || "title",
    (page.match(/<h1>/g) || []).length === 1 && /<h1>Recalculate Excel formulas without Excel<\/h1>/.test(page) || "h1",
    head.includes(`<link rel="canonical" href="${URL}">`) || "canonical",
  ].filter((x) => x !== true)],
  ["one description, 50-155 characters, the same on og and twitter", () => {
    const d = metas("name", "description"), og = metas("property", "og:description"), tw = metas("name", "twitter:description");
    if (d.length !== 1) return [`${d.length} descriptions`];
    return [d[0].length >= 50 && d[0].length <= 155 || `length ${d[0].length}`, og[0] === d[0] || "og differs", tw[0] === d[0] || "twitter differs"]
      .filter((x) => x !== true);
  }],
  ["the answer comes first: the lede names the call and the switch", () => {
    const lede = plain(page.match(/<p class="lede">([\s\S]*?)<\/p>/)?.[1] ?? "");
    return [/xlsx_read/, /"evaluate": true/, /no Excel installed/, /no key/].filter((r) => !r.test(lede)).map((r) => `lede lacks ${r}`);
  }],
  ["the engine replies are shown word for word", () => {
    const want = { "read-stale-saved": fixture("read-stale-saved"), "read-stale-eval": fixture("read-stale-eval"), "eval-nokey": fixture("eval-nokey") };
    const lines = fixture("check-stale").split("\n");
    want["check-stale (summary and first finding)"] = [lines[0], "", lines[4]].join("\n");
    return [...Object.entries(want).filter(([, t]) => !blocks.includes(t)).map(([n]) => `${n} not shown as recorded`),
      ...Object.keys(want).filter((n) => /\n(True|False) \d+$/.test(want[n])).map((n) => `${n}: fixture carries a _meta line, not reply text`)];
  }],
  ["the page shows the recorded numbers: old saved totals, then the recalculated ones", () => {
    const saved = blocks.find((b) => b === fixture("read-stale-saved")) ?? "", evald = blocks.find((b) => b === fixture("read-stale-eval")) ?? "";
    return [/\| 3 \| Toner \| 5 \| 48 \| 96 \|/.test(saved) || "saved row 3", /\| 7 \|  \|  \| Total \| 168\.21 \|/.test(saved) || "saved total",
      /\| 3 \| Toner \| 5 \| 48 \| 240 \|/.test(evald) || "recalculated row 3", /\| 7 \|  \|  \| Total \| 323\.73 \|/.test(evald) || "recalculated total"]
      .filter((x) => x !== true);
  }],
  ["the calls shown are the keyless API calls on the page's own sample", () => {
    const calls = blocks.filter((b) => b.startsWith("curl "));
    const want = [
      `https://api.xlsx-for-ai.dev/api/v1/tools/xlsx_read`, `"file_url":"${URL}invoice-stale.xlsx","evaluate":true`,
      `https://api.xlsx-for-ai.dev/api/v1/tools/xlsx_eval`, `https://api.xlsx-for-ai.dev/api/v1/tools/xlsx_check`,
    ];
    return [...want.filter((w) => !calls.some((c) => c.includes(w))).map((w) => `no call with ${w}`),
      ...calls.filter((c) => /Authorization|Bearer|api_key/i.test(c)).map(() => "a call carries a key")];
  }],
  ["at least four question headings, and the FAQ data is exactly those questions and answers", () => {
    if (questions.length < 4) return [`${questions.length} question headings`];
    const got = (faq?.mainEntity ?? []).map((e) => [plain(e.name), plain(e.acceptedAnswer.text)]);
    return JSON.stringify(got) === JSON.stringify(questions) ? [] : ["FAQPage mainEntity differs from the question headings"];
  }],
  ["the limits are stated", () => {
    const t = plain(page);
    return [/over 350 Excel functions/, /WEBSERVICE or CUBEVALUE, is not run/, /#UNSUPPORTED! instead of a guessed number/, /1904 date system/]
      .filter((r) => !r.test(t)).map((r) => `missing ${r}`);
  }],
  ["both samples are linked and are the recorded files", () => Object.entries(SAMPLES).flatMap(([f, sha]) => {
    if (!page.includes(`href="${f}"`)) return [`${f} not linked`];
    if (!has(SLUG, f)) return [`${f} missing`];
    const got = createHash("sha256").update(readFileSync(join(ROOT, SLUG, f))).digest("hex");
    return got === sha ? [] : [`${f} sha256 ${got.slice(0, 12)}, want ${sha.slice(0, 12)}`];
  })],
  ["the developers page links to it", () => (read("developers", "index.html").includes(`<a href="/${SLUG}/">`) ? [] : ["no link from /developers/"])],
  ["the sitemap lists it", () => (read("sitemap.xml").includes(`<loc>${URL}</loc>`) ? [] : ["not in sitemap.xml"])],
]);
