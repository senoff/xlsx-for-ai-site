#!/usr/bin/env node
/* XLS-13586: the response headers of scripts/security-headers.mjs. The rule cases read the module; the frame cases
 * load pages in headless Chrome, every URL answered here, and see whether the browser lets the framed page show.
 * No network. */
const PANE = "https://xlsx-for-ai.dev/live-excel-trial/?_host_Info=Excel";
const HOME = "https://xlsx-for-ai.dev/";

// [case name, framed page, parents outermost first, must it load]
const FRAMES = [
  ["frame: pane loads under excel.officeapps.live.com inside contoso.sharepoint.com", PANE, ["https://contoso.sharepoint.com", "https://excel.officeapps.live.com"], true],
  ["frame: pane loads under excel.cloud.microsoft", PANE, ["https://excel.cloud.microsoft"], true],
  ["frame: pane loads under onedrive.live.com", PANE, ["https://onedrive.live.com"], true],
  ["frame: pane loads top-level (desktop webview case)", PANE, [], true],
  ["frame: home page loads under xlsx-for-ai.dev", HOME, ["https://xlsx-for-ai.dev"], true],
  ["frame: pane blocked under evil.example", PANE, ["https://evil.example"], false],
  ["frame: pane blocked under excel.officeapps.live.com inside evil.example", PANE, ["https://evil.example", "https://excel.officeapps.live.com"], false],
  ["frame: home page blocked under excel.officeapps.live.com", HOME, ["https://excel.officeapps.live.com"], false],
];
const ruleNames = [
  "rules: A sets nosniff, HSTS max-age=300, Referrer-Policy",
  "rules: HSTS has no includeSubDomains or preload",
  "rules: no rule sets X-Frame-Options",
  "rules: B excludes and C matches /live-excel-trial/",
];

let mod;
try {
  mod = await import(new URL("../../scripts/security-headers.mjs", import.meta.url).href);
} catch (e) {
  for (const c of [...ruleNames, ...FRAMES.map((f) => f[0])]) console.log(`FAIL ${c}: scripts/security-headers.mjs did not load (${e.code ?? e.message})`);
  process.exit(1);
}
const { RULES, TRIAL_PREFIX, expectedHeaders } = mod;
const { chromium } = await import("playwright");

let bad = 0;
const report = (name, why) => { if (why) bad++; console.log(why ? `FAIL ${name}: ${why}` : `ok   ${name}`); };
const paths = ["/", "/tools/convert-excel-to-csv/", "/live-excel-trial/", "/live-excel-trial/manifest.xml"];
const sent = (rule) => Object.fromEntries(Object.entries(rule.action_parameters.headers).map(([k, v]) => [k.toLowerCase(), `${v.operation} ${v.value}`]));

const A = { "x-content-type-options": "nosniff", "strict-transport-security": "max-age=300", "referrer-policy": "strict-origin-when-cross-origin" };
const wrongA = paths.flatMap((p) => Object.entries(A).filter(([k, v]) => expectedHeaders(p)[k] !== v || sent(RULES[0])[k] !== `set ${v}`).map(([k]) => `${p} ${k}`));
report(ruleNames[0], wrongA.length ? `wrong for ${wrongA.join(", ")}` : RULES[0].expression !== '(http.host eq "xlsx-for-ai.dev")' ? `rule A expression is ${RULES[0].expression}` : "");

const hsts = [...paths.map((p) => expectedHeaders(p)["strict-transport-security"]), ...RULES.map((r) => sent(r)["strict-transport-security"])].filter(Boolean);
report(ruleNames[1], hsts.length === 0 || hsts.some((v) => /includesubdomains|preload/i.test(v)) ? `HSTS values: ${JSON.stringify(hsts)}` : "");

const xfo = [...paths.flatMap((p) => Object.keys(expectedHeaders(p))), ...RULES.flatMap((r) => Object.keys(sent(r)))].filter((k) => k === "x-frame-options");
report(ruleNames[2], xfo.length ? "x-frame-options is set" : "");

const [, B, C] = RULES;
const trial = `starts_with(http.request.uri.path, "${TRIAL_PREFIX}")`;
const ancestors = (p) => expectedHeaders(p)["content-security-policy"];
report(ruleNames[3],
  TRIAL_PREFIX !== "/live-excel-trial/" ? `prefix is ${TRIAL_PREFIX}`
  : RULES.length !== 3 ? `${RULES.length} rules`
  : B.expression !== `(http.host eq "xlsx-for-ai.dev" and not ${trial})` ? `rule B expression is ${B.expression}`
  : C.expression !== `(http.host eq "xlsx-for-ai.dev" and ${trial})` ? `rule C expression is ${C.expression}`
  : paths.slice(0, 2).some((p) => ancestors(p) !== "frame-ancestors 'self'") ? "a page outside the trial is not 'self' only"
  : paths.slice(2).some((p) => sent(C)["content-security-policy"] !== `set ${ancestors(p)}` || !ancestors(p).includes("https://*.officeapps.live.com")) ? "a trial path does not get rule C"
  : "");

const browser = await chromium.launch();
for (const [name, target, parents, mustLoad] of FRAMES) {
  const page = await browser.newPage();
  try {
    const chain = [...parents.map((origin, i) => `${origin}/parent-${i}`), target];
    let asked = false;
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url === target) {
        asked = true;
        return route.fulfill({ contentType: "text/html", headers: expectedHeaders(new URL(url).pathname), body: "<p id=ok>loaded</p>" });
      }
      const next = chain[chain.indexOf(url) + 1];
      if (chain.includes(url) && next) return route.fulfill({ contentType: "text/html", body: `<iframe src="${next}"></iframe>` });
      return route.abort();
    });
    await page.goto(chain[0], { waitUntil: "load", timeout: 10000 });
    const shows = async () => {
      for (const f of page.frames()) if (f.url() === target && await f.locator("#ok").count().catch(() => 0)) return true;
      return false;
    };
    let loaded = false;
    // A page that must load is waited for; one that must be blocked gets the same time to show up.
    for (let i = 0; i < (mustLoad ? 50 : 10) && !loaded; i++) { loaded = await shows(); if (!loaded) await page.waitForTimeout(100); }
    report(name, !asked ? "the framed page was never asked for" : loaded === mustLoad ? "" : loaded ? "the framed page loaded" : "the framed page did not load");
  } catch (e) {
    report(name, String(e.message).split("\n")[0]);
  }
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
