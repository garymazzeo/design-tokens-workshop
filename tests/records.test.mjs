// Tests for decision records and descriptions: which record covers a token,
// the answers filled in for it, and how they are saved and undone. All through
// the values model, as the values page uses it.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const naming = require("../tools/token-naming-model.js");
const values = require("../tools/token-values-model.js");
const clone = (v) => JSON.parse(JSON.stringify(v));

beforeEach(() => {
  naming.resetProject();
  values.clearValueHistory();
});

const categoryOf = (tier, name) =>
  naming.serializeProject().tiers[tier].categories.find((c) => c.name === name);

// Gives an axis of a category exactly these values.
function setList(tier, category, axisName, list) {
  const axis = naming.serializeProject().tiers[tier].axes.find((a) => a.name === axisName).id;
  const c = categoryOf(tier, category);
  const group = c.values[axis].groups[0].id;
  while (categoryOf(tier, category).values[axis].groups[0].generator.list.length)
    naming.removeGroupValue(c.id, axis, group, 0);
  list.forEach((v) => naming.addGroupValue(c.id, axis, group, v));
}

// Tier 2: m.color.{family}.{role}.{state}, with [default] left out of names.
// Tier 1: a blue scale. Tier 2 stays current.
function project() {
  naming.switchTier("tier1");
  naming.addCategory("blue", "color");
  setList("tier1", "blue", "scale", ["100", "500"]);
  naming.removeCategory(categoryOf("tier1", "color").id);
  naming.switchTier("tier2");
  naming.setNamespace("m");
  ["family", "role", "state"].forEach((a) => naming.insertAxis(a));
  const c = categoryOf("tier2", "color");
  naming.setAxisUnused(c.id, "scale", true);
  setList("tier2", "color", "family", ["brand", "brand-alt"]);
  setList("tier2", "color", "role", ["container", "text"]);
  setList("tier2", "color", "state", ["[default]", "hover", "pressed"]);
}

const names = () => values.valueList().flatMap((c) => c.tokens.map((t) => t.name));
const recordOf = (name) => values.decisionRecord(name);

/* ── Which record covers a token ─────────────────────── */

test("a record on a prefix covers every token name under it", () => {
  project();
  assert.deepEqual(values.updateRecord("m.color.brand", { what: "Brand colors." }), {});
  const under = names().filter((n) => n.startsWith("m.color.brand."));
  assert.equal(under.length, 6);
  under.forEach((n) => {
    const r = recordOf(n);
    assert.equal(r.prefix, "m.color.brand", n);
    assert.equal(r.saved, true);
    assert.equal(r.what, "Brand colors.");
    assert.equal(r.covers, 6);
  });
});

test("a record on a longer prefix replaces it for the tokens it covers, and they aren't merged", () => {
  project();
  values.updateRecord("m.color.brand", { what: "Brand colors.", why: "Short." });
  values.updateRecord("m.color.brand.container", { what: "Fills." });
  const longer = recordOf("m.color.brand.container.hover");
  assert.equal(longer.prefix, "m.color.brand.container");
  assert.equal(longer.what, "Fills.");
  assert.equal(longer.why, "", "nothing comes from the shorter record");
  assert.equal(longer.covers, 3);
  const shorter = recordOf("m.color.brand.text");
  assert.equal(shorter.prefix, "m.color.brand");
  assert.equal(shorter.covers, 3, "it no longer covers the container tokens");
});

test("a whole token name is a prefix too", () => {
  project();
  values.updateRecord("m.color.brand", { what: "Brand colors." });
  values.updateRecord("m.color.brand.text.hover", { what: "Hovered text." });
  assert.equal(recordOf("m.color.brand.text.hover").prefix, "m.color.brand.text.hover");
  assert.equal(recordOf("m.color.brand.text.hover").covers, 1);
  assert.equal(recordOf("m.color.brand.text.hover.x"), null);
});

test("prefixes end at an axis boundary, so color.brand doesn't cover color.brand-alt", () => {
  project();
  values.updateRecord("m.color.brand", { what: "Brand colors." });
  const alt = recordOf("m.color.brand-alt.text");
  assert.equal(alt.saved, false);
  assert.notEqual(alt.prefix, "m.color.brand");
  assert.equal(recordOf("m.color.brand.text").covers, 6);
  assert.match(values.updateRecord("m.color.bra", { what: "x" }).error, /starts with this prefix/);
});

test("a record belongs to one tier", () => {
  project();
  values.updateRecord("m.color.brand", { what: "Brand colors." });
  naming.switchTier("tier1");
  values.updateRecord("blue", { what: "The blue scale." });
  assert.equal(recordOf("blue.500").what, "The blue scale.");
  naming.switchTier("tier2");
  assert.equal(recordOf("m.color.brand.text").what, "Brand colors.");
  assert.deepEqual(Object.keys(naming.serializeProject().records.tier2), ["m.color.brand"]);
});

/* ── With no record ──────────────────────────────────── */

test("a token with no record shows an empty one for its header, saved only once something is written", () => {
  project();
  const draft = recordOf("m.color.brand.text.hover");
  assert.equal(draft.prefix, "m.color.brand.text");
  assert.equal(draft.saved, false);
  assert.equal(draft.inEffect, null);
  assert.equal(draft.status, "experimental");
  assert.equal(draft.covers, 3);
  assert.deepEqual(naming.serializeProject().records, { tier1: {}, tier2: {} });
  values.updateRecord(draft.prefix, { why: "Pairs with container." });
  assert.equal(recordOf("m.color.brand.text.hover").saved, true);
});

test("any of a token's prefixes can be looked at, and lists which have records", () => {
  project();
  values.updateRecord("m.color.brand.text", { what: "Text." });
  const r = values.decisionRecord("m.color.brand.text.hover", "m.color");
  assert.equal(r.prefix, "m.color");
  assert.equal(r.saved, false);
  assert.equal(r.inEffect, "m.color.brand.text");
  assert.equal(r.covers, 9, "every token but the three m.color.brand.text covers");
  assert.deepEqual(
    r.prefixes.map((p) => [p.prefix, p.saved]),
    [["m", false], ["m.color", false], ["m.color.brand", false], ["m.color.brand.text", true], ["m.color.brand.text.hover", false]],
  );
});

test("deleting a record lets a shorter one cover its tokens again", () => {
  project();
  values.updateRecord("m.color", { what: "All colors." });
  values.updateRecord("m.color.brand", { what: "Brand colors." });
  assert.deepEqual(values.deleteRecord("m.color.brand"), {});
  assert.equal(recordOf("m.color.brand.text").prefix, "m.color");
  assert.equal(recordOf("m.color.brand.text").what, "All colors.");
});

/* ── What is written ──────────────────────────────────── */

test("status, a reason to deprecate and the four systems checks are kept per record", () => {
  project();
  assert.equal(values.SYSTEMS_CHECKS.length, 4);
  values.updateRecord("m.color.brand", { status: "deprecated", reason: "Use m.color.accent.", checks: [true, false, true, false] });
  const r = recordOf("m.color.brand.text");
  assert.equal(r.status, "deprecated");
  assert.equal(r.reason, "Use m.color.accent.");
  assert.deepEqual(r.checks, [true, false, true, false]);
  assert.deepEqual(recordOf("m.color.brand-alt.text").checks, [false, false, false, false]);
  assert.match(values.updateRecord("m.color.brand", { status: "retired" }).error, /stable, experimental or deprecated/);
});

/* ── Filled-in answers ───────────────────────────────── */

const answer = (name, k) => recordOf(name).answers[k].text;

test("who is filled in from the tier, and where is global", () => {
  project();
  assert.equal(answer("m.color.brand.text", "who"), "Designers and engineers.");
  assert.equal(answer("m.color.brand.text", "where"), "Everywhere in the system.");
  naming.switchTier("tier1");
  assert.equal(answer("blue.500", "who"), "Internal alias. Only other tokens use it.");
});

test("when uses the token's state, with the default meanings, and a token with no state has no interaction dependency", () => {
  project();
  assert.equal(answer("m.color.brand.text.hover", "when"), "The pointer is over the element.");
  assert.equal(answer("m.color.brand.text", "when"), "Resting, before any interaction.", "[default] is a state, though not in the name");
  assert.match(answer("m.color.brand.text.pressed", "when"), /What pressed means isn’t written yet/);
  naming.switchTier("tier1");
  assert.equal(answer("blue.500", "when"), "Always. It doesn’t depend on an interaction.");
});

test("a state meaning is written once for the project, and empty goes back to the default", () => {
  project();
  assert.deepEqual(values.setStateMeaning("pressed", "A finger or button is down on it."), {});
  assert.deepEqual(values.setStateMeaning("hover", "Pointed at."), {});
  assert.equal(answer("m.color.brand.text.pressed", "when"), "A finger or button is down on it.");
  assert.equal(answer("m.color.brand-alt.container.pressed", "when"), "A finger or button is down on it.");
  assert.deepEqual(recordOf("m.color.brand.text.hover").state, {
    state: "hover", meaning: "Pointed at.", own: true, default: "The pointer is over the element.",
  });
  values.setStateMeaning("hover", "");
  assert.equal(answer("m.color.brand.text.hover", "when"), "The pointer is over the element.");
  assert.deepEqual(naming.serializeProject().stateMeanings, { pressed: "A finger or button is down on it." });
});

test("how says what the token points to, what points to it, and its siblings", () => {
  project();
  naming.switchTier("tier1");
  assert.deepEqual(values.setTokenValue("blue.500", "oklch(0.6 0.2 264)"), {});
  assert.equal(answer("blue.500", "how"), "No tokens use it yet. Next to 100.");
  naming.switchTier("tier2");
  values.setTokenValue("m.color.brand.text", "{blue.500}");
  values.setTokenValue("m.color.brand.text.hover", "oklch(from {m.color.brand.text} calc(l - 0.1) c h)");
  assert.equal(
    answer("m.color.brand.text", "how"),
    "Points to {blue.500}. Used by 1 token: m.color.brand.text.hover. Next to container.",
  );
  assert.equal(answer("m.color.brand.text.hover", "how"), "Calculated from {m.color.brand.text}. Next to pressed.");
  naming.switchTier("tier1");
  assert.equal(answer("blue.500", "how"), "Used by 1 token: m.color.brand.text. Next to 100.");
});

test("a filled-in answer follows the open token and stays up to date", () => {
  project();
  values.updateRecord("m.color.brand", { what: "Brand colors." });
  assert.equal(answer("m.color.brand.text.hover", "when"), "The pointer is over the element.");
  assert.equal(answer("m.color.brand.container", "when"), "Resting, before any interaction.");
  naming.switchTier("tier1");
  values.setTokenValue("blue.100", "oklch(0.9 0.05 264)");
  naming.switchTier("tier2");
  assert.doesNotMatch(answer("m.color.brand.text", "how"), /Points to/);
  values.setTokenValue("m.color.brand.text", "{blue.100}");
  assert.match(answer("m.color.brand.text", "how"), /^Points to \{blue\.100\}\./);
});

test("an override applies to every token the record covers, and resets to the filled-in answer", () => {
  project();
  values.updateRecord("m.color.brand", { answers: { where: "Only in marketing pages." } });
  for (const name of ["m.color.brand.text", "m.color.brand.container.hover"]) {
    const { where } = recordOf(name).answers;
    assert.deepEqual(where, { text: "Only in marketing pages.", filledIn: "Everywhere in the system.", changed: true }, name);
  }
  assert.equal(answer("m.color.brand-alt.text", "where"), "Everywhere in the system.");
  values.updateRecord("m.color.brand", { answers: { where: null } });
  assert.deepEqual(recordOf("m.color.brand.text").answers.where.changed, false);
  assert.equal(answer("m.color.brand.text", "where"), "Everywhere in the system.");
});

/* ── Descriptions ─────────────────────────────────────── */

const token = (name) => values.valueList().flatMap((c) => c.tokens).find((t) => t.name === name);

test("a token's description is its record's What until one is written for it, and clearing it goes back", () => {
  project();
  assert.equal(token("m.color.brand.text").description, "");
  values.updateRecord("m.color.brand", { what: "Brand colors." });
  assert.equal(token("m.color.brand.text").description, "Brand colors.");
  assert.equal(token("m.color.brand.text").ownDescription, "");
  assert.deepEqual(values.setTokenDescription("m.color.brand.text", "  Body text in brand blue. "), {});
  assert.equal(token("m.color.brand.text").description, "Body text in brand blue.");
  assert.equal(token("m.color.brand.text.hover").description, "Brand colors.");
  values.setTokenDescription("m.color.brand.text", "");
  assert.equal(token("m.color.brand.text").description, "Brand colors.");
});

test("a description is kept without a value, and when the value is cleared", () => {
  project();
  values.setTokenDescription("m.color.brand.text", "Body text.");
  assert.deepEqual(naming.serializeProject().values.tier2, { "m.color.brand.text": { description: "Body text." } });
  naming.switchTier("tier1");
  values.setTokenValue("blue.500", "oklch(0.6 0.2 264)");
  naming.switchTier("tier2");
  values.setTokenValue("m.color.brand.text", "{blue.500}");
  values.clearTokenValue("m.color.brand.text");
  assert.equal(token("m.color.brand.text").ownDescription, "Body text.");
  assert.equal(token("m.color.brand.text").value, undefined);
  values.setTokenDescription("m.color.brand.text", "");
  assert.deepEqual(naming.serializeProject().values.tier2, {});
});

/* ── Saving and undoing ──────────────────────────────── */

function writeEverything() {
  project();
  values.updateRecord("m.color.brand", { what: "Brand colors.", status: "stable", checks: [true, true, false, false], answers: { who: "Marketing." } });
  values.setStateMeaning("pressed", "Held down.");
  values.setTokenDescription("m.color.brand.text", "Body text.");
}

test("records, overrides, state meanings, checks and descriptions survive a saved project file", () => {
  writeEverything();
  const file = JSON.parse(JSON.stringify(naming.serializeProject()));
  assert.deepEqual(file.records.tier2, {
    "m.color.brand": { status: "stable", what: "Brand colors.", checks: [true, true, false, false], answers: { who: "Marketing." } },
  });
  naming.resetProject();
  assert.equal(naming.loadProject(file), null);
  naming.switchTier("tier2");
  const r = recordOf("m.color.brand.text.pressed");
  assert.equal(r.what, "Brand colors.");
  assert.equal(r.answers.who.text, "Marketing.");
  assert.equal(r.answers.when.text, "Held down.");
  assert.deepEqual(r.checks, [true, true, false, false]);
  assert.equal(token("m.color.brand.text").ownDescription, "Body text.");
});

test("a project file without records still opens, and bad records are refused", () => {
  writeEverything();
  const { records, stateMeanings, ...file } = clone(naming.serializeProject());
  assert.equal(naming.loadProject(file), null);
  assert.deepEqual(naming.serializeProject().records, { tier1: {}, tier2: {} });
  assert.match(naming.loadProject({ ...file, records: { tier2: { "m.color": "x" } } }), /decision records/);
  assert.match(naming.loadProject({ ...file, stateMeanings: { hover: 3 } }), /decision records/);
});

test("record, state meaning and description changes can be undone and redone", () => {
  writeEverything();
  const after = clone(naming.serializeProject());
  values.undoValueChange();
  assert.equal(token("m.color.brand.text").ownDescription, "");
  assert.deepEqual(values.undoValueChange(), { tier: "tier2", state: "pressed" });
  assert.match(answer("m.color.brand.text.pressed", "when"), /isn’t written yet/);
  assert.deepEqual(values.undoValueChange(), { tier: "tier2", prefix: "m.color.brand" });
  assert.equal(recordOf("m.color.brand.text").saved, false);
  while (values.redoValueChange());
  assert.deepEqual(clone(naming.serializeProject()), after);
});

test("deleting a record can be undone", () => {
  writeEverything();
  values.deleteRecord("m.color.brand");
  assert.equal(recordOf("m.color.brand.text").saved, false);
  values.undoValueChange();
  assert.equal(recordOf("m.color.brand.text").what, "Brand colors.");
});

test("undoing an import in the naming builder puts back the records it replaced", () => {
  writeEverything();
  const before = naming.serializeProject();
  naming.resetProject();
  const back = naming.undoStep(before);
  naming.applyStep(back);
  assert.deepEqual(clone(naming.serializeProject()).records, clone(before).records);
  assert.deepEqual(clone(naming.serializeProject()).stateMeanings, { pressed: "Held down." });
});

test("undoing a state meaning stays in the tier shown, as state meanings are the project's", () => {
  project();
  values.setStateMeaning("pressed", "Held down.");
  naming.switchTier("tier1");
  assert.deepEqual(values.undoValueChange(), { tier: "tier1", state: "pressed" });
  assert.equal(naming.currentTier(), "tier1");
  assert.deepEqual(naming.serializeProject().stateMeanings, {});
});

// The page loads the models as classic scripts, which share one scope, so a
// name declared in two of them would replace the first.
test("the page's scripts don't declare the same top-level names", async () => {
  const { readFileSync } = await import("node:fs");
  const files = ["token-naming-model.js", "color-model.js", "token-values-model.js", "project-store.js", "project-pages.js"];
  const seen = new Map();
  for (const file of files) {
    const text = readFileSync(new URL(`../tools/${file}`, import.meta.url), "utf8");
    for (const [, name] of text.matchAll(/^(?:function|const|let|class) ([\w$]+)/gm)) {
      assert.ok(!seen.has(name) || seen.get(name) === file, `${name} is in ${seen.get(name)} and ${file}`);
      seen.set(name, file);
    }
  }
});

test("writing only spaces in an empty record doesn't save it, but choosing a status does", () => {
  project();
  assert.deepEqual(values.updateRecord("m.color.brand", { what: "   " }), {});
  assert.deepEqual(naming.serializeProject().records.tier2, {});
  assert.equal(values.valueHistory().canUndo, false);
  values.updateRecord("m.color.brand", { status: "experimental" });
  assert.deepEqual(naming.serializeProject().records.tier2, { "m.color.brand": { status: "experimental" } });
});
