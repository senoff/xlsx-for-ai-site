#!/usr/bin/env node
/* XLS-13407. The developers page says a large import plan can be sent over several calls. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
run([
  ["the store-import section states plan sessions", () =>
    ["Large import plans can be sent over several calls", "session_id", "rows_before", "final: false",
      "final: true", "session_unsupported_entity"]
      .filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`)],
]);
