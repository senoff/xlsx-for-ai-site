#!/usr/bin/env node
/* XLS-13474. One listing line with the real tool count. plan-copy.json holds the line (listingLine); the four home
 * page descriptions and the llms.txt summary carry it, and scripts/gen-llms-txt.mjs takes it and the counts from
 * plan-copy.json. The count is the public-stable tools: the snapshot's list less the session tools.
 * Run: node test/pages/x13474-listing-line.test.mjs */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ROOT, snapshot, run } from "./site-text.mjs";

const read = (p) => readFileSync(join(ROOT, p), "utf8");
const plan = JSON.parse(read("plan-copy.json"));
const home = read("index.html").replace(/<!--[\s\S]*?-->/g, "");
const llms = read("llms.txt");

const differs = (got, want, what) => got === want ? [] : [`${what}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`];
const noLine = () => typeof plan.listingLine === "string" && plan.listingLine ? [] : ["plan-copy.json has no listingLine"];

// The home page carries each description exactly once, and each is the listing line.
function described(found, what) {
  if (noLine().length) return noLine();
  if (found.length !== 1) return [`${what}: ${found.length} found, want 1`];
  return differs(found[0], plan.listingLine, what);
}
const metas = (attr, key) => [...home.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0])
  .filter((t) => new RegExp(`\\s${attr}\\s*=\\s*"${key}"`, "i").test(t))
  .map((t) => t.match(/\scontent\s*=\s*"([^"]*)"/i)?.[1]);
const apps = () => [...home.matchAll(/<script\b[^>]*type\s*=\s*"application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)]
  .map((m) => JSON.parse(m[1])).filter((b) => b["@type"] === "SoftwareApplication").map((b) => b.description);

// Runs the generator on a copy of its inputs, with plan-copy.json changed by `edit`.
function generate(edit = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), "x13474-"));
  try {
    for (const f of ["scripts/gen-llms-txt.mjs", "scripts/llms-tool-lines.json", "test/fixtures/tools-snapshot.json"]) {
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      copyFileSync(join(ROOT, f), join(dir, f));
    }
    const copy = structuredClone(plan);
    edit(copy);
    writeFileSync(join(dir, "plan-copy.json"), JSON.stringify(copy, null, 2));
    const r = spawnSync(process.execPath, [join(dir, "scripts/gen-llms-txt.mjs")], { cwd: dir, encoding: "utf8" });
    let out = null;
    try { out = readFileSync(join(dir, "llms.txt"), "utf8"); } catch { /* nothing written */ }
    return { status: r.status, stderr: r.stderr.trim(), out };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const wording = (tools, session) => `the same ${tools} tools, plus the ${session} session tools listed with them, are a plain HTTP API`;

run([
  ["plan-copy listingLine states the count and the function claim, within 100 characters", () => {
    if (noLine().length) return noLine();
    const want = `${plan.toolCount} spreadsheet tools: recalc ${plan.functionClaim}, repair refs, read, write, diff, audit.`;
    const errs = differs(plan.listingLine, want, "listingLine");
    if (plan.listingLine.length > 100) errs.push(`listingLine is ${plan.listingLine.length} characters, limit 100`);
    return errs;
  }],
  ["toolCount plus the session tools is the snapshot's public list", () =>
    differs(plan.toolCount + plan.sessionTools.length, snapshot.public.length, "toolCount + sessionTools")],
  ["home meta description is the listing line", () => described(metas("name", "description"), "meta description")],
  ["home og:description is the listing line", () => described(metas("property", "og:description"), "og:description")],
  ["home twitter:description is the listing line", () => described(metas("name", "twitter:description"), "twitter:description")],
  ["home JSON-LD SoftwareApplication description is the listing line", () => described(apps(), "JSON-LD description")],
  ["llms.txt third line is the listing line, then a blank quote line", () => {
    if (noLine().length) return noLine();
    const l = llms.split("\n");
    return [...differs(l[2], `> ${plan.listingLine}`, "llms.txt line 3"), ...differs(l[3], ">", "llms.txt line 4")];
  }],
  ["llms.txt summary counts the public-stable tools and the session tools apart", () => {
    const errs = [];
    const want = wording(plan.toolCount, plan.sessionTools.length);
    if (!llms.includes(want)) errs.push(`llms.txt does not say "${want}"`);
    if (llms.includes(`${snapshot.public.length} tools`)) errs.push(`llms.txt still says "${snapshot.public.length} tools"`);
    return errs;
  }],
  ["the generator reproduces llms.txt byte for byte", () => {
    const g = generate();
    if (g.status !== 0) return [`generator exit ${g.status}: ${g.stderr}`];
    return g.out === llms ? [] : ["llms.txt differs from what the generator writes"];
  }],
  ["the generator takes the line and both counts from plan-copy.json", () => {
    // Same total, split differently, and a line found nowhere else.
    const g = generate((p) => {
      p.listingLine = "stand-in listing line";
      p.toolCount = snapshot.public.length - 3;
      p.sessionTools = ["a", "b", "c"];
    });
    if (g.status !== 0 || g.out === null) return [`generator exit ${g.status}: ${g.stderr}`];
    const errs = differs(g.out.split("\n")[2], "> stand-in listing line", "generated line 3");
    const want = wording(snapshot.public.length - 3, 3);
    if (!g.out.includes(want)) errs.push(`generated text does not say "${want}"`);
    return errs;
  }],
  ["the generator exits 1 when the counts do not add up to the snapshot", () =>
    [1, -1].flatMap((off) => differs(generate((p) => { p.toolCount += off; }).status, 1, `exit with toolCount off by ${off}`))],
]);
