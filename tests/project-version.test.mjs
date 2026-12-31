// Tests for the project version, the setting an author types to say which
// exported files belong together. Through the models and the shared project, as
// both pages use them.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cssMath } from "./css-math.mjs";

const require = createRequire(import.meta.url);
const FILES = ["token-naming-model.js", "token-values-model.js", "project-store.js"].map((f) =>
  require.resolve(`../tools/${f}`),
);
const clone = (v) => JSON.parse(JSON.stringify(v));

// What one open page has: its own copy of the models, and a store on the
// browser storage it shares with the other pages.
function openPage(storage) {
  FILES.forEach((f) => delete require.cache[f]);
  const [naming, values, { createProjectStore }] = FILES.map((f) => require(f));
  values.setCalculator(cssMath);
  naming.resetProject();
  const store = createProjectStore({ model: naming, storage: () => storage });
  store.load();
  return { naming, values, store };
}

function fakeStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
}

let storage, page, naming, values;
beforeEach(() => {
  storage = fakeStorage();
  page = openPage(storage);
  ({ naming, values } = page);
});

const setVersion = (projectVersion) => values.setProjectSettings({ projectVersion });
const versionOn = (p) => p.naming.projectSettings().projectVersion;

/* ── What a version can be ───────────────────────────── */

test("a project has no version until one is typed, and clearing it leaves nothing saved", () => {
  assert.equal(versionOn(page), "");
  assert.deepEqual(setVersion(" 0.1.0 "), {});
  assert.equal(versionOn(page), "0.1.0");
  assert.deepEqual(setVersion("  "), {});
  assert.equal(versionOn(page), "");
  assert.equal(naming.serializeProject().settings, undefined);
});

test("semantic versions and other plain ones are accepted as typed", () => {
  for (const version of ["1.2.0-beta.1", "1.0.0-alpha+001", "1.0.0+20130313144700", "10.20.30", "2", "v1.2", "2026-12-31", "1.0_rc1"]) {
    assert.deepEqual(setVersion(version), {}, version);
    assert.equal(versionOn(page), version);
  }
});

const UNSAFE = ["*/", "1.0*/", "1.0 */ :root{}", "1/2", "1*", "1.0\n2", "1.0 beta", "-1.0", ".1", "<b>", "1.0\u2028"];

test("anything else is refused with why, and changes nothing", () => {
  setVersion("0.1.0");
  for (const version of UNSAFE.filter((v) => v === v.trim())) {
    const typed = { projectVersion: version, viewportWidth: "500" };
    assert.deepEqual(
      values.setProjectSettings(typed),
      { errors: { projectVersion: "Start with a letter or number, then use only letters, numbers, and . - + _, such as 0.1.0." } },
      JSON.stringify(version),
    );
    assert.deepEqual(naming.changeSettings(typed).errors, values.setProjectSettings(typed).errors);
    assert.equal(versionOn(page), "0.1.0");
    assert.equal(naming.projectSettings().viewportWidth, 1440);
  }
});

test("a project file with a version that can't be typed is refused", () => {
  setVersion("0.1.0");
  const before = clone(naming.serializeProject());
  for (const projectVersion of [...UNSAFE, "", 1, null, {}, ["1.0"]]) {
    assert.match(naming.loadProject({ ...before, settings: { projectVersion } }) ?? "", /settings/, JSON.stringify(projectVersion));
    assert.deepEqual(clone(naming.serializeProject()), before);
  }
});

/* ── Keeping it ──────────────────────────────────────── */

test("the project file has the version apart from its format's own, and older files open without one", () => {
  const older = clone(naming.serializeProject());
  setVersion("1.2.0-beta.1");
  const file = clone(naming.serializeProject());
  assert.equal(file.version, older.version);
  assert.deepEqual(file.settings, { projectVersion: "1.2.0-beta.1" });
  assert.equal(naming.loadProject(older), null);
  assert.equal(versionOn(page), "");
  assert.equal(naming.loadProject(file), null);
  assert.equal(versionOn(page), "1.2.0-beta.1");
});

test("changing the version is one undo step on the values page", () => {
  setVersion("0.1.0");
  setVersion("0.2.0");
  setVersion("0.2.0"); // the same again adds no step
  values.undoValueChange();
  assert.equal(versionOn(page), "0.1.0");
  values.undoValueChange();
  assert.equal(versionOn(page), "");
  assert.equal(values.valueHistory().canUndo, false);
  values.redoValueChange();
  values.redoValueChange();
  assert.equal(versionOn(page), "0.2.0");
});

test("changing the version is one undo step on the naming builder", () => {
  const { step } = naming.changeSettings({ projectVersion: "0.1.0" });
  const redo = naming.applyStep(step);
  assert.equal(versionOn(page), "");
  naming.applyStep(redo);
  assert.equal(versionOn(page), "0.1.0");
  assert.deepEqual(naming.changeSettings({ projectVersion: "0.1.0" }), {});
});

test("the version survives a save from the other page and a reload, and so does clearing it", () => {
  page.store.save();
  const other = openPage(storage);
  setVersion("0.1.0");
  page.store.save();
  other.naming.setNamespace("m"); // it hasn't seen the version yet
  other.values.setProjectSettings({ baseFontSize: "18" });
  other.store.save();
  page.store.sync();
  for (const p of [page, other, openPage(storage)]) {
    assert.equal(versionOn(p), "0.1.0");
    assert.equal(p.naming.projectSettings().baseFontSize, 18);
  }
  other.values.setProjectSettings({ projectVersion: "" });
  other.store.save();
  page.store.save();
  for (const p of [page, openPage(storage)]) assert.equal(versionOn(p), "");
});

/* ── In the exports ──────────────────────────────────── */

// A category of one type with a token per step, in the given tier.
function addTokens(tier, name, type, steps) {
  naming.switchTier(tier);
  naming.addCategory(name, type);
  const { axes, categories } = naming.serializeProject().tiers[tier];
  const c = categories.find((x) => x.name === name);
  const axis = axes.at(-1).id;
  steps.forEach((s) => naming.addGroupValue(c.id, axis, c.values[axis].groups[0].id, s));
}

function addSizes() {
  addTokens("tier1", "size", "dimension", ["sm", "lg"]);
  assert.deepEqual(values.setTokenValue("size.sm", "16px"), {});
  assert.deepEqual(values.setTokenValue("size.lg", "{size.sm} * 2"), {});
}

test("the CSS file's first comment has the version, and clearing it gives back the same file", () => {
  addSizes();
  const { css } = values.exportCss();
  assert.doesNotMatch(css, /version/i);
  setVersion("1.2.0-beta.1");
  const versioned = values.exportCss().css;
  const comment = versioned.slice(0, versioned.indexOf("*/"));
  assert.match(comment, /^ \* Version 1\.2\.0-beta\.1$/m);
  assert.equal(versioned.replace(" * Version 1.2.0-beta.1\n", ""), css);
  setVersion("");
  assert.equal(values.exportCss().css, css);
});

test("tokens.json has the version in its own $extensions, and clearing it gives back the same file", () => {
  addSizes();
  const { json } = values.exportTokens();
  assert.equal(JSON.parse(json).$extensions, undefined);
  setVersion("1.2.0-beta.1");
  const { $extensions, ...rest } = JSON.parse(values.exportTokens().json);
  assert.deepEqual($extensions, { "design-tokens-workshop": { version: "1.2.0-beta.1" } });
  assert.deepEqual(rest, JSON.parse(json));
  setVersion("");
  assert.equal(values.exportTokens().json, json);
});

test("importing a tokens.json with a version changes no values, and not the project's version", () => {
  addSizes();
  setVersion("0.1.0");
  const file = JSON.parse(values.exportTokens().json);
  for (const version of ["0.2.0", ""]) {
    setVersion(version);
    const before = clone(naming.serializeProject());
    assert.deepEqual(values.importTokens(file), { changes: [], skipped: [], unchanged: 2 });
    assert.deepEqual(clone(naming.serializeProject()), before);
  }
  values.clearTokenValue("size.sm");
  assert.deepEqual(values.importTokens(file).changes.map((c) => c.name), ["size.sm"]);
  assert.equal(versionOn(page), "");
});
