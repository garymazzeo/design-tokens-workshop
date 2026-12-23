// Tests for colors calculated from other colors, in CSS relative color
// syntax. All through the values model, as the values page uses it.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const naming = require("../tools/token-naming-model.js");
const values = require("../tools/token-values-model.js");
const color = require("../tools/color-model.js");
const clone = (v) => JSON.parse(JSON.stringify(v));

beforeEach(() => {
  naming.resetProject();
  values.clearValueHistory();
});

const categoryOf = (tier, name) =>
  naming.serializeProject().tiers[tier].categories.find((c) => c.name === name);

// A category of one type with a token per step, in the given tier, which stays
// current.
function addTokens(tier, type, steps, name = type.toLowerCase()) {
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
const open = (tiers) =>
  assert.equal(naming.loadProject({ ...clone(naming.serializeProject()), values: tiers }), null);
const entries = (map) => Object.fromEntries(Object.entries(map).map(([k, value]) => [k, { value }]));
const messages = (tier, name) => row(tier, name).errors.map((e) => e.message);

// A Tier 1 blue scale, with 500 set by hand.
function blueScale(base = "oklch(0.6 0.2 264)") {
  addTokens("tier1", "color", ["100", "500", "900"], "blue");
  setOk("tier1", "blue.500", base);
}

/* ── Reading what was typed ──────────────────────────── */

test("a calculation is kept as its CSS, and works out to a color with its hex fallback", () => {
  blueScale();
  setOk("tier1", "blue.900", "oklch(from {blue.500} calc(l - 0.1) calc(c * 1.5) calc(h + 30))");
  assert.equal(stored("tier1", "blue.900"), "oklch(from {blue.500} calc(l - 0.1) calc(c * 1.5) calc(h + 30))");
  const t = row("tier1", "blue.900");
  assert.deepEqual(t.resolved, { colorSpace: "oklch", components: [0.5, 0.3, 294], hex: t.resolved.hex });
  assert.match(t.resolved.hex, /^#[0-9a-f]{6}$/);
  assert.equal(t.status, "calculated");
  assert.equal(t.filled, true);
  assert.deepEqual(t.errors, []);
});

const components = (tier, name) => row(tier, name).resolved?.components;

test("each accepted form is read, and saved as tidy CSS", () => {
  blueScale();
  const cases = [
    ["oklch(from {blue.500} l c h)", "oklch(from {blue.500} l c h)", [0.6, 0.2, 264]],
    ["oklch(from {blue.500} 0.3 0.1 120)", "oklch(from {blue.500} 0.3 0.1 120)", [0.3, 0.1, 120]],
    ["oklch(from {blue.500} calc(l + 0.2) c calc(h - 64))", "oklch(from {blue.500} calc(l + 0.2) c calc(h - 64))", [0.8, 0.2, 200]],
    ["oklch(from {blue.500} l calc(c * 0.5) h)", "oklch(from {blue.500} l calc(c * 0.5) h)", [0.6, 0.1, 264]],
    ["  OKLCH( from { blue.500 }  calc(l-0.1)  c  h )  ", "oklch(from {blue.500} calc(l - 0.1) c h)", [0.5, 0.2, 264]],
    ["oklch(from {blue.500} calc(l − 0.1) c h)", "oklch(from {blue.500} calc(l - 0.1) c h)", [0.5, 0.2, 264]],
    ["oklch(from {blue.500} calc(l + 0) calc(c * 1) calc(h - 0))", "oklch(from {blue.500} l c h)", [0.6, 0.2, 264]],
  ];
  for (const [typed, saved, expected] of cases) {
    setOk("tier1", "blue.900", typed);
    assert.equal(stored("tier1", "blue.900"), saved, typed);
    assert.deepEqual(components("tier1", "blue.900"), expected, typed);
  }
});

test("anything else is refused with what is supported, and the saved value kept", () => {
  blueScale();
  setOk("tier1", "blue.900", "oklch(from {blue.500} l c h)");
  for (const typed of [
    "oklch(from {blue.500} calc(l * 2) c h)",
    "oklch(from {blue.500} l calc(c + 0.1) h)",
    "oklch(from {blue.500} l c calc(h / 2))",
    "oklch(from {blue.500} l c)",
    "oklch(from {blue.500} l c h extra)",
    "oklch(from {blue.500} calc(l + c) c h)",
    "rgb(from {blue.500} r g b)",
    "oklch(from #3366ff l c h)",
    "color-mix(in oklch, {blue.500}, white)",
  ]) {
    const { error } = set("tier1", "blue.900", typed);
    assert.match(error, /lightness, chroma or hue/, typed);
  }
  assert.match(set("tier1", "blue.900", "oklch(from {blue.500} l c h / 150%)").error, /opacity from 0% to 100% after the \//);
  assert.match(set("tier1", "blue.900", "oklch(from { } l c h)").error, /between the braces/);
  assert.equal(stored("tier1", "blue.900"), "oklch(from {blue.500} l c h)");
});

test("only a color can be calculated in relative color syntax", () => {
  addTokens("tier1", "dimension", ["a", "b"], "space");
  addTokens("tier1", "fontWeight", ["a"], "weight");
  setOk("tier1", "space.a", "16px");
  assert.match(set("tier1", "space.b", "oklch(from {space.a} l c h)").error, /^oklch\(\) can't be used here/);
  assert.match(set("tier1", "weight.a", "oklch(from {space.a} l c h)").error, /^Only colors, sizes, durations and numbers/);
  // A string can say anything.
  addTokens("tier1", "string", ["s"], "words");
  setOk("tier1", "words.s", "oklch(from {space.a} l c h)");
});

test("lightness is kept to 0–1, chroma to 0 or more, and hue wraps around 360", () => {
  blueScale();
  const cases = [
    ["calc(l + 0.6) c h", [1, 0.2, 264]],
    ["calc(l - 1) c h", [0, 0.2, 264]],
    ["1.5 c h", [1, 0.2, 264]],
    ["l calc(c * -1) h", [0.6, 0, 264]],
    ["l -0.1 h", [0.6, 0, 264]],
    ["l c calc(h + 120)", [0.6, 0.2, 24]],
    ["l c calc(h - 300)", [0.6, 0.2, 324]],
    ["l c 360", [0.6, 0.2, 0]],
    ["l c calc(h + 816)", [0.6, 0.2, 0]],
  ];
  for (const [channels, expected] of cases) {
    setOk("tier1", "blue.900", `oklch(from {blue.500} ${channels})`);
    assert.deepEqual(components("tier1", "blue.900"), expected, channels);
  }
});

test("the result's hex fallback is the one the same color typed by hand gets", () => {
  blueScale();
  addTokens("tier1", "color", ["typed"], "check");
  setOk("tier1", "blue.900", "oklch(from {blue.500} calc(l - 0.1) calc(c * 1.5) calc(h + 30))");
  setOk("tier1", "check.typed", "oklch(0.5 0.3 294)");
  assert.equal(row("tier1", "blue.900").resolved.hex, stored("tier1", "check.typed").hex);
});

test("a base in another color space is worked out in OKLCH", () => {
  blueScale("#ff0000");
  setOk("tier1", "blue.900", "oklch(from {blue.500} l c h)");
  // sRGB red in OKLCH, from CSS Color 4.
  const [l, c, h] = components("tier1", "blue.900");
  assert.ok(Math.abs(l - 0.628) < 0.001 && Math.abs(c - 0.2577) < 0.001 && Math.abs(h - 29.23) < 0.05, `${[l, c, h]}`);
  assert.equal(row("tier1", "blue.900").resolved.hex, "#ff0000");
});

test("without an opacity the base's is kept; with one, it replaces it", () => {
  blueScale("oklch(0.6 0.2 264 / 50%)");
  setOk("tier1", "blue.900", "oklch(from {blue.500} l c h)");
  assert.equal(row("tier1", "blue.900").resolved.alpha, 0.5);
  setOk("tier1", "blue.900", "oklch(from {blue.500} l c h / 0.25)");
  assert.equal(stored("tier1", "blue.900"), "oklch(from {blue.500} l c h / 25%)");
  assert.equal(row("tier1", "blue.900").resolved.alpha, 0.25);
  setOk("tier1", "blue.900", "oklch(from {blue.500} l c h / 100%)");
  assert.equal(row("tier1", "blue.900").resolved.alpha, undefined);
});

test("a ramp follows its base, through calculations from calculations and aliases to them", () => {
  blueScale();
  setOk("tier1", "blue.100", "oklch(from {blue.500} calc(l + 0.3) calc(c * 0.5) h)");
  setOk("tier1", "blue.900", "oklch(from {blue.100} calc(l - 0.6) c calc(h + 10))");
  addTokens("tier2", "color", ["fill"], "brand");
  setOk("tier2", "brand.fill", "{blue.900}");
  assert.deepEqual(components("tier1", "blue.100"), [0.9, 0.1, 264]);
  assert.deepEqual(components("tier1", "blue.900"), [0.3, 0.1, 274]);
  assert.deepEqual(components("tier2", "brand.fill"), [0.3, 0.1, 274]);

  setOk("tier1", "blue.500", "oklch(0.5 0.1 100)");
  assert.deepEqual(components("tier1", "blue.100"), [0.8, 0.05, 100]);
  assert.deepEqual(components("tier1", "blue.900"), [0.2, 0.05, 110]);
  assert.deepEqual(components("tier2", "brand.fill"), [0.2, 0.05, 110]);
  // The worked-out color is never saved.
  assert.equal(stored("tier1", "blue.900"), "oklch(from {blue.100} calc(l - 0.6) c calc(h + 10))");
});

test("a base that is an alias is followed to its color", () => {
  blueScale();
  addTokens("tier1", "color", ["primary"], "brand");
  setOk("tier1", "brand.primary", "{blue.500}");
  setOk("tier1", "blue.900", "oklch(from {brand.primary} calc(l - 0.2) c h)");
  assert.deepEqual(components("tier1", "blue.900"), [0.4, 0.2, 264]);
});

/* ── Tiers ───────────────────────────────────────────── */

test("a Tier 2 token can be calculated from a Tier 1 color and from a Tier 2 color", () => {
  blueScale();
  addTokens("tier2", "color", ["default", "hover", "pressed"], "fill");
  setOk("tier2", "fill.default", "{blue.500}");
  setOk("tier2", "fill.hover", "oklch(from {blue.500} calc(l - 0.05) c h)");
  setOk("tier2", "fill.pressed", "oklch(from {fill.default} calc(l - 0.1) c h)");
  assert.deepEqual(components("tier2", "fill.hover"), [0.55, 0.2, 264]);
  assert.deepEqual(components("tier2", "fill.pressed"), [0.5, 0.2, 264]);
  assert.equal(row("tier2", "fill.hover").status, "calculated");
  assert.equal(row("tier2", "fill.pressed").filled, true);
});

test("a Tier 1 calculation can't use a Tier 2 token", () => {
  blueScale();
  addTokens("tier2", "color", ["only"], "semantic");
  setOk("tier2", "semantic.only", "{blue.500}");
  assert.equal(set("tier1", "blue.900", "oklch(from {semantic.only} l c h)").error, "Calculated from semantic.only, which isn't in Tier 1.");
});

test("a Tier 2 calculation from a name both tiers have is refused", () => {
  blueScale();
  addTokens("tier2", "color", ["500", "hover"], "blue");
  assert.equal(
    set("tier2", "blue.hover", "oklch(from {blue.500} l c h)").error,
    "Calculated from blue.500, which is a name in both tiers. Rename one in the naming builder to calculate from it.",
  );
  assert.equal(set("tier2", "blue.hover", "oklch(from {nowhere} l c h)").error, "Calculated from nowhere, which isn't in Tier 1 or Tier 2.");
});

test("Tier 2 still takes no raw color, but a calculation is not one", () => {
  blueScale();
  addTokens("tier2", "color", ["x"], "fill");
  assert.match(set("tier2", "fill.x", "oklch(0.5 0.1 100)").error, /Tier 1/);
  setOk("tier2", "fill.x", "oklch(from {blue.500} l c h)");
});

/* ── Bases that don't work ───────────────────────────── */

test("a missing or wrong-type base is refused; a base with no value is waited for", () => {
  blueScale();
  addTokens("tier1", "dimension", ["a"], "space");
  assert.equal(set("tier1", "blue.900", "oklch(from {blue.nope} l c h)").error, "Calculated from blue.nope, which isn't in Tier 1.");
  assert.equal(set("tier1", "blue.900", "oklch(from {space.a} l c h)").error, "Calculated from space.a, which is a dimension, not a color.");
  setOk("tier1", "blue.900", "oklch(from {blue.100} l c h)");
  const t = row("tier1", "blue.900");
  assert.deepEqual(t.waiting, [{ path: "", target: "blue.100" }]);
  assert.equal(t.flagged, true);
  assert.equal(t.status, "flagged");
  assert.equal(t.resolved, undefined);
});

test("circular calculations are refused, and ones from a file are errors on each row", () => {
  blueScale();
  assert.match(set("tier1", "blue.500", "oklch(from {blue.500} l c h)").error, /Circular reference: blue.500 → blue.500/);
  setOk("tier1", "blue.100", "oklch(from {blue.500} l c h)");
  assert.equal(
    set("tier1", "blue.500", "oklch(from {blue.100} l c h)").error,
    "Circular reference: blue.500 → blue.100 → blue.500.",
  );
  open({
    tier1: entries({ "blue.100": "oklch(from {blue.900} l c h)", "blue.900": "{blue.100}", "blue.500": "#3366ff" }),
    tier2: {},
  });
  assert.match(messages("tier1", "blue.100")[0], /Circular reference/);
  assert.match(messages("tier1", "blue.900")[0], /Circular reference/);
  assert.equal(row("tier1", "blue.500").flagged, false);
});

test("circles through Tier 2 calculations are refused", () => {
  blueScale();
  addTokens("tier2", "color", ["a", "b"], "fill");
  setOk("tier2", "fill.a", "oklch(from {blue.500} l c h)");
  setOk("tier2", "fill.b", "oklch(from {fill.a} l c h)");
  assert.equal(set("tier2", "fill.a", "oklch(from {fill.b} l c h)").error, "Circular reference: fill.a → fill.b → fill.a.");
});

test("a calculation that can't be read, from a file, is an error and not a whole value", () => {
  blueScale();
  open({ tier1: entries({ "blue.500": "#3366ff", "blue.900": "oklch(from {blue.500} calc(l * 2) c h)" }), tier2: {} });
  const t = row("tier1", "blue.900");
  assert.equal(t.filled, false);
  assert.match(t.errors[0].message, /lightness, chroma or hue/);
});

/* ── Entering one with Calculate and the boxes ──────── */

const field = (tier, name, path = "") => {
  const t = row(tier, name);
  return values.valueFields(t.type, t.value).find((f) => f.path === path);
};

test("Calculate starts from a token, the boxes change it, and a new base keeps the changes", () => {
  blueScale();
  addTokens("tier1", "color", ["primary"], "brand");
  setOk("tier1", "brand.primary", "#3366ff");
  setOk("tier1", "blue.900", { calculateFrom: "blue.500" });
  assert.equal(stored("tier1", "blue.900"), "oklch(from {blue.500} l c h)");
  setOk("tier1", "blue.900", { lightness: "-0.1" });
  setOk("tier1", "blue.900", { chroma: "1.11" });
  setOk("tier1", "blue.900", { hue: "+30" });
  assert.equal(stored("tier1", "blue.900"), "oklch(from {blue.500} calc(l - 0.1) calc(c * 1.11) calc(h + 30))");
  assert.deepEqual(components("tier1", "blue.900"), [0.5, 0.222, 294]);
  setOk("tier1", "blue.900", { lightness: "= 0.7" });
  setOk("tier1", "blue.900", { hue: "−30" });
  assert.equal(stored("tier1", "blue.900"), "oklch(from {blue.500} 0.7 calc(c * 1.11) calc(h - 30))");
  setOk("tier1", "blue.900", { calculateFrom: "brand.primary" });
  assert.equal(stored("tier1", "blue.900"), "oklch(from {brand.primary} 0.7 calc(c * 1.11) calc(h - 30))");
  // 0, 1 and an empty box leave a channel as it is.
  setOk("tier1", "blue.900", { lightness: "0" });
  setOk("tier1", "blue.900", { chroma: "1" });
  setOk("tier1", "blue.900", { hue: "" });
  assert.equal(stored("tier1", "blue.900"), "oklch(from {brand.primary} l c h)");
});

test("a box that can't be read, or one used before Calculate, is refused", () => {
  blueScale();
  assert.equal(set("tier1", "blue.900", { lightness: "+0.1" }).error, "Calculate from a color first.");
  setOk("tier1", "blue.900", { calculateFrom: "blue.500" });
  assert.match(set("tier1", "blue.900", { lightness: "lighter" }).error, /change, such as \+0.1/);
  assert.match(set("tier1", "blue.900", { chroma: "×2" }).error, /multiply chroma/);
  assert.match(set("tier1", "blue.900", { hue: "=" }).error, /degrees/);
  assert.match(set("tier1", "blue.900", { calculateFrom: "" }).error, /Choose a color token/);
  assert.equal(stored("tier1", "blue.900"), "oklch(from {blue.500} l c h)");
});

test("a calculated field gives its base, what its boxes show and its CSS", () => {
  blueScale();
  setOk("tier1", "blue.900", "oklch(from {blue.500} calc(l - 0.1) calc(c * 1.11) 120 / 50%)");
  const f = field("tier1", "blue.900");
  assert.equal(f.alias, null);
  assert.deepEqual(f.calculation, {
    base: "blue.500",
    lightness: "-0.1",
    chroma: "1.11",
    hue: "= 120",
    alpha: "50%",
    opacityToken: null,
    css: "oklch(from {blue.500} calc(l - 0.1) calc(c * 1.11) 120 / 50%)",
  });
  setOk("tier1", "blue.900", "oklch(from {blue.500} calc(l + 0.2) c h)");
  assert.deepEqual(
    [field("tier1", "blue.900").calculation.lightness, field("tier1", "blue.900").calculation.chroma, field("tier1", "blue.900").calculation.hue],
    ["+0.2", "1", "0"],
  );
});

test("a row shows the base and only what changes", () => {
  blueScale();
  const text = (css) => {
    setOk("tier1", "blue.900", css);
    return values.valueText("color", stored("tier1", "blue.900"), true);
  };
  assert.equal(text("oklch(from {blue.500} calc(l - 0.1) calc(c * 1.11) h)"), "{blue.500}  L −0.1  C ×1.11");
  assert.equal(text("oklch(from {blue.500} calc(l + 0.29) c calc(h - 30) / 50%)"), "{blue.500}  L +0.29  H −30  50%");
  assert.equal(text("oklch(from {blue.500} 0.5 0 h)"), "{blue.500}  L =0.5  C =0");
  assert.equal(text("oklch(from {blue.500} l c h)"), "{blue.500}");
  // Its editor and the file get the CSS.
  assert.equal(values.valueText("color", stored("tier1", "blue.900")), "oklch(from {blue.500} l c h)");
});

test("the color in shadows, borders and gradient stops can be calculated", () => {
  blueScale();
  addTokens("tier1", "shadow", ["sm"], "shadow");
  setOk("tier1", "shadow.sm", { calculateFrom: "blue.500" }, "color");
  setOk("tier1", "shadow.sm", { lightness: "-0.2" }, "color");
  for (const [path, text] of [["offsetX", "0"], ["offsetY", "1px"], ["blur", "2px"], ["spread", "0"]]) setOk("tier1", "shadow.sm", text, path);
  assert.equal(row("tier1", "shadow.sm").filled, true);
  assert.deepEqual(row("tier1", "shadow.sm").resolved.color.components, [0.4, 0.2, 264]);
  assert.equal(row("tier1", "shadow.sm").status, "raw");
  assert.match(values.valueText("shadow", stored("tier1", "shadow.sm"), true), /^500  L −0.2 · 0px/);

  addTokens("tier2", "border", ["focus"], "border");
  setOk("tier2", "border.focus", "oklch(from {blue.500} l calc(c * 0.5) h)", "color");
  assert.equal(field("tier2", "border.focus", "color").calculation.base, "blue.500");

  addTokens("tier2", "gradient", ["hero"], "gradient");
  values.addGradientStop("gradient.hero");
  setOk("tier2", "gradient.hero", "oklch(from {blue.500} calc(l + 0.1) c h)", "0.color");
  assert.deepEqual(row("tier2", "gradient.hero").resolved[0].color.components, [0.7, 0.2, 264]);
  assert.equal(row("tier2", "gradient.hero").status, "calculated");
});

test("undo and redo cover calculations", () => {
  blueScale();
  setOk("tier1", "blue.900", { calculateFrom: "blue.500" });
  setOk("tier1", "blue.900", { lightness: "-0.1" });
  values.undoValueChange();
  assert.equal(stored("tier1", "blue.900"), "oklch(from {blue.500} l c h)");
  values.undoValueChange();
  assert.equal(stored("tier1", "blue.900"), undefined);
  values.redoValueChange();
  values.redoValueChange();
  assert.equal(stored("tier1", "blue.900"), "oklch(from {blue.500} calc(l - 0.1) c h)");
});

/* ── Choosing a base ─────────────────────────────────── */

const bases = (tier, forName, query) => {
  naming.switchTier(tier);
  return values.calculationBases(forName, query).map((t) => [t.tier, t.name, !!t.clash]);
};

test("Tier 1 calculates from Tier 1 colors; Tier 2 from both tiers, and names in both can't be chosen", () => {
  blueScale();
  addTokens("tier1", "dimension", ["a"], "space");
  addTokens("tier2", "color", ["500", "hover"], "blue");
  assert.deepEqual(bases("tier1", "blue.900"), [
    ["tier1", "blue.100", false],
    ["tier1", "blue.500", false],
  ]);
  assert.deepEqual(bases("tier2", "blue.hover"), [
    ["tier1", "blue.100", false],
    ["tier1", "blue.500", true],
    ["tier1", "blue.900", false],
  ]);
  assert.deepEqual(bases("tier2", "blue.hover", "100"), [["tier1", "blue.100", false]]);
});

test("Tier 2 lists its own colors after Tier 1's, leaving out the token itself", () => {
  blueScale();
  addTokens("tier2", "color", ["default", "hover"], "fill");
  assert.deepEqual(bases("tier2", "fill.hover"), [
    ["tier1", "blue.100", false],
    ["tier1", "blue.500", false],
    ["tier1", "blue.900", false],
    ["tier2", "fill.default", false],
  ]);
});

test("in Tier 2, a calculation that sets lightness, chroma and hue is a raw color, and refused", () => {
  blueScale();
  addTokens("tier2", "color", ["x"], "fill");
  assert.match(set("tier2", "fill.x", "oklch(from {blue.500} 0.5 0.1 120)").error, /raw color, which belongs in Tier 1/);
  setOk("tier2", "fill.x", "oklch(from {blue.500} 0.5 0.1 h)");
  assert.match(set("tier2", "fill.x", { hue: "= 120" }).error, /raw color/);
  // Tier 1 can hold any raw value.
  setOk("tier1", "blue.900", "oklch(from {blue.500} 0.5 0.1 120)");
  // One from a file isn't a whole value.
  open({ tier1: entries({ "blue.500": "#3366ff" }), tier2: entries({ "fill.x": "oklch(from {blue.500} 0.5 0.1 120)" }) });
  assert.equal(row("tier2", "fill.x").filled, false);
});

test("a base with no hue counts it as 0", () => {
  blueScale("oklch(0.6 0 none)");
  setOk("tier1", "blue.900", "oklch(from {blue.500} l calc(c * 2) calc(h + 30))");
  assert.deepEqual(components("tier1", "blue.900"), [0.6, 0, 30]);
});

/* ── Opacity ─────────────────────────────────────────── */

// A Tier 1 "opacity" scale of number tokens, with scrim at 0.4.
function opacityScale(tier = "tier1", steps = ["scrim", "faint"], value = "0.4", name = "opacity") {
  addTokens(tier, "number", steps, name);
  setOk(tier, `${name}.${steps[0]}`, value);
}
const alphaOf = (tier, name) => row(tier, name).resolved?.alpha;

test("a calculation's opacity can be set, changed and cleared in both tiers", () => {
  blueScale("oklch(0.6 0.2 264 / 80%)");
  addTokens("tier2", "color", ["x"], "fill");
  for (const [tier, name] of [["tier1", "blue.900"], ["tier2", "fill.x"]]) {
    setOk(tier, name, { calculateFrom: "blue.500" });
    assert.equal(field(tier, name).calculation.alpha, "");
    assert.equal(alphaOf(tier, name), 0.8);
    setOk(tier, name, { alpha: "50%" });
    assert.equal(stored(tier, name), "oklch(from {blue.500} l c h / 50%)");
    assert.equal(field(tier, name).calculation.alpha, "50%");
    assert.equal(alphaOf(tier, name), 0.5);
    setOk(tier, name, { alpha: "0.25" });
    assert.equal(stored(tier, name), "oklch(from {blue.500} l c h / 25%)");
    // The other boxes, and another base, leave it alone.
    setOk(tier, name, { lightness: "-0.1" });
    setOk(tier, name, { calculateFrom: "blue.500" });
    assert.equal(stored(tier, name), "oklch(from {blue.500} calc(l - 0.1) c h / 25%)");
    setOk(tier, name, { alpha: "100%" });
    assert.equal(stored(tier, name), "oklch(from {blue.500} calc(l - 0.1) c h / 100%)");
    assert.equal(alphaOf(tier, name), undefined);
    setOk(tier, name, { alpha: "" });
    assert.equal(stored(tier, name), "oklch(from {blue.500} calc(l - 0.1) c h)");
    assert.equal(alphaOf(tier, name), 0.8);
  }
});

test("an opacity that can't be read is refused, and the saved one kept", () => {
  blueScale();
  setOk("tier1", "blue.900", "oklch(from {blue.500} l c h / 50%)");
  for (const typed of ["150%", "-1", "half"]) assert.match(set("tier1", "blue.900", { alpha: typed }).error, /0% to 100%/, typed);
  assert.match(set("tier1", "blue.900", { alpha: "{ }" }).error, /between the braces/);
  assert.match(set("tier1", "blue.900", "oklch(from {blue.500} l c h / {})").error, /between the braces/);
  assert.equal(stored("tier1", "blue.900"), "oklch(from {blue.500} l c h / 50%)");
});

test("a Tier 2 calculation that only changes opacity is allowed; one that also sets every channel isn't", () => {
  blueScale();
  opacityScale();
  addTokens("tier2", "color", ["scrim"], "fill");
  setOk("tier2", "fill.scrim", "oklch(from {blue.500} l c h / 40%)");
  assert.equal(row("tier2", "fill.scrim").filled, true);
  assert.equal(row("tier2", "fill.scrim").status, "calculated");
  assert.match(set("tier2", "fill.scrim", "oklch(from {blue.500} 0.5 0.1 120 / {opacity.scrim})").error, /raw color/);
});

test("the opacity can come from an opacity token, and the color follows it", () => {
  blueScale();
  opacityScale();
  addTokens("tier2", "color", ["scrim"], "fill");
  setOk("tier2", "fill.scrim", { calculateFrom: "blue.900" });
  setOk("tier1", "blue.900", "oklch(0.3 0.1 264)");
  setOk("tier2", "fill.scrim", { alpha: "{opacity.scrim}" });
  assert.equal(stored("tier2", "fill.scrim"), "oklch(from {blue.900} l c h / {opacity.scrim})");
  assert.equal(field("tier2", "fill.scrim").calculation.alpha, "{opacity.scrim}");
  assert.equal(field("tier2", "fill.scrim").calculation.opacityToken, "opacity.scrim");
  assert.equal(alphaOf("tier2", "fill.scrim"), 0.4);
  setOk("tier1", "opacity.scrim", "0.6");
  assert.equal(alphaOf("tier2", "fill.scrim"), 0.6);
  // Through an alias to another opacity token too.
  setOk("tier1", "opacity.faint", "0.1");
  setOk("tier1", "opacity.scrim", "{opacity.faint}");
  assert.equal(alphaOf("tier2", "fill.scrim"), 0.1);
  setOk("tier2", "fill.scrim", { alpha: "" });
  assert.equal(stored("tier2", "fill.scrim"), "oklch(from {blue.900} l c h)");
});

test("0 and 1 are opacities", () => {
  blueScale();
  opacityScale("tier1", ["scrim"], "0");
  setOk("tier1", "blue.900", "oklch(from {blue.500} l c h / {opacity.scrim})");
  assert.equal(alphaOf("tier1", "blue.900"), 0);
  setOk("tier1", "opacity.scrim", "1");
  assert.equal(alphaOf("tier1", "blue.900"), undefined);
  assert.equal(row("tier1", "blue.900").flagged, false);
});

test("an opacity token is in either tier for Tier 2, and in Tier 1 for Tier 1", () => {
  blueScale();
  opacityScale("tier1", ["a"], "0.3", "level");
  opacityScale("tier2", ["dim"], "{level.a}", "see");
  addTokens("tier2", "color", ["x"], "fill");
  setOk("tier2", "fill.x", "oklch(from {blue.500} l c h / {see.dim})");
  assert.equal(alphaOf("tier2", "fill.x"), 0.3);
  assert.equal(
    set("tier1", "blue.900", "oklch(from {blue.500} l c h / {see.dim})").error,
    "Takes its opacity from see.dim, which isn't in Tier 1.",
  );
});

test("an opacity token that is missing, of another type, out of range or in both tiers is refused", () => {
  blueScale();
  opacityScale("tier1", ["scrim", "big"]);
  setOk("tier1", "opacity.big", "40");
  addTokens("tier2", "number", ["scrim"], "opacity");
  addTokens("tier2", "color", ["x"], "fill");
  setOk("tier2", "fill.x", { calculateFrom: "blue.500" });
  const refused = (alpha) => set("tier2", "fill.x", { alpha }).error;
  assert.equal(refused("{opacity.nope}"), "Takes its opacity from opacity.nope, which isn't in Tier 1 or Tier 2.");
  assert.equal(refused("{blue.500}"), "Takes its opacity from blue.500, which is a color, not a number.");
  assert.equal(refused("{opacity.big}"), "Takes its opacity from opacity.big, which is 40. An opacity goes from 0 to 1.");
  assert.match(refused("{opacity.scrim}"), /^Takes its opacity from opacity.scrim, which is a name in both tiers\./);
  assert.equal(stored("tier2", "fill.x"), "oklch(from {blue.500} l c h)");
});

test("an opacity token that goes wrong later, or has no value, flags the color", () => {
  blueScale();
  opacityScale();
  setOk("tier1", "blue.900", "oklch(from {blue.500} l c h / {opacity.faint})");
  let t = row("tier1", "blue.900");
  assert.deepEqual(t.waiting, [{ path: "", target: "opacity.faint", part: "alpha" }]);
  assert.equal(t.status, "flagged");
  assert.equal(t.resolved, undefined);
  setOk("tier1", "opacity.faint", "-0.5");
  t = row("tier1", "blue.900");
  assert.equal(t.errors[0].part, "alpha");
  assert.match(t.errors[0].message, /which is -0.5/);
  assert.equal(t.status, "flagged");
});

test("a circle of opacity tokens, from a file, is an error on the color", () => {
  blueScale();
  opacityScale();
  open({
    tier1: entries({
      "blue.500": "#3366ff",
      "blue.900": "oklch(from {blue.500} l c h / {opacity.scrim})",
      "opacity.scrim": "{opacity.faint}",
      "opacity.faint": "{opacity.scrim}",
    }),
    tier2: {},
  });
  assert.match(messages("tier1", "blue.900")[0], /Circular reference: opacity.scrim → opacity.faint → opacity.scrim/);
});

test("a problem with one token's opacity isn't put on the opacity of a color calculated from it", () => {
  blueScale();
  opacityScale();
  setOk("tier1", "blue.900", "oklch(from {blue.500} l c h / {opacity.faint})");
  setOk("tier1", "blue.100", "oklch(from {blue.900} l c h / 50%)");
  assert.deepEqual(row("tier1", "blue.100").waiting, [{ path: "", target: "opacity.faint" }]);
});

test("when the base and the opacity token are both gone, each can be put right on its own", () => {
  blueScale();
  opacityScale();
  open({ tier1: entries({ "opacity.scrim": 0.4, "blue.900": "oklch(from {gone.a} l c h / {gone.b})" }), tier2: {} });
  setOk("tier1", "blue.500", "oklch(0.6 0.2 264)");
  assert.equal(messages("tier1", "blue.900").length, 2);
  assert.match(set("tier1", "blue.900", { alpha: "{gone.c}" }).error, /opacity from gone.c/);
  setOk("tier1", "blue.900", { alpha: "{opacity.scrim}" });
  setOk("tier1", "blue.900", { calculateFrom: "blue.500" });
  assert.equal(alphaOf("tier1", "blue.900"), 0.4);
  assert.deepEqual(messages("tier1", "blue.900"), []);
});

test("a row ends with the opacity, and shortens both names to their last two parts", () => {
  blueScale();
  const text = (css) => values.valueText("color", css, true);
  assert.equal(text("oklch(from {m.color.blue.500} calc(l - 0.1) c h / 50%)"), "{blue.500}  L −0.1  50%");
  assert.equal(text("oklch(from {m.color.blue.900} l c h / {m.opacity.scrim})"), "{blue.900}  {opacity.scrim}");
  // Inside a composite value there is room only for the last part.
  const shadow = { color: "oklch(from {m.color.blue.900} l c h / {m.opacity.scrim})", blur: { value: 2, unit: "px" } };
  assert.equal(values.valueText("shadow", shadow, true), "900  scrim · 2px");
});

test("shadow, border and gradient stop colors take an opacity too, and its errors say which part", () => {
  blueScale();
  opacityScale();
  addTokens("tier2", "shadow", ["a"], "shadow");
  addTokens("tier2", "border", ["a"], "border");
  addTokens("tier2", "gradient", ["a"], "gradient");
  values.addGradientStop("gradient.a");
  for (const [name, path] of [["shadow.a", "color"], ["border.a", "color"], ["gradient.a", "0.color"]]) {
    setOk("tier2", name, { calculateFrom: "blue.500" }, path);
    setOk("tier2", name, { alpha: "40%" }, path);
    setOk("tier2", name, { alpha: "{opacity.scrim}" }, path);
    assert.equal(field("tier2", name, path).calculation.opacityToken, "opacity.scrim");
    const at = () => path.split(".").reduce((v, k) => v?.[k], row("tier2", name).resolved);
    assert.equal(at().alpha, 0.4, name);
    setOk("tier2", name, { alpha: "{opacity.faint}" }, path);
    assert.deepEqual(row("tier2", name).waiting, [{ path, target: "opacity.faint", part: "alpha" }]);
  }
});

test("a raw color's opacity stays a plain percent", () => {
  blueScale();
  opacityScale();
  assert.match(set("tier1", "blue.500", { alpha: "{opacity.scrim}" }).error, /0% to 100%/);
  assert.ok(set("tier1", "blue.500", "oklch(0.5 0.1 200 / {opacity.scrim})").error);
  addTokens("tier2", "color", ["x"], "fill");
  assert.ok(set("tier2", "fill.x", { alpha: "50%" }).error);
});

test("renaming an opacity token renames it in the calculations that use it", () => {
  blueScale();
  opacityScale();
  addTokens("tier2", "color", ["x"], "fill");
  setOk("tier2", "fill.x", "oklch(from {blue.500} l c h / {opacity.scrim})");
  naming.switchTier("tier1");
  naming.renameCategory(categoryOf("tier1", "opacity").id, "alpha");
  assert.equal(stored("tier2", "fill.x"), "oklch(from {blue.500} l c h / {alpha.scrim})");
  assert.equal(alphaOf("tier2", "fill.x"), 0.4);
});

test("a decision record's How names the opacity token, and the opacity token what uses it", () => {
  blueScale();
  opacityScale();
  setOk("tier1", "blue.900", "oklch(from {blue.500} l c h / {opacity.scrim})");
  assert.match(values.decisionRecord("blue.900").answers.how.text, /Calculated from \{blue.500\} and \{opacity.scrim\}\./);
  assert.match(values.decisionRecord("opacity.scrim").answers.how.text, /Used by 1 token: blue.900\./);
});

test("the opacity list has only number tokens, from the tiers a calculation can use", () => {
  blueScale();
  opacityScale();
  addTokens("tier2", "number", ["dim", "scrim"], "see");
  addTokens("tier2", "color", ["x"], "fill");
  const list = (tier, name, query) => {
    naming.switchTier(tier);
    return values.opacityTargets(name, query).map((t) => [t.tier, t.name]);
  };
  assert.deepEqual(list("tier1", "blue.900"), [["tier1", "opacity.scrim"], ["tier1", "opacity.faint"]]);
  assert.deepEqual(list("tier2", "fill.x"), [
    ["tier1", "opacity.scrim"],
    ["tier1", "opacity.faint"],
    ["tier2", "see.dim"],
    ["tier2", "see.scrim"],
  ]);
  assert.deepEqual(list("tier2", "fill.x", "dim"), [["tier2", "see.dim"]]);
});

test("the opacity list has likely opacities first, then empty tokens, then the rest", () => {
  blueScale();
  addTokens("tier1", "number", ["10", "20"], "zindex");
  addTokens("tier1", "number", ["empty", "strong", "scrim", "alias", "waits", "broken", "none", "full"], "opacity");
  addTokens("tier2", "color", ["x"], "fill");
  addTokens("tier2", "number", ["empty", "scrim"], "see");
  for (const [name, input] of Object.entries({
    "zindex.10": "10",
    "zindex.20": "20",
    "opacity.strong": "0.65",
    "opacity.scrim": "0.4",
    "opacity.alias": "{opacity.scrim}",
    "opacity.waits": "{opacity.empty}",
    "opacity.none": "0",
    "opacity.full": "1",
  }))
    setOk("tier1", name, input);
  setOk("tier2", "see.scrim", "{opacity.alias}");
  const project = clone(naming.serializeProject().values);
  project.tier1["opacity.broken"] = { value: "{opacity.gone}" };
  open(project);

  const list = (query) => values.opacityTargets("fill.x", query).map((t) => t.name);
  naming.switchTier("tier2");
  const all = [
    ...["opacity.strong", "opacity.scrim", "opacity.alias", "opacity.none", "opacity.full", "see.scrim"],
    ...["opacity.empty", "opacity.waits", "see.empty"],
    ...["zindex.10", "zindex.20", "opacity.broken"],
  ];
  assert.deepEqual(list(), all);
  // Searching keeps the order.
  assert.deepEqual(list("n"), all.filter((name) => name.includes("n")));
  assert.deepEqual(list("empty"), ["opacity.empty", "see.empty"]);

  // The other lists keep the project's order.
  assert.deepEqual(values.aliasTargets("number").map((t) => t.name).slice(0, 4), ["zindex.10", "zindex.20", "opacity.empty", "opacity.strong"]);
  assert.deepEqual(values.calculationBases("fill.x").map((t) => t.name), ["blue.100", "blue.500", "blue.900"]);
});

/* ── Editing the CSS as text ─────────────────────────── */

test("a calculation's CSS can be changed as text, and is refused with the usual messages", () => {
  blueScale();
  addTokens("tier2", "color", ["x"], "fill");
  setOk("tier2", "fill.x", { calculateFrom: "blue.500" });
  setOk("tier1", "blue.900", { calculateFrom: "blue.500" });
  for (const [tier, name] of [["tier1", "blue.900"], ["tier2", "fill.x"]]) {
    setOk(tier, name, "oklch(from {blue.500}\n  calc(l - 0.2) c h / 0.5)");
    const saved = "oklch(from {blue.500} calc(l - 0.2) c h / 50%)";
    assert.equal(stored(tier, name), saved);
    assert.match(set(tier, name, "oklch(from {blue.500} calc(l * 2) c h)").error, /lightness, chroma or hue/);
    assert.match(set(tier, name, "oklch(from {blue.nope} l c h)").error, /which isn't in Tier 1/);
    assert.match(set(tier, name, `oklch(from {${name}} l c h)`).error, /Circular reference/);
    assert.equal(stored(tier, name), saved);
  }
  assert.match(set("tier2", "fill.x", "oklch(0.5 0.1 100)").error, /Raw values belong in Tier 1/);
  setOk("tier1", "blue.900", "oklch(0.5 0.1 100)");
});

/* ── What is shown ───────────────────────────────────── */

test("a worked-out color is shown rounded, and kept as precise as it was", () => {
  blueScale("oklch(0.6123 0.13266 264.27)");
  setOk("tier1", "blue.900", "oklch(from {blue.500} l c h / 33.33%)");
  const t = row("tier1", "blue.900");
  assert.equal(color.roundedText(t.resolved), "oklch(0.612 0.133 264.3 / 33.3%)");
  assert.deepEqual(t.resolved.components, [0.6123, 0.13266, 264.27]);
  setOk("tier1", "blue.900", "oklch(from {blue.500} 0.3 0.1 359.98)");
  assert.equal(color.roundedText(row("tier1", "blue.900").resolved), "oklch(0.3 0.1 0)");
});
