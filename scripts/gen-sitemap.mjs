#!/usr/bin/env node
/*
 * gen-sitemap.mjs — regenerate /sitemap.xml from the pages that actually exist
 * on disk (XLS-219). Currency is STRUCTURAL: every public page is an
 * `index.html`, so scanning for them auto-discovers new /tools/ pages the moment
 * they ship — no hand-maintained URL list to fall out of date.
 *
 * URL rule: derive the URL from the directory path with a trailing slash
 * (`foo/index.html` -> `/foo/`). We deliberately do NOT read each page's
 * <link rel=canonical>: some canonicals omit the trailing slash and that form
 * 301-redirects on GitHub Pages, which would put redirected URLs in the sitemap.
 * The trailing-slash path form is the one that returns 200.
 *
 * <lastmod> = the file's last git commit date (YYYY-MM-DD), falling back to
 * today for a not-yet-committed page.
 *
 * Usage: node scripts/gen-sitemap.mjs   (run from the repo root; writes ./sitemap.xml)
 * Ship DoD: any change that adds, removes, or renames a page re-runs this.
 */
import { readdirSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "https://xlsx-for-ai.dev";
const SKIP_DIRS = new Set(["node_modules", ".git", "scripts", "logo"]);

// A page is kept OUT of the sitemap when it is not a canonical, indexable
// destination:
//   - a moved-slug redirect stub (meta-refresh) — a 200 page pointing elsewhere
//   - a `robots: noindex` page (e.g. a parked/held tool live only for a bounded
//     test window) — listing it in the sitemap would contradict its own meta
// Keeping these out means the sitemap never signals a URL we're telling crawlers
// to skip.
function isExcludedFromSitemap(file) {
  try {
    const html = readFileSync(file, "utf8");
    if (/http-equiv=["']refresh["']/i.test(html)) return true;
    if (/<meta\s+name=["']robots["'][^>]*\bnoindex\b/i.test(html)) return true;
    return false;
  } catch (e) {
    // Fail closed — if we can't read a file we can't confirm it's a canonical
    // page, so exclude it rather than risk emitting a redirect stub's old slug
    // into the sitemap. A dropped real page self-heals on the next run (Google
    // still crawls it); a stub in the sitemap is a canonical-signal error.
    console.warn(`gen-sitemap: could not read ${file} (${e.message}); excluding from sitemap`);
    return true;
  }
}

function findIndexHtml(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...findIndexHtml(full));
    else if (name === "index.html" && !isExcludedFromSitemap(full)) out.push(full);
  }
  return out;
}

// filesystem path -> canonical trailing-slash URL
function urlFor(file) {
  let rel = file.slice(ROOT.length).replace(/\\/g, "/").replace(/^\//, "");
  rel = rel.replace(/index\.html$/, ""); // "tools/compare/index.html" -> "tools/compare/"
  return ORIGIN + "/" + rel; // rel already ends in "/" (or is "" for the homepage)
}

function lastmod(file) {
  try {
    const d = execFileSync("git", ["log", "-1", "--format=%cs", "--", file], {
      cwd: ROOT, encoding: "utf8",
    }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  } catch { /* uncommitted / no history */ }
  return new Date().toISOString().slice(0, 10);
}

// Discover every canonical page URL from disk — the sitemap's source of truth.
// Exported (XLS-743) so the post-deploy sitemap sweep reuses THIS discovery
// instead of a second implementation that could drift; build-validate.yml makes
// the same point about not re-walking the tree with a second answer.
// Non-HTML public files listed in the sitemap (XLS-11765): /llms.txt for AI assistants.
const EXTRA_FILES = ["llms.txt"];

export function discoverPages() {
  return [...findIndexHtml(ROOT), ...EXTRA_FILES.map((f) => join(ROOT, f))]
    .map((f) => ({ url: f.endsWith(".html") ? urlFor(f) : ORIGIN + "/" + f.slice(ROOT.length + 1), lastmod: lastmod(f) }))
    // homepage first, then alphabetical — deterministic output
    .sort((a, b) => (a.url === ORIGIN + "/" ? -1 : b.url === ORIGIN + "/" ? 1 : a.url.localeCompare(b.url)));
}

// Just the canonical URL set — what "built routes" means for the completeness guard.
export function discoverPageUrls() {
  return discoverPages().map((p) => p.url);
}

export function renderSitemap(pages) {
  const body = pages
    .map((p) => `  <url>\n    <loc>${p.url}</loc>\n    <lastmod>${p.lastmod}</lastmod>\n  </url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`;
}

export { ORIGIN, ROOT };

// CLI: only write the file when run directly (node scripts/gen-sitemap.mjs),
// never when imported by the sweep — importing must have no side effects.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pages = discoverPages();
  writeFileSync(join(ROOT, "sitemap.xml"), renderSitemap(pages));
  console.log(`sitemap.xml written — ${pages.length} pages`);
  for (const p of pages) console.log(`  ${p.url}  (${p.lastmod})`);
}
