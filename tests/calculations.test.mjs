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
  assert.match(set("tier1", "blue.900", "oklch(from {blue.500} l c h / 150%)").error, /opacity/);
  assert.match(set("tier1", "blue.900", "oklch(from { } l c h)").error, /between the braces/);
  assert.equal(stored("tier1", "blue.900"), "oklch(from {blue.500} l c h)");
});

test("only colors can be calculated", () => {
  addTokens("tier1", "dimension", ["a", "b"], "space");
  setOk("tier1", "space.a", "16px");
  assert.match(set("tier1", "space.b", "oklch(from {space.a} l c h)").error, /Only colors/);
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
  assert.equal(text("oklch(from {blue.500} calc(l + 0.29) c calc(h - 30) / 50%)"), "{blue.500}  L +0.29  H −30  / 50%");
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
