#!/usr/bin/env node
/*
 * x13360-privacy-pcd-facts.test.mjs: XLS-13360. A client_id is linked to the email address for a
 * signed-in account, so no page may call it anonymous or unlinkable. Strict privacy and consent
 * level none keep no download copy, except the 60-second one an API call asks for with
 * X-XFA-Files: link (xlsx-for-ai-server src/lib/result-file-link.ts): change both together.
 *
 * Run: node test/pages/x13360-privacy-pcd-facts.test.mjs   (npm test runs it too). Exit 0 = pass, 1 = fail.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, surfaces, visibleText } from "./site-text.mjs";

const tidy = (t) => t.replace(/ ([.,;:)])/g, "$1").replace(/\( /g, "(");
const html = readFileSync(join(ROOT, "privacy/index.html"), "utf8");
const page = tidy(visibleText(html));
const all = surfaces().map((s) => ({ name: s.name, text: tidy(s.text).toLowerCase() }));
const paragraphs = [...html.matchAll(/<p\b[^>]*>[\s\S]*?<\/p>/g)].map((m) => tidy(visibleText(m[0])).trim());

const nowhere = (...phrases) => () => phrases.flatMap((p) =>
  all.filter((s) => s.text.includes(p.toLowerCase())).map((s) => `${s.name} says: "${p}"`));
const has = (...wanted) => () => wanted.filter((w) => !page.includes(w)).map((w) => `privacy page lacks: "${w}"`);
// The one paragraph matched by `find` states each of `wanted`, and no longer says `gone`.
const paragraph = (find, wanted, gone) => () => {
  const found = paragraphs.filter((p) => find.test(p));
  if (found.length !== 1) return [`${found.length} paragraphs match ${find}, not 1`];
  return [
    ...wanted.filter((w) => !found[0].includes(w)).map((w) => `paragraph lacks: "${w}"`),
    ...(found[0].includes(gone) ? [`paragraph still says: "${gone}"`] : []),
  ];
};

run([
  ["no page says the client_id is anonymous or unlinkable", nowhere(
    "Not linked to an email address", "anonymous by design", "cannot be traced back to you",
    "cannot be linked to the new one or to you", "Anonymous UUID registration", "generates a UUID locally")],
  ["what we send: the API key, and when its client_id is linked to an email address", has(
    "API key (if you have one) — it tells our server which client_id the call belongs to. A client_id is a random ID. If you signed in, it is linked to the email address you sign in with. If you didn't, it has no name or email address attached, unless you send it to us with one.")],
  ["your client_id: our server makes it at sign-in", has(
    "When you first sign in with the npm client, our server creates a random ID, your client_id, and sends it back with an API key. Both are stored in ~/.xlsx-for-ai/config.json.")],
  ["your client_id: linked to your email address, or to none without sign-in", has(
    "That client_id is linked to the email address you sign in with, so your call records can be linked to you. We do not ask for a phone number. If you use the tools on our website without signing in, our server creates a client_id with no name or email address attached, and your browser keeps the key for it.")],
  ["deleting the config file deletes no records", has(
    "This does not delete the records we hold. If you sign in again with the same account, you get the same client_id. To have your records deleted, see Data deletion requests below.")],
  ["strict privacy names the 60-second download link exception", paragraph(
    /^When the account's consent level is none or/,
    ["we keep no download copy and issue no download link. The one exception: an API call that also sends X-XFA-Files: link asks for a link and gets one, and that copy is kept for 60 seconds."],
    "no download link is issued, cache handles")],
  ["consent level none names the 60-second download link exception", paragraph(
    /^Workbook capture is off for every account/,
    ["no download copies (except the 60-second copy when an API call asks for a link with X-XFA-Files: link), 60-second cache handles, and no in-memory parse cache."],
    "no download copies, 60-second")],
  ["GDPR still says we hold personal data", () => [
    ...paragraph(/^GDPR:/, ["we do hold some personal data"], "we do not collect personally identifiable information")(),
    ...nowhere("we do not collect personally identifiable information")(),
  ]],
]);
