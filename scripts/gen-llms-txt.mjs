#!/usr/bin/env node
/* gen-llms-txt.mjs: regenerate /llms.txt (XLS-11765). Tool names and order come from the openapi snapshot
 * (test/fixtures/tools-snapshot.json, "public" list); each tool's plain-words line is in scripts/llms-tool-lines.json.
 * Fails if the two disagree, so a new or removed tool cannot slip through.
 * Usage: node scripts/gen-llms-txt.mjs   (from the repo root; writes ./llms.txt) */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const snap = JSON.parse(readFileSync(join(ROOT, "test/fixtures/tools-snapshot.json"), "utf8")).public;
const lines = JSON.parse(readFileSync(join(ROOT, "scripts/llms-tool-lines.json"), "utf8"));
delete lines._note;
const missing = snap.filter((t) => !lines[t]), extra = Object.keys(lines).filter((t) => !snap.includes(t));
if (missing.length || extra.length) { console.error(`gen-llms-txt: missing lines: ${missing}; lines for unknown tools: ${extra}`); process.exit(1); }

const out = `# xlsx-for-ai

> xlsx-for-ai gives AI assistants and apps a spreadsheet engine: read, check, repair, recalculate, convert and write Excel workbooks and CSV files, and read a live Google Sheet. It is a connector for Claude, Cursor and other MCP clients, and the same ${snap.length} tools are a plain HTTP API. The engine recalculates over 350 Excel functions, plus the functions only Google Sheets has.

## Google Sheets and recalculation

- Google Sheets: read a live Sheet by its ID with the read tool, or build an .xlsx from a live Sheet with the convert tool. Both are listed below, and both need a Google access token with Sheets read access that the caller supplies.
- Recalculation: use the eval tool for formulas, or the read tool with evaluate set, which recalculates uploaded files and files reached by a link. On a live Google Sheet, the read tool returns Google's own computed values and recalculates nothing. There is no separate recalc tool.

## Tools

${snap.map((t) => `- ${t}: ${lines[t]}`).join("\n")}

## Docs

- [Developers: the raw HTTP API](https://xlsx-for-ai.dev/developers/)
- [API reference](https://api.xlsx-for-ai.dev/api/v1/reference)
- [Google Sheets guides](https://xlsx-for-ai.dev/google-sheets/)
`;
writeFileSync(join(ROOT, "llms.txt"), out);
console.log(`gen-llms-txt: wrote llms.txt (${snap.length} tools)`);
