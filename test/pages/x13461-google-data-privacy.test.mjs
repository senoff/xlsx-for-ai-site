#!/usr/bin/env node
/*
 * x13461-google-data-privacy.test.mjs: XLS-13461. The privacy page names the Google user data the
 * server gets through Google sign-in: what, why, what is kept, who else gets it, how to revoke, and
 * Google's Limited Use statement. The times and tool names come from xlsx-for-ai-server
 * (live-write config, connections): change both together.
 *
 * Run: node test/pages/x13461-google-data-privacy.test.mjs   (npm test runs it too). Exit 0 = pass, 1 = fail.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const html = readFileSync(join(ROOT, "privacy/index.html"), "utf8");
// From the section's heading to the next h2.
const section = html.match(/<h2 id="google-data">[\s\S]*?(?=<h2[ >])/)?.[0] ?? "";
const text = visibleText(section).replace(/ ([.,;:)])/g, "$1").replace(/\( /g, "(");
const has = (...wanted) => () => wanted.filter((w) => !text.includes(w)).map((w) => `section lacks: "${w}"`);
const links = (...wanted) => () => wanted.filter((h) => !section.includes(`href="${h}"`)).map((h) => `section lacks a link to ${h}`);

run([
  ["the page has one Google user data section", () =>
    (html.match(/id="google-data"/g) ?? []).length === 1 && section ? [] : ['no single <h2 id="google-data"> section']],
  ["what we get: the picked files, and where the permission is wider", has(
    "email address and account ID", "drive.file", "The files you pick",
    "Google Sheets permission", "we open only the spreadsheet named in a request", "your own Google access token")],
  ["what we do with it", has("only to do what you or your agent asks")],
  ["what we keep", has("AES-256-GCM", "until you disconnect", "up to 50 minutes",
    "no standing copy of your spreadsheet", "10 minutes", "30 minutes", "temporary copy")],
  ["who else gets it", has("We do not sell it", "advertising", "train AI models", "Anthropic", "No person on our side reads")],
  ["how to revoke", has("disconnect Google", "disconnect in the Shopify store app", "We delete the stored key", "hello@xlsx-for-ai.dev")],
  ["how to revoke at Google", links("https://myaccount.google.com/permissions")],
  ["Limited Use statement in Google's words", has(
    "The use of information received from Google Workspace scopes will adhere to the Google User Data Policy, including the Limited Use requirements.")],
  ["Limited Use statement links the policy and its Limited Use part", links(
    "https://developers.google.com/terms/api-services-user-data-policy",
    "https://developers.google.com/terms/api-services-user-data-policy#additional_requirements_for_specific_api_scopes")],
  ["the analytics section is still there", () =>
    /<h2>Website analytics<\/h2>\s*<p>This website uses Google Analytics\./.test(html) ? [] : ["Website analytics section changed"]],
]);
