#!/usr/bin/env node
/* XLS-13934. Six skill files for AI agents under skills/, plus a README. Each is public text served raw,
 * so the test reads the files as served: they exist, name only tools the engine serves (test/fixtures/
 * tools-snapshot.json), carry the exact Connect line, and state the measured limits of each tool. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, snapshot, run } from "./site-text.mjs";

const SKILLS = {
  "pre-send-excel-audit": ["xlsx_check", "xlsx_doctor", "xlsx_external_links"],
  "broken-external-links-fixer": ["xlsx_external_links", "xlsx_healer_diagnose", "xlsx_healer_cure"],
  "macro-hidden-data-inspector": ["xlsx_macros", "xlsx_vault_scan", "xlsx_properties", "xlsx_doctor"],
  "pii-redaction-before-upload": ["xlsx_pii_scan", "xlsx_redact", "xlsx_pii_scan"],
  "large-file-cleaner": ["xlsx_upload_link", "csv_check", "xlsx_data_clean"],
  "shopify-csv-validator": ["csv_check", "shopify_products_import", "shopify_inventory_import",
    "shopify_product_metafields_import", "shopify_url_redirects_import"],
};
const NAMES = Object.keys(SKILLS);
const ADDRESS = "https://api.xlsx-for-ai.dev/mcp";
const CONNECT = `claude mcp add --transport http xlsx-for-ai ${ADDRESS} --header "x-xfa-toolset: all"`;
const INSTALL = "mkdir -p ~/.claude/skills/NAME && curl -fsSL https://xlsx-for-ai.dev/skills/NAME/SKILL.md -o ~/.claude/skills/NAME/SKILL.md";
const SITE = /https:\/\/xlsx-for-ai\.dev(?![\w-]|\.\w)/;
const TOOLISH = /\b(?:xlsx|csv|importable|shopify|printful|printify)_[a-z0-9_]+\b/g;
const real = new Set([...snapshot.all, ...snapshot.public]);

const read = (path) => existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path), "utf8").replace(/\r\n/g, "\n") : null;
const skillPath = (n) => `skills/${n}/SKILL.md`;
// Prose without emphasis marks, backquotes or line wraps, for matching a stated claim.
const prose = (t) => t.replace(/[*`]/g, "").replace(/\s+/g, " ");
// The body of the "## <title>" section, up to the next heading of the same or a higher level; null when absent.
function section(t, title) {
  const h = new RegExp(`^(#{1,3})[ \\t]+${title}\\b.*$`, "im").exec(t);
  if (!h) return null;
  const rest = t.slice(h.index + h[0].length);
  const end = rest.search(new RegExp(`^#{1,${h[1].length}}[ \\t]`, "m"));
  return end < 0 ? rest : rest.slice(0, end);
}
// Run fn over each skill file; a missing file is a failure of every check.
const each = (fn, names = NAMES) => () => names.flatMap((n) => {
  const t = read(skillPath(n));
  return t === null ? [`${skillPath(n)} is missing`] : fn(t, n).map((e) => `${skillPath(n)}: ${e}`);
});
// Every public file of this card: the six skills and the README.
const everyFile = (fn) => () => [...NAMES.map(skillPath), "skills/README.md"].flatMap((p) => {
  const t = read(p);
  return t === null ? [`${p} is missing`] : fn(t).map((e) => `${p}: ${e}`);
});
const need = (t, claims) => claims.filter(([, re]) => !re.test(t)).map(([what]) => `does not say: ${what}`);

const BANNED = [
  ["'virus'", /virus/i],
  ["a link is deleted", /delet\w* (the )?(external )?link/i],
  ["an old file type", /\.(xls|xlsb|ods)(?![a-z])/i],
  ["a no sign-in promise", /\bno sign[- ]?(in|up)\b/i],
];

const CLAIMS = {
  "pre-send-excel-audit": [
    ["saved values can be out of date", /out[- ]of[- ]date/i],
    ["error cells are reported with their cells", /error/i],
    ["change nothing without asking", /without asking|ask(ing)? (the user )?(first|before)/i],
  ],
  "broken-external-links-fixer": [
    ["the link record stays", /link record[^.]*\b(stays|remains|is kept)\b/i],
    ["the link list still shows it with 0 cells", /\b(0|zero|no) cells\b/i],
    ["formulas become their saved values", /saved values?/i],
    ["the saved value may be out of date", /out of date/i],
    ["the work is done in a copy", /\bcopy\b/i],
    ["stop when a linked cell has no saved value", /no saved value/i],
    ["run xlsx_check first", /xlsx_check/],
    ["the source_deleted_freeze operation", /source_deleted_freeze/],
  ],
  "macro-hidden-data-inspector": [
    ["module names", /module names/i],
    ["the macro source is not read", /\b(not|no)\b[^.]*\bsource\b|\bsource\b[^.]*\bnot\b/i],
    ["very hidden sheets", /very[- ]hidden/i],
    ["file properties", /propert(y|ies)/i],
  ],
  "pii-redaction-before-upload": [
    ['the redact option "mode": "pii"', /"mode"\s*:\s*"pii"/],
    ["re-scan the redacted copy", /re-?scan/i],
    ["report anything left before the user shares the copy", /before[^.]*\bshar(e|es|ing)\b/i],
    ["name finding is not a guarantee", /not a guarantee/i],
    ["names are found by a classifier", /classifier/i],
    ["a redacted cell is replaced whole", /replaced whole|whole cell|entire cell/i],
    ["the privacy page is linked", /https:\/\/xlsx-for-ai\.dev\/privacy/],
  ],
  "large-file-cleaner": [
    ["the diagnose mode", /diagnose/],
    ["the execute mode", /execute/],
    ["a stray quote gives malformed_csv", /malformed_csv/],
    ["the CSV limit of 200 MB", /200 ?MB/],
    ["the Excel limit of 100 MB", /100 ?MB/],
    ["the receipt's list of fixes", /receipt/i],
    ["the work leaves the original as it was (a copy)", /\bcopy\b/i],
  ],
  "shopify-csv-validator": [
    ['"Could not resolve" means not ready', /Could not resolve/],
    ['"Needs you" means not ready', /Needs you/],
    ["such a result is not ready", /\bnot ready\b/i],
    ["redirect check: the same source twice", /same source[^.;]*twice|duplicate sources?/i],
    ["redirect check: source = target", /source (=|equals|is the same as|same as|matches) ?(the |its )?target|source and target (are )?(the same|identical|equal)/i],
    ["redirect check: A to B plus B to A", /A (to|->|→) B\b.{0,40}\bB (to|->|→) A\b/],
    ["redirect check: empty source or target", /(empty|blank) (source|target)/i],
  ],
};

run([
  ["six skill files, name matches folder, description present", each((t, n) => {
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(t);
    if (!fm) return ["no frontmatter block"];
    const errs = [];
    const name = /^name:[ \t]*(.*)$/m.exec(fm[1]);
    if (!name || name[1].trim().replace(/^["']|["']$/g, "") !== n) errs.push(`frontmatter name is ${name ? name[1].trim() : "absent"}, expected ${n}`);
    const d = /^description:[ \t]*(.*(\n[ \t]+.*)*)/m.exec(fm[1]);
    if (!d || d[1].replace(/^[>|][+-]?/, "").replace(/["']/g, "").trim().length < 20) errs.push("no description saying when to use it");
    return errs;
  })],
  ["every tool named in a skill is one the engine serves", everyFile((t) =>
    [...new Set(t.match(TOOLISH) || [])].filter((x) => !real.has(x)).map((x) => `names ${x}, which the engine does not serve`))],
  ["each skill names its own tools", each((t, n) => {
    const steps = section(t, "Steps");
    if (steps === null) return ["no Steps section"];
    const named = steps.match(TOOLISH) || [];
    // The upload link may be taken in "Hand the file over"; the four Shopify tools are picked by file type.
    const errs = SKILLS[n].filter((x) => !(x === "xlsx_upload_link" ? t : steps).includes(x)).map((x) => `Steps do not name ${x}`);
    if (errs.length) return errs;
    const order = n === "shopify-csv-validator"
      ? SKILLS[n].slice(1).map((x) => ["csv_check", x])
      : [SKILLS[n].filter((x) => x !== "xlsx_upload_link")];
    for (const seq of order) {
      let at = 0;
      for (const x of seq) {
        const i = named.indexOf(x, at);
        if (i < 0) { errs.push(`Steps do not use the tools in order ${seq.join(", ")}`); break; }
        at = i + 1;
      }
    }
    return errs;
  })],
  ["each skill has the Connect line and the site link", each((t) => {
    const errs = [];
    for (const h of ["Connect", "Hand the file over", "Steps", "Report to the user", "Limits"]) if (section(t, h) === null) errs.push(`no "${h}" section`);
    const lines = t.split("\n").map((l) => l.trim());
    if (!lines.includes(CONNECT)) errs.push(`no line that is exactly: ${CONNECT}`);
    const others = lines.filter((l) => l !== CONNECT).join("\n");
    if (!others.includes(ADDRESS) || !others.includes("x-xfa-toolset")) errs.push("does not give the address and header for other apps");
    const hand = section(t, "Hand the file over");
    if (hand !== null) for (const w of ["file_text", "xlsx_upload_link", "base64"]) if (!hand.includes(w)) errs.push(`"Hand the file over" does not mention ${w}`);
    if (!SITE.test(t)) errs.push("no link to https://xlsx-for-ai.dev");
    return errs;
  })],
  ["no banned wording", everyFile((t) => {
    const errs = BANNED.filter(([, re]) => re.test(prose(t))).map(([what, re]) => `says ${what}: "${re.exec(prose(t))[0]}"`);
    for (const m of prose(t).matchAll(/(\bover\s+)?\b(\d[\d,]*)\+?\s+(?:Excel\s+)?functions\b/gi))
      if (!m[1] || m[2] !== "350") errs.push(`function count other than "over 350": "${m[0]}"`);
    return errs;
  })],
  ["claims that must be there", each((t, n) => {
    const errs = need(prose(t), CLAIMS[n]);
    if (n === "pii-redaction-before-upload") {
      if (t.includes("xlsx_pii_clean")) errs.push("names xlsx_pii_clean, which leaves names in");
      const named = (section(t, "Steps") || "").match(TOOLISH) || [];
      const redact = named.indexOf("xlsx_redact");
      if (redact < 0 || named.indexOf("xlsx_pii_scan", redact + 1) < 0) errs.push("Steps do not scan again after xlsx_redact");
    }
    return errs;
  })],
  ["README lists all six", () => {
    const t = read("skills/README.md");
    if (t === null) return ["skills/README.md is missing"];
    const errs = NAMES.filter((n) => !t.split("\n").some((l) => l.includes(n) && l.replaceAll(n, "").replace(/[^a-z]/gi, "").length >= 15))
      .map((n) => `no line listing ${n} with what it does`);
    if (!t.split("\n").some((l) => l.trim().replace(/^`|`$/g, "") === INSTALL)) errs.push(`no install line that is exactly: ${INSTALL}`);
    return errs;
  }],
]);
