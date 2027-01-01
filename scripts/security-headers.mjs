#!/usr/bin/env node
/* XLS-13586: the response headers of xlsx-for-ai.dev, set by Cloudflare Response Header Transform Rules (GitHub Pages
 * cannot send custom headers). The single source for the ruleset body, the live check and the test. No network.
 *
 *   node scripts/security-headers.mjs --ruleset [--staged-c]
 *
 * prints the PUT body for the zone's http_response_headers_transform entrypoint. --staged-c limits the trial rule to
 * requests whose query holds xfacsp=1, for the proof in real Excel on the web. */
import { pathToFileURL } from "node:url";

export const TRIAL_PREFIX = "/live-excel-trial/";

// Who may frame the Excel trial pane. Our own list, not one Microsoft publishes; government and China clouds are out.
export const OFFICE_FRAME_ORIGINS = [
  "https://*.officeapps.live.com",
  "https://*.sharepoint.com",
  "https://onedrive.live.com",
  "https://*.cloud.microsoft",
  "https://office.com",
  "https://*.office.com",
  "https://*.office365.com",
  "https://*.microsoft365.com",
  "https://teams.microsoft.com",
  "https://*.teams.microsoft.com",
];

const HOST = 'http.host eq "xlsx-for-ai.dev"';
const IN_TRIAL = `starts_with(http.request.uri.path, "${TRIAL_PREFIX}")`;

const rule = (description, expression, headers) => ({
  description,
  expression,
  action: "rewrite",
  action_parameters: { headers: Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, { operation: "set", value }])) },
});

export const RULES = [
  rule("XLS-13586 A: every path", `(${HOST})`, {
    "X-Content-Type-Options": "nosniff",
    "Strict-Transport-Security": "max-age=300",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  }),
  rule("XLS-13586 B: no foreign framing", `(${HOST} and not ${IN_TRIAL})`, {
    "Content-Security-Policy": "frame-ancestors 'self'",
  }),
  rule("XLS-13586 C: Office may frame the Excel trial pane", `(${HOST} and ${IN_TRIAL})`, {
    "Content-Security-Policy": `frame-ancestors 'self' ${OFFICE_FRAME_ORIGINS.join(" ")}`,
  }),
];

/** The headers a response for this path carries: lower-case name to value. The path has no query string. */
export function expectedHeaders(path) {
  const [a, b, c] = RULES;
  const out = {};
  for (const r of [a, path.startsWith(TRIAL_PREFIX) ? c : b]) {
    for (const [name, { value }] of Object.entries(r.action_parameters.headers)) out[name.toLowerCase()] = value;
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  if (!args.includes("--ruleset") || args.some((x) => x !== "--ruleset" && x !== "--staged-c")) {
    console.error("usage: node scripts/security-headers.mjs --ruleset [--staged-c]");
    process.exit(2);
  }
  const [a, b, c] = RULES;
  const staged = { ...c, expression: `(${HOST} and ${IN_TRIAL} and http.request.uri.query contains "xfacsp=1")` };
  console.log(JSON.stringify({ rules: [a, b, args.includes("--staged-c") ? staged : c] }, null, 2));
}
