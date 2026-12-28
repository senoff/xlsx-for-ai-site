#!/usr/bin/env node
/* XLS-12753. The inventory import pages say only what the live tool does: none of the old false claims comes back.
 * Text is compared with entities decoded, inline tags dropped and line wraps folded, so a re-wrapped claim is still seen. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROOT, rel, run } from "./site-text.mjs";

const INV = join(ROOT, "importable/import-shopify-inventory");
const files = [
  join(INV, "index.html"), join(INV, "page.js"),
  ...readdirSync(INV).filter((d) => statSync(join(INV, d)).isDirectory()).map((d) => join(INV, d, "index.html")),
  join(ROOT, "importable/index.html"), join(ROOT, "tools/index.html"),
];
const norm = (s) => s.replace(/<\/?(em|strong|code)>/g, "").replace(/&(#x27|#39|rsquo);|\u2019/g, "'")
  .replace(/&mdash;/g, "—").replace(/&quot;/g, '"').replace(/\s+/g, " ");

const FALSE_CLAIMS = [
  "We map SKUs and quantities", "Upload your stock counts", "exactly which rows will change", "maps your SKU,",
  "or a row missing its SKU", "a reviewed file to check", "turned one stock list into", "flagging the decimals, blanks",
  "so you see exactly what will change", "Reviewed file", "to map SKUs and quantities",
  "Mapping your SKUs and quantities", "unmatched SKUs are flagged", "see what changes before you import",
  "has already been altered before you upload it again", "The free checker above will flag SKU values",
  "has already been affected before you upload", "catch a mismatch before you upload again",
  "drop the file into the checker above", "Free checker included", "line up with real locations",
  "will also flag columns whose header text", "to confirm your headers match exactly",
  "the checker above will flag headers", "will surface a SKU mismatch", "see exactly what values will be written",
  "Upload the corrected file below to check", "run a pre-upload check", "It will flag any remaining rows",
  "Check my inventory file before uploading", "Free checker tool included", "flags any row where the tracker column",
  "it will show you every row where the tracker", "checked for you, no reading", "point straight at the offending rows",
  "and how to hand it off so you never", "Below is the clean way to get it done", "returning a ready-to-upload CSV",
  "mismatched column", "returns a ready-to-upload CSV", "Takes just the file", "map products.csv", "map stock.xlsx",
  "turn inventory.xlsx",
].map(norm);

run([
  ["the inventory import, its guides and its two blurbs are all read", () => (files.length >= 22 ? [] : [`only ${files.length} files`])],
  ["no inventory page claims a check the tool does not do", () => files.flatMap((f) => {
    const text = norm(readFileSync(f, "utf8"));
    return FALSE_CLAIMS.filter((c) => text.includes(c)).map((c) => `${rel(f)}: "${c}"`);
  })],
]);
