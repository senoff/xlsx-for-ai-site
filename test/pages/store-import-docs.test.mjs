#!/usr/bin/env node
/* XLS-13208. The developers page says which store-import commands are refused and how to fix them. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = (page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0];
run([
  ["the store-import section names the refusal, its codes and the fix", () =>
    ["command_not_supported", "sub_command_not_supported", "bad_request", "blank or <code>MERGE</code>"]
      .filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`)],
  ["the store-import section names the BigCommerce Modern export", () =>
    section.includes("Modern Product Import/Export export") ? [] : ["section is missing: Modern Product Import/Export export"]],
  ["the page links to the section", () => page.includes('href="#store-import"') ? [] : ["no link to #store-import"]],
  ["the section does not offer NEW or UPDATE as a fix", () => section.includes("NEW, UPDATE or MERGE") ? ["section says NEW, UPDATE or MERGE"] : []],
]);
