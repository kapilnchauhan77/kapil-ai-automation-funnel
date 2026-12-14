import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { join } from "node:path";
import {
  buildGithubPagesRedirect,
  buildPortfolioSite,
  normalizeNetlifyTarget,
} from "../scripts/build-site.mjs";

const root = new URL("../", import.meta.url).pathname;
const output = join(root, "dist");
const caseFiles = [
  "index.html",
  "inperio.html",
  "arogya.html",
  "procys.html",
  "openprovider.html",
  "kore-labs.html",
  "laurastar.html",
  "profinda.html",
  "shopsavvy.html",
  "people-element.html",
  "shamrock-marketing.html",
  "sai-global.html",
  "trialhaus.html",
  "martek-global.html",
];

test("regular build copies exactly the allowlisted case pages", async () => {
  await buildPortfolioSite();
  const files = (await readdir(join(output, "case"))).sort();
  assert.deepEqual(files, [...caseFiles].sort());
  assert.ok(!files.includes("_template.html"));
  assert.ok(!files.includes("README.md"));
  assert.ok(!files.some((file) => file.startsWith("_drafts")));
});

test("GitHub Pages redirects preserve each matching Netlify case path", async () => {
  const target = "https://example.netlify.app/";
  await buildGithubPagesRedirect(target);
  const robots = await readFile(join(output, "robots.txt"), "utf8");
  assert.match(robots, /Allow: \//);
  assert.doesNotMatch(robots, /Disallow/);
  const index = await readFile(join(output, "case", "index.html"), "utf8");
  assert.doesNotMatch(index, /noindex/);
  assert.match(index, /https:\/\/example\.netlify\.app\/case\//);
  for (const file of caseFiles.slice(1)) {
    const page = await readFile(join(output, "case", file), "utf8");
    assert.match(page, new RegExp(`https://example\\.netlify\\.app/case/${file}`));
    assert.doesNotMatch(page, /#work/);
  }
});

test("GitHub Pages CLI redirects the homepage and case pages to the portfolio domain", async () => {
  const target = "https://kapilchauhan.is-a.dev";
  const buildRedirect = (url) => spawnSync(process.execPath, [
    join(root, "scripts", "build-site.mjs"), "--github-pages-redirect", "--target", url,
  ], { encoding: "utf8" });

  const build = buildRedirect(target);
  assert.equal(build.status, 0, build.stderr);
  assert.equal(build.stdout.trim(), `Built GitHub Pages redirect artifact for ${target}/`);

  const refused = buildRedirect(`${target}:8443/`);
  assert.equal(refused.status, 1, refused.stderr);
  assert.match(refused.stderr, /HTTPS .*site root/);

  for (const [file, path] of [
    ["index.html", "/"],
    ["404.html", "/"],
    ["case/index.html", "/case/"],
    ...caseFiles.slice(1).map((file) => [`case/${file}`, `/case/${file}`]),
  ]) {
    const page = await readFile(join(output, file), "utf8");
    const destination = `${target}${path}`;
    assert.ok(page.includes(`content="0; url=${destination}"`), file);
    assert.ok(page.includes(`rel="canonical" href="${destination}"`), file);
    assert.ok(page.includes(`window.location.replace("${destination}")`), file);
    assert.ok(page.includes(`<a href="${destination}">`), file);
  }
});

test("redirect target validation normalizes both permitted HTTPS roots", () => {
  assert.equal(normalizeNetlifyTarget("https://example.netlify.app"), "https://example.netlify.app/");
  assert.equal(normalizeNetlifyTarget("https://kapilchauhan.is-a.dev:443/"), "https://kapilchauhan.is-a.dev/");
});

test("redirect target validation rejects unsafe targets", () => {
  for (const target of [
    "not a URL",
    "http://example.netlify.app/",
    "https://netlify.app/",
    "https://example.netlify.app:8443/",
    "https://example.netlify.app/other",
    "https://example.netlify.app/?next=elsewhere",
    "https://user:pass@example.netlify.app/",
    "http://kapilchauhan.is-a.dev/",
    "https://kapilchauhan.is-a.dev:80/",
    "https://kapilchauhan.is-a.dev:0/",
    "https://kapilchauhan.is-a.dev/case/",
    "https://kapilchauhan.is-a.dev/?next=elsewhere",
    "https://kapilchauhan.is-a.dev/#work",
    "https://user@kapilchauhan.is-a.dev/",
    "https://:pass@kapilchauhan.is-a.dev/",
    "https://other.is-a.dev/",
    "https://www.kapilchauhan.is-a.dev/",
    "https://kapilchauhan.is-a.dev.example.com/",
    "https://kapilchauhan.is-a.dev./",
  ]) {
    assert.throws(() => normalizeNetlifyTarget(target), /valid URL|HTTPS .*site root/, target);
  }
});


test("Netlify redirects do not redirect a normalized path to itself", async () => {
  const rules = await readFile(join(root, "_redirects"), "utf8");
  const normalize = (path) => path.replace(/\/+$/, "") || "/";
  for (const line of rules.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [source, target, status] = line.trim().split(/\s+/);
    if (status.startsWith("3")) assert.notEqual(normalize(source), normalize(target));
  }
});
