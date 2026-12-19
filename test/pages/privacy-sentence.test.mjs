#!/usr/bin/env node
/*
 * privacy-sentence.test.mjs — XLS-4754 (owner ruling 2026-10-14).
 *
 * The privacy page carries the one data-handling sentence that the xlsx-for-ai connector also
 * states (xlsx-for-ai-server src/mcp/claude-toolset.ts DATA_HANDLING_SENTENCE, pinned by its own
 * test). The two must match word for word: change both together, never one.
 * Also guards against the retired capture wording coming back.
 *
 * Run: node test/pages/privacy-sentence.test.mjs   (npm test runs it too). Exit 0 = pass, 1 = fail.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SENTENCE =
  "A file is held until its upload handle or download link expires (60 minutes; an edit session up to 4 hours). No debugging copy is kept; logs and error reports carry no file contents; no training use.";
// The file IS held until expiry (xlsx-for-ai-server docs/DATA-HANDLING.md), so the page must not
// claim zero retention anywhere, and must not claim no copy reaches disk (owner ruling pending).
const UNBACKED = [/not stored/i, /never stored/i, /not retained/i, /not logged/i, /never logged/i, /deleted after the request/i, /not kept in our database/i, /never (written|touch\w*) (to )?disk/i, /no copy (reaches|is written to) disk/i];

const html = readFileSync(join(ROOT, "privacy/index.html"), "utf8");
const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const failures = [];

if (!text.includes(SENTENCE)) failures.push("privacy page does not carry the connector's data-handling sentence verbatim");
if (!/id="data-handling"/.test(html)) failures.push('the sentence lost its id="data-handling" anchor');
for (const u of UNBACKED) if (u.test(text)) failures.push(`unbacked zero-retention claim on the page: ${u}`);
for (const retired of [/redacted copy of the workbook/i, /full_bytes/, /R2 lifecycle/i, /not currently enabled/i]) {
  if (retired.test(text)) failures.push(`retired capture wording is back: ${retired}`);
}

// XLS-12692 item 4: the GDPR paragraph lists the personal details the server really keeps
// (xlsx-for-ai-server origin/main, read 2026-12-19; file and line references are on the card).
if (/we do not collect personally identifiable information/i.test(text)) failures.push("the page still says we do not collect personally identifiable information");
if (/not linked to any natural person/i.test(text)) failures.push("the page still says the client_id is not linked to any natural person");
for (const need of ["The personal details we keep are:", "the email address you sign in with", "your IP address", "sign-in records", "server logs", "support request", "feedback", "a customer number from Stripe"])
  if (!text.includes(need)) failures.push(`GDPR paragraph lacks: ${need}`);

// The two other lines on the page must agree with it for people who sign in.
if (/not linked to an email address/i.test(text)) failures.push("the page still says the client_id is not linked to an email address");
if (/cannot be traced back to you/i.test(text)) failures.push("the page still says the UUID cannot be traced back to you");
if (/anonymous by design/i.test(text)) failures.push("the page still says the UUID is anonymous by design");
for (const need of ["If you sign in, we tie it to the email address you sign in with.", "If you don't sign in, we hold no email address or name for it.", "so your records can be linked to you. If you don't sign in, we do not ask for a name or email address to go with it."])
  if (!text.replace(/&#39;|&rsquo;|\u2019/g, "'").includes(need)) failures.push(`missing: ${need}`);

if (/Anonymous UUID registration/i.test(text)) failures.push("the heading still says Anonymous UUID registration");
if (!/<h2>Your client_id<\/h2>/.test(html)) failures.push("heading Your client_id is missing");

// Review round 1 on PR 117 (reviewer's text, with EPM's 30-day server-log changes): word for word.
const norm = (x) => x.replace(/&#39;|&rsquo;|\u2019/g, "'");
const nt = norm(text);
for (const need of [
  "client_id : a random ID our server creates when you sign in. It is tied to the email address you sign in with. If you send feedback or a support request without signing in, the client makes one on your computer instead.",
  "When you first sign in, our server creates a random ID, your client_id, and sends it back with an API key. Both are stored in ~/.xlsx-for-ai/config.json .",
  "The client_id is tied to the email address you sign in with, so your records can be linked to you. We do not ask for a phone number. A client_id from an older version that did not need sign-in has no email address with it, unless you sent us a support request.",
  "To remove your key from this computer: delete the config file.",
  "This does not delete the records we hold. If you sign in again with the same account, you get the same client_id. To have your records deleted, see Data deletion requests below.",
  "Request logs (details of each request, not workbook content) are kept for 90 days, then deleted. Server logs, which include your IP address, are kept for up to 30 days. Sign-in and security records, which include your IP address, are kept for a year, then deleted. Records of calls made through an AI assistant, which include the name of the app, have no set end date yet. We will update this page if any of this changes.",
  "your IP address, in our sign-in and security records (kept for a year) and in our server logs (kept for up to 30 days); the name and version of the app you call us from;",
  "if you connect a Google or Microsoft account, a sign-in token for it, a scrambled form of its account ID and, for a Microsoft work account, your organization's ID; and the web address of a Shopify store if you connect one.",
  "If you use the service without signing in, we still keep your IP address in our server logs, and in our security records if a call is refused. Our request logs then hold the name of your app and a one-way scrambled form of your IP address, for 90 days. If you sign in, your client_id is tied to your email address, so your records can be linked to you. To have your records deleted, write to the address below with the email address you sign in with or your client_id, and we will delete them within 30 days.",
  "To have your records deleted, email hello@xlsx-for-ai.dev with the email address you sign in with or your client_id (found in ~/.xlsx-for-ai/config.json ) and \"privacy request\" in the subject line. We will delete them within 30 days and confirm by reply.",
]) if (!nt.includes(need)) failures.push(`missing, word for word: ${need.slice(0, 80)}...`);
for (const old of [/made on your computer on first run/, /we hold no email address or name for it/, /cannot be linked to the new one or to you/, /remove the config file/i, /Server-side audit logs/, /we keep only a one-way scrambled form/, /anonymous/i, /cannot be linked/i, /delete all audit log entries/])
  if (old.test(nt)) failures.push(`old wording is still on the page: ${old}`);

if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f}`);
  process.exit(1);
}
console.log("PASS privacy page carries the data-handling sentence; no retired capture wording");
