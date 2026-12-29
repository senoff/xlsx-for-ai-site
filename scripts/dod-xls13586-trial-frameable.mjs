#!/usr/bin/env node
/* XLS-13586: the Excel trial pane at /live-excel-trial/ is loaded in a frame by the Office add-in, so its
 * response must carry no framing restriction: no X-Frame-Options and no enforced CSP frame-ancestors.
 * Run before and after any header change at the proxy. A frame-ancestors in a meta tag is ignored by
 * browsers, so only response headers are read. Not a merge gate: it reads the live site.
 *
 *   node scripts/dod-xls13586-trial-frameable.mjs [origin]      (default https://xlsx-for-ai.dev)
 *   node scripts/dod-xls13586-trial-frameable.mjs --selftest    (no network)
 *
 * If an Office origin allow-list is ever chosen instead, this check must change with it. */
import { readFileSync } from "node:fs";

/** Reasons the response could be refused inside a frame; empty means frameable. */
export function framingBlocks(headers) {
  const out = [];
  const xfo = headers.get("x-frame-options");
  if (xfo !== null) out.push(`x-frame-options: ${xfo}`);
  // Repeated headers arrive joined with commas; each part is its own policy and all of them apply.
  for (const policy of (headers.get("content-security-policy") ?? "").split(",")) {
    for (const directive of policy.split(";")) {
      if (/^\s*frame-ancestors(\s|$)/i.test(directive)) out.push(`content-security-policy: ${directive.trim()}`);
    }
  }
  return out;
}

function selftest() {
  const cases = [
    ["no headers", {}, true],
    ["CSP without frame-ancestors", { "content-security-policy": "default-src 'self'" }, true],
    ["report-only frame-ancestors", { "content-security-policy-report-only": "frame-ancestors 'self'" }, true],
    ["X-Frame-Options", { "x-frame-options": "SAMEORIGIN" }, false],
    ["frame-ancestors", { "content-security-policy": "frame-ancestors 'self'" }, false],
    ["second directive, upper case", { "content-security-policy": "default-src 'self'; Frame-Ancestors 'none'" }, false],
    ["second policy", { "content-security-policy": "default-src 'self', frame-ancestors 'self'" }, false],
  ];
  let bad = 0;
  for (const [name, h, frameable] of cases) {
    const ok = (framingBlocks(new Headers(h)).length === 0) === frameable;
    if (!ok) bad++;
    console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
  }
  return bad;
}

async function live(origin) {
  // The page path comes from the add-in manifest, so a moved pane is checked where Excel loads it.
  const manifest = readFileSync(new URL("../live-excel-trial/manifest.xml", import.meta.url), "utf8");
  const source = manifest.match(/<SourceLocation DefaultValue="([^"]+)"/)?.[1];
  if (!source) throw new Error("no SourceLocation in live-excel-trial/manifest.xml");
  const page = new URL(new URL(source).pathname, origin).href;
  let bad = 0;
  // Office appends a query string to the pane address; a header rule must not treat that differently.
  for (const url of [page, `${page}?_host_Info=Excel`]) {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20000) });
    const why = res.status === 200 ? framingBlocks(res.headers) : [`status ${res.status}, expected 200`];
    if (why.length) bad++;
    console.log(`${why.length ? "FAIL" : "ok  "} ${url}${why.length ? `: ${why.join("; ")}` : " is frameable"}`);
  }
  return bad;
}

const arg = process.argv[2];
const bad = arg === "--selftest" ? selftest() : await live(arg ?? "https://xlsx-for-ai.dev");
process.exit(bad ? 1 : 0);
