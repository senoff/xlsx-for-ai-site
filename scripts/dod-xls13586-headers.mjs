#!/usr/bin/env node
/* XLS-13586: the live check of the response headers in security-headers.mjs. Pages answer 200 with exactly those
 * headers and no X-Frame-Options; every static file in the checkout answers 200 with its content type, the same bytes
 * and nosniff. Run from a checkout at origin/main. Not a merge gate: it reads the live site.
 *
 *   node scripts/dod-xls13586-headers.mjs [origin]      (default https://xlsx-for-ai.dev)
 *   node scripts/dod-xls13586-headers.mjs --baseline    (same, but none of the four headers may be there yet)
 *   node scripts/dod-xls13586-headers.mjs --selftest    (no network) */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { expectedHeaders, TRIAL_PREFIX } from "./security-headers.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const NAMES = Object.keys(expectedHeaders("/"));
const PAGES = ["/", "/tools/convert-excel-to-csv/", TRIAL_PREFIX, `${TRIAL_PREFIX}?_host_Info=Excel`];
const TYPES = {
  ".xlsx": /^application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet\b/,
  ".csv": /^text\/csv\b/,
  ".xml": /^(application|text)\/xml\b/,
  ".png": /^image\/png\b/,
  ".svg": /^image\/svg\+xml\b/,
  ".js": /^(application|text)\/javascript\b/,
  ".css": /^text\/css\b/,
  ".json": /^application\/json\b/,
  ".txt": /^text\/plain\b/,
};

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

/** What is wrong with a page's headers; in baseline mode none of ours may be there. */
export function headerFaults(headers, path, baseline) {
  const want = expectedHeaders(path);
  const out = [];
  for (const name of NAMES) {
    const got = headers.get(name);
    if (got !== (baseline ? null : want[name])) out.push(`${name}: ${got ?? "missing"}`);
  }
  if (headers.has("x-frame-options")) out.push(`x-frame-options: ${headers.get("x-frame-options")}`);
  return out;
}

function selftest() {
  const frameable = [
    ["no headers", {}, true],
    ["CSP without frame-ancestors", { "content-security-policy": "default-src 'self'" }, true],
    ["report-only frame-ancestors", { "content-security-policy-report-only": "frame-ancestors 'self'" }, true],
    ["X-Frame-Options", { "x-frame-options": "SAMEORIGIN" }, false],
    ["frame-ancestors", { "content-security-policy": "frame-ancestors 'self'" }, false],
    ["second directive, upper case", { "content-security-policy": "default-src 'self'; Frame-Ancestors 'none'" }, false],
    ["second policy", { "content-security-policy": "default-src 'self', frame-ancestors 'self'" }, false],
  ].map(([name, h, want]) => [name, (framingBlocks(new Headers(h)).length === 0) === want]);
  const home = expectedHeaders("/");
  const pane = expectedHeaders(TRIAL_PREFIX);
  const faults = (h, path, baseline = false) => headerFaults(new Headers(h), path, baseline).length;
  const expected = [
    ["the home headers pass on /", faults(home, "/") === 0],
    ["the pane headers pass on the trial path", faults(pane, TRIAL_PREFIX) === 0],
    ["the home headers fail on the trial path", faults(home, TRIAL_PREFIX) === 1],
    ["the pane headers fail on /", faults(pane, "/") === 1],
    ["no headers fail on /", faults({}, "/") === NAMES.length],
    ["X-Frame-Options fails", faults({ ...home, "x-frame-options": "DENY" }, "/") === 1],
    ["no headers pass the baseline", faults({}, "/", true) === 0],
    ["our headers fail the baseline", faults(home, "/", true) === NAMES.length],
  ];
  let bad = 0;
  for (const [name, ok] of [...frameable, ...expected]) {
    if (!ok) bad++;
    console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
  }
  return bad;
}

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function live(origin, baseline) {
  let bad = 0;
  const check = async (path, faultsOf) => {
    const url = new URL(path, origin).href;
    let why;
    try {
      const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20000) });
      const body = Buffer.from(await res.arrayBuffer());
      why = res.status === 200 ? faultsOf(res.headers, body) : [`status ${res.status}, expected 200`];
    } catch (e) {
      why = [e.cause?.code ?? e.message];
    }
    if (why.length) bad++;
    console.log(`${why.length ? "FAIL" : "ok  "} ${url}${why.length ? `: ${why.join("; ")}` : ""}`);
  };
  for (const page of PAGES) await check(page, (h) => headerFaults(h, new URL(page, origin).pathname, baseline));
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
    .split("\0")
    .filter((f) => TYPES[extname(f)] && !/^(scripts|test)\//.test(f));
  if (!files.length) throw new Error("no static files listed in the checkout");
  for (const file of files) {
    await check(`/${encodeURI(file)}`, (h, body) => {
      const why = [];
      const type = h.get("content-type") ?? "";
      if (!TYPES[extname(file)].test(type)) why.push(`content-type: ${type || "missing"}`);
      if (sha(body) !== sha(readFileSync(new URL(`../${encodeURI(file)}`, import.meta.url)))) why.push("bytes differ from the checkout");
      const nosniff = h.get("x-content-type-options");
      if (nosniff !== (baseline ? null : "nosniff")) why.push(`x-content-type-options: ${nosniff ?? "missing"}`);
      if (baseline) for (const n of NAMES) if (n !== "x-content-type-options" && h.has(n)) why.push(`${n}: ${h.get(n)}`);
      return why;
    });
  }
  console.log(`${PAGES.length} pages and ${files.length} files checked, ${bad} failed`);
  return bad;
}

const args = process.argv.slice(2);
const baseline = args.includes("--baseline");
const origin = args.find((x) => !x.startsWith("--")) ?? "https://xlsx-for-ai.dev";
const bad = args.includes("--selftest") ? selftest() : await live(origin, baseline);
process.exit(bad ? 1 : 0);
