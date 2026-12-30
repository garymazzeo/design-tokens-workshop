// Tests for colors mixed from two others with color-mix(). All through the
// values model, as the values page uses it. The expected colors are what
// Chrome, Safari's engine and Firefox work out for the same CSS.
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

// A category of one type with a token per step, in the given tier.
function addTokens(tier, name, type, steps) {
  naming.switchTier(tier);
  naming.addCategory(name, type);
  const { axes, categories } = naming.serializeProject().tiers[tier];
  const c = categories.find((x) => x.name === name);
  const axis = axes.at(-1).id;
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

// What a token leads to, as [components, alpha], or with its hue left out when
// it is a gray's.
const result = (tier, name) => {
  const { colorSpace, components, alpha, hex } = row(tier, name).resolved;
  assert.equal(colorSpace, "oklch");
  assert.match(hex, /^#[0-9a-f]{6}$/);
  return alpha === undefined ? components : [...components, alpha];
};
const near = (actual, expected, message) => {
  assert.equal(actual.length, expected.length, message);
  const slack = [0.0002, 0.0002, 0.05, 0.0002];
  actual.forEach((n, i) => assert.ok(Math.abs(n - expected[i]) <= slack[i], `${message}: ${actual} is not ${expected}`));
};

// Two colors to mix, with one to put the mix in, in both tiers.
function colors() {
  addTokens("tier1", "blue", "color", ["500", "mix", "other"]);
  addTokens("tier1", "gray", "color", ["50", "500", "empty"]);
  addTokens("tier1", "space", "dimension", ["a"]);
  addTokens("tier2", "surface", "color", ["brand", "tint", "hover"]);
  setOk("tier1", "blue.500", "oklch(0.6 0.2 264)");
  setOk("tier1", "gray.50", "oklch(0.97 0.01 90)");
}
const mixed = (css, message = css) => {
  setOk("tier1", "blue.mix", css);
  return result("tier1", "blue.mix", message);
};

/* ── Reading and working out ─────────────────────────── */

test("a mix is kept as its CSS, and works out to a color in OKLCH with a hex fallback", () => {
  colors();
  // oklab(0.896 -0.00418113 -0.0317809) in browsers
  near(mixed("color-mix(in oklab, {blue.500} 20%, {gray.50})"), [0.896, 0.03205, 262.51], "oklab");
  assert.equal(stored("tier1", "blue.mix"), "color-mix(in oklab, {blue.500} 20%, {gray.50})");
  const t = row("tier1", "blue.mix");
  assert.deepEqual([t.status, t.filled, t.errors], ["calculated", true, []]);
});

test("each space gives its own result", () => {
  colors();
  setOk("tier1", "blue.other", "oklch(0.8 0.1 20)");
  near(mixed("color-mix(in oklch, {blue.500}, {blue.other})"), [0.7, 0.15, 322], "oklch");
  near(mixed("color-mix(in oklab, {blue.500}, {blue.other})"), [0.7, 0.09009, 293.92], "oklab");
  setOk("tier1", "blue.other", "oklch(0.8 0.3 150)");
  near(mixed("color-mix(in srgb, {blue.500}, {blue.other})"), [0.6797, 0.1302, 177.08], "srgb");
});

test("percentages can be on either color, both or neither, before or after it", () => {
  colors();
  const cases = [
    ["{blue.500}, {gray.50}", "{blue.500}, {gray.50}", 0.785],
    ["{blue.500} 20%, {gray.50}", "{blue.500} 20%, {gray.50}", 0.896],
    ["{blue.500}, {gray.50} 80%", "{blue.500}, {gray.50} 80%", 0.896],
    ["20% {blue.500}, {gray.50}", "{blue.500} 20%, {gray.50}", 0.896],
    ["{blue.500} 20%, {gray.50} 80%", "{blue.500} 20%, {gray.50} 80%", 0.896],
    ["{blue.500} 80%, {gray.50} 80%", "{blue.500} 80%, {gray.50} 80%", 0.785],
    ["{blue.500}12.5%,{gray.50}", "{blue.500} 12.5%, {gray.50}", 0.9238],
    ["{blue.500} 0%, {gray.50}", "{blue.500} 0%, {gray.50}", 0.97],
    ["{blue.500} 100%, {gray.50}", "{blue.500} 100%, {gray.50}", 0.6],
  ];
  for (const [typed, saved, lightness] of cases) {
    const found = mixed(`  COLOR-MIX( in  OKLAB ,${typed} ) `);
    assert.equal(stored("tier1", "blue.mix"), `color-mix(in oklab, ${saved})`, typed);
    assert.ok(Math.abs(found[0] - lightness) < 0.0002, `${typed}: ${found}`);
    assert.equal(found.length, 3, `${typed} is opaque`);
  }
});

test("see-through colors count for less, and percentages under 100 in all make the result see-through", () => {
  colors();
  // oklab(0.846667 -0.00696856 -0.0596348 / 0.6)
  near(mixed("color-mix(in oklab, {blue.500} 20%, {gray.50} 40%)"), [0.8467, 0.06004, 263.33, 0.6], "60% in all");
  near(mixed("color-mix(in oklab, {blue.500}, transparent)"), [0.6, 0.2, 264, 0.5], "transparent");
  near(mixed("color-mix(in oklch, {blue.500} 30%, transparent)"), [0.6, 0.2, 264, 0.3], "transparent in oklch");
  setOk("tier1", "blue.500", "oklch(0.6 0.2 264 / 0.5)");
  // oklab(0.928889 -0.00232285 -0.0132116 / 0.9)
  near(mixed("color-mix(in oklab, {blue.500} 20%, {gray.50})"), [0.9289, 0.01341, 260.03, 0.9], "a see-through token");
  setOk("tier1", "blue.500", "oklch(0.6 0.2 264 / 0)");
  near(mixed("color-mix(in oklab, {blue.500}, transparent)"), [0, 0, 0, 0], "nothing to see");
});

test("hues go the shorter way around", () => {
  colors();
  const between = (a, b) => {
    setOk("tier1", "blue.500", `oklch(0.6 0.2 ${a})`);
    setOk("tier1", "blue.other", `oklch(0.6 0.2 ${b})`);
    return mixed("color-mix(in oklch, {blue.500}, {blue.other})")[2];
  };
  assert.deepEqual([between(350, 20), between(20, 350), between(10, 190), between(190, 10)], [5, 5, 100, 100]);
});

// The CSS file says oklch(0.97 0 0), so the live color has that hue too.
test("a gray has no hue to mix unless it is written in the space of the mix", () => {
  colors();
  near(mixed("color-mix(in oklch, {blue.500}, white)"), [0.8, 0.1, 264], "white");
  setOk("tier1", "gray.50", "oklch(0.97 0 0)");
  near(mixed("color-mix(in oklch, {blue.500}, {gray.50})"), [0.785, 0.1, 312], "written in oklch");
  setOk("tier1", "gray.50", "oklch(0.97 0 none)");
  near(mixed("color-mix(in oklch, {blue.500}, {gray.50})"), [0.785, 0.1, 264], "written with no hue");
  setOk("tier1", "gray.50", "oklch(0.97 0 0)");
  setOk("tier1", "gray.500", "color-mix(in oklab, {gray.50}, white)");
  near(mixed("color-mix(in oklch, {blue.500}, {gray.500})"), [0.7925, 0.1, 264], "a mix made in oklab");
});

test("in Tier 1 the other color can be raw: a name, a hex color or a CSS color", () => {
  colors();
  const cases = [
    ["White", "white", 0.8],
    ["rebeccapurple", "rebeccapurple", 0.5202],
    ["#FFF", "#fff", 0.8],
    ["oklch(0.8, 0.1, 20)", "oklch(0.8 0.1 20)", 0.7],
    ["hsl(0 0% 100%)", "hsl(0 0% 100%)", 0.8],
    ["color(srgb 1 1 1)", "color(srgb 1 1 1)", 0.8],
  ];
  for (const [typed, saved, lightness] of cases) {
    const found = mixed(`color-mix(in oklab, ${typed} 50%, {blue.500})`);
    assert.equal(stored("tier1", "blue.mix"), `color-mix(in oklab, ${saved} 50%, {blue.500})`);
    assert.ok(Math.abs(found[0] - lightness) < 0.0003, `${typed}: ${found}`);
  }
  assert.equal(mixed("color-mix(in oklab, {blue.500}, #ffffff80)").length, 4, "with an opacity");
  assert.equal(mixed("color-mix(in oklab, {blue.500}, oklch(0.5 0.1 20 / 50%))")[3], 0.75);
});

/* ── What is refused ─────────────────────────────────── */

test("what can't be read is refused with why, and the saved value kept", () => {
  colors();
  mixed("color-mix(in oklab, {blue.500}, {gray.50})");
  const cases = [
    ["color-mix({blue.500}, {gray.50})", /in oklab, in oklch or in srgb/],
    ["color-mix(in hsl, {blue.500}, {gray.50})", /in oklab, in oklch or in srgb/],
    ["color-mix(in oklch longer hue, {blue.500}, {gray.50})", /in oklab, in oklch or in srgb/],
    ["color-mix(in oklab, {blue.500})", /two colors/],
    ["color-mix(in oklab, {blue.500}, {gray.50}, white)", /two colors/],
    ["color-mix(in oklab, {blue.500}, )", /two colors/],
    ["color-mix(in oklab, {blue.500}, {gray.50}", /isn't finished/],
    ["color-mix(in oklab, {blue.500} 120%, {gray.50})", /0% to 100%/],
    ["color-mix(in oklab, {blue.500} -5%, {gray.50})", /0% to 100%/],
    ["color-mix(in oklab, {blue.500} 20, {gray.50})", /0% to 100%/],
    ["color-mix(in oklab, 10% {blue.500} 20%, {gray.50})", /0% to 100%/],
    ["color-mix(in oklab, {blue.500} calc(10% + 5%), {gray.50})", /0% to 100%/],
    ["color-mix(in oklab, {blue.500} 0%, {gray.50} 0%)", /can't both be 0%/],
    ["color-mix(in oklab, { }, {gray.50})", /between the braces/],
    ["color-mix(in oklab, {blue.500}, whitish)", /“whitish” isn't a color/],
    ["color-mix(in oklab, {blue.500}, fff)", /“fff” isn't a color/],
    ["color-mix(in oklab, {blue.500}, currentColor)", /depends on the element/],
    ["color-mix(in oklab, red, blue)", /at least one token/],
  ];
  for (const [typed, message] of cases) assert.match(set("tier1", "blue.mix", typed).error ?? "", message, typed);
  assert.equal(stored("tier1", "blue.mix"), "color-mix(in oklab, {blue.500}, {gray.50})");
});

test("only a color can be mixed", () => {
  colors();
  addTokens("tier1", "weight", "fontWeight", ["a"]);
  assert.ok(set("tier1", "space.a", "color-mix(in oklab, {blue.500}, white)").error);
  assert.match(set("tier1", "weight.a", "color-mix(in oklab, {blue.500}, white)").error, /^Only colors, sizes/);
});

test("one color calculation can't be inside another, but it can use another's token", () => {
  colors();
  for (const typed of [
    "color-mix(in oklab, color-mix(in oklab, {blue.500}, white), {gray.50})",
    "color-mix(in oklab, oklch(from {blue.500} calc(l - 0.1) c h) 20%, {gray.50})",
    "oklch(from color-mix(in oklab, {blue.500}, {gray.50}) l c h)",
  ])
    assert.match(set("tier1", "blue.mix", typed).error, /can't be inside another\. Give the first its own token/, typed);
  setOk("tier1", "blue.other", "oklch(from {blue.500} calc(l - 0.1) c h)");
  near(mixed("color-mix(in oklch, {blue.other}, {blue.500})"), [0.55, 0.2, 264], "a mix of a calculated color");
  setOk("tier2", "surface.tint", "oklch(from {blue.mix} calc(l + 0.1) c h / 50%)");
  near(result("tier2", "surface.tint"), [0.65, 0.2, 264, 0.5], "a change to a mixed color");
});

/* ── Tiers, chains and circles ───────────────────────── */

test("a Tier 2 color mixed from a brand color and a neutral follows both", () => {
  colors();
  setOk("tier2", "surface.brand", "{blue.500}");
  setOk("tier2", "surface.tint", "color-mix(in oklch, {surface.brand}, {gray.50})");
  near(result("tier2", "surface.tint"), [0.785, 0.105, 177], "both tiers");
  setOk("tier1", "gray.50", "oklch(0.8 0.1 264)");
  near(result("tier2", "surface.tint"), [0.7, 0.15, 264], "the neutral changed");
  setOk("tier1", "blue.500", "oklch(0.4 0.1 264)");
  near(result("tier2", "surface.tint"), [0.6, 0.1, 264], "the brand color changed");
});

test("a raw color in a mix is refused in Tier 2, with the reason", () => {
  colors();
  assert.equal(
    set("tier2", "surface.tint", "color-mix(in oklab, {blue.500} 20%, white)").error,
    "white is a raw color, which belongs in Tier 1. In Tier 2, both colors in a mix have to be tokens.",
  );
  assert.match(set("tier2", "surface.tint", "color-mix(in oklab, #fff, {blue.500})").error, /^#fff is a raw color/);
  open({ tier1: entries({ "blue.500": "#3366ff" }), tier2: entries({ "surface.tint": "color-mix(in oklab, {blue.500}, white)" }) });
  assert.match(messages("tier2", "surface.tint")[0], /^white is a raw color/, "from a file");
  assert.equal(values.exportCss().css, null);
});

test("missing tokens, wrong types and names in both tiers say which color, and empty ones are waited for", () => {
  colors();
  const mix = (a, b) => `color-mix(in oklab, {${a}}, {${b}})`;
  assert.equal(set("tier1", "blue.mix", mix("blue.500", "blue.nope")).error, "Calculated from blue.nope, which isn't in Tier 1.");
  assert.equal(set("tier1", "blue.mix", mix("space.a", "blue.500")).error, "Calculated from space.a, which is a dimension, not a color.");
  assert.match(set("tier1", "blue.mix", mix("blue.500", "surface.tint")).error, /surface\.tint, which isn't in Tier 1/);
  setOk("tier1", "blue.mix", mix("blue.500", "gray.empty"));
  assert.deepEqual(row("tier1", "blue.mix").waiting, [{ path: "", target: "gray.empty" }]);
  assert.equal(row("tier1", "blue.mix").status, "flagged");
  addTokens("tier2", "blue", "color", ["500"]);
  assert.match(set("tier2", "surface.tint", mix("gray.50", "blue.500")).error, /blue\.500, which is a name in both tiers/);
  open({ tier1: entries({ "blue.mix": mix("blue.a", "blue.b") }), tier2: {} });
  assert.deepEqual(messages("tier1", "blue.mix"), ["Calculated from blue.a, which isn't in Tier 1.", "Calculated from blue.b, which isn't in Tier 1."]);
});

test("a circle through either color is refused, when typed and when chosen from the list", () => {
  colors();
  assert.match(set("tier1", "blue.mix", "color-mix(in oklab, {blue.500}, {blue.mix})").error, /Circular reference: blue\.mix → blue\.mix/);
  setOk("tier1", "blue.mix", "color-mix(in oklab, {blue.other}, {blue.500})");
  assert.match(set("tier1", "blue.other", "color-mix(in oklab, white, {blue.mix})").error, /Circular reference: blue\.other → blue\.mix → blue\.other/);
  assert.match(values.calculationTargetProblem("color", "blue.other", "blue.mix"), /Circular reference/);
  assert.equal(values.calculationTargetProblem("color", "blue.other", "blue.500"), null);
  assert.equal(values.calculationTargetProblem("color", null, "blue.mix"), null, "for many tokens at once");
});

test("a mix of a mix starts from its color before rounding", () => {
  addTokens("tier1", "step", "color", Array.from({ length: 13 }, (_, i) => `s${i}`));
  setOk("tier1", "step.s0", "oklch(0.61234 0.21234 264.123)");
  for (let i = 1; i < 13; i++) setOk("tier1", `step.s${i}`, `color-mix(in oklab, {step.s${i - 1}} 90%, white)`);
  // What is left of the first color after 12 steps.
  const left = 0.9 ** 12;
  assert.equal(result("tier1", "step.s12")[1], Number((0.21234 * left).toFixed(5)));
});

/* ── Editing ─────────────────────────────────────────── */

test("a preview gives the color while typing, and saves nothing", () => {
  colors();
  naming.switchTier("tier1");
  const found = values.previewCalculation("blue.mix", "color-mix(in oklch, {blue.500}, white)");
  assert.deepEqual(found.color.components, [0.8, 0.1, 264]);
  assert.match(found.text, /^oklch\(0\.8 0\.1 264\)$/);
  assert.match(values.previewCalculation("blue.mix", "color-mix(in oklch, {blue.500}, whi").error, /isn't finished/);
  assert.deepEqual(values.previewCalculation("blue.mix", "color-mix(in oklch, {blue.500}, {gray.empty})"), { waiting: "gray.empty" });
  for (const typed of ["", "#3366ff", "{blue.500}", "color"]) assert.equal(values.previewCalculation("blue.mix", typed), null, typed);
  assert.equal(stored("tier1", "blue.mix"), undefined);
});

test("a mix is edited as text: it has no boxes, and a new base starts a calculation again", () => {
  colors();
  const css = "color-mix(in oklab, {blue.500} 20%, {gray.50})";
  setOk("tier1", "blue.mix", css);
  const [field] = values.valueFields("color", stored("tier1", "blue.mix"));
  assert.deepEqual([field.text, field.calculated, field.calculation], [css, true, { base: null, css, isMix: true }]);
  assert.match(set("tier1", "blue.mix", { lightness: "0.1" }).error, /Calculate from a color first/);
  assert.match(set("tier1", "blue.mix", { alpha: "50%" }).error, /Calculate from a color first/);
  setOk("tier1", "blue.mix", { calculateFrom: "gray.50" });
  assert.equal(stored("tier1", "blue.mix"), "oklch(from {gray.50} l c h)");
  values.undoValueChange();
  assert.equal(stored("tier1", "blue.mix"), css);
});

test("a row shows a mix without its space, and with short names", () => {
  assert.equal(values.valueText("color", "color-mix(in oklab, {m.color.blue.500} 20%, {m.color.gray.50})", true), "{blue.500} 20% + {gray.50}");
  assert.equal(values.valueText("color", "color-mix(in oklab, {blue.500}, white 10%)", true), "{blue.500} + white 10%");
  const border = { width: { value: 1, unit: "px" }, style: "solid", color: "color-mix(in oklab, {blue.500}, {gray.50})" };
  assert.equal(values.valueText("border", border, true), "500 + 50 · 1px · solid");
});

test("the color of a border, a shadow and a gradient stop can be mixed, and applied to many tokens", () => {
  colors();
  const mix = "color-mix(in oklch, {blue.500}, white)";
  addTokens("tier1", "line", "border", ["a", "b"]);
  addTokens("tier1", "lift", "shadow", ["a"]);
  addTokens("tier1", "fade", "gradient", ["a"]);
  setOk("tier1", "line.a", mix, "color");
  near(row("tier1", "line.a").resolved.color.components, [0.8, 0.1, 264], "border");
  setOk("tier1", "lift.a", "#000", "color");
  assert.deepEqual(values.addShadowLayer("lift.a"), {});
  setOk("tier1", "lift.a", mix, "1.color");
  near(row("tier1", "lift.a").resolved[1].color.components, [0.8, 0.1, 264], "shadow");
  assert.deepEqual(values.addGradientStop("fade.a"), {});
  setOk("tier1", "fade.a", mix, "0.color");
  near(row("tier1", "fade.a").resolved[0].color.components, [0.8, 0.1, 264], "gradient stop");
  assert.match(set("tier1", "line.a", "color-mix(in oklab, {gray.no}, white)", "color").error, /gray\.no, which isn't/);

  near(values.previewAppliedCalculation("border", mix, "color").color.components, [0.8, 0.1, 264], "preview");
  const { changes } = values.applyToTokens(["line.a", "line.b"], { kind: "value", type: "border", parts: { color: mix } });
  assert.deepEqual(changes, ["line.b"], "a already has it");
  assert.equal(stored("tier1", "line.b").color, mix);
  const { skipped } = values.applyToTokens(["blue.mix", "blue.other"], { kind: "value", type: "color", parts: { "": "color-mix(in oklab, {blue.other}, white)" } });
  assert.deepEqual(skipped.map((s) => s.name), ["blue.other"]);
});

/* ── Everywhere else a value goes ────────────────────── */

test("renames, the How answer and unattached values know a mix", () => {
  colors();
  setOk("tier2", "surface.tint", "color-mix(in oklab, {blue.500} 20%, {gray.50})");
  assert.match(values.decisionRecord("surface.tint").answers.how.text, /^Calculated from \{blue\.500\} and \{gray\.50\}\./);
  naming.switchTier("tier1");
  assert.match(values.decisionRecord("gray.50").answers.how.text, /^Used by 1 token: surface\.tint\./);
  const { axes, categories } = naming.serializeProject().tiers.tier1;
  const c = categories.find((x) => x.name === "gray");
  naming.renameGroupValue(c.id, axes.at(-1).id, c.values[axes.at(-1).id].groups[0].id, 0, "base");
  assert.equal(stored("tier2", "surface.tint"), "color-mix(in oklab, {blue.500} 20%, {gray.base})");
  open({ tier1: entries({ "blue.500": "#3366ff", "old.a": "color-mix(in oklab, {blue.500}, white)" }), tier2: {} });
  naming.switchTier("tier1");
  assert.equal(values.unattachedList().values[0].type, "color");
});

test("both exports have the mix, and an import gives it back", () => {
  colors();
  addTokens("tier2", "edge", "border", ["thin"]);
  addTokens("tier1", "size", "dimension", ["thin"]);
  setOk("tier1", "size.thin", "1px");
  setOk("tier1", "blue.mix", "20% {blue.500}, white".replace(/^/, "color-mix(in srgb, ").concat(")"));
  setOk("tier2", "surface.tint", "color-mix(in oklab, {blue.mix}, {gray.50} 30%)");
  setOk("tier2", "edge.thin", "{size.thin}", "width");
  setOk("tier2", "edge.thin", "solid", "style");
  setOk("tier2", "edge.thin", "color-mix(in oklch, {surface.tint}, {gray.50})", "color");

  const { css, problems } = values.exportCss();
  assert.deepEqual(problems, []);
  assert.ok(css.includes("  --blue-mix: color-mix(in srgb, var(--blue-500) 20%, white);\n"));
  assert.ok(css.includes("  --surface-tint: color-mix(in oklab, var(--blue-mix), var(--gray-50) 30%);\n"));
  assert.ok(css.includes("  --edge-thin: var(--size-thin) solid color-mix(in oklch, var(--surface-tint), var(--gray-50));\n"));

  const { json } = values.exportTokens();
  const file = JSON.parse(json);
  const { $value, $extensions } = file.blue.mix;
  assert.deepEqual($value, row("tier1", "blue.mix").resolved);
  assert.deepEqual($extensions, { "design-tokens-workshop": { calculation: "color-mix(in srgb, {blue.500} 20%, white)" } });
  assert.deepEqual(file.edge.thin.$extensions["design-tokens-workshop"].calculation, { color: "color-mix(in oklch, {surface.tint}, {gray.50})" });

  const before = clone(naming.serializeProject().values);
  open({ tier1: {}, tier2: {} });
  values.importTokens(file);
  assert.deepEqual(clone(naming.serializeProject().values), before);
});

test("an import skips a mix its tier can't hold, with the reason", () => {
  colors();
  const calculation = "color-mix(in oklab, {blue.500}, white)";
  const $value = { colorSpace: "oklch", components: [0.8, 0.1, 264] };
  const { skipped } = values.importTokens({ surface: { tint: { $type: "color", $value, $extensions: { "design-tokens-workshop": { calculation } } } } });
  assert.match(skipped.find((s) => s.name === "surface.tint").reason, /white is a raw color/);
  assert.equal(stored("tier2", "surface.tint"), undefined);
});
