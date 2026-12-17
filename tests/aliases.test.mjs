// Tests for aliases and for what each tier's tokens can hold. All through the
// values model, as the values page uses it.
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

const px = (value) => ({ value, unit: "px" });
const BLUE = { colorSpace: "srgb", components: [0.2, 0.4, 1], hex: "#3366ff" };

const categoryOf = (tier, name) =>
  naming.serializeProject().tiers[tier].categories.find((c) => c.name === name);

// A category of one type with a token per step, in the given tier, which stays
// current.
function addTokens(tier, type, steps = ["a"], name = type.toLowerCase()) {
  naming.switchTier(tier);
  naming.addCategory(name, type);
  const axis = naming.serializeProject().tiers[tier].axes.at(-1).id;
  const c = categoryOf(tier, name);
  steps.forEach((s) => naming.addGroupValue(c.id, axis, c.values[axis].groups[0].id, s));
}

const stored = (tier, name) => clone(naming.serializeProject().values[tier])[name]?.value;
const set = (tier, name, input, path) => {
  naming.switchTier(tier);
  return values.setTokenValue(name, input, path);
};
const setOk = (...args) => assert.deepEqual(set(...args), {}, JSON.stringify(args));
const row = (tier, name) => {
  naming.switchTier(tier);
  return values.valueList().flatMap((c) => c.tokens).find((t) => t.name === name);
};
// Puts values in as a project file would, past the checks on typing.
const open = (tiers) =>
  assert.equal(naming.loadProject({ ...clone(naming.serializeProject()), values: tiers }), null);
const entries = (map) => Object.fromEntries(Object.entries(map).map(([k, value]) => [k, { value }]));
const messages = (tier, name) => row(tier, name).errors.map((e) => e.message);

/* ── What each tier can hold ─────────────────────────── */

const RAW = {
  color: "#3366ff",
  dimension: "16px",
  fontFamily: "Inter",
  fontWeight: "400",
  duration: "150ms",
  cubicBezier: "0, 0, 1, 1",
  number: "1.5",
  link: "a.svg",
  string: "hello",
};
const KEYWORDS = { boolean: "true", strokeStyle: "dashed" };

for (const [type, text] of Object.entries({ ...RAW, ...KEYWORDS })) {
  test(`${type}: both tiers take an alias to Tier 1`, () => {
    addTokens("tier1", type, ["a", "b"]);
    addTokens("tier2", type, ["x"]);
    setOk("tier1", `${type.toLowerCase()}.a`, text);
    setOk("tier1", `${type.toLowerCase()}.b`, `{${type.toLowerCase()}.a}`);
    setOk("tier2", `${type.toLowerCase()}.x`, ` { ${type.toLowerCase()}.b } `);
    assert.equal(stored("tier1", `${type.toLowerCase()}.b`), `{${type.toLowerCase()}.a}`);
    assert.equal(stored("tier2", `${type.toLowerCase()}.x`), `{${type.toLowerCase()}.b}`);
    const raw = stored("tier1", `${type.toLowerCase()}.a`);
    for (const r of [row("tier1", `${type.toLowerCase()}.b`), row("tier2", `${type.toLowerCase()}.x`)]) {
      assert.deepEqual([r.filled, r.aliased, r.resolved, r.errors, r.waiting], [true, true, raw, [], []]);
    }
  });
}

test("Tier 2 refuses every raw value that isn't a keyword", () => {
  for (const [type, text] of Object.entries(RAW)) {
    addTokens("tier2", type);
    assert.match(set("tier2", `${type.toLowerCase()}.a`, text).error, /Tier 1/, type);
    assert.equal(stored("tier2", `${type.toLowerCase()}.a`), undefined);
  }
  const oklch = { colorSpace: "oklch", components: "0.6, 0.2, 250", alpha: "" };
  assert.match(set("tier2", "color.a", oklch).error, /Tier 1/);
  for (const [type, text] of Object.entries(KEYWORDS)) {
    addTokens("tier2", type);
    setOk("tier2", `${type.toLowerCase()}.a`, text);
    assert.equal(row("tier2", `${type.toLowerCase()}.a`).filled, true);
  }
});

test("Tier 2 refuses custom dash patterns, on their own or in a border", () => {
  addTokens("tier2", "strokeStyle");
  addTokens("tier2", "border");
  for (const [name, at] of [["strokestyle.a", ""], ["border.a", "style"]]) {
    const sub = (key) => (at ? `${at}.${key}` : key);
    setOk("tier2", name, "dotted", at);
    const before = stored("tier2", name);
    for (const [text, path] of [["custom", at], ["4px", sub("dashArray")], ["round", sub("lineCap")]])
      assert.match(set("tier2", name, text, path).error, /Tier 1/, path);
    assert.deepEqual(stored("tier2", name), before);
    const type = at ? "border" : "strokeStyle";
    const options = () => values.valueFields(type).find((f) => f.path === at).options;
    assert.ok(!options().includes("custom"));
    naming.switchTier("tier1");
    assert.ok(options().includes("custom"));
  }
  // A whole pattern in Tier 1 can still be pointed to.
  addTokens("tier1", "strokeStyle");
  setOk("tier1", "strokestyle.a", "custom");
  setOk("tier1", "strokestyle.a", "4px, 2px", "dashArray");
  setOk("tier2", "border.a", "{strokestyle.a}", "style");
  assert.deepEqual(row("tier2", "border.a").resolved.style, { dashArray: [px(4), px(2)], lineCap: "round" });
});

test("a raw value in a Tier 2 token from a project file isn't a whole value", () => {
  addTokens("tier2", "color");
  addTokens("tier2", "typography");
  open({ tier2: entries({ "color.a": BLUE, "typography.a": { fontSize: px(16), fontStyle: "italic" } }) });
  assert.deepEqual([row("tier2", "color.a").filled, row("tier2", "color.a").value], [false, BLUE]);
  assert.ok(row("tier2", "typography.a").missing.includes("fontSize"));
  assert.ok(!row("tier2", "typography.a").missing.includes("fontStyle"));
});

test("the fields say which can hold an alias and which can hold a raw value", () => {
  const rules = (type, value) => values.valueFields(type, value).map((f) => [f.path, f.canAlias, f.canBeRaw]);
  const typography = (raw) => [
    ...["fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight"].map((key) => [key, true, raw]),
    ...["fontStyle", "textTransform", "textDecoration"].map((key) => [key, false, true]),
  ];
  assert.deepEqual(rules("typography"), typography(true));
  naming.switchTier("tier2");
  assert.deepEqual(rules("typography"), typography(false));
  assert.deepEqual(rules("border"), [["color", true, false], ["width", true, false], ["style", true, true]]);
  assert.deepEqual(rules("gradient", [{}]), [["0.color", true, false], ["0.position", true, true]]);
  assert.deepEqual(values.valueFields("border", "{border.a}").map((f) => [f.path, f.alias]), [["", "border.a"]]);
  assert.equal(values.valueFields("border", { color: "{color.a}" })[0].alias, "color.a");
});

/* ── Composite values ────────────────────────────────── */

function addTypeTokens() {
  addTokens("tier1", "fontFamily", ["sans"], "family");
  addTokens("tier1", "dimension", ["md", "none"], "size");
  addTokens("tier1", "fontWeight", ["bold"], "weight");
  addTokens("tier1", "number", ["snug"], "leading");
  addTokens("tier2", "typography", ["heading", "body"], "type");
  setOk("tier1", "family.sans", "Inter, sans-serif");
  setOk("tier1", "size.md", "16px");
  setOk("tier1", "size.none", "0");
  setOk("tier1", "weight.bold", "700");
  setOk("tier1", "leading.snug", "1.2");
}
const HEADING = {
  fontFamily: "{family.sans}",
  fontSize: "{size.md}",
  fontWeight: "{weight.bold}",
  letterSpacing: "{size.none}",
  lineHeight: "{leading.snug}",
  fontStyle: "italic",
  textTransform: "uppercase",
  textDecoration: "underline",
};

test("a Tier 2 typography token is filled with aliases and keywords", () => {
  addTypeTokens();
  for (const [key, text] of Object.entries(HEADING)) setOk("tier2", "type.heading", text, key);
  assert.deepEqual(stored("tier2", "type.heading"), HEADING);
  const heading = row("tier2", "type.heading");
  assert.deepEqual([heading.filled, heading.errors], [true, []]);
  assert.deepEqual(heading.resolved, {
    fontFamily: ["Inter", "sans-serif"],
    fontSize: px(16),
    fontWeight: 700,
    letterSpacing: px(0),
    lineHeight: 1.2,
    fontStyle: "italic",
    textTransform: "uppercase",
    textDecoration: "underline",
  });
  assert.match(values.valueText("typography", heading.value), /^\{family\.sans\} · \{size\.md\} · /);

  for (const [key, text] of [["fontSize", "16px"], ["fontFamily", "Inter"], ["lineHeight", "1.5"]])
    assert.match(set("tier2", "type.heading", text, key).error, /Tier 1/, key);
  for (const key of ["fontStyle", "textTransform", "textDecoration"])
    assert.ok(set("tier2", "type.heading", "{size.md}", key).error, key);
  assert.deepEqual(stored("tier2", "type.heading"), HEADING);
});

test("a sub-value's alias is matched to the sub-value's own type", () => {
  addTypeTokens();
  assert.match(set("tier2", "type.heading", "{leading.snug}", "fontSize").error, /number, not a dimension/);
  assert.match(set("tier2", "type.heading", "{size.md}", "lineHeight").error, /dimension, not a number/);
  assert.equal(stored("tier2", "type.heading"), undefined);
});

test("a whole composite value can be one alias, and nothing else in one field", () => {
  addTokens("tier1", "border", ["a", "b"]);
  addTokens("tier2", "border", ["x"]);
  for (const [key, text] of [["color", "#3366ff"], ["width", "1px"], ["style", "solid"]]) setOk("tier1", "border.a", text, key);
  setOk("tier2", "border.x", "{border.a}");
  assert.deepEqual(row("tier2", "border.x").resolved, { color: BLUE, width: px(1), style: "solid" });
  assert.equal(row("tier2", "border.x").filled, true);
  assert.ok(set("tier2", "border.x", "1px solid").error);
  setOk("tier2", "border.x", "");
  assert.equal(stored("tier2", "border.x"), undefined);
});

test("gradient stops take aliases for colors, and raw or aliased positions in both tiers", () => {
  addTokens("tier1", "color");
  addTokens("tier1", "number");
  setOk("tier1", "color.a", "#3366ff");
  setOk("tier1", "number.a", "0.5");
  addTokens("tier2", "gradient");
  values.addGradientStop("gradient.a");
  values.addGradientStop("gradient.a");
  assert.match(set("tier2", "gradient.a", "#fff", "0.color").error, /Tier 1/);
  setOk("tier2", "gradient.a", "{color.a}", "0.color");
  setOk("tier2", "gradient.a", "{color.a}", "1.color");
  setOk("tier2", "gradient.a", "0.25", "0.position");
  setOk("tier2", "gradient.a", "{number.a}", "1.position");
  const { filled, resolved } = row("tier2", "gradient.a");
  assert.equal(filled, true);
  assert.deepEqual(resolved, [{ color: BLUE, position: 0.25 }, { color: BLUE, position: 0.5 }]);
});

test("a font family can't have an alias among its names", () => {
  addTokens("tier1", "fontFamily", ["a", "b"]);
  assert.ok(set("tier1", "fontfamily.a", "Inter, {fontfamily.b}").error);
});

test("color stops can only be added to and removed from a gradient", () => {
  addTokens("tier1", "color", ["a", "b"]);
  setOk("tier1", "color.a", "#3366ff");
  setOk("tier1", "color.b", "{color.a}");
  addTokens("tier2", "color", ["x"]);
  assert.match(values.addGradientStop("color.x").error, /gradient/);
  assert.equal(stored("tier2", "color.x"), undefined);
  naming.switchTier("tier1");
  assert.match(values.removeGradientStop("color.b", 0).error, /gradient/);
  assert.equal(stored("tier1", "color.b"), "{color.a}");
});

test("a token whose name has braces isn't offered, as an alias can't name it", () => {
  addTokens("tier1", "string", ["a", "{b}"]);
  assert.deepEqual(values.aliasTargets("string").map((t) => t.name), ["string.a"]);
});

/* ── Following aliases ───────────────────────────────── */

test("changing a Tier 1 value changes what every token pointing to it leads to", () => {
  addTokens("tier1", "dimension", ["a", "b"]);
  addTokens("tier2", "dimension", ["x"]);
  addTokens("tier2", "border", ["y"]);
  setOk("tier1", "dimension.a", "4px");
  setOk("tier1", "dimension.b", "{dimension.a}");
  setOk("tier2", "dimension.x", "{dimension.b}");
  setOk("tier2", "border.y", "{dimension.b}", "width");
  setOk("tier1", "dimension.a", "8px");
  assert.deepEqual(row("tier1", "dimension.b").resolved, px(8));
  assert.deepEqual(row("tier2", "dimension.x").resolved, px(8));
  assert.deepEqual(row("tier2", "border.y").resolved, { width: px(8) });
  assert.equal(stored("tier2", "dimension.x"), "{dimension.b}");
});

test("an alias to a token without a whole value is waiting for it, which is not an error", () => {
  addTokens("tier1", "number", ["a", "b"]);
  addTokens("tier1", "border");
  setOk("tier1", "number.b", "{number.a}");
  addTokens("tier2", "number", ["x"]);
  setOk("tier2", "number.x", "{number.b}");
  const x = row("tier2", "number.x");
  assert.deepEqual([x.filled, x.resolved, x.errors, x.waiting], [true, undefined, [], [{ path: "", target: "number.a" }]]);

  setOk("tier1", "border.a", "1px", "width");
  addTokens("tier2", "border", ["y"]);
  setOk("tier2", "border.y", "{border.a}");
  assert.deepEqual(row("tier2", "border.y").waiting, [{ path: "", target: "border.a" }]);
  assert.equal(values.valueCounts().errors, 0);
});

test("the list to choose from has Tier 1 tokens of one type, with their values", () => {
  addTokens("tier1", "dimension", ["a", "b"], "size");
  addTokens("tier1", "number");
  setOk("tier1", "size.a", "4px");
  setOk("tier1", "size.b", "{size.a}");
  const names = (...args) => values.aliasTargets(...args).map((t) => t.name);
  assert.deepEqual(names("dimension", "size.a"), ["size.b"]); // not itself
  addTokens("tier2", "dimension", ["a"], "size");
  assert.deepEqual(values.aliasTargets("dimension", "size.a").map((t) => [t.name, t.resolved]), [["size.a", px(4)], ["size.b", px(4)]]);
  assert.deepEqual(names("dimension", null, " SIZE-B "), ["size.b"]);
  assert.deepEqual(names("dimension", null, "size.b"), ["size.b"]);
  assert.deepEqual(names("duration"), []);
  assert.equal(naming.currentTier(), "tier2");
});

test("a token whose alias doesn't reach a value is counted as filled, and flagged", () => {
  addTokens("tier1", "number", ["ok", "empty", "a", "b"]);
  addTokens("tier2", "number", ["x"]);
  open({
    tier1: entries({ "number.ok": 1, "number.a": "{number.empty}", "number.b": "{gone}" }),
    tier2: entries({ "number.x": "{number.ok}" }),
  });
  naming.switchTier("tier1");
  const number = (filter) => values.valueList(filter).find((c) => c.name === "number");
  const { filled, total, flagged } = number();
  assert.deepEqual([filled, total, flagged], [3, 4, 2]);
  assert.deepEqual(number({ show: "flagged" }).tokens.map((t) => t.name), ["number.a", "number.b"]);
  const counts = values.valueCounts();
  assert.deepEqual([counts.tier1.flagged, counts.tier2.flagged, counts.project.flagged, counts.errors], [2, 0, 2, 1]);
  setOk("tier1", "number.empty", "2");
  assert.equal(number().flagged, 1);
});

/* ── Errors ──────────────────────────────────────────── */

test("an alias that would be an error is refused, and the saved value kept", () => {
  addTokens("tier1", "number", ["a", "b", "c"]);
  addTokens("tier1", "dimension");
  addTokens("tier2", "number", ["x"]);
  setOk("tier1", "number.a", "1");
  setOk("tier1", "number.b", "{number.a}");
  setOk("tier1", "number.c", "{number.b}");
  for (const [text, message] of [
    ["{nope}", /nope, which isn't in Tier 1/],
    ["{number.x}", /number\.x, which isn't in Tier 1/],
    ["{dimension.a}", /dimension\.a, which is a dimension, not a number/],
    ["{number.a}", /Circular reference: number\.a → number\.a/],
    ["{number.b}", /Circular reference: number\.a → number\.b → number\.a/],
    ["{number.c}", /number\.a → number\.c → number\.b → number\.a/],
    ["{}", /name/],
  ]) {
    assert.match(set("tier1", "number.a", text).error, message);
    assert.equal(stored("tier1", "number.a"), 1);
  }
  // The same name in Tier 2 is another token, so this is no circle.
  addTokens("tier2", "number", ["a"], "number2");
  setOk("tier2", "number.x", "{number.c}");
});

test("a missing target is named on every row it affects, and fixing it clears the errors", () => {
  addTokens("tier1", "number", ["a", "b"]);
  addTokens("tier2", "number", ["x"]);
  addTokens("tier2", "typography", ["y"]);
  setOk("tier1", "number.a", "1");
  setOk("tier1", "number.b", "{number.a}");
  setOk("tier2", "number.x", "{number.b}");
  setOk("tier2", "typography.y", "{number.a}", "lineHeight");
  const names = clone(naming.serializeNames());
  const before = clone(naming.serializeProject().values);

  naming.switchTier("tier1");
  const c = categoryOf("tier1", "number");
  const scale = Object.keys(c.values)[0];
  naming.removeGroupValue(c.id, scale, c.values[scale].groups[0].id, 0);
  assert.deepEqual(messages("tier1", "number.b"), ["Points to number.a, which isn't in Tier 1."]);
  assert.deepEqual(messages("tier2", "number.x"), ["number.b points to number.a, which isn't in Tier 1."]);
  assert.deepEqual(row("tier2", "typography.y").errors.map((e) => e.path), ["lineHeight"]);
  assert.equal(values.valueCounts().errors, 3);
  assert.deepEqual(clone(naming.serializeProject().values), before);

  assert.equal(naming.loadNames(names), null);
  assert.equal(values.valueCounts().errors, 0);
  assert.equal(row("tier2", "number.x").resolved, 1);
});

test("a target whose type changes is an error until it changes back", () => {
  addTokens("tier1", "dimension");
  setOk("tier1", "dimension.a", "4px");
  addTokens("tier2", "dimension", ["x"]);
  setOk("tier2", "dimension.x", "{dimension.a}");
  naming.switchTier("tier1");
  const { id } = categoryOf("tier1", "dimension");
  naming.setCategoryType(id, "number");
  assert.deepEqual(messages("tier2", "dimension.x"), ["Points to dimension.a, which is a number, not a dimension."]);
  naming.switchTier("tier1");
  naming.setCategoryType(id, "");
  assert.deepEqual(messages("tier2", "dimension.x"), ["Points to dimension.a, which has no type."]);
  naming.switchTier("tier1");
  naming.setCategoryType(id, "dimension");
  assert.deepEqual(messages("tier2", "dimension.x"), []);
});

test("direct and indirect circular references are errors on each row they affect", () => {
  addTokens("tier1", "number", ["self", "a", "b", "c", "out"]);
  addTokens("tier2", "number", ["x"]);
  open({
    tier1: entries({
      "number.self": "{number.self}",
      "number.a": "{number.b}",
      "number.b": "{number.c}",
      "number.c": "{number.a}",
      "number.out": "{number.a}",
    }),
    tier2: entries({ "number.x": "{number.out}" }),
  });
  const circle = "Circular reference: number.a → number.b → number.c → number.a.";
  assert.deepEqual(messages("tier1", "number.self"), ["Circular reference: number.self → number.self."]);
  assert.deepEqual(messages("tier1", "number.a"), [circle]);
  assert.deepEqual(messages("tier1", "number.b"), ["Circular reference: number.b → number.c → number.a → number.b."]);
  assert.deepEqual(messages("tier1", "number.out"), [circle]);
  assert.deepEqual(messages("tier2", "number.x"), [circle]);
  assert.equal(values.valueCounts().errors, 6);
  setOk("tier1", "number.c", "3");
  assert.equal(values.valueCounts().errors, 1);
  assert.equal(row("tier2", "number.x").resolved, 3);
  // A circle elsewhere doesn't stop a token from being pointed out of it.
  setOk("tier1", "number.self", "{number.a}");
  assert.equal(values.valueCounts().errors, 0);
});

test("next error goes through both tiers and starts again at the top", () => {
  addTokens("tier1", "number", ["a", "b", "c"]);
  addTokens("tier2", "number", ["x"]);
  assert.equal(values.nextError(null), null);
  open({
    tier1: entries({ "number.a": "{gone}", "number.b": 2, "number.c": "{gone}" }),
    tier2: entries({ "number.x": "{gone}" }),
  });
  naming.switchTier("tier1");
  const step = (name) => {
    const next = values.nextError(name);
    naming.switchTier(next.tier);
    return next;
  };
  assert.deepEqual(step(null), { tier: "tier1", name: "number.a", path: "" });
  assert.equal(step("number.a").name, "number.c");
  assert.deepEqual(step("number.c"), { tier: "tier2", name: "number.x", path: "" });
  assert.equal(step("number.x").name, "number.a");
  naming.switchTier("tier2");
  assert.equal(step(null).name, "number.x"); // with nothing open, this tier comes first
});

test("undo and redo cover aliases in both tiers", () => {
  addTokens("tier1", "number");
  setOk("tier1", "number.a", "1");
  addTokens("tier2", "number", ["x"]);
  setOk("tier2", "number.x", "{number.a}");
  naming.switchTier("tier1");
  assert.deepEqual(values.undoValueChange(), { tier: "tier2", name: "number.x" });
  assert.equal(stored("tier2", "number.x"), undefined);
  values.redoValueChange();
  assert.equal(stored("tier2", "number.x"), "{number.a}");
});
