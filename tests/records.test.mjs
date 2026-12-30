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

test("a token with no record shows an empty one for its own full name, saved only once something is written", () => {
  project();
  const draft = recordOf("m.color.brand.text.hover");
  assert.equal(draft.prefix, "m.color.brand.text.hover");
  assert.equal(draft.saved, false);
  assert.equal(draft.inEffect, null);
  assert.equal(draft.status, null, "no status is chosen until it is saved");
  assert.equal(draft.covers, 1);
  assert.deepEqual(naming.serializeProject().records, { tier1: {}, tier2: {} });
  values.updateRecord(draft.prefix, { why: "Pairs with container." });
  assert.equal(recordOf("m.color.brand.text.hover").saved, true);
  assert.equal(recordOf("m.color.brand.text.hover").status, "experimental", "saving it makes it experimental");
  assert.equal(recordOf("m.color.brand.text.pressed").saved, false, "its siblings have none");
});

test("saving a record by choosing a status keeps that status", () => {
  project();
  values.updateRecord("m.color.brand.text", { status: "stable" });
  assert.equal(recordOf("m.color.brand.text").status, "stable");
  values.updateRecord("m.color.brand.container", { checks: [true, false, false, false] });
  assert.equal(recordOf("m.color.brand.container").status, "experimental");
  values.updateRecord("m.color.brand.container", { what: "Fills." });
  assert.equal(recordOf("m.color.brand.container").status, "experimental");
});

test("any of a token's levels can be looked at, from the category down, and lists which have records", () => {
  project();
  values.updateRecord("m.color.brand.text", { what: "Text." });
  const r = values.decisionRecord("m.color.brand.text.hover", "m.color");
  assert.equal(r.prefix, "m.color");
  assert.equal(r.saved, false);
  assert.equal(r.inEffect, "m.color.brand.text");
  assert.equal(r.covers, 9, "every token but the three m.color.brand.text covers");
  assert.deepEqual(
    r.prefixes.map((p) => [p.prefix, p.saved]),
    [["m.color", false], ["m.color.brand", false], ["m.color.brand.text", true], ["m.color.brand.text.hover", false]],
    "never the namespace on its own",
  );
  assert.equal(values.decisionRecord("m.color.brand.text.hover", "m").prefix, "m.color.brand.text", "the namespace can't be shown");
  assert.match(values.updateRecord("m", { what: "Everything." }).error, /namespace alone/);
  assert.deepEqual(Object.keys(naming.serializeProject().records.tier2), ["m.color.brand.text"]);
});

test("each level says how many tokens its record would cover, by the longest-prefix rule", () => {
  project();
  values.updateRecord("m.color.brand.container", { what: "Fills." });
  const counts = Object.fromEntries(
    values.decisionRecord("m.color.brand.container.hover").prefixes.map((p) => [p.prefix, p.covers]),
  );
  assert.deepEqual(counts, {
    "m.color": 9, // 12, less the three container ones
    "m.color.brand": 3,
    "m.color.brand.container": 3,
    "m.color.brand.container.hover": 1,
  });
});

test("a tier without a namespace starts its levels at the category", () => {
  project();
  naming.switchTier("tier1");
  assert.deepEqual(
    recordOf("blue.500").prefixes.map((p) => p.prefix),
    ["blue", "blue.500"],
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

/* ── Which tokens use a record ────────────────────────── */

const HOVER = "m.color.brand.text.hover";
const recordsNow = () => clone(naming.serializeProject().records.tier2);
const choicesOf = (name, prefix) => values.decisionRecord(name, prefix).choices;
const labels = (name) => choicesOf(name).map((c) => c.label);
const current = (name) => choicesOf(name).filter((c) => c.current).map((c) => c.prefix);
const full = { status: "deprecated", what: "Text.", why: "Short.", reason: "Use ink.", situation: "On brand.", checks: [true, false, true, false], answers: { who: "engineers", how: "By hand." } };

// Makes a choice, and checks that it is one undo step, both ways. about is the
// prefix whose record the step names.
function choose(name, prefix, options, about = prefix) {
  const before = clone(naming.serializeProject());
  const result = values.chooseRecord(name, prefix, options);
  assert.deepEqual(result, {});
  const after = clone(naming.serializeProject());
  assert.deepEqual(values.undoValueChange(), { tier: "tier2", prefix: about });
  assert.deepEqual(clone(naming.serializeProject()), before, "one undo restores it");
  assert.deepEqual(values.redoValueChange(), { tier: "tier2", prefix: about });
  assert.deepEqual(clone(naming.serializeProject()), after, "one redo makes it again");
}

test("the choices are worded as tokens, from the token alone up to the category", () => {
  project();
  assert.deepEqual(labels(HOVER), ["Only this token", "The 3 tokens in text", "The 6 tokens in brand", "The 12 tokens in color"]);
  assert.deepEqual(choicesOf(HOVER).map((c) => c.prefix), [HOVER, "m.color.brand.text", "m.color.brand", "m.color"]);
  assert.deepEqual(current(HOVER), [HOVER]);
});

test("the counts are all the tokens under a prefix, whichever record they use", () => {
  project();
  values.updateRecord("m.color.brand", full);
  values.updateRecord("m.color.brand.container", { what: "Fills." });
  assert.ok(labels(HOVER).includes("The 6 tokens in brand"));
  const r = recordOf(HOVER);
  assert.deepEqual([r.covers, r.under], [3, 6], "three have a nearer record");
});

test("a name that starts longer ones says so in its first choice", () => {
  project();
  assert.equal(labels("m.color.brand.text")[0], "This token and 2 longer names");
  setList("tier2", "color", "state", ["[default]", "hover"]);
  assert.equal(labels("m.color.brand.text")[0], "This token and 1 longer name");
});

test("choices with the same last part show more of the prefix", () => {
  project();
  setList("tier2", "color", "family", ["brand", "text"]);
  assert.deepEqual(labels("m.color.text.text.hover"), [
    "Only this token", "The 3 tokens in text.text", "The 6 tokens in color.text", "The 12 tokens in color",
  ]);
});

test("a level with the same tokens as a longer one is left out, unless it has a record", () => {
  project();
  setList("tier2", "color", "state", ["hover"]);
  assert.deepEqual(labels(HOVER), ["Only this token", "The 2 tokens in brand", "The 4 tokens in color"]);
  values.updateRecord("m.color.brand.text", full);
  assert.deepEqual(labels(HOVER), ["Only this token", "The 1 token in text", "The 2 tokens in brand", "The 4 tokens in color"]);
  assert.deepEqual(current(HOVER), ["m.color.brand.text"]);
  values.updateRecord(HOVER, { what: "Own." });
  assert.deepEqual(labels(HOVER), ["Only this token", "The 1 token in text"], "the list ends at the nearest wider record");
});

test("the choices end at the nearest wider level that has a record", () => {
  project();
  values.updateRecord("m.color", { what: "All." });
  values.updateRecord("m.color.brand", { what: "Brand." });
  values.updateRecord(HOVER, { what: "Own." });
  assert.deepEqual(choicesOf(HOVER).map((c) => [c.prefix, c.saved]), [[HOVER, true], ["m.color.brand.text", false], ["m.color.brand", true]]);
  assert.match(values.chooseRecord(HOVER, "m.color", { replace: true }).error, /can't be chosen/);
  assert.match(values.chooseRecord(HOVER, "m.color.brand-alt").error, /can't be chosen/);
});

test("a record on the namespace alone, from a file made by hand, is a choice while it is in use", () => {
  project();
  const file = clone(naming.serializeProject());
  file.records.tier2 = { m: full };
  assert.equal(naming.loadProject(file), null);
  naming.switchTier("tier2");
  assert.deepEqual(current(HOVER), ["m"]);
  assert.equal(labels(HOVER).at(-1), "The 12 tokens in m");
  choose(HOVER, HOVER);
  assert.deepEqual(recordsNow(), { m: full, [HOVER]: full });
});

test("with no record yet, choosing saves nothing, and the choice shown is where it would be saved", () => {
  project();
  assert.deepEqual(values.chooseRecord(HOVER, "m.color.brand"), {});
  assert.deepEqual(recordsNow(), {});
  assert.equal(values.valueHistory().canUndo, false);
  const draft = values.decisionRecord(HOVER, "m.color.brand");
  assert.deepEqual([draft.prefix, draft.saved, draft.covers], ["m.color.brand", false, 6]);
  assert.deepEqual(draft.choices.filter((c) => c.current).map((c) => c.prefix), ["m.color.brand"]);
});

test("choosing a wider level without a record moves the record there", () => {
  project();
  values.updateRecord(HOVER, full);
  values.updateRecord("m.color.brand.container", { what: "Fills." });
  choose(HOVER, "m.color.brand");
  assert.deepEqual(recordsNow(), { "m.color.brand": full, "m.color.brand.container": { status: "experimental", what: "Fills." } });
  assert.equal(recordOf("m.color.brand.text").what, "Text.");
  assert.equal(recordOf("m.color.brand.container.hover").what, "Fills.", "a longer record isn't changed");
});

test("choosing a wider level with a record asks first, then uses that one", () => {
  project();
  values.updateRecord("m.color.brand", { what: "Brand." });
  values.updateRecord("m.color.brand.text", full);
  const before = recordsNow();
  assert.deepEqual(values.chooseRecord(HOVER, "m.color.brand"), {
    confirm: "Use the record for the 6 tokens in brand? The record for the 3 tokens in text will be deleted. You can undo this.",
  });
  assert.deepEqual(recordsNow(), before, "asking changes nothing");
  choose(HOVER, "m.color.brand", { replace: true }, "m.color.brand.text");
  assert.deepEqual(recordsNow(), { "m.color.brand": before["m.color.brand"] });
  assert.equal(recordOf(HOVER).what, "Brand.");
});

test("the question says which tokens lose their record", () => {
  project();
  values.updateRecord("m.color", { what: "All." });
  values.updateRecord("m.color.brand", { what: "Brand." });
  values.updateRecord(HOVER, full);
  const lost = (name, to) => values.chooseRecord(name, to).confirm.match(/\? (.*) You can/)[1];
  assert.equal(lost(HOVER, "m.color.brand"), "The record for this token will be deleted.");
  assert.equal(lost("m.color.brand.text", "m.color"), "The record that 5 of the 6 tokens in brand use will be deleted.");
  values.deleteRecord(HOVER);
  values.updateRecord("m.color.brand.text", full);
  assert.equal(lost("m.color.brand.text", "m.color.brand"), "The record for this token and 2 longer names will be deleted.");
});

test("choosing fewer tokens copies the whole shared record, and the rest keep it", () => {
  project();
  values.updateRecord("m.color.brand", full);
  choose(HOVER, HOVER);
  assert.deepEqual(recordsNow(), { "m.color.brand": full, [HOVER]: full });
  values.updateRecord("m.color.brand", { what: "Later." });
  assert.equal(recordOf(HOVER).what, "Text.", "later changes don't reach the copy");
  assert.equal(recordOf("m.color.brand.text").what, "Later.");
});

test("a copy can go to a level in between, and leaves longer records alone", () => {
  project();
  values.updateRecord("m.color.brand", full);
  values.updateRecord("m.color.brand.text.pressed", { what: "Pressed." });
  choose(HOVER, "m.color.brand.text");
  assert.deepEqual(recordsNow(), {
    "m.color.brand": full, "m.color.brand.text": full, "m.color.brand.text.pressed": { status: "experimental", what: "Pressed." },
  });
  assert.equal(recordOf("m.color.brand.text").prefix, "m.color.brand.text");
  assert.equal(recordOf("m.color.brand.container").prefix, "m.color.brand");
});

test("choosing fewer tokens moves the record when no other token uses it", () => {
  project();
  setList("tier2", "color", "state", ["hover", "pressed"]);
  values.updateRecord("m.color.brand.text", full);
  values.updateRecord("m.color.brand.text.pressed", { what: "Pressed." });
  choose(HOVER, HOVER);
  assert.deepEqual(Object.keys(recordsNow()).sort(), [HOVER, "m.color.brand.text.pressed"]);
  assert.equal(recordOf(HOVER).what, "Text.");
});

test("choosing the record in use changes nothing", () => {
  project();
  values.updateRecord("m.color.brand", full);
  const { canUndo } = values.valueHistory();
  values.undoValueChange();
  values.redoValueChange();
  assert.deepEqual(values.chooseRecord(HOVER, "m.color.brand"), {});
  assert.deepEqual([values.valueHistory().canUndo, recordsNow()], [canUndo, { "m.color.brand": full }]);
});

test("deleting a record goes back to the nearest wider one, or to an empty one for the token", () => {
  project();
  values.updateRecord("m.color.brand", full);
  values.updateRecord(HOVER, { what: "Own." });
  values.deleteRecord(HOVER);
  assert.equal(recordOf(HOVER).prefix, "m.color.brand");
  values.deleteRecord("m.color.brand");
  assert.deepEqual([recordOf(HOVER).prefix, recordOf(HOVER).saved], [HOVER, false]);
});

test("a project saved with shared records loads with the same record for every token, and exports the same", () => {
  project();
  values.updateRecord("m.color", { what: "All." });
  values.updateRecord("m.color.brand.text", full);
  naming.switchTier("tier1");
  values.setTokenValue("blue.500", "oklch(0.6 0.2 264)");
  naming.switchTier("tier2");
  names().forEach((n) => values.setTokenValue(n, "{blue.500}"));
  const file = clone(naming.serializeProject());
  const exported = clone(values.exportTokens());
  naming.resetProject();
  assert.equal(naming.loadProject(file), null);
  naming.switchTier("tier2");
  names().forEach((n) => assert.equal(recordOf(n).prefix, n.startsWith("m.color.brand.text") ? "m.color.brand.text" : "m.color", n));
  assert.deepEqual(clone(naming.serializeProject().records), file.records);
  assert.deepEqual(clone(values.exportTokens()), exported);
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
  assert.deepEqual(recordOf("m.color.brand.text").answers.who, { choice: "both", filledIn: "both", changed: false });
  assert.deepEqual(recordOf("m.color.brand.text").answers.where, { scope: "global", detail: "", filledIn: "global", changed: false });
  naming.switchTier("tier1");
  assert.deepEqual(recordOf("blue.500").answers.who, { choice: "internal", filledIn: "internal", changed: false });
  assert.deepEqual(values.WHO_CHOICES, ["designers", "engineers", "both", "internal"]);
  assert.deepEqual(values.WHERE_SCOPES, ["global", "contextual", "component"]);
});

test("choosing who saves it on the record for every token it covers, and choosing the filled-in one resets it", () => {
  project();
  assert.deepEqual(values.updateRecord("m.color.brand", { answers: { who: "engineers" } }), {});
  assert.deepEqual(recordOf("m.color.brand.container.hover").answers.who, { choice: "engineers", filledIn: "both", changed: true });
  assert.equal(recordOf("m.color.brand.text").status, "experimental");
  assert.equal(recordOf("m.color.brand-alt.text").answers.who.choice, "both");
  values.updateRecord("m.color.brand", { answers: { who: "both" } });
  assert.equal(recordOf("m.color.brand.text").answers.who.changed, false);
  assert.equal(naming.serializeProject().records.tier2["m.color.brand"].answers, undefined);
  assert.match(values.updateRecord("m.color.brand", { answers: { who: "Marketing." } }).error, /designers, engineers, both or internal/);
});

test("where can be contextual or component-scoped with a detail, and going back to global drops the detail", () => {
  project();
  values.updateRecord("m.color.brand", { answers: { where: { scope: "contextual", detail: "  Dark mode. " } } });
  assert.deepEqual(recordOf("m.color.brand.text").answers.where, { scope: "contextual", detail: "Dark mode.", filledIn: "global", changed: true });
  assert.deepEqual(naming.serializeProject().records.tier2["m.color.brand"].answers, { where: { scope: "contextual", detail: "Dark mode." } });
  values.updateRecord("m.color.brand", { answers: { where: { scope: "component" } } });
  assert.deepEqual(naming.serializeProject().records.tier2["m.color.brand"].answers, { where: { scope: "component" } });
  values.updateRecord("m.color.brand", { answers: { where: { scope: "global", detail: "Ignored." } } });
  assert.deepEqual(recordOf("m.color.brand.text").answers.where, { scope: "global", detail: "", filledIn: "global", changed: false });
  assert.equal(naming.serializeProject().records.tier2["m.color.brand"].answers, undefined);
  assert.match(values.updateRecord("m.color.brand", { answers: { where: { scope: "everywhere" } } }).error, /global, contextual or component/);
});

test("when uses the token's state, with the default meanings, and a token with no state has no interaction dependency", () => {
  project();
  assert.equal(answer("m.color.brand.text.hover", "when"), "The pointer is over the element.");
  assert.equal(answer("m.color.brand.text", "when"), "Resting, before any interaction.", "[default] is a state, though not in the name");
  assert.match(answer("m.color.brand.text.pressed", "when"), /What pressed means isn’t written yet/);
  naming.switchTier("tier1");
  assert.equal(answer("blue.500", "when"), "Always. It doesn’t depend on an interaction.");
});

test("when puts the record's situation before each token's state meaning", () => {
  project();
  assert.deepEqual(values.updateRecord("m.color.brand.container", { situation: "  On the primary brand surface. " }), {});
  assert.equal(recordOf("m.color.brand.container.hover").situation, "On the primary brand surface.");
  assert.equal(answer("m.color.brand.container.hover", "when"), "On the primary brand surface. The pointer is over the element.");
  assert.equal(answer("m.color.brand.container", "when"), "On the primary brand surface. Resting, before any interaction.");
  values.setStateMeaning("pressed", "Held down.");
  assert.equal(answer("m.color.brand.container.pressed", "when"), "On the primary brand surface. Held down.");
  assert.equal(answer("m.color.brand.text.hover", "when"), "The pointer is over the element.", "other records have no situation");
  values.updateRecord("m.color.brand.container", { situation: "" });
  assert.equal(recordOf("m.color.brand.container.hover").situation, "");
  assert.equal(answer("m.color.brand.container.hover", "when"), "The pointer is over the element.");
});

test("a token with no state reads only the situation, or says it doesn't depend on an interaction", () => {
  project();
  naming.switchTier("tier1");
  assert.equal(answer("blue.500", "when"), "Always. It doesn’t depend on an interaction.");
  values.updateRecord("blue", { situation: "In print." });
  assert.equal(answer("blue.500", "when"), "In print.");
});

test("the default meaning for active covers an element inside it being pressed", () => {
  project();
  setList("tier2", "color", "state", ["[default]", "active"]);
  values.updateRecord("m.color.brand.container", { situation: "On the primary brand surface." });
  assert.equal(
    answer("m.color.brand.container.active", "when"),
    "On the primary brand surface. The element, or one inside it, is being pressed.",
  );
});

test("when can't be overridden as a whole any more", () => {
  project();
  values.updateRecord("m.color.brand", { what: "Brand.", answers: { when: "Never." } });
  assert.equal(answer("m.color.brand.text.hover", "when"), "The pointer is over the element.");
  assert.equal(naming.serializeProject().records.tier2["m.color.brand"].answers, undefined);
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
  values.updateRecord("m.color.brand", { answers: { how: "Pairs with the oncontainer tokens." } });
  for (const name of ["m.color.brand.text", "m.color.brand.container.hover"]) {
    const { how } = recordOf(name).answers;
    assert.equal(how.text, "Pairs with the oncontainer tokens.", name);
    assert.equal(how.changed, true, name);
    assert.match(how.filledIn, /Next to/, name);
  }
  assert.match(answer("m.color.brand-alt.text", "how"), /Next to/);
  values.updateRecord("m.color.brand", { answers: { who: "engineers", where: { scope: "component", detail: "Buttons" } } });
  values.updateRecord("m.color.brand", { answers: { how: null, who: null, where: null } });
  const r = recordOf("m.color.brand.text");
  assert.deepEqual([r.answers.how.changed, r.answers.who.changed, r.answers.where.changed], [false, false, false]);
  assert.match(answer("m.color.brand.text", "how"), /Next to/);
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
  values.updateRecord("m.color.brand", { what: "Brand colors.", status: "stable", checks: [true, true, false, false], situation: "On brand surfaces.", answers: { who: "engineers" } });
  values.setStateMeaning("pressed", "Held down.");
  values.setTokenDescription("m.color.brand.text", "Body text.");
}

test("records, overrides, state meanings, checks and descriptions survive a saved project file", () => {
  writeEverything();
  const file = JSON.parse(JSON.stringify(naming.serializeProject()));
  assert.deepEqual(file.records.tier2, {
    "m.color.brand": { status: "stable", what: "Brand colors.", situation: "On brand surfaces.", checks: [true, true, false, false], answers: { who: "engineers" } },
  });
  naming.resetProject();
  assert.equal(naming.loadProject(file), null);
  naming.switchTier("tier2");
  const r = recordOf("m.color.brand.text.pressed");
  assert.equal(r.what, "Brand colors.");
  assert.equal(r.answers.who.choice, "engineers");
  assert.equal(r.answers.when.text, "On brand surfaces. Held down.");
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

test("a file with the old answer shape still opens: when becomes the situation, and who or where that isn't a choice is dropped", () => {
  project();
  const file = clone(naming.serializeProject());
  file.records.tier2 = {
    "m.color.brand": { status: "stable", answers: { who: "Marketing.", where: "Only in marketing pages.", when: "On brand surfaces.", how: "By hand." } },
    "m.color.brand-alt": { status: "stable", situation: "Kept.", answers: { who: "designers", when: "Dropped, as there is a situation." } },
  };
  assert.equal(naming.loadProject(file), null);
  naming.switchTier("tier2");
  const r = recordOf("m.color.brand.text.hover");
  assert.equal(r.situation, "On brand surfaces.");
  assert.equal(r.answers.when.text, "On brand surfaces. The pointer is over the element.");
  assert.deepEqual(r.answers.who, { choice: "both", filledIn: "both", changed: false });
  assert.equal(r.answers.where.changed, false);
  assert.equal(r.answers.how.text, "By hand.");
  const alt = recordOf("m.color.brand-alt.text");
  assert.equal(alt.situation, "Kept.");
  assert.equal(alt.answers.who.choice, "designers");
  // The next change saves the new shape.
  values.updateRecord("m.color.brand", { what: "Brand." });
  assert.deepEqual(naming.serializeProject().records.tier2["m.color.brand"], {
    status: "stable", what: "Brand.", situation: "On brand surfaces.", answers: { how: "By hand." },
  });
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
  const files = ["token-naming-model.js", "color-model.js", "calculation-model.js", "token-values-model.js", "project-store.js", "project-pages.js"];
  const seen = new Map();
  for (const file of files) {
    const text = readFileSync(new URL(`../tools/${file}`, import.meta.url), "utf8");
    for (const [, name] of text.matchAll(/^(?:function|const|let|class) ([\w$]+)/gm)) {
      assert.ok(!seen.has(name) || seen.get(name) === file, `${name} is in ${seen.get(name)} and ${file}`);
      seen.set(name, file);
    }
  }
});

// Its own script shares that scope too, where a second declaration of a
// function silently replaces the first.
test("the values page's own script doesn't declare a top-level name twice, or one a model declares", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (file) => readFileSync(new URL(`../tools/${file}`, import.meta.url), "utf8");
  const models = new Set();
  for (const file of ["token-naming-model.js", "color-model.js", "calculation-model.js", "token-values-model.js", "project-store.js", "project-pages.js"])
    for (const [, name] of read(file).matchAll(/^(?:function|const|let|class) ([\w$]+)/gm)) models.add(name);
  const page = read("token-value-builder.html").match(/<script>\n([\s\S]*?)<\/script>/)[1];
  const indent = page.match(/^( *)\S/m)[1];
  const seen = new Set();
  for (const [, name] of page.matchAll(new RegExp(`^${indent}(?:async )?(?:function|const|let|class) ([\\w$]+)`, "gm"))) {
    assert.ok(!seen.has(name), `${name} is declared twice in the page`);
    assert.ok(!models.has(name), `${name} is declared in the page and a model`);
    seen.add(name);
  }
  assert.ok(seen.size > 50, "the page's top-level names were found");
});

test("writing only spaces in an empty record doesn't save it, but choosing a status does", () => {
  project();
  assert.deepEqual(values.updateRecord("m.color.brand", { what: "   " }), {});
  assert.deepEqual(naming.serializeProject().records.tier2, {});
  assert.equal(values.valueHistory().canUndo, false);
  values.updateRecord("m.color.brand", { status: "experimental" });
  assert.deepEqual(naming.serializeProject().records.tier2, { "m.color.brand": { status: "experimental" } });
});
