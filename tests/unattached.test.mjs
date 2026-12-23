// Tests for noticing and placing what a naming change leaves unattached: what
// the naming builder's message counts, the names a record used to cover, and
// the places an unattached value or record can go, closest first. Through the
// naming model, as the naming builder uses it, and the values model.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const naming = require("../tools/token-naming-model.js");
const values = require("../tools/token-values-model.js");

const tierOf = (tier) => naming.serializeProject().tiers[tier];
const categoryOf = (tier, name) => tierOf(tier).categories.find((c) => c.name === name);
const axisId = (name) => tierOf("tier2").axes.find((a) => a.name === name).id;
const color = () => categoryOf("tier2", "color");
const rootGroup = (axis) => color().values[axisId(axis)].groups[0];

function setList(axis, list) {
  while (rootGroup(axis).generator.list.length) naming.removeGroupValue(color().id, axisId(axis), rootGroup(axis).id, 0);
  list.forEach((v) => naming.addGroupValue(color().id, axisId(axis), rootGroup(axis).id, v));
}

const removeValue = (axis, value) =>
  naming.removeGroupValue(color().id, axisId(axis), rootGroup(axis).id, rootGroup(axis).generator.list.indexOf(value));
const renameValue = (axis, value, to) =>
  naming.renameGroupValue(color().id, axisId(axis), rootGroup(axis).id, rootGroup(axis).generator.list.indexOf(value), to);

// Tier 2: m.color.{family}.{role}.{step}, 2 × 3 × 2 tokens.
beforeEach(() => {
  naming.resetProject();
  values.clearValueHistory();
  naming.switchTier("tier2");
  naming.setNamespace("m");
  ["family", "role", "step"].forEach((a) => naming.insertAxis(a));
  naming.setAxisUnused(color().id, "scale", true);
  setList("family", ["brand", "neutral"]);
  setList("role", ["text", "container", "surface"]);
  setList("step", ["base", "bold"]);
});

const set = (name, input = "oklch(from {m.color.brand.text.base} l c h)") =>
  assert.deepEqual(values.setTokenValue(name, input), {}, name);
const record = (prefix, patch = { what: prefix }) => assert.deepEqual(values.updateRecord(prefix, patch), {}, prefix);
const names = (targets) => targets.map((t) => t.name);
const closest = (targets) => names(targets.filter((t) => t.closest));

/* ── What a change leaves unattached ─────────────────── */

test("a change says how many values and records it left without a name", () => {
  set("m.color.brand.surface.base");
  set("m.color.brand.surface.bold");
  values.setTokenDescription("m.color.neutral.surface.base", "Only a description.");
  set("m.color.brand.container.base");
  record("m.color.brand.surface");
  record("m.color.brand");
  const { result, left } = naming.noticingUnattached(() => removeValue("role", "surface"));
  assert.equal(result, true);
  assert.deepEqual(left, { tier: "tier2", values: 3, records: 1 });
  const list = values.unattachedList();
  assert.deepEqual([list.values.length, list.records.length], [left.values, left.records], "as the tab counts them");
});

test("only what this change left is counted, not what was unattached already", () => {
  set("m.color.brand.surface.base");
  set("m.color.brand.container.base");
  naming.noticingUnattached(() => removeValue("role", "surface"));
  assert.deepEqual(naming.noticingUnattached(() => removeValue("role", "container")).left, { tier: "tier2", values: 1, records: 0 });
  assert.equal(naming.noticingUnattached(() => removeValue("role", "text")).left, null, "nothing was set there");
});

test("a rename that carries everything along leaves nothing", () => {
  set("m.color.brand.surface.base");
  record("m.color.brand.surface");
  assert.equal(naming.noticingUnattached(() => renameValue("role", "surface", "sheet")).left, null);
  assert.equal(naming.noticingUnattached(() => naming.renameCategory(color().id, "paint")).left, null);
  for (const ns of ["md", "mds", "", "x"]) assert.equal(naming.noticingUnattached(() => naming.setNamespace(ns)).left, null, ns);
  assert.equal(values.unattachedList().count, 0);
});

test("a rename that loses a clash is counted", () => {
  set("m.color.brand.text.bold");
  const brand = { [axisId("family")]: ["brand"] };
  const [one, two] = [naming.addGroup(color().id, axisId("role"), brand), naming.addGroup(color().id, axisId("role"), brand)];
  naming.addGroupValue(color().id, axisId("role"), one, "text");
  naming.addGroupValue(color().id, axisId("role"), two, "container");
  set("m.color.brand.container.bold");
  const { left } = naming.noticingUnattached(() => naming.renameGroupValue(color().id, axisId("role"), one, 0, "container"));
  assert.deepEqual(left, { tier: "tier2", values: 1, records: 0 });
});

test("clearing a tier leaves its values unattached, and undoing that brings them back", () => {
  set("m.color.brand.text.bold");
  record("m.color.brand");
  const before = naming.serializeProject();
  const { left } = naming.noticingUnattached(() => naming.clearTier());
  assert.deepEqual(left, { tier: "tier2", values: 1, records: 1 });
  const step = naming.undoStep(before);
  assert.equal(naming.noticingUnattached(() => naming.applyStep(step)).left, null);
  assert.equal(values.unattachedList().count, 0);
  assert.deepEqual(naming.serializeProject(), before);
});

test("undoing a change that added names leaves values given to them since", () => {
  const before = naming.serializeNames();
  naming.addGroupValue(color().id, axisId("role"), rootGroup("role").id, "icon");
  set("m.color.brand.icon.base");
  assert.deepEqual(naming.noticingUnattached(() => naming.applyStep(before)).left, { tier: "tier2", values: 1, records: 0 });
});

test("the message counts values and records, in the singular too", () => {
  const text = (v, r) => naming.unattachedMessage({ tier: "tier2", values: v, records: r });
  assert.equal(text(3, 1), "3 values and 1 record no longer have a name. Find them under");
  assert.equal(text(1, 0), "1 value no longer has a name. Find it under");
  assert.equal(text(0, 2), "2 records no longer have a name. Find them under");
});

/* ── What a record used to cover ─────────────────────── */

test("a record keeps the names it covered when they go, counted as Covers counts them", () => {
  record("m.color.brand.surface");
  record("m.color.brand.surface.bold", { what: "Longer." });
  naming.noticingUnattached(() => removeValue("role", "surface"));
  const covered = () => Object.fromEntries(values.unattachedList().records.map((r) => [r.prefix, r.covered]));
  assert.deepEqual(covered(), {
    "m.color.brand.surface": ["m.color.brand.surface.base"],
    "m.color.brand.surface.bold": ["m.color.brand.surface.bold"],
  });
  const file = JSON.parse(JSON.stringify(naming.serializeProject()));
  assert.equal(file.version, 5);
  assert.equal(naming.loadProject(file), null);
  assert.equal(covered()["m.color.brand.surface"].length, 1, "saved with the project");
  naming.noticingUnattached(() => removeValue("role", "container"));
  assert.equal(covered()["m.color.brand.surface"].length, 1, "a later change leaves it alone");
});

test("the names a record covered go when its tokens come back, or it is reassigned", () => {
  record("m.color.brand.surface");
  const before = naming.serializeProject();
  const names = naming.serializeNames();
  naming.noticingUnattached(() => removeValue("role", "surface"));
  naming.noticingUnattached(() => naming.applyStep(names));
  assert.deepEqual(naming.serializeProject().records, before.records);
  naming.noticingUnattached(() => removeValue("role", "surface"));
  const [r] = values.unattachedList().records;
  assert.deepEqual(values.reassignUnattached(r.id, "m.color.brand.container"), {});
  assert.deepEqual(naming.serializeProject().records.tier2, { "m.color.brand.container": before.records.tier2["m.color.brand.surface"] });
  values.undoValueChange();
  assert.equal(values.unattachedList().records[0].covered.length, 2);
});

test("a record a reorder pushed onto the list says what it covered", () => {
  setList("family", ["brand", "text"]);
  record("m.color.text");
  record("m.color.text.text", { what: "Longer." });
  const at = tierOf("tier2").axes.findIndex((a) => a.id === axisId("family"));
  const { left } = naming.noticingUnattached(() => naming.moveAxisTo(axisId("role"), at));
  assert.deepEqual(left, { tier: "tier2", values: 0, records: 1 });
  const [r] = values.unattachedList().records;
  assert.equal(r.prefix, "m.color.text");
  assert.equal(r.covered.length, 4, "without the 2 the longer record covered");
});

/* ── Where they can go, closest first ────────────────── */

test("the token whose name differs in the fewest parts comes first, and ties keep token order", () => {
  set("m.color.neutral.surface.bold");
  naming.noticingUnattached(() => removeValue("role", "surface"));
  const [item] = values.unattachedList().values;
  const targets = values.unattachedTargets(item.id);
  assert.deepEqual(names(targets), [
    "m.color.neutral.text.bold",
    "m.color.brand.text.base",
    "m.color.brand.text.bold",
    "m.color.brand.container.base",
    "m.color.brand.container.bold",
    "m.color.neutral.text.base",
    "m.color.neutral.container.base",
    "m.color.neutral.container.bold",
  ]);
  assert.deepEqual(closest(targets), ["m.color.neutral.text.bold"]);
});

test("only a name with the same number of parts can be the closest", () => {
  set("m.color.neutral.surface.bold");
  naming.noticingUnattached(() => naming.setAxisUnused(color().id, axisId("step"), true));
  const targets = values.unattachedTargets(values.unattachedList().values[0].id);
  assert.equal(targets.length, 6);
  assert.deepEqual(closest(targets), []);
  assert.equal(targets[0].name, "m.color.brand.text", "in token order");
});

test("places that already hold something are marked", () => {
  set("m.color.brand.surface.base");
  set("m.color.brand.text.bold");
  values.setTokenDescription("m.color.brand.container.base", "A description.");
  record("m.color.brand.surface");
  record("m.color.brand.container");
  naming.noticingUnattached(() => removeValue("role", "surface"));
  const { values: [value], records: [rec] } = values.unattachedList();
  const has = (id) => Object.fromEntries(values.unattachedTargets(id).filter((t) => t.has).map((t) => [t.name, t.has]));
  assert.deepEqual(has(value.id), { "m.color.brand.text.bold": "a value", "m.color.brand.container.base": "a description" });
  assert.deepEqual(has(rec.id), { "m.color.brand.container": "a record" });
});

test("a record's places are the levels Covers lists, with the same counts", () => {
  record("m.color.brand.surface");
  record("m.color.neutral.text");
  naming.noticingUnattached(() => removeValue("role", "surface"));
  const targets = values.unattachedTargets(values.unattachedList().records[0].id);
  const byName = new Map(targets.map((t) => [t.name, t]));
  assert.equal(byName.size, targets.length);
  assert.ok(!byName.has("m"), "never the namespace on its own");
  for (const token of ["m.color.brand.text.base", "m.color.neutral.text.bold"])
    for (const { prefix, covers, saved } of values.decisionRecord(token).prefixes) {
      assert.equal(byName.get(prefix).covers, covers, prefix);
      assert.equal(byName.get(prefix).has, saved ? "a record" : null, prefix);
    }
});

test("a record's closest level is the one whose tokens best match what it covered", () => {
  record("m.color.neutral.surface");
  record("m.color.neutral.surface.bold");
  record("m.color.neutral");
  naming.noticingUnattached(() => removeValue("role", "surface"));
  const targets = (prefix) => values.unattachedTargets(values.unattachedList().records.find((r) => r.prefix === prefix).id);
  const longer = targets("m.color.neutral.surface.bold");
  assert.equal(longer[0].name, "m.color.neutral.text.bold");
  assert.deepEqual(closest(longer), ["m.color.neutral.text.bold"]);
  values.deleteRecord("m.color.neutral");
  naming.noticingUnattached(() => removeValue("family", "neutral"));
  assert.equal(targets("m.color.neutral.surface.bold")[0].name, "m.color.brand.text.bold");
});

test("the level as big as the one that went is closer than a broader one", () => {
  record("m.color.brand.surface");
  naming.noticingUnattached(() => removeValue("role", "surface"));
  const [r] = values.unattachedList().records;
  assert.deepEqual(closest(values.unattachedTargets(r.id)), ["m.color.brand.text"]);
  assert.equal(values.unattachedTargets(r.id)[0].name, "m.color.brand.text");
});

test("a record left before its names were kept goes by its prefix", () => {
  record("m.color.neutral.surface");
  removeValue("role", "surface"); // not noticed, as before this was added
  const [r] = values.unattachedList().records;
  assert.deepEqual(r.covered, []);
  assert.deepEqual(closest(values.unattachedTargets(r.id)), ["m.color.neutral.text"]);
});

test("of levels covering the same tokens, the one shaped like the old prefix is closest", () => {
  record("m.color.brand");
  naming.noticingUnattached(() => removeValue("family", "brand"));
  assert.deepEqual(closest(values.unattachedTargets(values.unattachedList().records[0].id)), ["m.color.neutral"]);
});

test("undoing and redoing an import keeps each project's own record", () => {
  const prefix = "m.color.brand.surface";
  record(prefix, { what: "From the file." });
  const file = naming.serializeProject();
  values.updateRecord(prefix, { what: "Older." });
  removeValue("role", "surface"); // left before its names were kept
  const before = naming.serializeProject();
  assert.equal(naming.loadProject(file), null);
  const { result: redo } = naming.noticingUnattached(() => naming.applyStep(naming.undoStep(before)));
  assert.deepEqual(naming.serializeProject().records, before.records);
  naming.noticingUnattached(() => naming.applyStep(redo));
  assert.deepEqual(naming.serializeProject().records, file.records);
});

test("typing a namespace takes the covered names off a record that has tokens again", () => {
  record("m.color.brand.surface");
  naming.noticingUnattached(() => removeValue("role", "surface"));
  naming.noticingUnattached(() => naming.setNamespace("x"));
  naming.noticingUnattached(() => naming.addGroupValue(color().id, axisId("role"), rootGroup("role").id, "surface"));
  assert.equal(values.unattachedList().records.length, 1);
  naming.noticingUnattached(() => naming.setNamespace("m"));
  assert.equal(values.unattachedList().count, 0);
  assert.deepEqual(naming.serializeProject().records.tier2, { "m.color.brand.surface": { status: "experimental", what: "m.color.brand.surface" } });
});

test("noticing a change alters nothing that still has its name", () => {
  set("m.color.brand.container.base");
  set("m.color.brand.surface.base");
  record("m.color.brand.container");
  record("m.color.brand.surface");
  const before = naming.serializeProject();
  const container = () => values.valueList({ query: "container" });
  const list = JSON.stringify(container()[0].tokens);
  assert.equal(naming.noticingUnattached(() => false).left, null);
  assert.deepEqual(naming.serializeProject(), before);
  naming.noticingUnattached(() => removeValue("role", "surface"));
  const after = naming.serializeProject();
  assert.deepEqual(after.values, before.values);
  assert.deepEqual(after.tiers.tier1, before.tiers.tier1);
  assert.deepEqual(after.records.tier2["m.color.brand.container"], before.records.tier2["m.color.brand.container"]);
  assert.equal(JSON.stringify(container()[0].tokens), list);
});

/* ── The list ────────────────────────────────────────── */

test("an unattached color comes with the color it leads to", () => {
  naming.switchTier("tier1");
  const c = categoryOf("tier1", "color");
  naming.addGroupValue(c.id, "scale", c.values.scale.groups[0].id, "blue");
  const blue = values.valueList()[0].tokens.at(-1).name;
  assert.deepEqual(values.setTokenValue(blue, "#0000ff"), {});
  naming.switchTier("tier2");
  set("m.color.brand.surface.base", `{${blue}}`);
  set("m.color.brand.surface.bold");
  naming.noticingUnattached(() => removeValue("role", "surface"));
  const [alias, calculated] = values.unattachedList().values;
  assert.equal(alias.resolved.hex, "#0000ff");
  assert.equal(calculated.resolved, undefined, "its base has no value yet");
});
