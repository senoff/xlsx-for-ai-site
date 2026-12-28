#!/usr/bin/env node
// XLS-13378. Adds the page-view beacon to every sitemap.xml page that is not a redirect
// stub (the engine counts by the same list), and lets each page's CSP (where it has one)
// load and send it. Safe to re-run.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://api.xlsx-for-ai.dev";
const TAG = '<script src="/view.js" defer></script>';

function allow(csp) {
  const parts = csp.split(";").map((s) => s.trim()).filter(Boolean);
  const at = (name) => parts.findIndex((p) => p.split(/\s+/)[0] === name);
  const script = at("script-src");
  if (script >= 0) parts[script] = parts[script].replace("'none'", "'self'");
  const connect = at("connect-src");
  if (connect < 0) parts.push(`connect-src 'self' ${API}`);
  else if (!parts[connect].split(/\s+/).includes(API)) parts[connect] += ` ${API}`;
  return parts.join("; ");
}

let changed = 0;
for (const [, path] of readFileSync(join(ROOT, "sitemap.xml"), "utf8").matchAll(/<loc>https:\/\/xlsx-for-ai\.dev\/([^<]*)<\/loc>/g)) {
  const file = join(ROOT, path, path === "" || path.endsWith("/") ? "index.html" : "");
  if (!file.endsWith(".html")) continue;
  const html = readFileSync(file, "utf8");
  if (/<meta\b[^>]*\bhttp-equiv\s*=\s*["']refresh["']/i.test(html)) continue;
  let out = html.replace(/(http-equiv="Content-Security-Policy"\s+content=")([^"]*)"/i, (_, head, csp) => `${head}${allow(csp)}"`);
  if (!out.includes(TAG)) out = out.replace(/<\/head>/i, () => `${TAG}\n</head>`);
  if (out !== html) { writeFileSync(file, out); changed++; }
}
console.log(`${changed} pages changed`);
