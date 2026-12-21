// Tests for renamed and removed names: values, descriptions and decision
// records following a rename in the naming builder, undo and redo, names that
// clash, and unattached values and records, which can be reassigned or
// deleted. Through the naming model, as the naming builder uses it, and the
// values model, as the values page does.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const naming = require("../tools/token-naming-model.js");
const values = require("../tools/token-values-model.js");

beforeEach(() => {
  naming.resetProject();
  values.clearValueHistory();
});

const tierOf = (tier) => naming.serializeProject().tiers[tier];
const categoryOf = (tier, name) => tierOf(tier).categories.find((c) => c.name === name);
const axisId = (tier, name) => tierOf(tier).axes.find((a) => a.name === name).id;

// Gives an axis of a category exactly these values.
function setList(tier, category, axisName, list) {
  const axis = axisId(tier, axisName);
  const c = categoryOf(tier, category);
  const group = c.values[axis].groups[0].id;
  while (categoryOf(tier, category).values[axis].groups[0].generator.list.length)
    naming.removeGroupValue(c.id, axis, group, 0);
  list.forEach((v) => naming.addGroupValue(c.id, axis, group, v));
}

// Tier 1: blue.{100,500} and space.{sm,md}. Tier 2: m.color.{family}.{role},
// with family brand and neutral, and role fill and text. Tier 2 stays current.
function project() {
  naming.switchTier("tier1");
  naming.addCategory("blue", "color");
  setList("tier1", "blue", "scale", ["100", "500"]);
  naming.addCategory("space", "dimension");
  setList("tier1", "space", "scale", ["sm", "md"]);
  naming.removeCategory(categoryOf("tier1", "color").id);
  naming.switchTier("tier2");
  naming.setNamespace("m");
  ["family", "role"].forEach((a) => naming.insertAxis(a));
  naming.setAxisUnused(categoryOf("tier2", "color").id, "scale", true);
  setList("tier2", "color", "family", ["brand", "neutral"]);
  setList("tier2", "color", "role", ["fill", "text"]);
}

const BLUE = { colorSpace: "srgb", components: [0, 0, 1], alpha: undefined };

// Sets a value in a tier, and leaves that tier current.
function set(tier, name, input) {
  naming.switchTier(tier);
  assert.deepEqual(values.setTokenValue(name, input), {}, name);
}

// A token's stored value in a tier, or undefined.
const stored = (tier, name) => naming.serializeProject().values[tier][name]?.value;

/* ── Renames carry values along ──────────────────────── */

test("renaming a category moves its values and the aliases that point to them", () => {
  project();
  set("tier1", "blue.500", "#0000ff");
  set("tier2", "m.color.brand.fill", "{blue.500}");
  naming.switchTier("tier1");
  assert.equal(naming.renameCategory(categoryOf("tier1", "blue").id, "azure"), true);
  assert.equal(stored("tier1", "blue.500"), undefined);
  assert.equal(stored("tier1", "azure.500").hex, "#0000ff");
  assert.equal(stored("tier2", "m.color.brand.fill"), "{azure.500}");
  naming.switchTier("tier2");
  const fill = values.valueList()[0].tokens.find((t) => t.name === "m.color.brand.fill");
  assert.equal(fill.flagged, false);
});

test("a new namespace moves the tier's values, descriptions and records", () => {
  project();
  set("tier2", "m.color.brand.fill", "{blue.500}");
  values.setTokenDescription("m.color.brand.text", "Body text on brand.");
  values.updateRecord("m.color.brand", { what: "Brand colors.", situation: "On brand surfaces." });
  naming.setNamespace("mds");
  const project5 = naming.serializeProject();
  assert.deepEqual(Object.keys(project5.values.tier2).sort(), ["mds.color.brand.fill", "mds.color.brand.text"]);
  assert.equal(project5.values.tier2["mds.color.brand.text"].description, "Body text on brand.");
  assert.deepEqual(Object.keys(project5.records.tier2), ["mds.color.brand"]);
  assert.equal(values.decisionRecord("mds.color.brand.fill").situation, "On brand surfaces.");
});

test("renaming a group value moves the values and records under it", () => {
  project();
  set("tier2", "m.color.brand.fill", "{blue.500}");
  values.updateRecord("m.color.brand", { what: "Brand colors." });
  values.updateRecord("m.color.neutral", { what: "Greys." });
  const c = categoryOf("tier2", "color");
  const family = axisId("tier2", "family");
  assert.equal(naming.renameGroupValue(c.id, family, c.values[family].groups[0].id, 0, "primary"), true);
  assert.equal(stored("tier2", "m.color.primary.fill"), "{blue.500}");
  assert.deepEqual(Object.keys(naming.serializeProject().records.tier2).sort(), ["m.color.neutral", "m.color.primary"]);
});

test("renaming a Tier 1 value updates aliases and calculations in both tiers", () => {
  project();
  set("tier1", "blue.500", "#0000ff");
  set("tier1", "blue.100", "oklch(from {blue.500} calc(l + 0.2) c h)");
  set("tier2", "m.color.brand.fill", "{blue.500}");
  set("tier2", "m.color.brand.text", "oklch(from {blue.500} calc(l - 0.1) c h)");
  naming.switchTier("tier1");
  const c = categoryOf("tier1", "blue");
  naming.renameGroupValue(c.id, "scale", c.values.scale.groups[0].id, 1, "600");
  assert.equal(stored("tier1", "blue.100"), "oklch(from {blue.600} calc(l + 0.2) c h)");
  assert.equal(stored("tier2", "m.color.brand.fill"), "{blue.600}");
  assert.equal(stored("tier2", "m.color.brand.text"), "oklch(from {blue.600} calc(l - 0.1) c h)");
});

test("reordering axes moves values, and records whose prefix still has an equivalent", () => {
  project();
  set("tier2", "m.color.brand.fill", "{blue.500}");
  set("tier2", "m.color.neutral.text", "{blue.100}");
  values.updateRecord("m.color", { what: "All colors." });
  values.updateRecord("m.color.brand", { what: "Brand colors." });
  values.updateRecord("m.color.brand.fill", { what: "One token." });
  const role = axisId("tier2", "role");
  const family = axisId("tier2", "family");
  const at = tierOf("tier2").axes.findIndex((a) => a.id === family);
  assert.equal(naming.moveAxisTo(role, at), true);
  const p = naming.serializeProject();
  assert.equal(p.values.tier2["m.color.fill.brand"].value, "{blue.500}");
  assert.equal(p.values.tier2["m.color.text.neutral"].value, "{blue.100}");
  assert.deepEqual(Object.keys(p.records.tier2).sort(), ["m.color", "m.color.brand", "m.color.fill.brand"]);
  assert.equal(values.decisionRecord("m.color.fill.brand").what, "One token.");
  // m.color.brand matches no token now: it is unattached.
  assert.equal(values.decisionRecord("m.color.text.brand").prefix, "m.color");
});

/* ── Undo and redo ───────────────────────────────────── */
// As the naming builder does: the names before an edit are the step back.

test("undoing and redoing a rename moves values back and forward, keeping values edited in between", () => {
  project();
  set("tier1", "blue.500", "#0000ff");
  set("tier2", "m.color.brand.fill", "{blue.500}");
  values.updateRecord("m.color.brand", { what: "Brand colors." });
  const before = naming.serializeNames();
  naming.setNamespace("mds");
  set("tier2", "mds.color.brand.text", "{blue.100}"); // edited after the rename
  const redo = naming.applyStep(before);
  let p = naming.serializeProject();
  assert.deepEqual(Object.keys(p.values.tier2).sort(), ["m.color.brand.fill", "m.color.brand.text"]);
  assert.deepEqual(Object.keys(p.records.tier2), ["m.color.brand"]);
  set("tier2", "m.color.neutral.fill", "{blue.500}"); // edited after the undo
  naming.applyStep(redo);
  p = naming.serializeProject();
  assert.deepEqual(Object.keys(p.values.tier2).sort(), [
    "mds.color.brand.fill",
    "mds.color.brand.text",
    "mds.color.neutral.fill",
  ]);
});

test("undoing a Tier 1 rename puts the aliases back", () => {
  project();
  set("tier1", "blue.500", "#0000ff");
  set("tier2", "m.color.brand.fill", "{blue.500}");
  naming.switchTier("tier1");
  const before = naming.serializeNames();
  naming.renameCategory(categoryOf("tier1", "blue").id, "azure");
  naming.applyStep(before);
  assert.equal(stored("tier2", "m.color.brand.fill"), "{blue.500}");
  assert.equal(stored("tier1", "blue.500").hex, "#0000ff");
});

/* ── Removed names ───────────────────────────────────── */

test("removing a name leaves its value and record unattached, and undoing it brings them back", () => {
  project();
  set("tier2", "m.color.neutral.fill", "{blue.500}");
  values.updateRecord("m.color.neutral", { what: "Greys." });
  const c = categoryOf("tier2", "color");
  const family = axisId("tier2", "family");
  const before = naming.serializeNames();
  naming.removeGroupValue(c.id, family, c.values[family].groups[0].id, 1);
  assert.equal(stored("tier2", "m.color.neutral.fill"), "{blue.500}", "kept, under its old name");
  const list = values.unattachedList();
  assert.deepEqual(
    list.values.map((v) => [v.name, v.type, v.text]),
    [["m.color.neutral.fill", "color", "{blue.500}"]],
  );
  assert.deepEqual(list.records.map((r) => [r.prefix, r.what]), [["m.color.neutral", "Greys."]]);
  assert.equal(list.count, 2);
  naming.applyStep(before);
  assert.equal(values.unattachedList().count, 0);
  assert.equal(values.decisionRecord("m.color.neutral.fill").what, "Greys.");
});

test("aliases to a removed token show as missing targets until it comes back", () => {
  project();
  set("tier1", "blue.500", "#0000ff");
  set("tier2", "m.color.brand.fill", "{blue.500}");
  naming.switchTier("tier1");
  const c = categoryOf("tier1", "blue");
  const before = naming.serializeNames();
  naming.removeGroupValue(c.id, "scale", c.values.scale.groups[0].id, 1);
  naming.switchTier("tier2");
  const fill = () => values.valueList()[0].tokens.find((t) => t.name === "m.color.brand.fill");
  assert.match(fill().errors[0].message, /blue\.500, which isn't in Tier 1/);
  naming.applyStep(before);
  naming.switchTier("tier2");
  assert.equal(fill().flagged, false);
});

/* ── Names that clash ────────────────────────────────── */

test("a rename onto a name a token keeps leaves the renamed value unattached, losing nothing", () => {
  project();
  set("tier2", "m.color.brand.fill", "{blue.500}");
  set("tier2", "m.color.brand.text", "{blue.100}");
  const c = categoryOf("tier2", "color");
  const role = axisId("tier2", "role");
  // Two groups for brand, whose values combine: fill from one, text from the
  // other. Renaming fill to text makes both tokens brand.text.
  const brand = { [axisId("tier2", "family")]: ["brand"] };
  const [one, two] = [naming.addGroup(c.id, role, brand), naming.addGroup(c.id, role, brand)];
  naming.addGroupValue(c.id, role, one, "fill");
  naming.addGroupValue(c.id, role, two, "text");
  assert.deepEqual(values.valueList()[0].tokens.map((t) => t.name).slice(0, 2), ["m.color.brand.fill", "m.color.brand.text"]);
  const before = naming.serializeNames();
  naming.renameGroupValue(c.id, role, one, 0, "text");
  assert.equal(stored("tier2", "m.color.brand.text"), "{blue.100}", "the token whose name didn't change keeps its value");
  assert.deepEqual(values.unattachedList().values.map((v) => [v.name, v.text]), [["m.color.brand.fill", "{blue.500}"]]);
  naming.applyStep(before);
  assert.equal(stored("tier2", "m.color.brand.fill"), "{blue.500}");
  assert.equal(values.unattachedList().count, 0);
});

test("names that swap places through renames keep their values, there and back", () => {
  project();
  const c = categoryOf("tier2", "color");
  const family = axisId("tier2", "family");
  const group = c.values[family].groups[0].id;
  set("tier2", "m.color.brand.fill", "{blue.500}");
  set("tier2", "m.color.neutral.fill", "{blue.100}");
  // brand → tmp, neutral → brand, tmp → neutral, each its own undo step.
  const steps = [
    [0, "tmp"],
    [1, "brand"],
    [0, "neutral"],
  ].map(([index, name]) => {
    const step = naming.serializeNames();
    naming.renameGroupValue(c.id, family, group, index, name);
    return step;
  });
  assert.equal(stored("tier2", "m.color.neutral.fill"), "{blue.500}");
  assert.equal(stored("tier2", "m.color.brand.fill"), "{blue.100}");
  steps.reverse().forEach((step) => naming.applyStep(step));
  assert.equal(stored("tier2", "m.color.brand.fill"), "{blue.500}");
  assert.equal(stored("tier2", "m.color.neutral.fill"), "{blue.100}");
  assert.equal(values.unattachedList().count, 0);
});

test("a value moved onto an unattached one's name pushes it to the list, and undoing puts both back", () => {
  project();
  const c = categoryOf("tier2", "color");
  const family = axisId("tier2", "family");
  const group = c.values[family].groups[0].id;
  set("tier2", "m.color.brand.fill", "{blue.500}");
  set("tier2", "m.color.neutral.fill", "{blue.100}");
  naming.removeGroupValue(c.id, family, group, 1); // neutral's value is unattached
  const before = naming.serializeNames();
  naming.renameGroupValue(c.id, family, group, 0, "neutral");
  assert.equal(stored("tier2", "m.color.neutral.fill"), "{blue.500}");
  assert.deepEqual(values.unattachedList().values.map((v) => [v.name, v.text]), [["m.color.neutral.fill", "{blue.100}"]]);
  assert.ok(naming.serializeProject().unattached, "saved in the project file");
  naming.applyStep(before);
  assert.equal(stored("tier2", "m.color.brand.fill"), "{blue.500}");
  assert.equal(stored("tier2", "m.color.neutral.fill"), "{blue.100}");
  assert.equal(naming.serializeProject().unattached, undefined);
});

/* ── Reassigning and deleting ────────────────────────── */

// Leaves m.color.neutral's value and record unattached.
function removeNeutral() {
  set("tier2", "m.color.neutral.fill", "{blue.500}");
  values.setTokenDescription("m.color.neutral.fill", "Grey fill.");
  values.updateRecord("m.color.neutral", { what: "Greys." });
  const c = categoryOf("tier2", "color");
  const family = axisId("tier2", "family");
  naming.removeGroupValue(c.id, family, c.values[family].groups[0].id, 1);
}

test("an unattached value can be reassigned to a token of its type, asking before replacing one", () => {
  project();
  removeNeutral();
  const [item] = values.unattachedList().values;
  assert.deepEqual(values.reassignUnattached(item.id, "m.color.brand.text"), {});
  assert.deepEqual(naming.serializeProject().values.tier2["m.color.brand.text"], {
    value: "{blue.500}",
    type: "color",
    description: "Grey fill.",
  });
  assert.equal(values.unattachedList().values.length, 0);
  values.undoValueChange();
  assert.equal(values.unattachedList().values.length, 1);
  assert.equal(stored("tier2", "m.color.brand.text"), undefined);
  set("tier2", "m.color.brand.text", "{blue.100}");
  assert.match(values.reassignUnattached(item.id, "m.color.brand.text").confirm, /already has a value/);
  assert.equal(stored("tier2", "m.color.brand.text"), "{blue.100}");
  assert.deepEqual(values.reassignUnattached(item.id, "m.color.brand.text", { replace: true }), {});
  assert.equal(stored("tier2", "m.color.brand.text"), "{blue.500}");
});

test("an unattached value can't go to a token of another type or another tier", () => {
  project();
  removeNeutral();
  const [item] = values.unattachedList().values;
  naming.switchTier("tier1");
  assert.ok(values.reassignUnattached(item.id, "blue.500").error, "it is a Tier 2 value");
  naming.switchTier("tier2");
  naming.addCategory("gap", "dimension");
  naming.setAxisUnused(categoryOf("tier2", "gap").id, "scale", false);
  setList("tier2", "gap", "scale", ["sm"]);
  const gap = values.valueList().find((c) => c.name === "gap").tokens[0].name;
  assert.match(values.reassignUnattached(item.id, gap).error, /color/);
});

test("an unattached record can be reassigned to another prefix", () => {
  project();
  removeNeutral();
  const [item] = values.unattachedList().records;
  assert.deepEqual(values.reassignUnattached(item.id, "m.color.brand.fill"), {});
  assert.equal(values.decisionRecord("m.color.brand.fill").what, "Greys.");
  values.undoValueChange();
  values.updateRecord("m.color.brand", { what: "Brand." });
  assert.match(values.reassignUnattached(item.id, "m.color.brand").confirm, /already has a decision record/);
});

test("several unattached items are deleted at once, and deleting can be undone", () => {
  project();
  removeNeutral();
  const list = values.unattachedList();
  assert.equal(list.count, 2);
  assert.deepEqual(values.deleteUnattached([list.values[0].id, list.records[0].id]), {});
  assert.equal(values.unattachedList().count, 0);
  assert.deepEqual(naming.serializeProject().values.tier2, {});
  values.undoValueChange();
  assert.equal(values.unattachedList().count, 2);
  values.redoValueChange();
  assert.equal(values.unattachedList().count, 0);
});

test("a project with an unattached list saves and opens again", () => {
  project();
  const c = categoryOf("tier2", "color");
  const family = axisId("tier2", "family");
  const group = c.values[family].groups[0].id;
  set("tier2", "m.color.brand.fill", "{blue.500}");
  set("tier2", "m.color.neutral.fill", "{blue.100}");
  naming.removeGroupValue(c.id, family, group, 1);
  naming.renameGroupValue(c.id, family, group, 0, "neutral");
  const file = JSON.parse(JSON.stringify(naming.serializeProject()));
  naming.resetProject();
  assert.equal(naming.loadProject(file), null);
  naming.switchTier("tier2");
  assert.equal(values.unattachedList().values[0].text, "{blue.100}");
  file.unattached.tier2.values = [{ name: 3 }];
  assert.equal(naming.loadProject(file), "Project has an invalid unattached list.");
});

test("after reordering axes, a record with no equivalent goes to the list rather than cover other tokens", () => {
  project();
  setList("tier2", "color", "family", ["brand", "fill"]);
  values.updateRecord("m.color.fill", { what: "The fill family." });
  const role = axisId("tier2", "role");
  const at = tierOf("tier2").axes.findIndex((a) => a.id === axisId("tier2", "family"));
  const before = naming.serializeNames();
  naming.moveAxisTo(role, at);
  // m.color.fill now starts the fill role's names, which it never covered.
  assert.equal(values.decisionRecord("m.color.fill.brand").saved, false);
  assert.deepEqual(values.unattachedList().records.map((r) => [r.prefix, r.what]), [["m.color.fill", "The fill family."]]);
  naming.applyStep(before);
  assert.equal(values.decisionRecord("m.color.fill.text").what, "The fill family.");
  assert.equal(values.unattachedList().count, 0);
});

test("an unattached item offers only the places it can go", () => {
  project();
  removeNeutral();
  naming.addCategory("gap", "dimension");
  naming.setAxisUnused(categoryOf("tier2", "gap").id, "scale", false);
  setList("tier2", "gap", "scale", ["sm"]);
  const { values: [value], records: [record] } = values.unattachedList();
  const names = (id) => values.unattachedTargets(id).map((t) => t.name);
  assert.deepEqual(names(value.id), ["m.color.brand.fill", "m.color.brand.text"]);
  assert.deepEqual(names(record.id), [
    "m.color.brand", // the closest comes first
    "m.color",
    "m.color.brand.fill",
    "m.color.brand.text",
    "m.gap",
    "m.gap.sm",
  ]);
});

test("a value comes back when its name is added again by hand", () => {
  project();
  removeNeutral();
  const c = categoryOf("tier2", "color");
  const family = axisId("tier2", "family");
  naming.addGroupValue(c.id, family, c.values[family].groups[0].id, "neutral");
  assert.equal(values.unattachedList().count, 0);
  assert.equal(values.decisionRecord("m.color.neutral.fill").what, "Greys.");
  assert.equal(stored("tier2", "m.color.neutral.fill"), "{blue.500}");
});

test("reassigning asks before replacing a token's description too", () => {
  project();
  removeNeutral();
  values.setTokenDescription("m.color.brand.fill", "Brand fill.");
  const [item] = values.unattachedList().values;
  assert.match(values.reassignUnattached(item.id, "m.color.brand.fill").confirm, /already has a description/);
});

test("a value with no type can only go where the tier allows it", () => {
  project();
  set("tier1", "space.sm", "4px");
  const file = naming.serializeProject();
  file.values.tier2["m.color.gone"] = { value: file.values.tier1["space.sm"].value }; // a raw value, saved without a type
  naming.loadProject(file);
  naming.switchTier("tier2");
  const [item] = values.unattachedList().values;
  assert.equal(item.type, null);
  assert.deepEqual(values.unattachedTargets(item.id), [], "Tier 2 holds no raw dimensions");
});

test("aliases to a renamed token that lost a clash are left pointing at its old name", () => {
  project();
  naming.switchTier("tier1");
  naming.insertAxis("hue");
  const c = categoryOf("tier1", "blue");
  const hue = axisId("tier1", "hue");
  naming.addGroupValue(c.id, hue, c.values[hue].groups[0].id, "dark");
  // Two groups for dark, whose values combine: 100 from one, 500 from the other.
  const [one, two] = [naming.addGroup(c.id, "scale", { [hue]: ["dark"] }), naming.addGroup(c.id, "scale", { [hue]: ["dark"] })];
  naming.addGroupValue(c.id, "scale", one, "100");
  naming.addGroupValue(c.id, "scale", two, "500");
  set("tier1", "blue.dark.100", "#0000aa");
  set("tier1", "blue.dark.500", "#0000ff");
  set("tier2", "m.color.brand.fill", "{blue.dark.100}");
  set("tier2", "m.color.brand.text", "{blue.dark.500}");
  naming.switchTier("tier1");
  naming.renameGroupValue(c.id, "scale", one, 0, "500");
  assert.equal(stored("tier1", "blue.dark.500").hex, "#0000ff");
  assert.equal(stored("tier2", "m.color.brand.fill"), "{blue.dark.100}", "not moved onto the other token");
  assert.equal(stored("tier2", "m.color.brand.text"), "{blue.dark.500}");
});
