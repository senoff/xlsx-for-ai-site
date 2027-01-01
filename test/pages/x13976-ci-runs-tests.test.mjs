// XLS-13976: build-validate, the site's one CI check, runs every part of `npm test` on every
// PR head and on every push to main. A static read of package.json and the workflow.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, run } from "./site-text.mjs";

const workflow = readFileSync(join(ROOT, ".github/workflows/build-validate.yml"), "utf8");
const parts = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
  .scripts.test.split("&&").map((p) => p.trim()).filter(Boolean);

// Every shell command a `run:` key executes, one-line or block, with its line number.
// Comment lines are not commands.
function commands(text) {
  const out = [];
  let block = null; // column of the `run:` key that opened the current block scalar
  text.split("\n").forEach((line, i) => {
    const s = line.trim();
    if (block !== null) {
      if (!s || line.search(/\S/) > block) {
        if (s && !s.startsWith("#")) out.push({ cmd: s, line: i });
        return;
      }
      block = null;
    }
    const m = line.match(/^(\s*(?:-\s+)?)run:\s*(.*?)\s*$/);
    if (!m) return;
    if (/^[|>]/.test(m[2])) block = m[1].length;
    else if (m[2]) out.push({ cmd: m[2], line: i });
  });
  return out;
}
const without = (text, drop) => {
  const gone = new Set(commands(text).filter((c) => drop(c.cmd)).map((c) => c.line));
  return text.split("\n").filter((_, i) => !gone.has(i)).join("\n");
};
// The parts of `npm test` that no `run:` command runs.
function missing(text) {
  const cmds = new Set(commands(text).map((c) => c.cmd));
  return cmds.has("npm test") ? [] : parts.filter((p) => !cmds.has(p));
}

run([
  ["build-validate runs on every PR head and on push to main", () => {
    const code = workflow.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
    const on = code.match(/^on:\n((?:[ \t]+.*\n|\n)+)/m)?.[1] ?? "";
    const errs = [];
    if (!/^  pull_request:\n    types:\s*\[[^\]]*\bsynchronize\b[^\]]*\]/m.test(on)) errs.push("no pull_request trigger with synchronize");
    if (!/^  push:\n    branches:\s*\[\s*main\s*\]/m.test(on)) errs.push("no push trigger with branches: [main]");
    return errs;
  }],
  ["build-validate runs npm test", () =>
    commands(workflow).some((c) => c.cmd === "npm test") ? [] : ["no `run: npm test` line in build-validate.yml"]],
  ["npm test runs after the browser install and before the generators rewrite files", () => {
    const cmds = commands(workflow);
    const at = (test) => cmds.find((c) => test(c.cmd))?.line;
    const tests = at((c) => c === "npm test");
    if (tests === undefined) return ["no `run: npm test` line to place"];
    const errs = [];
    const install = at((c) => c.startsWith("npx playwright install"));
    if (install === undefined || install > tests) errs.push("`npx playwright install` does not come before `npm test`");
    for (const script of ["gen-internal-links", "gen-shopify-redirect-stubs", "gen-sitemap"]) {
      const gen = at((c) => c === `node scripts/${script}.mjs`);
      if (gen === undefined) errs.push(`no \`node scripts/${script}.mjs\` step`);
      else if (gen < tests) errs.push(`\`npm test\` comes after \`node scripts/${script}.mjs\``);
    }
    return errs;
  }],
  ["every part of npm test runs in CI", () => missing(workflow).map((p) => `never run: ${p}`)],
  ["no step runs a part of npm test a second time", () =>
    commands(workflow).filter((c) => parts.includes(c.cmd)).map((c) => `line ${c.line + 1} runs a part on its own: ${c.cmd}`)],
  ["the checker bites", () => {
    const bare = without(workflow, (c) => c === "npm test" || parts.includes(c));
    const errs = [];
    if (!parts.length) errs.push("package.json test has no parts");
    if (missing(bare).join("\n") !== parts.join("\n")) errs.push("a workflow that runs no part is not told every part is missing");
    const listed = bare + "\n      - run: |\n" + parts.map((p) => `          ${p}`).join("\n") + "\n";
    if (missing(listed).length) errs.push("a workflow that lists every part is told some are missing");
    if (missing(bare + "\n      - run: npm test\n").length) errs.push("a workflow that runs npm test is told parts are missing");
    return errs;
  }],
]);
