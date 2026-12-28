#!/usr/bin/env node
/* XLS-13378. Every page that is not a redirect stub sends its path to the engine, cookie-free. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { ROOT, findHtml, isStub, rel, run } from "./site-text.mjs";

const API = "https://api.xlsx-for-ai.dev";
const TAG = '<script src="/view.js" defer></script>';
const pages = findHtml().map((f) => ({ name: rel(f), html: readFileSync(f, "utf8") })).filter((p) => !isStub(p.html));

function cspErrors({ name, html }) {
  const csp = (html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i) || [])[1];
  if (!csp) return [];
  const d = Object.fromEntries(csp.split(";").map((s) => s.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  const errs = [];
  if (!(d["connect-src"] || []).includes(API)) errs.push(`${name}: connect-src lacks ${API}`);
  if (!(d["script-src"] || d["default-src"] || []).includes("'self'")) errs.push(`${name}: script-src blocks /view.js`);
  return errs;
}

// Runs /view.js as a page load would; returns what it sent, and why it is wrong if it could not run.
function load({ host = "xlsx-for-ai.dev", pathname = "/", webdriver = false, beacon = true } = {}) {
  const file = join(ROOT, "view.js");
  if (!existsSync(file)) return { sent: [], errs: ["view.js is missing"] };
  const sent = [], errs = [];
  const forbid = (name) => ({ get: () => { errs.push(`view.js read ${name}`); return ""; }, set: () => { errs.push(`view.js wrote ${name}`); } });
  const navigator = { webdriver };
  if (beacon) navigator.sendBeacon = (url, body) => { sent.push([url, body]); return true; };
  const location = { hostname: host, host, pathname, search: "?q=1", hash: "#top", href: `https://${host}${pathname}?q=1#top` };
  const document = Object.defineProperties({}, { cookie: forbid("document.cookie"), referrer: forbid("document.referrer") });
  const box = Object.defineProperties({ navigator, location, document }, { localStorage: forbid("localStorage"), sessionStorage: forbid("sessionStorage") });
  box.window = box.self = box;
  try { vm.runInNewContext(readFileSync(file, "utf8"), box); } catch (e) { errs.push(`view.js threw: ${e.message}`); }
  return { sent, errs };
}
function expect(opts, paths) {
  const { sent, errs } = load(opts);
  const want = JSON.stringify(paths.map((path) => [`${API}/site-view`, JSON.stringify({ path })]));
  if (!errs.length && JSON.stringify(sent) !== want) errs.push(`${JSON.stringify(opts)}: sent ${JSON.stringify(sent)}, want ${want}`);
  return errs;
}

run([
  ["every page that is not a redirect stub loads /view.js once", () =>
    !pages.length ? ["no pages found"] : pages.filter((p) => p.html.split(TAG).length !== 2).map((p) => `${p.name}: needs exactly one ${TAG}`)],
  ["every such page with a CSP allows the script and the beacon", () => pages.flatMap(cspErrors)],
  ["view.js sends the path once on the live host, without query or hash", () => expect({ pathname: "/tools/compare/" }, ["/tools/compare/"])],
  ["view.js removes a trailing index.html", () =>
    [...expect({ pathname: "/tools/compare/index.html" }, ["/tools/compare/"]), ...expect({ pathname: "/index.html" }, ["/"])]],
  ["view.js sends nothing on localhost", () => expect({ host: "localhost" }, [])],
  ["view.js sends nothing under webdriver", () => expect({ webdriver: true }, [])],
  ["view.js sends nothing, without error, when there is no sendBeacon", () => expect({ beacon: false }, [])],
]);
