// Tests for shadows with more than one layer: turning one shadow into a list
// and back, the order, what is missing or wrong in each layer, aliases and
// calculations inside a layer, and the bar that applies to many tokens. All
// through the values model, as the page uses it.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const naming = require("../tools/token-naming-model.js");
const values = require("../tools/token-values-model.js");
const clone = (v) => JSON.parse(JSON.stringify(v));
const px = (value) => ({ value, unit: "px" });

const categoryOf = (tier, name) => naming.serializeProject().tiers[tier].categories.find((c) => c.name === name);

// A category of one type with a token per step, in the given tier, which stays
// current.
function addTokens(tier, name, type, steps) {
  naming.switchTier(tier);
  naming.addCategory(name, type);
  const axis = naming.serializeProject().tiers[tier].axes.at(-1).id;
  const c = categoryOf(tier, name);
  steps.forEach((s) => naming.addGroupValue(c.id, axis, c.values[axis].groups[0].id, s));
}

const stored = (tier, name) => clone(naming.serializeProject().values[tier])[name]?.value;
const row = (name) => values.valueList().flatMap((c) => c.tokens).find((t) => t.name === name);
const setOk = (name, input, path) =>
  assert.deepEqual(values.setTokenValue(name, input, path), {}, JSON.stringify([name, input, path]));
const at = (list) => list.map(({ path, target, part }) => [path, target, part].filter((x) => x !== undefined));

// Loads the project again with one token's value put in it, as a file would.
function loadWith(tier, name, value) {
  const project = clone(naming.serializeProject());
  project.values = { ...project.values, [tier]: { ...project.values?.[tier], [name]: { value } } };
  naming.loadProject(project);
  naming.switchTier(tier);
}

const LAYER = { color: "#000", offsetX: "0", offsetY: "1px", blur: "3px", spread: "0" };
const fillLayer = (name, layer, prefix = "") =>
  Object.entries(layer).forEach(([key, input]) => setOk(name, input, `${prefix}${key}`));

// Tier 1 has what a shadow points to, and shadows; Tier 2 has shadows.
beforeEach(() => {
  naming.resetProject();
  addTokens("tier1", "ink", "color", ["dark", "blank"]);
  addTokens("tier1", "size", "dimension", ["0", "1", "8"]);
  addTokens("tier1", "opacity", "number", ["scrim"]);
  addTokens("tier1", "glow", "shadow", ["a", "b"]);
  addTokens("tier2", "elevation", "shadow", ["raised", "overlay"]);
  naming.switchTier("tier1");
  setOk("ink.dark", "#101828");
  setOk("size.0", "0px");
  setOk("size.1", "1px");
  setOk("size.8", "8px");
  setOk("opacity.scrim", "0.4");
  values.clearValueHistory();
});

/* ── Turning one shadow into a list and back ─────────── */

test("one shadow is stored as an object, and a second one makes a list", () => {
  fillLayer("glow.a", LAYER);
  const first = stored("tier1", "glow.a");
  assert.ok(!Array.isArray(first));
  assert.deepEqual(values.valueFields("shadow", row("glow.a").value).map((f) => f.path), [
    "color", "offsetX", "offsetY", "blur", "spread", "inset",
  ]);

  assert.deepEqual(values.addShadowLayer("glow.a"), {});
  assert.deepEqual(stored("tier1", "glow.a"), [first, {}]);
  const fields = values.valueFields("shadow", row("glow.a").value);
  assert.equal(fields.length, 12);
  assert.deepEqual(fields.filter((f) => f.item === 1).map((f) => f.path), [
    "1.color", "1.offsetX", "1.offsetY", "1.blur", "1.spread", "1.inset",
  ]);
  assert.equal(fields.find((f) => f.path === "1.inset").optional, true);
});

test("each layer is filled in on its own, and saved and loaded", () => {
  fillLayer("glow.a", LAYER);
  values.addShadowLayer("glow.a");
  fillLayer("glow.a", { ...LAYER, blur: "24px" }, "1.");
  setOk("glow.a", "true", "1.inset");
  const saved = stored("tier1", "glow.a");
  assert.deepEqual(saved.map((l) => l.blur), [px(3), px(24)]);
  assert.deepEqual(saved.map((l) => l.inset), [undefined, true]);
  assert.equal(row("glow.a").filled, true);
  assert.equal(row("glow.a").status, "raw");

  naming.loadProject(clone(naming.serializeProject()));
  assert.deepEqual(stored("tier1", "glow.a"), saved);
  assert.equal(row("glow.a").filled, true);
});

test("emptying a layer keeps its place in the list", () => {
  values.addShadowLayer("glow.a");
  assert.deepEqual(stored("tier1", "glow.a"), [{}, {}]);
  setOk("glow.a", "3px", "1.blur");
  setOk("glow.a", "", "1.blur");
  assert.deepEqual(stored("tier1", "glow.a"), [{}, {}]);
  assert.equal(row("glow.a").status, "unfilled");
});

test("removing down to one layer turns the list back into an object", () => {
  fillLayer("glow.a", LAYER);
  const first = stored("tier1", "glow.a");
  values.addShadowLayer("glow.a");
  setOk("glow.a", "8px", "1.blur");
  values.addShadowLayer("glow.a");
  assert.deepEqual(values.removeShadowLayer("glow.a", 2), {});
  assert.deepEqual(stored("tier1", "glow.a"), [first, { blur: px(8) }]);
  assert.deepEqual(values.removeShadowLayer("glow.a", 0), {});
  assert.deepEqual(stored("tier1", "glow.a"), { blur: px(8) });
  // One shadow is cleared, not removed.
  assert.ok(values.removeShadowLayer("glow.a", 0).error);
  assert.deepEqual(stored("tier1", "glow.a"), { blur: px(8) });
});

test("when the layer left is empty, the token has no value", () => {
  values.addShadowLayer("glow.a");
  values.removeShadowLayer("glow.a", 1);
  assert.equal(stored("tier1", "glow.a"), undefined);
});

test("the order can be changed, one place at a time, within the list", () => {
  values.addShadowLayer("glow.a");
  values.addShadowLayer("glow.a");
  ["1px", "2px", "3px"].forEach((blur, i) => setOk("glow.a", blur, `${i}.blur`));
  const order = () => stored("tier1", "glow.a").map((l) => l.blur.value);
  assert.deepEqual(values.moveShadowLayer("glow.a", 2, -1), {});
  assert.deepEqual(order(), [1, 3, 2]);
  assert.deepEqual(values.moveShadowLayer("glow.a", 0, 1), {});
  assert.deepEqual(order(), [3, 1, 2]);
  assert.ok(values.moveShadowLayer("glow.a", 0, -1).error);
  assert.ok(values.moveShadowLayer("glow.a", 2, 1).error);
  assert.deepEqual(order(), [3, 1, 2]);
});

test("adding, moving and removing a layer are each one undo step", () => {
  setOk("glow.a", "1px", "blur");
  values.addShadowLayer("glow.a");
  setOk("glow.a", "2px", "1.blur");
  values.moveShadowLayer("glow.a", 1, -1);
  values.removeShadowLayer("glow.a", 1);
  assert.deepEqual(stored("tier1", "glow.a"), { blur: px(2) });
  values.undoValueChange();
  assert.deepEqual(stored("tier1", "glow.a"), [{ blur: px(2) }, { blur: px(1) }]);
  values.undoValueChange();
  assert.deepEqual(stored("tier1", "glow.a"), [{ blur: px(1) }, { blur: px(2) }]);
  values.undoValueChange();
  values.undoValueChange();
  assert.deepEqual(stored("tier1", "glow.a"), { blur: px(1) });
});

test("only a shadow takes layers, and not while it is one alias", () => {
  assert.ok(values.addShadowLayer("size.1").error);
  assert.ok(values.removeShadowLayer("size.1", 0).error);
  assert.ok(values.moveShadowLayer("size.1", 0, 1).error);
  setOk("glow.a", "{glow.b}");
  assert.ok(values.addShadowLayer("glow.a").error);
  assert.equal(stored("tier1", "glow.a"), "{glow.b}");
});

/* ── Loading ─────────────────────────────────────────── */

test("a project saved with single shadows opens as it was", () => {
  const one = { color: "{ink.dark}", offsetX: px(0), offsetY: px(1), blur: px(3), spread: px(0) };
  loadWith("tier1", "glow.a", one);
  assert.deepEqual(stored("tier1", "glow.a"), one);
  assert.equal(row("glow.a").filled, true);
  assert.deepEqual(row("glow.a").parts, { set: 5, total: 5 });
});

test("a list of one from a file reads as one shadow, and is saved as one", () => {
  loadWith("tier1", "glow.a", [{ blur: px(3) }]);
  assert.deepEqual(row("glow.a").value, { blur: px(3) });
  setOk("glow.a", "4px", "blur");
  assert.deepEqual(stored("tier1", "glow.a"), { blur: px(4) });
  // Another token's alias to it leads to one shadow too.
  loadWith("tier1", "glow.a", [{ color: "{ink.dark}", offsetX: px(0), offsetY: px(1), blur: px(3), spread: px(0) }]);
  setOk("glow.b", "{glow.a}");
  assert.equal(row("glow.b").resolved.blur.value, 3);
});

test("a list left from another type isn't taken for layers", () => {
  for (const left of [[0.4, 0, 0.2, 1], ["Inter", "Arial"], ["Inter"]]) {
    loadWith("tier1", "glow.a", left);
    assert.deepEqual(row("glow.a").value, left);
    assert.equal(row("glow.a").filled, false);
    assert.deepEqual(row("glow.a").missing, []);
    assert.equal(row("glow.a").parts, null);
    assert.equal(values.valueText("shadow", left, true), JSON.stringify(left));
    assert.equal(values.moreText("shadow", left), "");
    assert.equal(values.valueFields("shadow", left).length, 6);
    assert.deepEqual(values.previewApply(["glow.a"], { kind: "value", type: "shadow", parts: { blur: "8px" } }).skipped, []);
    setOk("glow.a", "3px", "blur");
    assert.deepEqual(stored("tier1", "glow.a"), { blur: px(3) });
    loadWith("tier1", "glow.a", left);
    values.addShadowLayer("glow.a");
    assert.deepEqual(stored("tier1", "glow.a"), [{}, {}]);
  }
});

/* ── Counts, missing parts and the row ───────────────── */

test("missing parts are named by layer, and the count covers them all", () => {
  setOk("glow.a", "#000", "color");
  setOk("glow.a", "3px", "blur");
  assert.deepEqual(row("glow.a").parts, { set: 2, total: 5 });
  values.addShadowLayer("glow.a");
  setOk("glow.a", "0", "1.offsetX");
  assert.deepEqual(row("glow.a").parts, { set: 3, total: 10 });
  assert.equal(row("glow.a").status, "partial");
  assert.deepEqual(row("glow.a").missing, [
    "shadow 1 offsetX", "shadow 1 offsetY", "shadow 1 spread",
    "shadow 2 color", "shadow 2 offsetY", "shadow 2 blur", "shadow 2 spread",
  ]);
});

test("one whole layer isn't enough", () => {
  fillLayer("glow.a", LAYER);
  assert.equal(row("glow.a").filled, true);
  values.addShadowLayer("glow.a");
  assert.equal(row("glow.a").filled, false);
  assert.deepEqual(row("glow.a").parts, { set: 5, total: 10 });
});

test("a row shows the first layer and how many more there are", () => {
  const text = (value, short = true) => values.valueText("shadow", value, short);
  const [a, b] = [{ color: "{ink.dark}", blur: px(3) }, { color: "{ink.dark}", blur: px(24), inset: true }];
  assert.equal(text(a), "dark · 3px");
  assert.equal(text([a, b]), "dark · 3px");
  assert.equal(text([{}, b]), "Not set");
  assert.equal(values.moreText("shadow", a), "");
  assert.equal(values.moreText("shadow", "{glow.a}"), "");
  assert.equal(values.moreText("shadow", [a, b]), "+ 1 more");
  assert.equal(values.moreText("shadow", [a, b, b]), "+ 2 more");
  assert.equal(values.moreText("gradient", [{}, {}]), "");
  assert.equal(text([a, b], false), "{ink.dark} · 3px, {ink.dark} · 24px · inset");
});

/* ── Errors, aliases and calculations in a layer ─────── */

test("an error stays with its layer, and the value is kept", () => {
  values.addShadowLayer("glow.a");
  setOk("glow.a", "2px", "1.blur");
  assert.ok(values.setTokenValue("glow.a", "-1px", "1.blur").error);
  assert.match(values.setTokenValue("glow.a", "{size.9}", "1.blur").error, /isn't in Tier 1/);
  assert.ok(values.setTokenValue("glow.a", "2px", "2.blur").error);
  assert.deepEqual(stored("tier1", "glow.a"), [{}, { blur: px(2) }]);
  // A broken alias from a file is flagged where it is.
  loadWith("tier1", "glow.a", [{ blur: px(1) }, { blur: "{size.9}", color: "{ink.blank}" }]);
  assert.deepEqual(row("glow.a").errors.map((e) => e.path), ["1.blur"]);
  assert.deepEqual(at(row("glow.a").waiting), [["1.color", "ink.blank"]]);
  assert.equal(row("glow.a").status, "flagged");
});

test("a layer can't be an alias on its own, but the whole shadow can", () => {
  fillLayer("glow.b", LAYER);
  values.addShadowLayer("glow.a");
  assert.ok(values.setTokenValue("glow.a", "{glow.b}", "1").error);
  loadWith("tier1", "glow.a", [clone(stored("tier1", "glow.b")), "{glow.b}"]);
  assert.equal(row("glow.a").filled, false);
  assert.deepEqual(row("glow.a").parts, { set: 5, total: 10 });
  setOk("glow.a", "{glow.b}");
  assert.equal(row("glow.a").status, "aliased");
  assert.equal(row("glow.a").resolved.blur.value, 3);
});

test("an alias to a layered shadow leads to all its layers", () => {
  fillLayer("glow.a", LAYER);
  values.addShadowLayer("glow.a");
  fillLayer("glow.a", { ...LAYER, blur: "{size.8}" }, "1.");
  naming.switchTier("tier2");
  setOk("elevation.raised", "{glow.a}");
  assert.equal(row("elevation.raised").status, "aliased");
  assert.deepEqual(row("elevation.raised").resolved.map((l) => l.blur), [px(3), px(8)]);
});

const TIER1_LAYER = { color: "{ink.dark}", offsetX: "{size.0}", offsetY: "{size.1}", blur: "{size.8}", spread: "{size.0}" };

test("a Tier 2 shadow with two layers of aliases is Aliased", () => {
  naming.switchTier("tier2");
  fillLayer("elevation.overlay", TIER1_LAYER);
  values.addShadowLayer("elevation.overlay");
  fillLayer("elevation.overlay", TIER1_LAYER, "1.");
  setOk("elevation.overlay", "true", "1.inset");
  const token = row("elevation.overlay");
  assert.equal(token.filled, true);
  assert.equal(token.status, "aliased");
  assert.deepEqual(token.resolved.map((l) => l.blur), [px(8), px(8)]);
});

test("Tier 2 refuses a raw part in any layer", () => {
  naming.switchTier("tier2");
  fillLayer("elevation.overlay", TIER1_LAYER);
  values.addShadowLayer("elevation.overlay");
  assert.match(values.setTokenValue("elevation.overlay", "8px", "1.blur").error, /Tier 1/);
  assert.match(values.setTokenValue("elevation.overlay", "#000", "1.color").error, /Tier 1/);
  // From a file, a raw part leaves its layer unfilled.
  loadWith("tier2", "elevation.overlay", [TIER1_LAYER, { ...TIER1_LAYER, blur: px(8) }]);
  assert.deepEqual(row("elevation.overlay").missing, ["shadow 2 blur"]);
});

test("a calculated color works inside a layer", () => {
  naming.switchTier("tier2");
  fillLayer("elevation.overlay", TIER1_LAYER);
  values.addShadowLayer("elevation.overlay");
  fillLayer("elevation.overlay", TIER1_LAYER, "1.");
  setOk("elevation.overlay", { calculateFrom: "ink.dark" }, "1.color");
  setOk("elevation.overlay", { alpha: "{opacity.scrim}" }, "1.color");
  const token = row("elevation.overlay");
  assert.equal(token.status, "calculated");
  assert.equal(token.resolved[1].color.alpha, 0.4);
  assert.ok(token.resolved[1].color.hex);
  assert.equal(token.resolved[0].color.alpha, undefined);
});

/* ── Many tokens at once ─────────────────────────────── */

test("applying a sub-value skips a shadow with several layers", () => {
  setOk("glow.a", "1px", "blur");
  values.addShadowLayer("glow.a");
  const before = stored("tier1", "glow.a");
  const change = { kind: "value", type: "shadow", parts: { blur: "8px" } };
  const result = values.applyToTokens(["glow.a", "glow.b"], change);
  assert.deepEqual(result.changes, ["glow.b"]);
  assert.deepEqual(result.skipped, [{ name: "glow.a", reason: "It has more than one shadow." }]);
  assert.deepEqual(stored("tier1", "glow.a"), before);
  assert.deepEqual(values.applyToTokens(["glow.a"], { kind: "clear" }).changes, ["glow.a"]);
  assert.equal(stored("tier1", "glow.a"), undefined);
});
