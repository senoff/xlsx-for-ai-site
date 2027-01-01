#!/usr/bin/env node
/* XLS-14159 (site half of XLS-13691). The developers page says what blog_posts_write_step does. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run, visibleText } from "./site-text.mjs";

const page = readFileSync(join(ROOT, "developers/index.html"), "utf8");
const section = visibleText((page.match(/<h3 id="store-import">[\s\S]*?(?=<h3\b)/) || [""])[0]);
const para = (page.match(/<p>Store writes\.[\s\S]*?<\/p>/) || [""])[0];
const S = "blog_posts_write_step turns a planned blog post into the Shopify call you send yourself.";
run([
  ["the Store writes paragraph says what blog_posts_write_step does", () => [
    ...(section.includes(S) ? [] : [`section is missing: ${S}`]),
    ...(para.includes(`In <code>shopify_store_ops</code>, ${S}`) ? [] : ["Store writes paragraph is missing the blog_posts_write_step sentence"]),
  ]],
]);
