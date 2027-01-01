#!/usr/bin/env node
/*
 * add-analytics-tag.mjs — XLS-12683. Owns the one-line analytics tag on every page search can
 * find, and the content-security-policy hosts that tag needs. Idempotent: a page that is already
 * right is not rewritten, so a new page is fixed by running this once.
 *
 *   node scripts/add-analytics-tag.mjs           write the changes
 *   node scripts/add-analytics-tag.mjs --check   list pages that need a change; exit 1 if any
 *
 * Pages = the ones gen-sitemap.mjs lists (not noindex, not redirect stubs): one discovery, not two.
 * Hosts = Google's CSP guide, "analytics only" column (developers.google.com/tag-platform/security/guides/csp).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { discoverPages, ORIGIN, ROOT } from "./gen-sitemap.mjs";

const TAG = '<script src="/analytics.js" async></script>';
const GTM = "https://www.googletagmanager.com";
const GA = "https://*.google-analytics.com";
const GOOGLE = "https://*.google.com";
const NEEDS = { "script-src": [GTM], "connect-src": [GTM, GA, GOOGLE], "img-src": [GTM, GA] };

const CSP_META = /(<meta\s+http-equiv=["']Content-Security-Policy["']\s+content=")([^"]*)(")/i;

export function patchCsp(policy) {
  const parts = policy.split(";").map((p) => p.trim()).filter(Boolean);
  const byName = new Map(parts.map((p, i) => [p.split(/\s+/)[0].toLowerCase(), i]));
  for (const [name, hosts] of Object.entries(NEEDS)) {
    if (byName.has(name)) {
      const i = byName.get(name);
      let vals = parts[i].split(/\s+/).slice(1);
      if (vals.includes("'none'")) vals = ["'self'"];
      for (const h of hosts) if (!vals.includes(h)) vals.push(h);
      parts[i] = [name, ...vals].join(" ");
    } else {
      parts.push([name, "'self'", ...hosts].join(" "));
    }
  }
  return parts.join("; ");
}

export function patchPage(html) {
  let out = html;
  if (CSP_META.test(out)) out = out.replace(CSP_META, (_, a, policy, c) => a + patchCsp(policy) + c);
  if (!out.includes(TAG)) out = out.replace("</head>", TAG + "\n</head>");
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("add-analytics-tag.mjs")) {
  const check = process.argv.includes("--check");
  const pages = discoverPages().filter((p) => p.url.endsWith("/")).map((p) => join(ROOT, p.url.slice(ORIGIN.length), "index.html"));
  const stale = [];
  for (const f of pages) {
    const before = readFileSync(f, "utf8");
    const after = patchPage(before);
    if (after !== before) { stale.push(f); if (!check) writeFileSync(f, after); }
  }
  console.log(`${pages.length} pages; ${stale.length} ${check ? "need a change" : "changed"}`);
  if (check && stale.length) { stale.slice(0, 10).forEach((f) => console.log("  " + f)); process.exit(1); }
}
