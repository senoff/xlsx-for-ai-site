#!/usr/bin/env node
/* XLS-13930. The /support/ meta description describes support (Rubric brief v5, phase 4D). */
import { readFileSync } from "node:fs";
import { findHtml, isStub, rel, run } from "./site-text.mjs";

const WANT = "Email xlsx-for-ai support for help. See which details to include, such as the tool name, your app, and the exact error text.";
const pages = findHtml().map((f) => [rel(f), readFileSync(f, "utf8")]).filter(([, h]) => !isStub(h));
const descriptions = (h) => [...h.matchAll(/<meta name="description" content="([^"]*)">/g)].map((m) => m[1]);
const support = descriptions(pages.find(([name]) => name === "support/index.html")?.[1] ?? "");

run([
  ["support description is the brief's text", () => support.length === 1 && support[0] === WANT ? [] : [`reads ${JSON.stringify(support)}`]],
  ["support description is 50 to 155 characters", () => support[0]?.length >= 50 && support[0].length <= 155 ? [] : [`length ${support[0]?.length}`]],
  ["support description is on no other page", () => pages.filter(([name, h]) => name !== "support/index.html" && descriptions(h).includes(support[0])).map(([name]) => `${name} has the same text`)],
]);
