// Shared helpers for the AI-facing-docs tests (XLS-11765). Not a test itself.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SKIP_DIRS = new Set(["node_modules", "scripts", "test"]);
export const snapshot = JSON.parse(readFileSync(join(ROOT, "test/fixtures/tools-snapshot.json"), "utf8"));

export function findHtml(dir = ROOT, out = []) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".")) continue;
    const full = join(dir, name);
    let st; try { st = statSync(full); } catch { continue; }
    if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) findHtml(full, out); }
    else if (name.endsWith(".html")) out.push(full);
  }
  return out;
}
export const rel = (f) => relative(ROOT, f).split(sep).join("/");
export const isStub = (h) => /<meta\b[^>]*\bhttp-equiv\s*=\s*["']refresh["']/i.test(h);

export function visibleText(html) {
  const meta = [...html.matchAll(/<meta\b[^>]*\bcontent\s*=\s*"([^"]*)"/gi)].map((m) => m[1]).join(" ");
  return (meta + " " + html
    .replace(/<!--[\s\S]*?-->/g, " ").replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/&nbsp;/g, " ").replace(/&(rsquo|lsquo|#39);/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}
// Every public text surface: { name, text } for each page plus llms.txt when present.
export function surfaces() {
  const out = findHtml().filter((f) => !isStub(readFileSync(f, "utf8")))
    .map((f) => ({ name: rel(f), text: visibleText(readFileSync(f, "utf8")) }));
  const l = join(ROOT, "llms.txt");
  if (existsSync(l)) out.push({ name: "llms.txt", text: readFileSync(l, "utf8").replace(/\s+/g, " ") });
  return out;
}
export function run(checks) {
  let bad = 0;
  for (const [name, fn] of checks) {
    const errs = fn();
    if (errs.length) { bad++; console.error(`FAIL ${name}`); errs.slice(0, 12).forEach((e) => console.error("  - " + e)); if (errs.length > 12) console.error(`  ... ${errs.length - 12} more`); }
    else console.log(`ok   ${name}`);
  }
  process.exit(bad ? 1 : 0);
}
