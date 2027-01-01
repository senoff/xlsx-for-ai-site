#!/usr/bin/env node
/*
 * privacy-sentence.test.mjs — XLS-4754 (owner ruling 2026-10-14).
 *
 * The privacy page carries the one data-handling sentence that the xlsx-for-ai connector also
 * states (xlsx-for-ai-server src/mcp/claude-toolset.ts DATA_HANDLING_SENTENCE, pinned by its own
 * test). The two must match word for word: change both together, never one.
 * XLS-12920: a file is kept 60 minutes from the last request (24 h max); the old keep-time wording
 * on privacy, developers and support must not come back on any page.
 * Also guards against the retired capture wording coming back.
 *
 * Run: node test/pages/privacy-sentence.test.mjs   (npm test runs it too). Exit 0 = pass, 1 = fail.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { surfaces } from "./site-text.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const S1 = "Your file is kept for 60 minutes after your last request on it, and never more than 24 hours after upload.";
const S2 = "A handle lasts the ttl_seconds you chose (default 60 minutes, up to 24 hours) after your last request on it, and never more than 24 hours after upload.";
const S4 = "The parsed workbook is kept in memory for up to 60 minutes after the last request on the same file, and never more than 24 hours.";
const S5 = "An edit session is kept for 60 minutes after your last request on it, and never more than 24 hours after upload.";
const SENTENCE = `${S1} ${S5} No debugging copy is kept; logs and error reports carry no file contents; no training use.`;
const IDLE = "60 min after last request, 24 h max";

// XLS-12920: [page, old wording (gone from EVERY page), new wording (present on that page)].
const TABLE = [
  // XLS-13353: claims that were not true.
  ["privacy/index.html", "encrypted storage at rest", "encrypted database backups"],
  ["privacy/index.html", "we do not collect personally identifiable information",
    "we do hold some personal data. When you sign in we keep your email address"],
  ["privacy/index.html", "The client_id UUID is not linked to any natural person",
    "A client_id created without signing in is a random identifier with no name or email address attached"],
  ["privacy/index.html",
    "A file is held until its upload handle or download link expires (60 minutes; an edit session up to 4 hours).", SENTENCE],
  ["privacy/index.html",
    "(the link itself works for 30 minutes) 60 minutes", `(the link itself works for 30 minutes) ${IDLE}`],
  ["privacy/index.html",
    "A link serves only the account that produced it. 60 minutes", `A link serves only the account that produced it. ${IDLE}`],
  ["privacy/index.html", "30 minutes after its last use, and never more than 4 hours", `You open a workbook edit session ${IDLE}`],
  ["privacy/index.html", "60 minutes by default; at most 24 hours if the caller asks", S2],
  ["privacy/index.html", "5 minutes, held in memory only", S4],
  ["privacy/index.html",
    "keeps the uploaded copy for up to an hour after the upload finishes, then removes it",
    "This upload service keeps the uploaded copy for 60 minutes after your last request on it, and never more than 24 hours after upload; an unfinished upload is removed 30 minutes after its last part."],
  ["developers/index.html", "It expires after one hour, only the client that made the read can use it",
    "It lasts 60 minutes after your last request on it, and never more than 24 hours after upload; only the client that made the read can use it"],
  ["developers/index.html", "It works for about one hour",
    "It works for 60 minutes after its last use, never more than 24 hours after upload, serves only the file of the account that produced it"],
  ["developers/index.html", "An uploaded file is removed an hour after the upload finishes.", S1],
  ["support/index.html", "Links expire after 60 minutes.",
    "Links expire 60 minutes after their last use, and never more than 24 hours after upload."],
];
// No page may say a file is kept for five minutes, however it is worded.
const FIVE_MIN = /\b(5|five)[\s-]*min/gi;
const KEEPING = /kept|keep|held|hold|expir|remov|delet|stor|cache|memory|lasts/i;

// The file IS held until expiry (xlsx-for-ai-server docs/DATA-HANDLING.md), so the page must not
// claim zero retention anywhere, and must not claim no copy reaches disk (owner ruling pending).
const UNBACKED = [/not stored/i, /never stored/i, /not retained/i, /not logged/i, /never logged/i, /deleted after the request/i, /not kept in our database/i, /never (written|touch\w*) (to )?disk/i, /no copy (reaches|is written to) disk/i];

const html = readFileSync(join(ROOT, "privacy/index.html"), "utf8");
const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const failures = [];

const pages = surfaces();
for (const [page, oldText, newText] of TABLE) {
  for (const p of pages) if (p.text.includes(oldText)) failures.push(`${p.name} still carries the old wording: "${oldText}"`);
  if (!pages.find((p) => p.name === page)?.text.includes(newText)) failures.push(`${page} lacks: "${newText}"`);
}
for (const p of pages) {
  for (const m of p.text.matchAll(FIVE_MIN)) {
    const around = p.text.slice(Math.max(0, m.index - 120), m.index + 120);
    if (KEEPING.test(around)) failures.push(`${p.name} says 5 minutes about keeping a file: "${around}"`);
  }
}
if (pages.find((p) => p.name === "developers/index.html")?.text.includes(S2)) failures.push(`developers/index.html carries the API cache-handle sentence: "${S2}"`);
if (!text.includes(SENTENCE)) failures.push("privacy page does not carry the connector's data-handling sentence verbatim");
if (!/id="data-handling"/.test(html)) failures.push('the sentence lost its id="data-handling" anchor');
for (const u of UNBACKED) if (u.test(text)) failures.push(`unbacked zero-retention claim on the page: ${u}`);
for (const retired of [/redacted copy of the workbook/i, /full_bytes/, /R2 lifecycle/i, /not currently enabled/i]) {
  if (retired.test(text)) failures.push(`retired capture wording is back: ${retired}`);
}

if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f}`);
  process.exit(1);
}
console.log("PASS privacy, developers and support carry the 60-minute wording; no old or retired wording");
