#!/usr/bin/env node
/* XLS-11765 item 4. The site says xlsx_convert can build an .xlsx from a live Google Sheet (not only that
 * xlsx_read reads one): one page sentence names xlsx_convert, a live Google Sheet and .xlsx together. */
import { surfaces, run } from "./site-text.mjs";

run([
  ["a page says xlsx_convert builds an .xlsx from a live Google Sheet", () => {
    const ok = surfaces().filter((s) => s.name !== "llms.txt").some((s) =>
      s.text.split(/(?<=[.!?])\s+/).some((x) => /xlsx_convert/.test(x) && /live/i.test(x) && /google sheet/i.test(x) && /\.xlsx/.test(x)));
    return ok ? [] : ["no sentence on any page names xlsx_convert, a live Google Sheet and .xlsx together"];
  }],
]);
