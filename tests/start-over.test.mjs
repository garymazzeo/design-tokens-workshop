// Tests for Start over, which clears the open tier or the whole project from
// either page as one undo step. Through the models and the shared project, as the pages use them.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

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
  addTokens("tier1", "size", ["sm", "lg"]);
  addTokens("tier2", "gap", ["page", "card"]);
  naming.switchTier("tier1");
  assert.deepEqual(values.setTokenValue("size.sm", "16px"), {});
  naming.switchTier("tier2");
  assert.deepEqual(values.setTokenValue("gap.page", "{size.sm}"), {});
  values.updateRecord("gap", { what: "Space between things." });
  values.clearValueHistory();
  page.store.save();
});

function addTokens(tier, name, steps) {
  naming.switchTier(tier);
  naming.addCategory(name, "dimension");
  const { axes, categories } = naming.serializeProject().tiers[tier];
  const c = categories.find((x) => x.name === name);
  const axis = axes.at(-1).id;
  steps.forEach((s) => naming.addGroupValue(c.id, axis, c.values[axis].groups[0].id, s));
}
const project = (p = page) => clone(p.naming.serializeProject());
const names = (tier, p = page) => p.naming.withTier(tier, p.naming.allTokenNames);

test("it clears only the open tier, and says what it left unattached", () => {
  const before = project();
  assert.deepEqual(values.startOver(), { left: { tier: "tier2", values: 1, records: 1 } });
  assert.deepEqual(names("tier2"), []);
  const after = project();
  assert.equal(after.tierMode, "tier2");
  assert.deepEqual(after.tiers.tier1, before.tiers.tier1);
  assert.deepEqual(after.values, before.values);
  const { values: loose, records } = values.unattachedList();
  assert.deepEqual([loose.map((v) => v.name), records.map((r) => r.prefix)], [["gap.page"], ["gap"]]);
});

test("undo brings back its names, values and records in one step, and redo clears it again", () => {
  const before = project();
  values.startOver();
  const after = project();
  naming.switchTier("tier1");
  assert.deepEqual(values.undoValueChange(), { tier: "tier2", startOver: "tier2" });
  assert.deepEqual(project(), before);
  assert.equal(values.unattachedList().count, 0);
  assert.deepEqual(values.valueHistory(), { canUndo: false, canRedo: true });
  assert.deepEqual(values.redoValueChange(), { tier: "tier2", startOver: "tier2" });
  assert.deepEqual(project(), after);
});

test("value changes before and after it are undone in order", () => {
  values.setTokenValue("gap.card", "{size.sm}");
  const before = project();
  values.startOver();
  values.deleteUnattached(values.unattachedList().values.map((v) => v.id));
  values.undoValueChange();
  values.undoValueChange();
  assert.deepEqual(project(), before);
  assert.deepEqual(values.undoValueChange(), { tier: "tier2", name: "gap.card" });
});

test("clearing on one page clears it on the other, and undo brings it back there", () => {
  const builder = openPage(storage);
  values.startOver();
  page.store.save();
  assert.equal(builder.store.sync().names, true);
  assert.deepEqual(names("tier2", builder), []);
  values.undoValueChange();
  page.store.save();
  builder.store.sync();
  assert.deepEqual(names("tier2", builder), ["gap-page", "gap-card"]);
  assert.deepEqual(project(builder), project());
});

test("the naming builder's own step does the same", () => {
  const before = project();
  const { left, step } = naming.replaceNames(naming.clearTier);
  assert.deepEqual(left, { tier: "tier2", values: 1, records: 1 });
  assert.deepEqual(names("tier2"), []);
  naming.applyStep(step);
  assert.deepEqual(project(), before);
});

test("once another page changes names, undo can't take them back, but later value changes still undo", () => {
  values.startOver();
  naming.switchTier("tier1");
  values.setTokenValue("size.lg", "40px");
  page.store.save();
  const builder = openPage(storage);
  builder.naming.setNamespace("m");
  builder.naming.switchTier("tier2");
  builder.naming.addCategory("pad", "dimension");
  builder.store.save();

  page.store.sync();
  values.forgetNameSteps();
  assert.deepEqual(values.undoValueChange(), { tier: "tier1", name: "size.lg" });
  assert.equal(values.undoValueChange(), null);
  assert.ok(project().tiers.tier2.categories.some((c) => c.name === "pad"));
});

test("forgetting name steps leaves the rest of the history alone when there are none", () => {
  values.setTokenValue("gap.card", "{size.sm}");
  values.undoValueChange();
  values.setTokenValue("gap.page", "{size.lg}");
  values.forgetNameSteps();
  assert.equal(values.valueHistory().canUndo, true);
});

test("a redo of it is forgotten too", () => {
  values.startOver();
  values.undoValueChange();
  values.forgetNameSteps();
  assert.deepEqual(values.valueHistory(), { canUndo: false, canRedo: false });
});

test("on a tier that is already empty it changes nothing, and leaves undo and redo alone", () => {
  values.startOver();
  const before = project();
  assert.equal(values.startOver(), null);
  assert.deepEqual(naming.replaceNames(naming.clearTier), { left: null, step: null });
  assert.deepEqual(project(), before);
  values.undoValueChange();
  assert.deepEqual(values.valueHistory(), { canUndo: false, canRedo: true });
});

/* ── Clear project ─────────────────────────────────── */

// Something of everything a project holds, in both tiers.
function fillProject() {
  naming.loadProject({ ...project(), projectTitle: "Mosaic", tierMode: "tier2" });
  values.setStateMeaning("hover", "Pointer over it.");
  assert.deepEqual(values.setProjectSettings({ viewportWidth: "390" }), {});
  values.startOver(); // leaves a value and a record unattached
  addTokens("tier2", "inset", ["card"]);
  values.clearValueHistory();
  page.store.save();
}

const EMPTY = { values: { tier1: {}, tier2: {} }, records: { tier1: {}, tier2: {} }, stateMeanings: {} };

test("Clear project empties both tiers and everything else, and stays in the tier shown", () => {
  fillProject();
  assert.equal(naming.isProjectEmpty(), false);
  assert.equal(values.startProjectOver(), true);
  assert.equal(naming.isProjectEmpty(), true);
  const { version, projectTitle, tierMode, tiers, ...rest } = project();
  assert.notEqual(projectTitle, "Mosaic");
  assert.equal(tierMode, "tier2");
  assert.deepEqual([names("tier1"), names("tier2")], [[], []]);
  assert.deepEqual(rest, EMPTY); // so no unattached list or settings either
  assert.equal(values.unattachedList().count, 0);
});

test("one undo brings the whole project back from either tier, and redo clears it again", () => {
  fillProject();
  const before = project();
  values.startProjectOver();
  const after = project();
  naming.switchTier("tier1");
  assert.deepEqual(values.undoValueChange(), { tier: "tier2", clearProject: null });
  assert.deepEqual(project(), before);
  assert.deepEqual(values.valueHistory(), { canUndo: false, canRedo: true });
  assert.deepEqual(values.redoValueChange(), { tier: "tier2", clearProject: null });
  assert.deepEqual(project(), after);
});

test("the naming builder's own step for Clear project does the same", () => {
  fillProject();
  const before = project();
  const { left, step } = naming.replaceNames(naming.clearProject);
  assert.equal(left, null);
  assert.deepEqual([names("tier1"), names("tier2")], [[], []]);
  naming.applyStep(step);
  assert.deepEqual(project(), before);
});

test("Clear project on one page clears the other, and undo brings it back there", () => {
  fillProject();
  const before = project();
  const builder = openPage(storage);
  values.startProjectOver();
  page.store.save();
  assert.deepEqual(builder.store.sync(), { names: true, values: true });
  assert.deepEqual(project(builder), project());
  values.undoValueChange();
  page.store.save();
  builder.store.sync();
  assert.deepEqual(project(builder), before);
});

test("Clear project is forgotten too once another page changes names", () => {
  values.startProjectOver();
  values.forgetNameSteps();
  assert.deepEqual(values.valueHistory(), { canUndo: false, canRedo: false });
});

test("on a project that is already empty, Clear project changes nothing in either tier", () => {
  values.startProjectOver();
  for (const tier of ["tier2", "tier1"]) {
    naming.switchTier(tier);
    const before = project();
    assert.equal(naming.isProjectEmpty(), true);
    assert.equal(values.startProjectOver(), false);
    assert.deepEqual(naming.replaceNames(naming.clearProject), { left: null, step: null });
    assert.deepEqual(project(), before);
  }
  values.undoValueChange();
  assert.deepEqual(values.valueHistory(), { canUndo: false, canRedo: true });
});
