#!/usr/bin/env node
/*
 * analytics.test.mjs — XLS-12683. Google Analytics 4 on the site, one case per
 * numbered rule of the card (R1..R10). Hermetic: nothing real reaches Google.
 * The measurement ID is made up, Google's hosts are intercepted by stand-ins, and
 * the site's own host is mapped to the repo on disk, so the page really runs on
 * https://xlsx-for-ai.dev with its real content security policy.
 *
 *  R1  every page search can find carries ONE async tag for /analytics.js
 *  R2  no ID, no request; with an ID, the tag loads and sends a page view
 *  R3  ad signals off everywhere
 *  R4  analytics_storage denied in the EEA, UK and Switzerland, granted elsewhere
 *  R5  Global Privacy Control or Do Not Track: nothing from Google loads
 *  R6  page address and referrer carry origin + path only (utm_* kept, no hash)
 *  R7  two events, with only the allowed fields
 *  R8  the CSP allows exactly the hosts GA4 needs, on every page
 *  R9  only on xlsx-for-ai.dev, and not for automated browsers
 *  R10 loaded async, after the page is usable (the Lighthouse median is a build-box run)
 *
 * Run:  node test/pages/analytics.test.mjs     Exit 0 = pass · 1 = a case failed · 2 = could not run.
 */
import { chromium } from "playwright";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { discoverPages } from "../../scripts/gen-sitemap.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SITE = "https://xlsx-for-ai.dev";
const API = "https://api.xlsx-for-ai.dev";
const FAKE_ID = "G-TESTFAKE00";
const FIXTURE = join(ROOT, "test/fixtures/pages/rows.xlsx");
const TOOL_PAGE = "/tools/convert-excel-to-csv/";
const SAMPLE = ["/", TOOL_PAGE, "/importable/bulk-upload-shopify-metafields/", "/developers/", "/privacy/", "/support/", "/terms/", "/importable/"];

// ---- the hosts GA4 needs without Ads features (Google's CSP guide, analytics only) ----
const GTM = "https://www.googletagmanager.com";
const GA = "https://*.google-analytics.com";
const GOOGLE = "https://*.google.com";
const ALLOWED_EXTRA = { "script-src": [GTM], "img-src": [GTM, GA], "connect-src": [GTM, GA, GOOGLE] };
const OWN_HOSTS = ["'self'", "data:", API, "https://tally.so"];

const EEA = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO".split(" ");
// Google gives these their own region codes, so "FR", "FI" and the others do not cover them
// (review round 1, F1): Reunion, Guadeloupe, Martinique, French Guiana, Mayotte, Saint Martin
// (all French) and the Aland Islands (Finnish).
const OVERSEAS = ["RE", "GP", "MQ", "GF", "YT", "MF", "AX"];
const REGION_DENIED = [...EEA, "GB", "CH", ...OVERSEAS];

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain" };

// ---- pages that must carry the tag: the ones the sitemap generator lists ----
const pageFiles = discoverPages().map((p) => p.url).filter((u) => u.startsWith(SITE) && !u.endsWith(".txt"))
  .map((u) => join(ROOT, u.slice(SITE.length), "index.html"));

// ---- CSP reading: a small, independent source-list matcher ----
function cspOf(html) {
  const m = html.match(/<meta\s+http-equiv=["']Content-Security-Policy["']\s+content="([^"]*)"/i);
  if (!m) return null;
  const out = {};
  for (const part of m[1].split(";")) {
    const [name, ...vals] = part.trim().split(/\s+/);
    if (name) out[name.toLowerCase()] = vals;
  }
  return out;
}
const hostMatches = (src, url) => {
  const u = new URL(url);
  if (src === "'self'") return u.origin === SITE;
  if (!/^https:\/\//.test(src)) return false;
  const h = src.slice("https://".length);
  return h.startsWith("*.") ? u.hostname.endsWith(h.slice(1)) : u.hostname === h;
};
// Fetch-directive fallback: script-src-elem -> script-src -> default-src, etc.
function directiveFor(csp, kind) {
  const chain = { script: ["script-src-elem", "script-src", "default-src"], connect: ["connect-src", "default-src"], img: ["img-src", "default-src"] }[kind];
  for (const d of chain) if (csp[d]) return csp[d];
  return null; // no policy for this kind: nothing blocks
}
const allowed = (csp, kind, url) => {
  const list = directiveFor(csp, kind);
  return list === null || list.some((s) => hostMatches(s, url));
};

// ---- stand-in world: site on disk, Google stand-ins, everything else aborted ----
const GTAG_STUB = `(function () {
  var dl = window.dataLayer = window.dataLayer || [];
  window.__gtagState = document.readyState;
  function collect(args) {
    var a = Array.prototype.slice.call(args), q = new URLSearchParams();
    if (a[0] === "config") {
      var c = a[2] || {};
      if (c.send_page_view === false) return;
      q.set("en", "page_view"); q.set("tid", a[1]);
      q.set("dl", c.page_location || location.href);
      q.set("dr", c.page_referrer !== undefined ? c.page_referrer : document.referrer);
    } else if (a[0] === "event") {
      q.set("en", a[1]);
      var p = a[2] || {};
      Object.keys(p).forEach(function (k) { q.set("ep." + k, String(p[k])); });
    } else return;
    fetch("https://region1.google-analytics.com/g/collect?" + q.toString(), { method: "POST", mode: "no-cors", keepalive: true });
  }
  dl.forEach(collect);
  var push = dl.push;
  dl.push = function () { for (var i = 0; i < arguments.length; i++) collect(arguments[i]); return push.apply(dl, arguments); };
})();`;

let browser;
const MISSING = [];

async function world({ id = FAKE_ID, ua, webdriver = false, gpc, dnt, host = new URL(SITE).hostname, api, localServer } = {}) {
  const ctx = await browser.newContext({ userAgent: ua || "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36", acceptDownloads: true });
  const rec = { google: [], collect: [], leaks: [], apiCalls: [] };
  await ctx.addInitScript(({ webdriver, gpc, dnt }) => {
    Object.defineProperty(navigator, "webdriver", { get: () => webdriver });
    if (gpc !== undefined) Object.defineProperty(navigator, "globalPrivacyControl", { get: () => gpc });
    if (dnt !== undefined) Object.defineProperty(navigator, "doNotTrack", { get: () => dnt });
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI));
  }, { webdriver, gpc, dnt });
  await ctx.route(() => true, async (route) => {
    const url = new URL(route.request().url());
    const h = url.hostname;
    if (/(^|\.)(googletagmanager|google-analytics|google|doubleclick)\.(com|net)$/.test(h)) {
      rec.google.push(route.request().url());
      if (h === "www.googletagmanager.com") return route.fulfill({ status: 200, contentType: "text/javascript", body: GTAG_STUB });
      if (h.endsWith("google-analytics.com")) { rec.collect.push(url); return route.fulfill({ status: 204, body: "" }); }
      return route.fulfill({ status: 204, body: "" });
    }
    if (h === "api.xlsx-for-ai.dev") {
      rec.apiCalls.push(url.pathname);
      return route.fulfill(api ? api(url) : { status: 200, contentType: "application/json", body: "{}" });
    }
    if (h === host && !localServer) {
      let p = decodeURIComponent(url.pathname);
      if (p.endsWith("/")) p += "index.html";
      const full = join(ROOT, p);
      if (!full.startsWith(ROOT) || !existsSync(full)) return route.fulfill({ status: 404, body: "not found" });
      let body = readFileSync(full);
      if (p === "/analytics.js") {  // the test, not the shipped file, decides the ID ("" when id is null)
        const src = body.toString("utf8");
        const re = /(MEASUREMENT_ID\s*=\s*)"(G-[A-Z0-9]+)?"/;
        if (!re.test(src)) { MISSING.push('analytics.js must declare the ID as MEASUREMENT_ID = "" in one place'); }
        else body = Buffer.from(src.replace(re, `$1"${id === null ? "" : id}"`));
      }
      return route.fulfill({ status: 200, contentType: MIME[full.slice(full.lastIndexOf("."))] || "application/octet-stream", body });
    }
    if (localServer && h === "127.0.0.1") return route.continue();
    rec.leaks.push(route.request().url());
    return route.abort();
  });
  return { ctx, rec };
}

// a page that waits for the (async, deferred) analytics to have had its chance
const settle = (page) => page.waitForLoadState("load").then(() => page.waitForTimeout(700));
const must = (cond, what) => { if (!cond) throw new Error(what); };
const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const pageViews = (rec) => rec.collect.filter((u) => u.searchParams.get("en") === "page_view");
const dataLayer = (page) => page.evaluate(() => (window.dataLayer || []).map((a) => Array.prototype.slice.call(a)));

// Positive control: a plain visit on the real host DOES send a page view. Tests that
// assert "nothing is sent" call this first so they cannot pass just because nothing works.
let controlDone = false;
async function control() {
  if (controlDone) return;
  const { ctx, rec } = await world();
  const page = await ctx.newPage();
  await page.goto(SITE + "/");
  await settle(page);
  eq(pageViews(rec).length, 1, "control visit page views (the tag must work before 'sends nothing' means anything)");
  await ctx.close();
  controlDone = true;
}

const tests = [];
const T = (id, fn) => tests.push({ id, fn });

// ------------------------------------------------------------------ R1
T("R1 every page search can find carries exactly one async /analytics.js tag, and no other analytics code", async () => {
  must(existsSync(join(ROOT, "analytics.js")), "analytics.js is missing at the site root");
  must(pageFiles.length > 400, `expected 400+ indexable pages, found ${pageFiles.length}`);
  const bad = [];
  for (const f of pageFiles) {
    const html = readFileSync(f, "utf8");
    const tags = html.match(/<script\b[^>]*\bsrc=["']\/analytics\.js["'][^>]*>/g) || [];
    if (tags.length !== 1 || !/\basync\b/.test(tags[0])) bad.push(f.slice(ROOT.length + 1));
    if (/googletagmanager\.com\/gtag|gtag\(/.test(html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/i, ""))) bad.push("inline gtag in " + f.slice(ROOT.length + 1));
  }
  must(bad.length === 0, `${bad.length} page(s) wrong, first: ${bad.slice(0, 5).join(", ")}`);
});

T("R1 pages with and without the shared shell both send a page view", async () => {
  for (const path of [TOOL_PAGE, "/privacy/"]) {
    const { ctx, rec } = await world();
    const page = await ctx.newPage();
    await page.goto(SITE + path);
    await settle(page);
    eq(pageViews(rec).length, 1, `page views on ${path}`);
    await ctx.close();
  }
});

// ------------------------------------------------------------------ R2
T("R2 with no measurement ID nothing leaves the page (no request to Google, no tag loaded)", async () => {
  await control();
  const { ctx, rec } = await world({ id: null });
  const page = await ctx.newPage();
  const seen = [];
  page.on("request", (r) => seen.push(r.url()));
  await page.goto(SITE + "/");
  await settle(page);
  must(seen.some((u) => u.endsWith("/analytics.js")), "the page did not even request /analytics.js");
  eq(rec.google, [], "requests to Google hosts");
  eq(rec.leaks, [], "requests to any other host");
  must(!(await page.evaluate(() => (window.dataLayer || []).length)), "empty ID still wrote to dataLayer");
  await ctx.close();
});

T("R2 the ID lives in one place: analytics.js declares it once and no page carries a G- ID", async () => {
  const js = readFileSync(join(ROOT, "analytics.js"), "utf8");
  eq((js.match(/MEASUREMENT_ID\s*=\s*"/g) || []).length, 1, "MEASUREMENT_ID declarations");
  must(/MEASUREMENT_ID\s*=\s*"(G-[A-Z0-9]+)?"/.test(js), 'MEASUREMENT_ID must be "" (until the owner creates the property) or a G- ID of capitals and digits, nothing else');
  for (const f of pageFiles) must(!/\bG-[A-Z0-9]{6,}\b/.test(readFileSync(f, "utf8")), `a page carries a measurement ID: ${f}`);
});

// ------------------------------------------------------------------ R3
T("R3 ad signals are off: ad_storage, ad_user_data, ad_personalization denied in every consent default; google signals and ad personalization off in config", async () => {
  const { ctx } = await world();
  const page = await ctx.newPage();
  await page.goto(SITE + "/");
  await settle(page);
  const dl = await dataLayer(page);
  const defaults = dl.filter((a) => a[0] === "consent" && a[1] === "default");
  must(defaults.length >= 2, "expected a regional and a general consent default");
  for (const d of defaults) for (const k of ["ad_storage", "ad_user_data", "ad_personalization"]) eq(d[2][k], "denied", `${k} in a consent default`);
  const cfg = dl.find((a) => a[0] === "config");
  must(cfg, "no config command");
  eq(cfg[2].allow_google_signals, false, "allow_google_signals");
  eq(cfg[2].allow_ad_personalization_signals, false, "allow_ad_personalization_signals");
  await ctx.close();
});

// ------------------------------------------------------------------ R4
// R4 pins the whole list, overseas codes included: Google treats RE, GP, MQ, GF, YT, MF (French) and
// AX (Aland) as regions of their own, so a default for "FR" or "FI" does not reach those visitors.
T("R4 analytics_storage is denied for the EEA, the UK and Switzerland and granted for everyone else; defaults come before config", async () => {
  const { ctx } = await world();
  const page = await ctx.newPage();
  await page.goto(SITE + "/");
  await settle(page);
  const dl = await dataLayer(page);
  const defaults = dl.filter((a) => a[0] === "consent" && a[1] === "default");
  const regional = defaults.filter((d) => d[2].region);
  const general = defaults.filter((d) => !d[2].region);
  eq(regional.length, 1, "regional consent defaults");
  eq(general.length, 1, "general consent defaults");
  eq(regional[0][2].analytics_storage, "denied", "regional analytics_storage");
  eq([...regional[0][2].region].sort(), [...REGION_DENIED].sort(), "denied regions");
  eq(general[0][2].analytics_storage, "granted", "general analytics_storage");
  const firstConfig = dl.findIndex((a) => a[0] === "config");
  must(dl.filter((a) => a[0] === "consent" && a[1] === "default").every((d) => dl.indexOf(d) < firstConfig), "a consent default came after config");
  await ctx.close();
});

// ------------------------------------------------------------------ R5
for (const [name, opts] of [["Global Privacy Control", { gpc: true }], ["Do Not Track", { dnt: "1" }]]) {
  T(`R5 ${name} on: no request to Google at all`, async () => {
    await control();
    const { ctx, rec } = await world(opts);
    const page = await ctx.newPage();
    await page.goto(SITE + TOOL_PAGE);
    await settle(page);
    eq(rec.google, [], "requests to Google hosts");
    await ctx.close();
  });
}
T("R5 with GPC and DNT both off the tag does load (the signals, not the page, are what stops it)", async () => {
  const { ctx, rec } = await world({ gpc: false, dnt: "0" });
  const page = await ctx.newPage();
  await page.goto(SITE + "/");
  await settle(page);
  eq(pageViews(rec).length, 1, "page views");
  await ctx.close();
});

// ------------------------------------------------------------------ R6
T("R6 page address is origin + path (+ utm_* only); referrer is origin + path", async () => {
  const { ctx, rec } = await world();
  const page = await ctx.newPage();
  await page.goto(SITE + "/privacy/?file=budget.xlsx&utm_source=news&token=abc&utm_medium=mail#section-two");
  await settle(page);
  eq(pageViews(rec).length, 1, "page views");
  eq(pageViews(rec)[0].searchParams.get("dl"), SITE + "/privacy/?utm_source=news&utm_medium=mail", "page address");
  // a same-origin click leaves a full referrer for the next page; only origin + path may be sent
  rec.collect.length = 0;
  await page.goto(SITE + "/privacy/?file=budget.xlsx&q=hidden#top");
  await page.evaluate(() => { const a = document.createElement("a"); a.id = "go"; a.href = "/support/"; a.textContent = "go"; document.body.append(a); });
  await page.click("#go");
  await settle(page);
  const pv = pageViews(rec).filter((u) => u.searchParams.get("dl").includes("/support/"));
  eq(pv.length, 1, "page views on the second page");
  eq(pv[0].searchParams.get("dr"), SITE + "/privacy/", "referrer");
  for (const u of rec.collect) must(!/budget|hidden|secret|token|frag|#/.test(u.search), "a private bit leaked into: " + u.search);
  await ctx.close();
});

// ------------------------------------------------------------------ R7
const OK_BODY = { content: [{ text: "## Convert → csv\n\nSource detected: 1 sheet (Sheet1)\n\nsku,qty\nA-1,3" }], _meta: { source_sheet_names: ["Sheet1"], rendered_sheets: ["Sheet1"] } };
const apiOk = (url) => url.pathname.endsWith("/clients")
  ? { status: 201, contentType: "application/json", body: JSON.stringify({ client_id: "c1", api_key: "xfa_standin_key" }) }
  : { status: 200, contentType: "application/json", body: JSON.stringify(OK_BODY) };
const apiFail = (url) => url.pathname.endsWith("/clients")
  ? apiOk(url)
  : { status: 400, contentType: "application/json", body: JSON.stringify({ error: { message: "This file is password-protected: secret-reason-text" } }) };

async function runTool(opts) {
  const { ctx, rec } = await world(opts);
  const page = await ctx.newPage();
  await page.goto(SITE + TOOL_PAGE);
  await settle(page);
  await page.setInputFiles("#xfa-file", FIXTURE);
  await page.locator("#xfa-again, .notice.err").first().waitFor({ state: "visible", timeout: 30000 });
  await page.waitForTimeout(500);
  return { ctx, rec, page };
}
const events = (rec, name) => rec.collect.filter((u) => u.searchParams.get("en") === name);
const epKeys = (u) => [...u.searchParams.keys()].filter((k) => k.startsWith("ep.")).sort();
const noPrivate = (rec) => { for (const u of rec.collect) must(!/rows|xlsx_standin|xfa_standin|secret-reason|password|base64|sku|\.xlsx|A-1/i.test(decodeURIComponent(u.search)), "private detail leaked to Google: " + u.search); };

T("R7 tool_run: a web tool that answers sends tool name and ok, nothing else", async () => {
  const { ctx, rec } = await runTool({ api: apiOk });
  const ev = events(rec, "tool_run");
  eq(ev.length, 1, "tool_run events");
  eq(epKeys(ev[0]), ["ep.ok", "ep.tool"], "tool_run fields");
  eq(ev[0].searchParams.get("ep.tool"), "xlsx_convert", "tool");
  eq(ev[0].searchParams.get("ep.ok"), "ok", "ok");
  noPrivate(rec);
  await ctx.close();
});

T("R7 tool_run: a tool that fails sends failed, with no error text", async () => {
  const { ctx, rec } = await runTool({ api: apiFail });
  const ev = events(rec, "tool_run");
  eq(ev.length, 1, "tool_run events");
  eq(ev[0].searchParams.get("ep.ok"), "failed", "ok");
  eq(epKeys(ev[0]), ["ep.ok", "ep.tool"], "tool_run fields");
  noPrivate(rec);
  await ctx.close();
});

T("R7 copy_install: copying an install line sends which command, never the text", async () => {
  const { ctx, rec } = await world();
  const page = await ctx.newPage();
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE }).catch(() => {});
  await page.goto(SITE + "/developers/");
  await settle(page);
  await page.click('[data-copy="npm install -g xlsx-for-ai"]');
  await page.waitForTimeout(500);
  const ev = events(rec, "copy_install");
  eq(ev.length, 1, "copy_install events");
  eq(epKeys(ev[0]), ["ep.command"], "copy_install fields");
  eq(ev[0].searchParams.get("ep.command"), "npm_install", "command label");
  must(!/xlsx-for-ai|-g/.test(ev[0].search.replace("tid=" + FAKE_ID, "")), "raw command text leaked");
  await ctx.close();
});

T("R7 a copy that is not an install line (a prompt with a sheet link) sends nothing", async () => {
  const { ctx, rec } = await world();
  const page = await ctx.newPage();
  await page.goto(SITE + "/google-sheets-to-excel/");
  await settle(page);
  const el = page.locator('.copy[data-copy^="Read this Google Sheet"]').first();
  await el.click();
  await page.waitForTimeout(500);
  eq(pageViews(rec).length, 1, "control: the page view was sent");
  eq(events(rec, "copy_install").length, 0, "copy_install events");
  noPrivate(rec);
  await ctx.close();
});

T("R7 only page_view, tool_run and copy_install are ever sent, on a full tool visit", async () => {
  const { ctx, rec } = await runTool({ api: apiOk });
  const names = new Set(rec.collect.map((u) => u.searchParams.get("en")));
  must(names.has("tool_run") && names.has("page_view"), "control: both events were sent");
  for (const n of names) must(["page_view", "tool_run", "copy_install"].includes(n), "unexpected event " + n);
  await ctx.close();
});

// ------------------------------------------------------------------ R8
T("R8 on every tagged page the CSP lets the tag load, collect and not much else", async () => {
  const bad = [];
  for (const f of pageFiles) {
    const rel = f.slice(ROOT.length + 1);
    const csp = cspOf(readFileSync(f, "utf8"));
    if (!csp) continue; // no policy, nothing blocks
    if (!allowed(csp, "script", GTM + "/gtag/js?id=" + FAKE_ID)) bad.push(rel + ": script from googletagmanager blocked");
    if (!allowed(csp, "script", SITE + "/analytics.js")) bad.push(rel + ": /analytics.js blocked");
    if (!allowed(csp, "connect", "https://region1.google-analytics.com/g/collect")) bad.push(rel + ": collect blocked");
    if (!allowed(csp, "connect", "https://www.google.com/g/collect")) bad.push(rel + ": google.com collect blocked");
    if (!allowed(csp, "img", "https://www.google-analytics.com/g/collect")) bad.push(rel + ": img blocked");
    // exactly the hosts GA4 needs: every non-own source in these directives is on Google's list
    for (const d of ["script-src", "script-src-elem", "connect-src", "img-src"]) {
      for (const s of csp[d] || []) {
        if (OWN_HOSTS.includes(s) || (ALLOWED_EXTRA[d] || ALLOWED_EXTRA["script-src"]).includes(s)) continue;
        bad.push(`${rel}: ${d} has ${s}`);
      }
    }
    if (/\*(?!\.)|'unsafe-eval'|'unsafe-inline'/.test((csp["script-src"] || []).join(" "))) bad.push(rel + ": script-src is looser than needed");
  }
  must(bad.length === 0, `${bad.length} CSP problem(s), first: ${bad.slice(0, 4).join(" | ")}`);
});

T("R8 in a real browser the sample pages report no CSP violation and still send the page view", async () => {
  for (const path of SAMPLE) {
    const { ctx, rec } = await world();
    const page = await ctx.newPage();
    const consoleErrs = [];
    page.on("console", (m) => { if (/Refused to/i.test(m.text())) consoleErrs.push(m.text()); });
    await page.goto(SITE + path);
    await settle(page);
    eq(await page.evaluate(() => window.__csp), [], `CSP violations on ${path}`);
    eq(consoleErrs, [], `CSP console errors on ${path}`);
    eq(pageViews(rec).length, 1, `page views on ${path}`);
    await ctx.close();
  }
});

// ------------------------------------------------------------------ R9
T("R9 not on localhost, not on a preview host", async () => {
  await control();
  for (const host of ["senoff.github.io", "localhost"]) {
    const { ctx, rec } = await world({ host });
    const page = await ctx.newPage();
    await page.goto(`https://${host}/privacy/`);
    await settle(page);
    eq(rec.google, [], `requests to Google from ${host}`);
    await ctx.close();
  }
});

T("R9 not on a local http server either", async () => {
  const srv = createServer((req, res) => {
    let p = req.url.split("?")[0]; if (p.endsWith("/")) p += "index.html";
    const full = join(ROOT, p);
    if (!existsSync(full)) { res.statusCode = 404; return res.end(); }
    res.setHeader("Content-Type", MIME[full.slice(full.lastIndexOf("."))] || "text/plain"); res.end(readFileSync(full));
  });
  await control();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const { ctx, rec } = await world({ localServer: true });
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${srv.address().port}/privacy/`);
  await settle(page);
  eq(rec.google, [], "requests to Google from localhost");
  await ctx.close(); srv.close();
});

T("R9 an automated browser (webdriver flag) is not a visit", async () => {
  await control();
  const { ctx, rec } = await world({ webdriver: true });
  const page = await ctx.newPage();
  await page.goto(SITE + "/");
  await settle(page);
  eq(rec.google, [], "requests to Google");
  await ctx.close();
});

T("R9 a headless user agent is not a visit", async () => {
  await control();
  const { ctx, rec } = await world({ ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/130.0 Safari/537.36" });
  const page = await ctx.newPage();
  await page.goto(SITE + "/");
  await settle(page);
  eq(rec.google, [], "requests to Google");
  await ctx.close();
});

// ------------------------------------------------------------------ R10
T("R10 the tag is not in the way of the page: Google's script starts only after the page has loaded", async () => {
  const { ctx } = await world();
  const page = await ctx.newPage();
  await page.goto(SITE + TOOL_PAGE);
  await settle(page);
  eq(await page.evaluate(() => window.__gtagState), "complete", "document.readyState when the Google script ran");
  await ctx.close();
});

// ------------------------------------------------------------------ privacy page (the card's exact text)
T("PRIVACY the page carries the Website analytics section before Telemetry, the current GDPR paragraph, and a new Last updated date", async () => {
  const html = readFileSync(join(ROOT, "privacy/index.html"), "utf8");
  const SECTION = "This website uses Google Analytics. We count page views (the address path, plus campaign tags), clicks to other sites, file downloads, scrolling, site searches and use of forms, along with which site sent you, your rough location, and your device and browser. A click or download record includes the link's address, and a search record includes the words searched. We also count when a web tool is used and when an install command is copied. We never send your file, its name or anything in it. Ad signals are off. In the EU, the UK and Switzerland it runs without cookies. If your browser sends a Do Not Track or Global Privacy Control signal, we don't load it at all. The API, the npm package and the connectors don't use Google Analytics.";
  const a = html.indexOf("<h2>Website analytics</h2>"), t = html.indexOf("<h2>Telemetry</h2>");
  must(a > 0 && t > a, "no Website analytics heading before Telemetry");
  must(html.slice(a, t).includes(SECTION), "the Website analytics text is not the card's exact text");
  // PM ruling 12-28: main's truthful GDPR paragraph (XLS-13353) replaced the card's sentence.
  must(html.includes("<strong>GDPR:</strong> we do hold some personal data. When you sign in we keep your email address"), "GDPR paragraph is not main's wording");
  must(!html.includes("we do not collect personally identifiable information"), "the outdated GDPR claim is back");
  const d = html.match(/Last updated:<\/strong> (\d{4}-\d{2}-\d{2})/);
  must(d && d[1] > "2026-10-14", "Last updated not changed");
});

// ------------------------------------------------------------------ run
async function main() {
  const only = process.argv[2];
  try { browser = await chromium.launch(); } catch (e) { console.error("cannot launch chromium: " + e.message); process.exit(2); }
  let failed = 0;
  for (const t of tests) {
    if (only && !t.id.startsWith(only)) continue;
    try { await t.fn(); console.log("ok   " + t.id); }
    catch (e) { failed++; console.log("FAIL " + t.id + "\n     " + String(e.message).split("\n")[0].slice(0, 400)); }
  }
  for (const m of new Set(MISSING)) console.log("NOTE " + m);
  await browser.close();
  console.log(failed ? `\n${failed} of ${tests.length} failed` : `\nall ${tests.length} passed`);
  process.exit(failed ? 1 : 0);
}
main();
