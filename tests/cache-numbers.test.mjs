// Tests for the check that a changed script or style gets a new ?v= number,
// run as people run it, in a small git repo made for each test.
//
// Usage: node --test tests/*.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/check-cache-numbers.mjs", import.meta.url));

// Only the test's own repo and settings, even when git itself runs the tests.
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};
let repo;

const git = (...args) =>
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: repo, env, encoding: "utf8" });
function write(files) {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), text);
  }
}
function commit(files) {
  write(files);
  git("add", "-A");
  git("commit", "-q", "-m", "Change");
}
const page = (numbers, text = "") =>
  `<link rel="stylesheet" href="shared.css?v=${numbers.css}" />\n<script src="shared.js?v=${numbers.js}"></script>\n${text}`;

// Two pages that load the same script and style, on main, with a branch to
// change them on.
function start(t) {
  repo = mkdtempSync(join(tmpdir(), "cache-numbers-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  git("init", "-q", "-b", "main");
  commit({
    "tools/shared.js": "one",
    "tools/shared.css": "one",
    "tools/a.html": page({ js: 9, css: 4 }),
    "tools/b.html": page({ js: 9, css: 4 }),
  });
  git("switch", "-q", "-c", "work");
}

function check(...args) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, env, encoding: "utf8" });
  return { status, output: stdout + stderr };
}

test("a changed file whose number didn't go up fails, naming the file and the pages", (t) => {
  start(t);
  commit({ "tools/shared.js": "two" });
  const { status, output } = check("main");
  assert.equal(status, 1);
  assert.match(output, /tools\/shared\.js/);
  assert.match(output, /\?v=10\b.*tools\/a\.html, tools\/b\.html/);
  assert.doesNotMatch(output, /shared\.css/);
});

test("a changed file raised on only one page fails, naming the other", (t) => {
  start(t);
  commit({ "tools/shared.js": "two", "tools/a.html": page({ js: 10, css: 4 }) });
  const { status, output } = check("main");
  assert.equal(status, 1);
  assert.match(output, /tools\/shared\.js.*\?v=10 in tools\/b\.html$/m);
});

test("two pages that load an unchanged file with different numbers fail, naming the one to change", (t) => {
  start(t);
  commit({ "tools/b.html": page({ js: 9, css: 5 }) });
  const { status, output } = check("main");
  assert.equal(status, 1);
  assert.match(output, /tools\/shared\.css.*different numbers.*\?v=5 in tools\/a\.html$/m);
  assert.doesNotMatch(output, /shared\.js/);
});

test("a changed file with two new numbers fails, as it has to have the same one", (t) => {
  start(t);
  commit({ "tools/shared.js": "two", "tools/a.html": page({ js: 10, css: 4 }), "tools/b.html": page({ js: 11, css: 4 }) });
  const { status, output } = check("main");
  assert.equal(status, 1);
  assert.match(output, /tools\/shared\.js.*different numbers.*\?v=11 in tools\/a\.html$/m);
});

test("a changed file that a page now loads without its number fails, naming that page", (t) => {
  start(t);
  const without = page({ js: 9, css: 4 }).replace("shared.js?v=9", "shared.js");
  commit({ "tools/shared.js": "two", "tools/a.html": without, "tools/b.html": page({ js: 10, css: 4 }) });
  assert.match(check("main").output, /tools\/shared\.js.*\?v=10 in tools\/a\.html$/m);
  commit({ "tools/b.html": without });
  assert.match(check("main").output, /tools\/shared\.js.*\?v=10 in tools\/a\.html, tools\/b\.html$/m);
});

const passes = (...args) => assert.deepEqual(check(...args), { status: 0, output: "✓ every changed file has a new number, the same on every page\n" });

test("a changed file with a higher number on every page passes", (t) => {
  start(t);
  const raised = page({ js: 10, css: 4 });
  commit({ "tools/shared.js": "two", "tools/a.html": raised, "tools/b.html": raised });
  passes("main");
});

test("nothing changed, or only a page itself, passes", (t) => {
  start(t);
  passes("main");
  commit({ "tools/a.html": page({ js: 9, css: 4 }, "<p>New</p>") });
  passes("main");
});

test("a new file passes with any number, and so does a file that nothing loaded with a number before", (t) => {
  start(t);
  git("switch", "-q", "main");
  commit({ "tools/old.js": "one" });
  git("switch", "-q", "-C", "work");
  commit({
    "tools/new.js": "one",
    "tools/old.js": "two",
    "tools/a.html": page({ js: 9, css: 4 }, '<script src="new.js?v=0"></script><script src="old.js?v=1"></script>'),
  });
  passes("main");
});

test("a page that never used a number for a file doesn't need one", (t) => {
  start(t);
  git("switch", "-q", "main");
  commit({ "docs/mockup.html": '<script src="../tools/shared.js"></script>' });
  git("switch", "-q", "-C", "work");
  const raised = page({ js: 10, css: 4 });
  commit({ "tools/shared.js": "two", "tools/a.html": raised, "tools/b.html": raised });
  passes("main");
});

test("changes that aren't committed count, with no branch given and origin/main as it was last fetched", (t) => {
  start(t);
  git("update-ref", "refs/remotes/origin/main", "main");
  passes();
  write({ "tools/shared.js": "two" });
  assert.match(check().output, /tools\/shared\.js/);
});

test("what main changed after the branch left it doesn't count", (t) => {
  start(t);
  commit({ "tools/a.html": page({ js: 9, css: 4 }, "<p>New</p>") });
  git("switch", "-q", "main");
  const raised = page({ js: 10, css: 4 });
  commit({ "tools/shared.js": "two", "tools/a.html": raised, "tools/b.html": raised });
  git("switch", "-q", "work");
  passes("main");
});

test("a push is compared with the commit main was at before, however many it adds", (t) => {
  start(t);
  const pushedFrom = git("rev-parse", "main").trim();
  git("switch", "-q", "main");
  commit({ "tools/shared.js": "two" });
  commit({ "tools/a.html": page({ js: 9, css: 4 }, "<p>New</p>") });
  assert.equal(check("main~1").status, 0);
  assert.equal(check(pushedFrom).status, 1);
});

test("a branch that doesn't exist fails, and says so", (t) => {
  start(t);
  const { status, output } = check("nowhere");
  assert.equal(status, 1);
  assert.match(output, /^✗ .*nowhere/);
  assert.doesNotMatch(output, /at .*\.mjs/);
});
