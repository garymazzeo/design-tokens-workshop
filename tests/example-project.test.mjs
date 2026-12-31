// Tests for the example project: that it opens from either page as one undo
// step, and that what is in it is complete, valid and has one of everything a
// newcomer should see. Through the models and the shared project, as the pages
// use them.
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
const { hexFallback } = require("../tools/color-model.js");
const clone = (v) => JSON.parse(JSON.stringify(v));
const TIERS = ["tier1", "tier2"];

// What one open page has: its own copy of the models, and a store on the
// browser storage it shares with the other pages.
function openPage(storage) {
  FILES.forEach((f) => delete require.cache[f]);
  const [naming, values, { createProjectStore }] = FILES.map((f) => require(f));
  naming.resetProject();
  values.setCalculator(cssMath);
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

const project = (p = page) => clone(p.naming.serializeProject());

// A small project of the author's own, with something of everything.
function makeOwnProject() {
  for (const tier of TIERS) {
    naming.switchTier(tier);
    naming.addCategory(`own-${tier}`, "dimension");
    const { axes, categories } = naming.serializeProject().tiers[tier];
    const c = categories.at(-1);
    const axis = axes.at(-1).id;
    ["sm", "lg"].forEach((s) => naming.addGroupValue(c.id, axis, c.values[axis].groups[0].id, s));
  }
  naming.switchTier("tier1");
  assert.deepEqual(values.setTokenValue("own-tier1.sm", "16px"), {});
  values.updateRecord("own-tier1", { what: "Sizes of my own." });
  values.setStateMeaning("hover", "Pointer over it.");
  assert.deepEqual(values.setProjectSettings({ viewportWidth: "390" }), {});
  naming.addCategory("gone", "number");
  const { axes, categories } = naming.serializeProject().tiers.tier1;
  const gone = categories.at(-1);
  naming.addGroupValue(gone.id, axes.at(-1).id, gone.values[axes.at(-1).id].groups[0].id, "one");
  assert.deepEqual(values.setTokenValue("gone.one", "1"), {});
  naming.removeCategory(gone.id); // leaves a value unattached
  naming.switchTier("tier2");
  values.clearValueHistory();
  page.store.save();
}

/* ── Opening it ────────────────────────────────────── */

test("it replaces the whole project, and stays in the tier shown", () => {
  makeOwnProject();
  assert.equal(values.openExampleProject(), true);
  const opened = project();
  assert.equal(opened.tierMode, "tier2");
  assert.equal(opened.projectTitle, "Tidepool");
  assert.equal(JSON.stringify(opened).includes("own-tier"), false);
  assert.deepEqual(opened.settings, { projectVersion: "1.0.0" }); // its own, without the viewport set before
  assert.equal(values.unattachedList().count, 0);
  assert.equal(naming.isProjectEmpty(), false);
});

test("one undo brings back the previous project from either tier, and redo opens it again", () => {
  makeOwnProject();
  const before = project();
  values.openExampleProject();
  const opened = project();
  naming.switchTier("tier1");
  assert.deepEqual(values.undoValueChange(), { tier: "tier2", openExample: null });
  assert.deepEqual(project(), before);
  assert.deepEqual(values.valueHistory(), { canUndo: false, canRedo: true });
  assert.deepEqual(values.redoValueChange(), { tier: "tier2", openExample: null });
  assert.deepEqual(project(), opened);
});

test("the naming builder's own step does the same, and leaves nothing unattached", () => {
  makeOwnProject();
  const before = project();
  const { left, step } = naming.replaceNames(naming.openExample);
  assert.equal(left, null);
  assert.equal(project().projectTitle, "Tidepool");
  naming.applyStep(step);
  assert.deepEqual(project(), before);
});

test("undo in an empty project leaves it empty", () => {
  values.openExampleProject();
  values.undoValueChange();
  assert.equal(naming.isProjectEmpty(), true);
});

test("opening it on one page opens it on the other, and undo there too", () => {
  makeOwnProject();
  const before = project();
  const builder = openPage(storage);
  values.openExampleProject();
  page.store.save();
  assert.deepEqual(builder.store.sync(), { names: true, values: true });
  assert.deepEqual(project(builder), project());
  values.undoValueChange();
  page.store.save();
  builder.store.sync();
  assert.deepEqual(project(builder), before);
});

test("it is forgotten too once another page changes names", () => {
  values.openExampleProject();
  values.forgetNameSteps();
  assert.deepEqual(values.valueHistory(), { canUndo: false, canRedo: false });
});

test("opening it again changes nothing, unless it has been edited", () => {
  values.openExampleProject();
  const opened = project();
  assert.equal(values.openExampleProject(), false);
  naming.setNamespace("mine");
  assert.equal(values.openExampleProject(), true);
  assert.deepEqual(project(), opened);
});

/* ── What is in it ─────────────────────────────────── */

// Every token in the example, as the values page lists it.
function exampleTokens() {
  values.openExampleProject();
  return TIERS.flatMap((tier) => {
    naming.switchTier(tier);
    return values.valueList().flatMap((c) => c.tokens.map((t) => ({ ...t, tier })));
  });
}

const recordsOf = () => TIERS.flatMap((tier) => Object.values(project().records[tier]));

test("it has 80 tokens over both tiers, and every one has a valid value", () => {
  const tokens = exampleTokens();
  assert.equal(tokens.length, 80, "as the settings window says");
  TIERS.forEach((tier) => assert.ok(tokens.filter((t) => t.tier === tier).length >= 30, tier));
  assert.deepEqual(tokens.filter((t) => !t.filled || t.flagged || t.errors.length || t.waiting.length).map((t) => t.name), []);
  const { tier1, tier2 } = project().values;
  assert.equal(Object.keys(tier1).length + Object.keys(tier2).length, tokens.length, "a value for each name and no more");
});

test("neither export is blocked, leaves anything out or writes anything differently", () => {
  const { length } = exampleTokens();
  const json = values.exportTokens();
  assert.deepEqual([json.count, json.skipped, json.problems], [length, [], []]);
  const css = values.exportCss();
  assert.deepEqual([css.count, css.skipped, css.notes, css.problems], [length, [], [], []]);
  assert.equal(css.extrasNote.title, "4 text styles need a second property.");
});

test("it has every kind of value", () => {
  const tokens = exampleTokens();
  const some = (what, test) => assert.ok(tokens.some(test), what);
  const text = (t) => JSON.stringify(t.value);
  some("a raw value", (t) => t.tier === "tier1" && !text(t).includes("{tp."));
  some("an alias", (t) => /^"\{[^{}]+\}"$/.test(text(t)));
  some("a color calculation", (t) => text(t).includes("oklch(from"));
  some("a size calculation", (t) => t.type === "dimension" && text(t).includes("calc("));
  some("a screen-size calculation", (t) => /\dvw/.test(text(t)));
  some("a color mix", (t) => text(t).includes("color-mix("));
  some("an opacity from a token", (t) => / \/ \{/.test(text(t)));
  some("a Tier 2 calculation on a Tier 2 token", (t) => t.tier === "tier2" && text(t).includes("{tp.color.action"));
  some("a shadow", (t) => t.type === "shadow" && t.value?.blur);
  some("a shadow with layers", (t) => t.type === "shadow" && Array.isArray(t.value));
  some("typography", (t) => t.type === "typography" && t.value.fontFamily);
});

test("its names have a plain scale, a family with a scale, grouped scales, semantic color, compound typography and conditions", () => {
  const names = exampleTokens().map((t) => t.name);
  for (const name of [
    "tp.space.4",
    "tp.color.teal.500",
    "tp.border.radius.full",
    "tp.border.width.thin",
    "tp.color.action.primary.fill.hover",
    "tp.type.heading.lg",
  ])
    assert.ok(names.includes(name), name);
  // The conditions keep these out.
  for (const name of ["tp.border.radius.thin", "tp.color.red.300", "tp.color.surface.primary", "tp.color.feedback.critical.fill.hover"])
    assert.ok(!names.includes(name), name);
});

test("its hex fallbacks are the ones its colors work out to", () => {
  values.openExampleProject();
  const check = (v) => {
    if (!v || typeof v !== "object") return;
    if (v.colorSpace) assert.equal(v.hex, hexFallback(v).hex, JSON.stringify(v));
    else Object.values(v).forEach(check);
  };
  check(project().values);
});

test("a record covers every token, and every record covers one", () => {
  const used = new Set();
  for (const { name, tier } of exampleTokens()) {
    naming.switchTier(tier);
    const { inEffect } = values.decisionRecord(name);
    assert.ok(inEffect, `${name} has no record`);
    used.add(`${tier} ${inEffect}`);
  }
  assert.equal(used.size, recordsOf().length);
});

test("its records have all three statuses, a reason to deprecate, and one left unfinished", () => {
  values.openExampleProject();
  const records = recordsOf();
  assert.deepEqual([...new Set(records.map((r) => r.status))].sort(), ["deprecated", "experimental", "stable"]);
  records.forEach((r) => assert.equal(r.status === "deprecated", !!r.reason));
  const unfinished = records.filter((r) => !r.what || !r.why);
  assert.equal(unfinished.length, 1);
  assert.equal(unfinished[0].status, "experimental");
  // Stable means every systems check was thought through.
  records.filter((r) => r.status === "stable").forEach((r) => assert.deepEqual(r.checks, [true, true, true, true], r.what));
});

test("the token names its records mention exist", () => {
  const tokens = exampleTokens();
  const starts = new Set(tokens.flatMap((t) => t.name.split(".").map((_, i, parts) => parts.slice(0, i + 1).join("."))));
  const { records, values: entries } = project();
  const mentioned = JSON.stringify([Object.values(records.tier1), Object.values(records.tier2), entries]).match(/\btp(\.[a-z0-9-]+)+/g);
  assert.deepEqual([...new Set(mentioned)].filter((name) => !starts.has(name)), []);
});

test("it uses nothing from Mosaic", () => {
  values.openExampleProject();
  assert.doesNotMatch(JSON.stringify(project()), /mosaic|\bmds\b/i);
});
