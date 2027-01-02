#!/usr/bin/env node
/* XLS-13272. The developers page states xlsx_remote_files and the pages publish rules (publishNotes). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
const states = (phrases) => () => phrases.filter((s) => !section.includes(s)).map((s) => `section is missing: ${s}`);
run([
  ["the store-import section states xlsx_remote_files", states(
    ["xlsx_remote_files (beta, needs a key)", "FTP, FTPS or SFTP server", "file handle", "overwriting"])],
  ["the store-import section states the date patterns, date, time_zone and literal braces", states(
    ["fill date patterns such as {date} (YYYY-MM-DD)", "send date (an ISO-8601 instant with Z or an offset) and time_zone (an IANA zone name)",
     "today in UTC", "write {{ or }} for a literal brace"])],
  ["the store-import section states the pages publish rules", states(
    ["publishNotes", "not an ISO-8601 time with Z or an offset", "cannot be imported", "ignored"])],
]);
