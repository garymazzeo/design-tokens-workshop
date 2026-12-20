// Tests for setting values on many tokens at once: what an apply would change
// and replace, sub-values of composites, mixed types, tier rules, clearing,
// descriptions and undo. All through the values model, as the page uses it.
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

beforeEach(() => {
  naming.resetProject();
  values.clearValueHistory();
});

const categoryOf = (tier, name) => naming.serializeProject().tiers[tier].categories.find((c) => c.name === name);

// A category of one type with a token per step, in the given tier, which stays
// current.
function addTokens(tier, type, steps, name = type.toLowerCase()) {
  naming.switchTier(tier);
  naming.addCategory(name, type);
  const axis = naming.serializeProject().tiers[tier].axes.at(-1).id;
  const c = categoryOf(tier, name);
  steps.forEach((s) => naming.addGroupValue(c.id, axis, c.values[axis].groups[0].id, s));
}

const entry = (tier, name) => clone(naming.serializeProject().values[tier])[name];
const stored = (tier, name) => entry(tier, name)?.value;
const setOk = (tier, name, input, path) => {
  naming.switchTier(tier);
  assert.deepEqual(values.setTokenValue(name, input, path), {}, JSON.stringify([name, input, path]));
};

// Tier 1 has what typography points to; Tier 2 has headings.
function addTypography() {
  addTokens("tier1", "fontFamily", ["sans", "serif"], "family");
  addTokens("tier1", "dimension", ["md", "lg"], "size");
  addTokens("tier1", "fontWeight", ["bold"], "weight");
  addTokens("tier1", "typography", ["h1", "h2", "h3"], "type");
  setOk("tier1", "family.sans", "Inter, sans-serif");
  setOk("tier1", "family.serif", "Georgia, serif");
  setOk("tier1", "size.md", "16px");
  setOk("tier1", "size.lg", "24px");
  setOk("tier1", "weight.bold", "700");
  setOk("tier1", "type.h1", "24px", "fontSize");
  setOk("tier1", "type.h1", "700", "fontWeight");
  setOk("tier1", "type.h2", "{size.md}", "fontSize");
  setOk("tier1", "type.h2", "Inter", "fontFamily");
  values.clearValueHistory();
}

const HEADINGS = ["type.h1", "type.h2", "type.h3"];

/* ── Sub-values of composite types ───────────────────── */

test("fontFamily is set on every heading without changing sizes or weights, and undone in one step", () => {
  addTypography();
  naming.switchTier("tier1");
  const before = clone(naming.serializeProject().values.tier1);
  const change = { kind: "value", type: "typography", parts: { fontFamily: "{family.serif}" } };

  assert.deepEqual(values.previewApply(HEADINGS, change), {
    changes: HEADINGS,
    replaced: ["type.h2"],
    skipped: [],
  });
  assert.deepEqual(values.applyToTokens(HEADINGS, change), { changes: HEADINGS, replaced: ["type.h2"], skipped: [] });
  assert.deepEqual(stored("tier1", "type.h1"), { fontFamily: "{family.serif}", fontSize: px(24), fontWeight: 700 });
  assert.deepEqual(stored("tier1", "type.h2"), { fontFamily: "{family.serif}", fontSize: "{size.md}" });
  assert.deepEqual(stored("tier1", "type.h3"), { fontFamily: "{family.serif}" });
  assert.equal(entry("tier1", "type.h3").type, "typography");

  assert.deepEqual(values.undoValueChange(), { tier: "tier1", names: HEADINGS });
  assert.deepEqual(clone(naming.serializeProject().values.tier1), before);
  assert.equal(values.valueHistory().canUndo, false);
  assert.deepEqual(values.redoValueChange(), { tier: "tier1", names: HEADINGS });
  assert.deepEqual(stored("tier1", "type.h3"), { fontFamily: "{family.serif}" });
});

test("several sub-values apply at once, and an empty one is removed", () => {
  addTypography();
  naming.switchTier("tier1");
  const change = { kind: "value", type: "typography", parts: { fontWeight: "bold", fontSize: "" } };
  assert.deepEqual(values.applyToTokens(["type.h1", "type.h2"], change), {
    changes: ["type.h1", "type.h2"],
    replaced: ["type.h1", "type.h2"],
    skipped: [],
  });
  assert.deepEqual(stored("tier1", "type.h1"), { fontWeight: "bold" });
  assert.deepEqual(stored("tier1", "type.h2"), { fontFamily: "Inter", fontWeight: "bold" });
});

test("a token whose whole value is one alias is skipped when setting sub-values", () => {
  addTypography();
  setOk("tier1", "type.h3", "{type.h1}");
  naming.switchTier("tier1");
  const change = { kind: "value", type: "typography", parts: { fontFamily: "{family.sans}" } };
  const result = values.applyToTokens(HEADINGS, change);
  assert.deepEqual(result.changes, ["type.h1", "type.h2"]);
  assert.deepEqual(result.skipped, [{ name: "type.h3", reason: "Its whole value is one alias." }]);
  assert.equal(stored("tier1", "type.h3"), "{type.h1}");
});

test("a whole value can be one alias for every token", () => {
  addTypography();
  naming.switchTier("tier1");
  const change = { kind: "value", type: "typography", parts: { "": "{type.h1}" } };
  const result = values.applyToTokens(HEADINGS, change);
  // A token can't point to itself, so h1 is left as it is.
  assert.deepEqual(result.changes, ["type.h2", "type.h3"]);
  assert.deepEqual(result.replaced, ["type.h2"]);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].name, "type.h1");
  assert.match(result.skipped[0].reason, /Circular/);
  assert.equal(stored("tier1", "type.h3"), "{type.h1}");
});

test("nothing that wouldn't change is counted, and nothing is saved for it", () => {
  addTypography();
  naming.switchTier("tier1");
  const change = { kind: "value", type: "typography", parts: { fontFamily: "Inter" } };
  assert.deepEqual(values.previewApply(["type.h2"], change), { changes: [], replaced: [], skipped: [] });
  assert.deepEqual(values.applyToTokens(["type.h2"], change), { changes: [], replaced: [], skipped: [] });
  assert.equal(values.valueHistory().canUndo, false);
});

test("each token gets its own copy of the value", () => {
  addTypography();
  naming.switchTier("tier1");
  values.applyToTokens(["type.h1", "type.h3"], { kind: "value", type: "typography", parts: { fontFamily: "Georgia, serif" } });
  setOk("tier1", "type.h3", "Inter", "fontFamily");
  assert.deepEqual(stored("tier1", "type.h1").fontFamily, ["Georgia", "serif"]);
  assert.equal(stored("tier1", "type.h3").fontFamily, "Inter");
});

/* ── What can be applied ─────────────────────────────── */

test("an input that can't be a value is refused with its field, and nothing changes", () => {
  addTypography();
  naming.switchTier("tier1");
  const before = clone(naming.serializeProject());
  for (const [parts, path, message] of [
    [{ fontSize: "big" }, "fontSize", /px or rem/],
    [{ fontFamily: "Inter", fontWeight: "chunky" }, "fontWeight", /weight/],
    [{ fontSize: "{family.sans}" }, "fontSize", /fontFamily, not a dimension/],
    [{ fontSize: "{size.nope}" }, "fontSize", /isn't in Tier 1/],
    [{ size: "1px" }, "size", /no size/],
  ]) {
    const change = { kind: "value", type: "typography", parts };
    assert.deepEqual(Object.keys(values.previewApply(HEADINGS, change)).sort(), ["error", "path"], JSON.stringify(parts));
    const result = values.applyToTokens(HEADINGS, change);
    assert.equal(result.path, path);
    assert.match(result.error, message);
  }
  assert.deepEqual(clone(naming.serializeProject()), before);
});

test("tier rules apply as for one token: Tier 2 takes keywords and aliases, not raw values", () => {
  addTypography();
  addTokens("tier1", "color", ["blue"]);
  setOk("tier1", "color.blue", "#3366ff");
  addTokens("tier2", "typography", ["title", "label"], "text");
  addTokens("tier2", "color", ["fg", "bg"], "ink");
  naming.switchTier("tier2");

  const italic = values.applyToTokens(["text.title", "text.label"], {
    kind: "value",
    type: "typography",
    parts: { fontStyle: "italic", fontFamily: "{family.sans}" },
  });
  assert.deepEqual(italic.changes, ["text.title", "text.label"]);
  assert.deepEqual(stored("tier2", "text.label"), { fontFamily: "{family.sans}", fontStyle: "italic" });

  const raw = values.applyToTokens(["ink.fg", "ink.bg"], { kind: "value", type: "color", parts: { "": "#ff0000" } });
  assert.match(raw.error, /Tier 1/);
  assert.match(values.applyToTokens(["text.title"], { kind: "value", type: "typography", parts: { fontSize: "16px" } }).error, /Tier 1/);
  const alias = values.applyToTokens(["ink.fg", "ink.bg"], { kind: "value", type: "color", parts: { "": "{color.blue}" } });
  assert.deepEqual(alias.changes, ["ink.fg", "ink.bg"]);
});

test("only tokens of the chosen type change when the selection mixes types", () => {
  addTypography();
  naming.switchTier("tier1");
  const mixed = ["size.md", "type.h1", "size.lg", "type.h3", "weight.bold"];
  assert.deepEqual(values.selectionTypes(mixed), [
    { type: "dimension", count: 2 },
    { type: "typography", count: 2 },
    { type: "fontWeight", count: 1 },
  ]);
  const result = values.applyToTokens(mixed, { kind: "value", type: "dimension", parts: { "": "8px" } });
  assert.deepEqual(result, { changes: ["size.md", "size.lg"], replaced: ["size.md", "size.lg"], skipped: [] });
  assert.deepEqual(stored("tier1", "size.lg"), px(8));
  assert.deepEqual(stored("tier1", "type.h1"), { fontSize: px(24), fontWeight: 700 });
  assert.equal(stored("tier1", "weight.bold"), 700);
});

test("a color typed for many tokens is read the same for each", () => {
  addTokens("tier1", "color", ["a", "b"]);
  setOk("tier1", "color.a", "color(srgb 0 0 1)");
  values.applyToTokens(["color.a", "color.b"], { kind: "value", type: "color", parts: { "": "0.5 0.1 200" } });
  assert.deepEqual(stored("tier1", "color.a"), stored("tier1", "color.b"));
  assert.equal(stored("tier1", "color.a").colorSpace, "oklch");
});

test("names that aren't tokens of the tier change nothing", () => {
  addTypography();
  naming.switchTier("tier1");
  const result = values.applyToTokens(["type.h3", "type.gone"], { kind: "clear" });
  assert.deepEqual(result, { changes: [], replaced: [], skipped: [] });
  assert.deepEqual(values.selectionTypes(["type.gone"]), []);
});

/* ── Clearing and descriptions ───────────────────────── */

test("clearing takes the values off every token that has one, keeps descriptions, and is one undo step", () => {
  addTypography();
  naming.switchTier("tier1");
  values.setTokenDescription("size.md", "Body text");
  values.clearValueHistory();
  const names = ["size.md", "type.h1", "type.h3", "weight.bold"];
  assert.deepEqual(values.previewApply(names, { kind: "clear" }), {
    changes: ["size.md", "type.h1", "weight.bold"],
    replaced: ["size.md", "type.h1", "weight.bold"],
    skipped: [],
  });
  values.applyToTokens(names, { kind: "clear" });
  assert.deepEqual(entry("tier1", "size.md"), { description: "Body text" });
  assert.equal(entry("tier1", "type.h1"), undefined);
  assert.equal(entry("tier1", "weight.bold"), undefined);
  values.undoValueChange();
  assert.equal(stored("tier1", "weight.bold"), 700);
  assert.deepEqual(stored("tier1", "type.h1"), { fontSize: px(24), fontWeight: 700 });
  assert.equal(values.valueHistory().canUndo, false);
});

test("a description is set on every token, whatever its type, and empty text clears them", () => {
  addTypography();
  naming.switchTier("tier1");
  values.setTokenDescription("size.md", "Body text");
  values.clearValueHistory();
  const names = ["size.md", "type.h3", "type.h1"];
  assert.deepEqual(values.applyToTokens(names, { kind: "description", text: "  Headings  " }), {
    changes: names,
    replaced: ["size.md"],
    skipped: [],
  });
  assert.deepEqual(entry("tier1", "type.h3"), { description: "Headings" });
  assert.deepEqual(entry("tier1", "size.md"), { value: px(16), type: "dimension", description: "Headings" });
  assert.deepEqual(values.previewApply(names, { kind: "description", text: "" }), {
    changes: names,
    replaced: names,
    skipped: [],
  });
  values.applyToTokens(names, { kind: "description", text: "" });
  assert.equal(entry("tier1", "type.h3"), undefined);
  values.undoValueChange();
  assert.equal(entry("tier1", "type.h3").description, "Headings");
});

/* ── The fields to apply with ────────────────────────── */

test("the fields offered are a type's sub-values, or its whole value", () => {
  naming.switchTier("tier1");
  assert.deepEqual(
    values.applyFields("typography").map((f) => f.path),
    ["fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight", "fontStyle", "textTransform", "textDecoration"],
  );
  assert.deepEqual(values.applyFields("color").map((f) => [f.path, f.canBeRaw]), [["", true]]);
  assert.deepEqual(values.applyFields("gradient").map((f) => [f.path, f.canAlias, f.canBeRaw]), [["", true, false]]);
  // A custom dash pattern needs its own editor, one token at a time.
  assert.ok(!values.applyFields("strokeStyle")[0].options.includes("custom"));
  assert.ok(!values.applyFields("border").find((f) => f.path === "style").options.includes("custom"));
  naming.switchTier("tier2");
  const fields = values.applyFields("typography");
  assert.equal(fields.find((f) => f.path === "fontSize").canBeRaw, false);
  assert.deepEqual(fields.find((f) => f.path === "fontStyle").options, ["normal", "italic", "oblique"]);
  assert.deepEqual(values.applyFields("nope"), []);
});
