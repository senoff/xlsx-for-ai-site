#!/usr/bin/env node
// XLS-13378. Adds the page-view beacon to every page that is not a redirect stub,
// and lets each page's CSP (where it has one) load and send it. Safe to re-run.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = new Set(["node_modules", "scripts", join("test", "fixtures")]);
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
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".")) continue;
    const full = join(dir, name);
    if (SKIP.has(relative(ROOT, full))) continue;
    if (statSync(full).isDirectory()) { walk(full); continue; }
    if (!name.endsWith(".html")) continue;
    const html = readFileSync(full, "utf8");
    if (/<meta\b[^>]*\bhttp-equiv\s*=\s*["']refresh["']/i.test(html)) continue;
    let out = html.replace(/(http-equiv="Content-Security-Policy"\s+content=")([^"]*)"/i, (_, head, csp) => `${head}${allow(csp)}"`);
    if (!out.includes(TAG)) out = out.replace(/<\/head>/i, () => `${TAG}\n</head>`);
    if (out !== html) { writeFileSync(full, out); changed++; }
  }
}
walk(ROOT);
console.log(`${changed} pages changed`);
