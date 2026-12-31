// Tests for what each token type accepts as a value, how it is stored, and
// for finding tokens and undo on the values page. All through the values
// model, as the page uses it.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { presetProject } from "./preset-projects.mjs";

const require = createRequire(import.meta.url);
const naming = require("../tools/token-naming-model.js");
const values = require("../tools/token-values-model.js");
const colors = require("../tools/color-model.js");
const clone = (v) => JSON.parse(JSON.stringify(v));

beforeEach(() => {
  naming.resetProject();
  values.clearValueHistory();
});

// A category of one type in the current tier, with one token per step of its
// last axis.
function addTokens(type, steps = ["a"], name = "thing") {
  naming.addCategory(name, type);
  const tier = naming.serializeProject().tiers[naming.currentTier()];
  const c = tier.categories.find((x) => x.name === name);
  const axis = tier.axes.at(-1).id;
  steps.forEach((s) => naming.addGroupValue(c.id, axis, c.values[axis].groups[0].id, s));
}

const stored = (name = "thing.a") => clone(naming.serializeProject().values.tier1)[name]?.value;
const set = (input, path) => values.setTokenValue("thing.a", input, path);
const tokenRow = (name = "thing.a") =>
  values.valueList().flatMap((c) => c.tokens).find((t) => t.name === name);
const fields = () => values.valueFields(tokenRow().type, tokenRow().value);
const field = (path) => fields().find((f) => f.path === path);

// Saves and opens the project, then puts every field's own text back in.
function reloadAndRetype() {
  const before = clone(naming.serializeProject());
  assert.equal(naming.loadProject(clone(before)), null);
  for (const f of fields()) {
    const { error } = set(f.text, f.path);
    assert.equal(error, undefined, f.path);
  }
  assert.deepEqual(clone(naming.serializeProject()), before);
}

// A color as it is saved, with its hex fallback.
const saved = (colorSpace, components, alpha) => {
  const color = { colorSpace, components, ...(alpha !== undefined && { alpha }) };
  return { ...color, hex: colors.hexFallback(color).hex };
};
const BLUE = { colorSpace: "oklch", components: [0.5726, 0.23375, 265.28], hex: "#3366ff" }; // #3366ff
const SRGB_BLUE = { colorSpace: "srgb", components: [0.2, 0.4, 1], hex: "#3366ff" };

/* ── Types with one field ────────────────────────────── */

const SIMPLE = {
  color: {
    valid: [
      ["#3366FF", BLUE],
      ["#36f", BLUE],
      ["3366ff", BLUE],
      ["#3366ff80", { ...BLUE, alpha: 0.502 }],
      ["oklch(0.6 0.2 250)", saved("oklch", [0.6, 0.2, 250])],
      ["60% 0.2 250", saved("oklch", [0.6, 0.2, 250])],
      ["oklab(0.6 -0.1 0.1 / 0.5)", saved("oklab", [0.6, -0.1, 0.1], 0.5)],
      ["hsl(none 0% 50%)", saved("hsl", ["none", 0, 50])],
      ["color(display-p3 1 0 0)", saved("display-p3", [1, 0, 0])],
    ],
    invalid: [
      "#12", "blue", "#ggg", "{color.blue}", "2 0 0", "0.1 0.2", "0.1 x 0.2",
      "oklch(0.5 0.1 10 / 200%)", "color(nope 0 0 0)", { colorSpace: "nope" }, { alpha: "x" },
    ],
  },
  dimension: {
    valid: [["16px", { value: 16, unit: "px" }], [" 1.5 REM ", { value: 1.5, unit: "rem" }], ["-.5rem", { value: -0.5, unit: "rem" }], ["0", { value: 0, unit: "px" }]],
    invalid: ["16", "1em", "px", "1px 2px", "calc(1px)", "{size.a}"],
  },
  fontFamily: {
    valid: [["Inter", "Inter"], ['Inter, "Helvetica Neue" , sans-serif', ["Inter", "Helvetica Neue", "sans-serif"]], ['"Odd, Name", serif', ["Odd, Name", "serif"]], ["'Foo, Bar', Baker's, serif", ["Foo, Bar", "Baker's", "serif"]]],
    invalid: [",", "Inter,,serif", "Inter,", "'Inter", '"Inter', "{font.sans}"],
  },
  fontWeight: {
    valid: [["400", 400], ["Semi-Bold", "semi-bold"], ["1000", 1000]],
    invalid: ["0", "1001", "chunky", "400px"],
  },
  duration: {
    valid: [["150ms", { value: 150, unit: "ms" }], ["0.2 s", { value: 0.2, unit: "s" }], ["0", { value: 0, unit: "ms" }]],
    invalid: ["150", "1px", "fast"],
  },
  cubicBezier: {
    valid: [["0.25, 0.1, 0.25, 1", [0.25, 0.1, 0.25, 1]], ["0 -1 1 2", [0, -1, 1, 2]]],
    invalid: ["0, 0, 1", "0, 0, 1, x", "2, 0, 1, 1", "ease"],
  },
  number: { valid: [["1.5", 1.5]], invalid: ["1.5x"] },
  link: {
    valid: [["https://example.com/a.svg", "https://example.com/a.svg"], ["../img/a.svg", "../img/a.svg"]],
    invalid: ["not a link", "https://", "{asset.logo}"],
  },
  boolean: { valid: [["true", true], ["false", false]], invalid: ["yes"] },
  string: { valid: [[" / ", " / "], ["true", "true"]], invalid: ["{a.b}"] },
  strokeStyle: { valid: [["dashed", "dashed"]], invalid: ["wavy"] },
};

for (const [type, { valid, invalid }] of Object.entries(SIMPLE)) {
  test(`${type}: valid input is stored in the standard form, and stays as it was`, () => {
    addTokens(type);
    for (const [input, value] of valid) {
      set(""); // a color keeps its space and opacity from the one before
      assert.deepEqual(set(input), {}, JSON.stringify(input));
      assert.deepEqual(stored(), value);
      assert.equal(tokenRow().filled, true);
      reloadAndRetype();
    }
    assert.deepEqual(set(""), {});
    assert.equal(stored(), undefined);
  });

  test(`${type}: invalid input gives an error and keeps the saved value`, () => {
    addTokens(type);
    for (const input of invalid) assert.ok(set(input).error, JSON.stringify(input));
    assert.equal(stored(), undefined);
    set(valid[0][0]);
    for (const input of invalid) assert.ok(set(input).error, JSON.stringify(input));
    assert.deepEqual(stored(), valid[0][1]);
  });
}

test("every token type has an editor", () => {
  for (const type of [...Object.keys(SIMPLE), "border", "transition", "shadow", "gradient", "typography"]) {
    assert.equal(values.canEdit(type), true, type);
    assert.ok(Array.isArray(values.valueFields(type)), type);
  }
});

test("a color is saved with its hex fallback, worked out from it", () => {
  addTokens("color");
  set("oklch(0.6 0.1 200)");
  assert.deepEqual(stored(), saved("oklch", [0.6, 0.1, 200]));
  assert.deepEqual(field("").color, { colorSpace: "oklch", alpha: "100%", hex: stored().hex, exact: true, oklch: null });
  assert.equal(field("").text, "oklch(0.6 0.1 200)");
});

test("a color outside sRGB saves the closest hex, and the field says so", () => {
  addTokens("color");
  set("oklch(0.7 0.35 150)");
  assert.match(stored().hex, /^#[0-9a-f]{6}$/);
  assert.equal(field("").color.exact, false);
});

test("changing the color space converts the color, and sRGB shows and takes hex", () => {
  addTokens("color");
  set("#3366ff");
  assert.deepEqual(set({ colorSpace: "srgb" }), {});
  assert.deepEqual(stored(), SRGB_BLUE);
  assert.equal(field("").text, "#3366ff");
  assert.equal(field("").color.oklch, "oklch(0.5726 0.23375 265.28)");
  set("#000");
  assert.deepEqual(stored(), saved("srgb", [0, 0, 0]));
  set({ colorSpace: "display-p3" });
  assert.equal(stored().colorSpace, "display-p3");
  // A hex color typed now is converted to the space the color is in.
  set("#ff0000");
  assert.equal(stored().colorSpace, "display-p3");
  assert.equal(stored().hex, "#ff0000");
  assert.deepEqual(set({ colorSpace: "display-p3" }), {});
  assert.match(set({ colorSpace: "nope" }).error, /color space/);
});

test("a color saved in another space keeps it", () => {
  addTokens("color");
  set("lab(50 20 30)");
  set("40 20 30");
  assert.deepEqual(stored(), saved("lab", [40, 20, 30]));
  reloadAndRetype();
});

test("opacity changes on its own, and stays when the color changes", () => {
  addTokens("color");
  assert.ok(set({ alpha: "50%" }).error); // no color yet
  set("#3366ff");
  assert.deepEqual(set({ alpha: "50%" }), {});
  assert.deepEqual(stored(), { ...BLUE, alpha: 0.5 });
  assert.equal(field("").color.alpha, "50%");
  set("oklch(0.6 0.1 200)");
  assert.equal(stored().alpha, 0.5);
  assert.match(set({ alpha: "x" }).error, /opacity/);
  set({ alpha: "" });
  assert.equal("alpha" in stored(), false);
});

/* ── Composite types ─────────────────────────────────── */

const px = (value) => ({ value, unit: "px" });
const COMPOSITE = {
  border: {
    inputs: { color: "#3366ff", width: "1px", style: "solid" },
    value: { color: BLUE, width: px(1), style: "solid" },
    invalid: { color: "blue", width: "-1px", style: "wavy" },
  },
  transition: {
    inputs: { duration: "200ms", delay: "0", timingFunction: "0, 0, 1, 1" },
    value: { duration: { value: 200, unit: "ms" }, delay: { value: 0, unit: "ms" }, timingFunction: [0, 0, 1, 1] },
    invalid: { duration: "-1ms", delay: "soon", timingFunction: "ease" },
  },
  shadow: {
    inputs: { color: "#3366ff", offsetX: "0", offsetY: "-2px", blur: "4px", spread: "0" },
    value: { color: BLUE, offsetX: px(0), offsetY: px(-2), blur: px(4), spread: px(0) },
    optional: { inset: ["true", true] },
    invalid: { color: "x", offsetX: "1", offsetY: "y", blur: "-1px", spread: "wide", inset: "maybe" },
  },
  typography: {
    inputs: { fontFamily: "Inter, serif", fontSize: "16px", fontWeight: "400", letterSpacing: "0", lineHeight: "1.5" },
    value: { fontFamily: ["Inter", "serif"], fontSize: px(16), fontWeight: 400, letterSpacing: px(0), lineHeight: 1.5 },
    optional: {
      fontStyle: ["italic", "italic"],
      textTransform: ["uppercase", "uppercase"],
      textDecoration: ["line-through", "line-through"],
    },
    invalid: { fontSize: "-1px", fontWeight: "chunky", lineHeight: "20px", fontStyle: "slanted", textTransform: "loud", textDecoration: "blink" },
  },
};

for (const [type, { inputs, value, optional = {}, invalid }] of Object.entries(COMPOSITE)) {
  test(`${type}: each sub-value is its own field, and it is filled once all required ones are in`, () => {
    addTokens(type);
    const required = Object.keys(inputs);
    // Entered in reverse, so the stored order can't come from the typing order.
    [...required].reverse().forEach((key, i) => {
      assert.equal(tokenRow().filled, false);
      assert.deepEqual(set(inputs[key], key), {});
      assert.equal(tokenRow().missing.length, required.length - i - 1);
    });
    assert.equal(tokenRow().filled, true);
    assert.equal(JSON.stringify(stored()), JSON.stringify(value));
    reloadAndRetype();

    const full = { ...value };
    for (const [key, [text, v]] of Object.entries(optional)) {
      assert.deepEqual(set(text, key), {});
      full[key] = v;
    }
    assert.deepEqual(stored(), full);
    reloadAndRetype();
    for (const key of Object.keys(optional)) set("", key);
    assert.deepEqual(stored(), value);
  });

  test(`${type}: an invalid sub-value gives an error and changes nothing`, () => {
    addTokens(type);
    for (const [key, text] of Object.entries(invalid)) assert.ok(set(text, key).error, key);
    assert.equal(stored(), undefined);
    for (const [key, text] of Object.entries(inputs)) set(text, key);
    for (const [key, text] of Object.entries(invalid)) assert.ok(set(text, key).error, key);
    assert.ok(set("1", "nope").error);
    assert.deepEqual(stored(), value);
    for (const key of Object.keys(inputs)) set("", key);
    assert.equal(stored(), undefined);
  });
}

test("keywords are chosen from a list", () => {
  addTokens("typography");
  const options = (path) => field(path).options;
  assert.deepEqual(options("fontStyle"), ["normal", "italic", "oblique"]);
  assert.deepEqual(options("textTransform"), ["none", "uppercase", "lowercase", "capitalize"]);
  assert.deepEqual(options("textDecoration"), ["none", "underline", "overline", "line-through"]);
  assert.equal(field("fontSize").options, undefined);
  assert.deepEqual(values.valueFields("boolean")[0].options, ["true", "false"]);
  assert.ok(values.valueFields("border").find((f) => f.path === "style").options.includes("groove"));
});

test("a stroke style can be a custom dash pattern, on its own or in a border", () => {
  for (const [type, at] of [["strokeStyle", ""], ["border", "style"]]) {
    naming.resetProject();
    addTokens(type);
    const sub = (key) => (at ? `${at}.${key}` : key);
    const style = () => (at ? stored()?.[at] : stored());
    set("solid", at);
    assert.equal(field(sub("dashArray")), undefined);
    assert.deepEqual(set("custom", at), {});
    assert.equal(tokenRow().filled, false);
    assert.equal(field(at).text, "custom");
    assert.ok(set("4", sub("dashArray")).error);
    assert.ok(set("4px, -1px", sub("dashArray")).error);
    assert.deepEqual(set("4px, 0.5rem", sub("dashArray")), {});
    assert.deepEqual(set("butt", sub("lineCap")), {});
    assert.deepEqual(style(), { dashArray: [px(4), { value: 0.5, unit: "rem" }], lineCap: "butt" });
    reloadAndRetype();
    if (!at) assert.equal(tokenRow().filled, true);
    set("dotted", at);
    assert.equal(style(), "dotted");
  }
});

test("gradient stops can be added, filled in and removed", () => {
  addTokens("gradient");
  assert.deepEqual(fields(), []);
  values.addGradientStop("thing.a");
  values.addGradientStop("thing.a");
  assert.deepEqual(stored(), [{ position: 0 }, { position: 1 }]);
  assert.equal(tokenRow().filled, false);
  assert.deepEqual(set("#3366ff", "0.color"), {});
  assert.deepEqual(set("#000", "1.color"), {});
  assert.ok(set("1.5", "1.position").error);
  assert.ok(set("#000", "2.color").error);
  assert.deepEqual(set("0.75", "1.position"), {});
  assert.equal(tokenRow().filled, true);
  assert.deepEqual(stored()[1], { color: saved("oklch", [0, 0, 0]), position: 0.75 });
  reloadAndRetype();
  values.removeGradientStop("thing.a", 0);
  assert.equal(stored().length, 1);
  values.removeGradientStop("thing.a", 0);
  assert.equal(stored(), undefined);
});

test("a value left from another type counts as unfilled and is kept until replaced", () => {
  addTokens("number");
  set("0.5");
  const c = naming.serializeProject().tiers.tier1.categories.find((x) => x.name === "thing");
  for (const type of ["dimension", "string", "border", "gradient", "color", "strokeStyle", "boolean", "fontFamily"]) {
    naming.setCategoryType(c.id, type);
    assert.equal(tokenRow().filled, false, type);
    assert.equal(tokenRow().value, 0.5);
    fields();
    assert.equal(values.valueText(type, 0.5), "0.5");
  }
  set("Inter");
  assert.equal(stored(), "Inter");
});

test("a composite value left from another type isn't mixed into the new one", () => {
  addTokens("dimension");
  set("4px");
  const c = naming.serializeProject().tiers.tier1.categories.find((x) => x.name === "thing");
  naming.setCategoryType(c.id, "border");
  assert.deepEqual(tokenRow().missing, []); // not a border at all, rather than unfinished
  assert.equal(values.valueText("border", stored()), '{"value":4,"unit":"px"}');
  set("1px", "width");
  assert.deepEqual(stored(), { width: px(1) });

  // A shadow's color suits a border, but its offset doesn't.
  naming.loadProject({
    ...clone(naming.serializeProject()),
    values: { tier1: { "thing.a": { value: { color: BLUE, offsetX: px(1) } } } },
  });
  assert.deepEqual(tokenRow().missing, ["width", "style"]);
  set("1px", "width");
  set("solid", "style");
  assert.deepEqual(stored(), { color: BLUE, width: px(1), style: "solid" });
});

test("a value that only looks right for its type isn't filled", () => {
  const bad = {
    fontWeight: ["400", "Bold"],
    cubicBezier: [["0", "0", "1", "1"]],
    color: [{ ...BLUE, hex: "zzz" }],
    gradient: [[], [{}]],
    border: [{ color: BLUE, width: "1px", style: "solid" }],
  };
  for (const [type, list] of Object.entries(bad)) {
    for (const value of list) {
      naming.resetProject();
      addTokens(type);
      naming.loadProject({ ...clone(naming.serializeProject()), values: { tier1: { "thing.a": { value } } } });
      assert.equal(tokenRow().filled, false, `${type} ${JSON.stringify(value)}`);
    }
  }
  // Retyping a weight left as text turns it into a number.
  naming.resetProject();
  addTokens("fontWeight");
  naming.loadProject({ ...clone(naming.serializeProject()), values: { tier1: { "thing.a": { value: "400" } } } });
  set("400");
  assert.equal(stored(), 400);
});

test("an empty gradient still needs a color stop", () => {
  addTokens("gradient");
  naming.loadProject({ ...clone(naming.serializeProject()), values: { tier1: { "thing.a": { value: [] } } } });
  assert.deepEqual(tokenRow().missing, ["color stop"]);
});

test("a color's message says which number is out of range", () => {
  addTokens("color");
  assert.match(set("2 0.1 100").error, /lightness 0–1/);
});

test("a row's text sums up its value", () => {
  assert.equal(values.valueText("color", SRGB_BLUE), "#3366ff");
  assert.equal(values.valueText("color", { ...SRGB_BLUE, alpha: 0.5 }), "#3366ff / 50%");
  assert.equal(values.valueText("color", { colorSpace: "oklch", components: [0.6, 0.2, 250] }), "oklch(0.6 0.2 250)");
  assert.equal(values.valueText("border", { color: SRGB_BLUE, width: px(1), style: "solid" }), "#3366ff · 1px · solid");
  assert.equal(values.valueText("gradient", [{ color: SRGB_BLUE, position: 0 }, { position: 1 }]), "#3366ff 0, 1");
  assert.equal(values.valueText("strokeStyle", { dashArray: [px(4), px(2)], lineCap: "butt" }), "4px, 2px butt");
  assert.equal(values.valueText("number", undefined), "");
  const type = { fontFamily: "{font.sans}", fontSize: "{size.text.500}", fontWeight: 700 };
  assert.equal(values.valueText("typography", type), "{font.sans} · {size.text.500} · 700");
  assert.equal(values.valueText("typography", type, true), "sans · 500 · 700");
  assert.equal(values.valueText("number", "{size.text.500}", true), "{size.text.500}");
});

/* ── Finding tokens ──────────────────────────────────── */

// A category's sections, each as [header, filled/total, its rows].
const outline = (name, filter) =>
  values
    .valueList(filter)
    .find((c) => c.name === name)
    .sections.map((s) => [s.name, `${s.filled}/${s.total}`, s.tokens.map((t) => t.lastPart)]);

// A Tier 1 category "type" with a role axis before scale, and the scale values
// given for each role.
function addTypeTokens(scaleByRole) {
  naming.addCategory("type", "number");
  const role = naming.insertAxis("role");
  const find = () => naming.serializeProject().tiers.tier1.categories.find((c) => c.name === "type");
  const { id, values: axes } = find();
  for (const [value, scale] of Object.entries(scaleByRole)) {
    naming.addGroupValue(id, role, axes[role].groups[0].id, value);
    const group = naming.addGroup(id, "scale", { [role]: [value] });
    scale.forEach((v) => naming.addGroupValue(id, "scale", group, v));
  }
}

test("a token goes under the header for everything but the last part of its name", () => {
  addTypeTokens({ heading: ["sm", "lg"], purple: ["500"] });
  values.setTokenValue("type.heading.lg", "2");
  assert.deepEqual(outline("type"), [
    ["type.heading", "1/2", ["sm", "lg"]],
    ["type.purple", "0/1", ["500"]], // one row still has its own header
  ]);
  naming.setNamespace("m");
  assert.deepEqual(outline("type").map(([name]) => name), ["m.type.heading", "m.type.purple"]);
});

test("a prefix that is also part of longer ones is a header beside them, not around them", () => {
  addTypeTokens({ body: ["[base]", "sm", "bold"], "body-bold": ["sm"] });
  assert.deepEqual(outline("type"), [
    ["type", "0/1", ["body"]],
    ["type.body", "0/2", ["sm", "bold"]],
    ["type.body-bold", "0/1", ["sm"]],
  ]);
});

test("tokens under one header share it where the first of them comes, and next unfilled follows", () => {
  addTypeTokens({ a: ["[base]", "x"], b: ["[base]", "x"] });
  assert.deepEqual(naming.allTokenNames(), ["type-a", "type-a-x", "type-b", "type-b-x"]);
  assert.deepEqual(outline("type"), [
    ["type", "0/2", ["a", "b"]],
    ["type.a", "0/1", ["x"]],
    ["type.b", "0/1", ["x"]],
  ]);
  const shown = ["type.a", "type.b", "type.a.x", "type.b.x"];
  assert.deepEqual(values.valueList().flatMap((c) => c.tokens.map((t) => t.name)), shown);
  assert.equal(values.nextUnfilled("type.a").name, "type.b");
  assert.equal(values.nextUnfilled("type.b").name, "type.a.x");
});

test("filtering matches the full name, drops empty headers and keeps whole counts", () => {
  addTypeTokens({ heading: ["sm", "lg"], body: ["sm"] });
  values.setTokenValue("type.heading.lg", "2");
  assert.deepEqual(outline("type", { query: "heading" }), [["type.heading", "1/2", ["sm", "lg"]]]);
  assert.deepEqual(outline("type", { query: "type.heading.s" }), [["type.heading", "1/2", ["sm"]]]);
  assert.deepEqual(outline("type", { query: "type-heading-s" }), [["type.heading", "1/2", ["sm"]]]);
  assert.deepEqual(outline("type", { show: "unfilled" }), [
    ["type.heading", "1/2", ["sm"]],
    ["type.body", "0/1", ["sm"]],
  ]);
});

test("the list filters by name and by filled or unfilled, and counts stay whole", () => {
  addTokens("number", ["one", "two", "three"]);
  addTokens("number", ["one"], "other");
  values.setTokenValue("thing.two", "2");
  const shown = (filter) => values.valueList(filter).map((c) => c.tokens.map((t) => t.name));
  assert.deepEqual(shown({ query: " T" }), [[], ["thing.one", "thing.two", "thing.three"], ["other.one"]]);
  assert.deepEqual(shown({ query: "thing-one" }), [[], ["thing.one"], []]);
  assert.deepEqual(shown({ query: "thing.one" }), [[], ["thing.one"], []]);
  assert.deepEqual(shown({ show: "filled" }), [[], ["thing.two"], []]);
  assert.deepEqual(shown({ show: "unfilled" }), [[], ["thing.one", "thing.three"], ["other.one"]]);
  // The open token stays, so filling it in doesn't take it away.
  assert.deepEqual(shown({ show: "unfilled", keep: "thing.two" })[1], ["thing.one", "thing.two", "thing.three"]);
  const thing = values.valueList({ query: "two" })[1];
  assert.deepEqual([thing.filled, thing.total], [1, 3]);
});

test("each tier has its own counts", () => {
  addTokens("number", ["one", "two"]);
  values.setTokenValue("thing.one", "1");
  naming.switchTier("tier2");
  naming.loadTierState(presetProject("semantic-color"));
  const before = clone(naming.serializeProject());
  const total = naming.tokenCount();
  assert.deepEqual(values.valueCounts(), {
    tier1: { filled: 1, total: 2, flagged: 0 },
    tier2: { filled: 0, total, flagged: 0 },
  });
  assert.deepEqual(clone(naming.serializeProject()), before);
});

test("each filter's count covers the whole category, whatever is shown", () => {
  addTokens("number", ["one", "two", "three", "four"]);
  addTokens("number", ["one"], "other");
  values.setTokenValue("thing.one", "1");
  values.setTokenValue("thing.two", "{thing.three}"); // filled, but leads nowhere yet
  const counts = (filter) => {
    const c = values.valueList(filter).find((x) => x.name === "thing");
    return [c.total, c.filled, c.unfilled, c.flagged, c.tokens.length];
  };
  assert.deepEqual(counts(), [4, 2, 2, 1, 4]);
  assert.deepEqual(counts({ show: "filled" }), [4, 2, 2, 1, 2]);
  assert.deepEqual(counts({ show: "unfilled" }), [4, 2, 2, 1, 2]);
  assert.deepEqual(counts({ show: "flagged" }), [4, 2, 2, 1, 1]);
  assert.deepEqual(counts({ query: "four" }), [4, 2, 2, 1, 1]);
  // The tier's count is for this tier only.
  assert.deepEqual(values.valueCounts().tier1, { filled: 2, total: 5, flagged: 1 });
  naming.switchTier("tier2");
  addTokens("number", ["x"], "tier2thing");
  assert.deepEqual(values.valueCounts().tier2, { filled: 0, total: 1, flagged: 0 });
  assert.deepEqual(values.valueCounts().tier1, { filled: 2, total: 5, flagged: 1 });
});

test("each row has a status for its badge", () => {
  addTokens("number", ["raw", "alias", "broken", "empty"]);
  addTokens("border", ["part", "whole"], "line");
  addTokens("", ["a"], "untyped");
  values.setTokenValue("thing.raw", "1");
  values.setTokenValue("thing.alias", "{thing.raw}");
  values.setTokenValue("thing.broken", "{thing.empty}");
  values.setTokenValue("line.part", "1px", "width");
  values.setTokenValue("line.whole", "1px", "width");
  values.setTokenValue("line.whole", "#000", "color");
  values.setTokenValue("line.whole", "solid", "style");
  const status = (name) => [tokenRow(name).status, tokenRow(name).parts];
  assert.deepEqual(status("thing.raw"), ["raw", null]);
  assert.deepEqual(status("thing.alias"), ["aliased", null]);
  assert.deepEqual(status("thing.broken"), ["flagged", null]);
  assert.deepEqual(status("thing.empty"), ["unfilled", null]);
  assert.deepEqual(status("line.part"), ["partial", { set: 1, total: 3 }]);
  assert.deepEqual(status("line.whole"), ["raw", { set: 3, total: 3 }]);
  assert.deepEqual(status("untyped.a"), [null, null]);
});

test("a composite counts as aliased when every part that can be an alias is one", () => {
  addTokens("number", ["n"], "num");
  addTokens("dimension", ["d"], "dim");
  addTokens("fontFamily", ["f"], "font");
  addTokens("fontWeight", ["w"], "weight");
  values.setTokenValue("num.n", "1.5");
  values.setTokenValue("dim.d", "16px");
  values.setTokenValue("font.f", "Inter");
  values.setTokenValue("weight.w", "400");
  naming.switchTier("tier2");
  addTokens("typography", ["body"], "type");
  const parts = { fontFamily: "{font.f}", fontSize: "{dim.d}", fontWeight: "{weight.w}", letterSpacing: "{dim.d}", lineHeight: "{num.n}" };
  for (const [key, alias] of Object.entries(parts)) values.setTokenValue("type.body", alias, key);
  values.setTokenValue("type.body", "italic", "fontStyle"); // a keyword doesn't count
  assert.equal(tokenRow("type.body").status, "aliased");
});

test("a header shows the token type its tokens share, and none when they differ", () => {
  // type.a and type.b share the header "type", as their scale is left out.
  addTypeTokens({ a: ["[base]"], b: ["[base]"], c: ["sm"] });
  const sections = () => values.valueList().find((x) => x.name === "type").sections;
  assert.deepEqual(sections().map((s) => [s.name, s.type]), [
    ["type", "number"],
    ["type.c", "number"],
  ]);
  // A group's type goes to the role, so type.a becomes a dimension.
  const c = naming.serializeProject().tiers.tier1.categories.find((x) => x.name === "type");
  const group = c.values.scale.groups.find((g) => Object.values(g.condition).flat().includes("a"));
  assert.equal(naming.setGroupTokenType(c.id, "scale", group.id, "dimension"), true);
  assert.deepEqual(sections()[0].tokens.map((t) => t.type), ["dimension", "number"]);
  assert.equal(sections()[0].type, null);
});

test("next unfilled goes down the list, across categories, and starts again at the top", () => {
  addTokens("number", ["one", "two", "three"]);
  addTokens("border", ["one"], "line");
  values.setTokenValue("thing.two", "2");
  values.setTokenValue("line.one", "1px", "width"); // started, but not filled
  const next = (after, query) => values.nextUnfilled(after, query)?.name;
  assert.equal(next(), "thing.one");
  assert.equal(next("thing.one"), "thing.three");
  assert.equal(next("thing.two"), "thing.three");
  assert.equal(next("thing.three"), "line.one");
  assert.equal(next("line.one"), "thing.one");
  assert.equal(next("gone.token"), "thing.one");
  assert.equal(next("thing.one", "one"), "line.one");
  assert.equal(values.nextUnfilled("line.one").category, "thing");
  values.setTokenValue("thing.one", "1");
  values.setTokenValue("thing.three", "3");
  assert.equal(next("line.one"), "line.one");
  assert.equal(next(null, "thing"), undefined);
});

/* ── Undo and redo ───────────────────────────────────── */

test("undo and redo go through value changes one at a time", () => {
  addTokens("number", ["a", "b"]);
  assert.deepEqual(values.valueHistory(), { canUndo: false, canRedo: false });
  set("1");
  set("2");
  values.setTokenValue("thing.b", "3");
  set("");
  assert.deepEqual(values.undoValueChange(), { tier: "tier1", name: "thing.a" });
  assert.equal(stored(), 2);
  assert.equal(values.undoValueChange().name, "thing.b");
  assert.equal(stored("thing.b"), undefined);
  values.undoValueChange();
  assert.equal(stored(), 1);
  values.redoValueChange();
  assert.equal(stored(), 2);
  values.undoValueChange();
  values.undoValueChange();
  assert.equal(stored(), undefined);
  assert.equal(values.undoValueChange(), null);
  assert.deepEqual(values.valueHistory(), { canUndo: false, canRedo: true });

  set("9");
  assert.deepEqual(values.valueHistory(), { canUndo: true, canRedo: false });
  assert.equal(values.redoValueChange(), null);
});

test("input that changes nothing, or is invalid, adds no undo step", () => {
  addTokens("number");
  set("");
  set("x");
  assert.equal(values.valueHistory().canUndo, false);
  set("1");
  set("1.0");
  set("x");
  values.undoValueChange();
  assert.equal(values.valueHistory().canUndo, false);
});

test("undo leaves names alone, and goes back to the tier it changes", () => {
  addTokens("number", ["a", "b"]);
  set("1");
  addTokens("number", ["c"], "later");
  naming.switchTier("tier2");
  const { tiers } = clone(naming.serializeProject());
  values.undoValueChange();
  assert.equal(naming.currentTier(), "tier1");
  assert.equal(stored(), undefined);
  assert.deepEqual(clone(naming.serializeProject()).tiers, tiers);
  values.redoValueChange();
  values.clearValueHistory();
  assert.deepEqual(values.valueHistory(), { canUndo: false, canRedo: false });
  assert.equal(stored(), 1);
});

test("undo covers sub-values, gradient stops and clearing", () => {
  addTokens("gradient");
  values.addGradientStop("thing.a");
  set("#3366ff", "0.color");
  values.clearTokenValue("thing.a");
  assert.equal(stored(), undefined);
  values.undoValueChange();
  assert.deepEqual(stored(), [{ color: BLUE, position: 0 }]);
  values.undoValueChange();
  assert.deepEqual(stored(), [{ position: 0 }]);
  values.undoValueChange();
  assert.equal(stored(), undefined);
});
