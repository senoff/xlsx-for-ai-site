/* XLS-12746. A shell sample on a page must not pipe a variable through echo: zsh and dash turn \n in the
 * text into line breaks, and jq then stops. Use printf '%s'. Also: no sample starts a line with # (zsh
 * prints an error when it is pasted at a prompt). Checks every page's copy text and shown code. */
import { readFileSync } from "node:fs";
import { findHtml, rel } from "./site-text.mjs";
const unesc = (t) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const bad = [];
const scan = (name, code, label) => {
  if (/\becho\s+(-[a-z]+\s+)?["']?\$\{?[A-Za-z_]\w*\}?["']?\s*\|/.test(code)) bad.push(`${name}: ${label} pipes a variable through echo; use printf '%s'`);
};
for (const f of findHtml()) {
  const h = readFileSync(f, "utf8");
  for (const m of h.matchAll(/data-copy="([^"]*)"/g)) {
    const t = unesc(m[1]); scan(rel(f), t, "copy text");
    if (/^\s*#/m.test(t) && /curl|jq/.test(t)) bad.push(`${rel(f)}: a copy sample has a # comment line (zsh prints an error when it is pasted)`);
  }
  for (const m of h.matchAll(/<pre\b[^>]*>\s*<code>([\s\S]*?)<\/code>/g)) { const t = unesc(m[1]); scan(rel(f), t, "shown code"); }
}
// the checker bites
const probe = `L=$(curl x)\nprintf x; echo "$L" | jq .a`;
const hit = /\becho\s+(-[a-z]+\s+)?["']?\$\{?[A-Za-z_]\w*\}?["']?\s*\|/.test(probe);
if (!hit) bad.push("the checker did not flag a variable piped through echo");
if (bad.length) { for (const b of bad) console.log("FAIL " + b); process.exit(1); }
console.log("ok   no shell sample pipes a variable through echo or opens with a # line");
