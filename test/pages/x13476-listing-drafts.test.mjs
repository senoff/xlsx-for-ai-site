/*
 * x13476-listing-drafts.test.mjs - XLS-13476. listings/drafts.md holds one submission draft per
 * free listing, in the card's order. .nojekyll makes GitHub Pages serve the file as it is, so the
 * file read here is what https://xlsx-for-ai.dev/listings/drafts.md answers.
 *
 * Run: node test/pages/x13476-listing-drafts.test.mjs
 * Exit 0 = all pass, 1 = a case failed.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run } from "./site-text.mjs";

const SLUGS = [
  "awesome-mcp-servers", "awesome-remote-mcp-servers", "pulsemcp", "wong2", "mcpservers-org", "smithery",
  "mcp-so", "lobehub", "cursor-directory", "cline", "claudedirectory", "mymcptools", "futuretools", "uneed",
  "saashub", "alternativeto",
];
const REPO = "https://github.com/senoff/xlsx-for-ai";
const FILE = join(ROOT, "listings/drafts.md");
const text = existsSync(FILE) ? readFileSync(FILE, "utf8").replace(/\r\n/g, "\n") : null;
const { toolCount, functionClaim } = JSON.parse(readFileSync(join(ROOT, "plan-copy.json"), "utf8"));

const tagged = (slug) => `https://xlsx-for-ai.dev/?utm_source=${slug}&utm_medium=listing`;
// [heading, body] per "## " section; the text before the first one is dropped.
const sections = () => text.split(/^## /m).slice(1).map((s) => {
  const [head, ...body] = s.split("\n");
  return [head.trim(), body.join("\n")];
});
const onFile = (fn) => () => (text === null ? ["listings/drafts.md does not exist"] : fn());
// A listing with no section is an error in every per-section case.
const eachListing = (fn) => onFile(() => {
  const found = new Map(sections());
  return SLUGS.flatMap((slug) => (found.has(slug) ? fn(slug, found.get(slug)) : [`${slug}: no section`]));
});

run([
  ["the 16 listings, in card order", onFile(() => {
    const got = sections().map(([head]) => head);
    return got.join(" ") === SLUGS.join(" ") ? [] : [`want: ${SLUGS.join(", ")}`, `got:  ${got.join(", ")}`];
  })],
  ["each draft says where to submit and whether we are listed", eachListing((slug, body) => [
    ...(/^Submit at: \S/m.test(body) ? [] : [`${slug}: no "Submit at: " line`]),
    ...(/^Listed: (yes|no|unknown)\b/m.test(body) ? [] : [`${slug}: no "Listed: yes|no|unknown" line`]),
  ])],
  ["site links carry the listing tag", onFile(() => [
    ...(text.includes("?src=") ? ["the file has a ?src= server address"] : []),
    ...eachListing((slug, body) => {
      const link = body.match(/^Link: (\S+)\s*$/m)?.[1];
      const wrong = (body.match(/https?:\/\/(?:www\.)?xlsx-for-ai\.dev(?![\w.-]*\w)[^\s)\]`"'<>]*/g) ?? [])
        .map((u) => u.replace(/[.,;:]+$/, ""))
        .filter((u) => !u.endsWith(".png") && u !== tagged(slug));
      return [
        ...(link === tagged(slug) || link === REPO ? [] : [`${slug}: "Link: " is ${link ?? "missing"}`]),
        ...wrong.map((u) => `${slug}: untagged or mistagged ${u}`),
      ];
    })(),
  ])],
  ["one line, with the site's tool count", eachListing((slug, body) => {
    const line = `${toolCount} spreadsheet tools: recalc ${functionClaim}, repair refs, read, write, diff, audit.`;
    return body.includes(line) ? [] : [`${slug}: no "${line}"`];
  })],
]);
