#!/usr/bin/env node
/* XLS-13907. The homepage meta description is the Rubric brief's text, 50-155 characters, on no other page.
 * Run: node test/pages/x13907-home-meta-description.test.mjs */
import { readFileSync } from "node:fs";
import { findHtml, isStub, rel, run } from "./site-text.mjs";

const WANT = "Hosted spreadsheet tools any AI agent can call with no install: read and check Excel files, recalculate formulas, and handle big files.";

const descriptions = (h) => [...h.matchAll(/<meta\s+name="description"\s+content="([^"]*)"/gi)].map((m) => m[1]);
const pages = findHtml().map((f) => ({ name: rel(f), html: readFileSync(f, "utf8") })).filter((p) => !isStub(p.html));
const home = pages.find((p) => p.name === "index.html");
const head = home.html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)[1];
const got = descriptions(head);

run([
  ["homepage head has one meta description, the brief's text", () =>
    got.length === 1 && got[0] === WANT ? [] : [`got ${JSON.stringify(got)}`]],
  ["homepage meta description is 50-155 characters", () =>
    got.every((d) => d.length >= 50 && d.length <= 155) && got.length ? [] : [`lengths ${got.map((d) => d.length)}`]],
  ["no other page has the homepage meta description", () =>
    pages.filter((p) => p !== home && descriptions(p.html).some((d) => got.includes(d))).map((p) => p.name)],
]);
