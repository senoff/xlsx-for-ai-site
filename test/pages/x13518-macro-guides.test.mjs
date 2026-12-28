#!/usr/bin/env node
/* XLS-13518. Five macro / file-safety guides: the answer on top, a recorded real engine reply, question headings,
   a link to the tool. Owner rule: we inspect macros; we never claim virus scanning or call a file safe or clean. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run } from "./site-text.mjs";

const read = (p) => readFileSync(join(ROOT, p), "utf8");
const SAMPLE = "What did the check find on a sample file?";
const PAGES = {
  "can-an-excel-file-give-you-a-virus": {
    runs: ["sample-vba.macros"],
    title: "Can an Excel file give you a virus?",
    answer: "The usual way is a macro you allow to run.",
    desc: "Yes, mostly through macros you allow to run, and also through links and tricks. See a real macro check of a sample file and check yours.",
  },
  "is-this-excel-file-safe-to-open": {
    runs: ["broken-links.macros", "broken-links.links"],
    title: "Is this Excel file safe to open?",
    answer: "A file you expected, from someone you trust, with no macros and no links, is low risk.",
    desc: "Do not click Enable Content yet. Check for macros and links to other files first. See a real check of a sample file and what it cannot tell you.",
  },
  "excel-says-enable-content-should-i-click-it-what-it-means": {
    runs: ["sample-vba.macros"],
    title: 'Excel says "Enable Content" — should I click it? (what it means)',
    answer: "Enable Content turns on what Excel switched off",
    desc: "Enable Content lets the file's macros or other active content run, and Excel remembers it. Do not click it unless you know what is inside.",
  },
  "how-to-tell-if-an-excel-file-has-hidden-macros-without-running-them": {
    runs: ["sample-vba.macros", "rows.macros"],
    title: "How to tell if an Excel file has hidden macros (without running them)",
    answer: "a VBA macro project is a separate part inside the file",
    desc: "Check the file's parts instead of opening it. A VBA project shows up even if Excel hides its sheets or modules. See a real check of two files.",
  },
  "excel-says-it-contains-links-to-external-sources-is-that-dangerous": {
    runs: ["broken-links.links"],
    title: "Excel says it contains links to external sources — is that dangerous?",
    answer: "choose Don't Update and find out where the links point first",
    desc: "The file points at other files or data outside it. That is usually old copy and paste, but do not update links in a file you do not trust.",
  },
};

const ENTITIES = { lt: "<", gt: ">", quot: '"', amp: "&", nbsp: " ", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', mdash: "—", larr: "←" };
const unescape = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
  e[0] === "#" ? String.fromCodePoint(Number(e[1] === "x" ? "0x" + e.slice(2) : e.slice(1))) : (ENTITIES[e] ?? m));
const strip = (s) => unescape(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const proseOf = (html) => (html.match(/<div class="prose">([\s\S]*?)<!-- XLS-1616:related:start/) || ["", ""])[1];
const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const faqOf = (html) => jsonLd(html).find((j) => j["@type"] === "FAQPage")?.mainEntity ?? [];
// The prose's h2 sections, in order: heading and the joined text of its paragraphs.
const sections = (prose) => prose.split(/<h2[^>]*>/).slice(1).map((part) => {
  const [head, body = ""] = part.split("</h2>");
  return { head: strip(head), text: [...body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => strip(m[1])).join(" ") };
});

// Every sentence a visitor or a search engine reads from the page's own words: metadata, FAQ data and body text,
// block by block. Left out: the recorded engine replies (held verbatim by their own case) and the generated
// breadcrumb and related-guide lists (other pages' titles).
function sentences(html) {
  const meta = [...html.matchAll(/<meta\b[^>]*\b(?:name|property)="(?:description|og:[^"]*|twitter:[^"]*)"[^>]*\bcontent="([^"]*)"/g)].map((m) => unescape(m[1])).filter((v) => !/^(https?:|\/)\S*$/.test(v)); // og:url and og:image are addresses
  const faq = faqOf(html).flatMap((q) => [q.name, q.acceptedAnswer.text]);
  const body = html
    .replace(/<!-- (XLS-1616:(?:breadcrumb|related)):start -->[\s\S]*?<!-- \1:end -->/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<pre>[\s\S]*?<\/pre>/g, " ")
    .split(/<\/?(?:title|h[1-6]|p|li|ul|ol|div|pre|table|tr|td|nav|header|footer|main|body|head)\b[^>]*>/i).map(strip);
  return [...meta, ...faq, ...body].flatMap((t) => t.split(/(?<=[.?!]["”]?)\s+/)).map((s) => s.trim()).filter(Boolean);
}
// Claims are judged clause by clause: a "not" excuses only what comes after it in its own clause, so
// "it reads no code, and it is a virus scan" and "with no macros, the file is safe" are both claims.
const clauses = (s) => s.split(/[;:—]|,\s+(?=(?:and|but|so)\b)/);
const VIRUS_CLAIM = [
  /\b(virus|malware)[- ]?(scan|check|detect|protect|remov)\w*/i,
  /\b(scans?|scanned|scanning|checks?|checked|checking|detects?|finds?|looks?|removes?|catches)\b[^.?!]*\b(virus(es)?|malware)\b/i,
  /\b(virus|malware)[- ]free\b/i,
];
const claimsScan = (s) => !s.endsWith("?") && clauses(s).some((c) => VIRUS_CLAIM.some((re) => {
  const m = c.match(re);
  return m && !/\b(not|no|never|cannot)\b|n['’]t\b/i.test(c.slice(0, m.index + m[0].length));
}));
// A sentence may ask ("is it safe?", "whether it is safe") or deny ("not proof the file is safe"); it may not assert.
const callsSafe = (s) => !/\?["”]?$/.test(s) && !/\bwhether\b/i.test(s) && clauses(s).some((c) =>
  /\b(safe|safely|clean|harmless|risk[- ]free)\b/i.test(c) &&
  !/(\b(not|never|cannot)\b|n['’]t\b)[^,]*\b(safe|safely|clean|harmless|risk[- ]free)\b/i.test(c));

const checks = [];
const check = (name, fn) => checks.push([name, () => { const errs = []; fn(errs); return errs; }]);
for (const [slug, want] of Object.entries(PAGES)) {
  const html = read(join("tools/check-for-macros", slug, "index.html"));
  const prose = proseOf(html);

  check(`${slug}: the sample blocks are the recorded engine replies`, (errs) => {
    const pres = [...prose.matchAll(/<pre>([\s\S]*?)<\/pre>/g)].map((m) => unescape(m[1]));
    const fixtures = want.runs.map((r) => read(`test/fixtures/x13518/${r}.txt`).replace(/\n$/, ""));
    if (JSON.stringify(pres) !== JSON.stringify(fixtures)) errs.push(`want ${want.runs.join(", ")} verbatim in <pre>; found ${pres.length} block(s)`);
  });
  check(`${slug}: the headings are questions, one of them the sample run`, (errs) => {
    const heads = sections(prose).map((s) => s.head);
    if (heads.length < 4) errs.push(`needs 4+ h2, has ${heads.length}`);
    heads.filter((h) => !h.endsWith("?")).forEach((h) => errs.push("not a question: " + h));
    if (!heads.includes(SAMPLE)) errs.push("no heading: " + SAMPLE);
  });
  check(`${slug}: the FAQ data is the headings and their paragraphs`, (errs) => {
    const shown = sections(prose).filter((s) => s.head !== SAMPLE).map((s) => [s.head, s.text]);
    const data = faqOf(html).map((q) => [q.name, q.acceptedAnswer.text.replace(/\s+/g, " ").trim()]);
    if (!sections(prose).some((s) => s.head === SAMPLE)) errs.push("no sample section to leave out of the FAQ data");
    if (JSON.stringify(data) !== JSON.stringify(shown)) errs.push("FAQ names or answers differ from the page's sections");
  });
  check(`${slug}: the answer is above the tool box`, (errs) => {
    const top = html.slice(0, html.indexOf('<div class="tool">'));
    const lede = strip((top.match(/<p class="lede">([\s\S]*?)<\/p>/) || ["", ""])[1]);
    if (!lede.includes(want.answer)) errs.push("lede lacks: " + want.answer);
  });
  check(`${slug}: the descriptions are the new one`, (errs) => {
    for (const key of ["description", "og:description", "twitter:description"]) {
      const m = html.match(new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)"`));
      if (!m || unescape(m[1]) !== want.desc) errs.push(`${key} is not the planned text`);
    }
  });
  check(`${slug}: the prose links to the tool`, (errs) => {
    if (!prose.includes('href="/tools/check-for-macros/"')) errs.push("no link to /tools/check-for-macros/");
  });
  check(`${slug}: title and h1 are unchanged`, (errs) => {
    if (strip((html.match(/<h1>([\s\S]*?)<\/h1>/) || ["", ""])[1]) !== want.title) errs.push("h1 changed");
    if (!unescape((html.match(/<title>([\s\S]*?)<\/title>/) || ["", ""])[1]).endsWith("| xlsx-for-ai")) errs.push("title lost its suffix");
  });
  check(`${slug}: the old wording is gone`, (errs) => {
    for (const bad of ["wrong delimiter", "only through macros", "can't hurt you", "nothing there that can run", "passing the clean ones", "embedded code"])
      if (unescape(html).includes(bad)) errs.push("old wording: " + bad);
  });
  check(`${slug}: never says the check is a virus scan`, (errs) => {
    sentences(html).filter(claimsScan).forEach((s) => errs.push("claims a virus scan: " + s));
  });
  check(`${slug}: never calls a file safe or clean`, (errs) => {
    sentences(html).filter(callsSafe).forEach((s) => errs.push("calls a file safe or clean: " + s));
  });
}
check("shell.css wraps the recorded replies", (errs) => {
  const rule = (read("tools/shell.css").match(/^\.prose pre\s*\{([^}]*)\}/m) || ["", ""])[1];
  if (!/white-space:\s*pre-wrap/.test(rule) || !/overflow-wrap:\s*anywhere/.test(rule)) errs.push(".prose pre needs white-space: pre-wrap and overflow-wrap: anywhere");
});
check("the sample macro workbook is the engine's fixture", (errs) => {
  const sha = createHash("sha256").update(readFileSync(join(ROOT, "test/fixtures/pages/sample-vba.xlsm"))).digest("hex");
  if (sha !== "fc466c1e909568740aff67dfb2ee1084970771f00dfc2a66cdcaffe439730943") errs.push("sample-vba.xlsm bytes differ");
});
run(checks);
