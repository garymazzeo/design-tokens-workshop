// Tests for sizes, durations and numbers calculated from other tokens. All
// through the values model, as the values page uses it, with a stand-in for the
// browser, which works the results out there.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cssMath } from "./css-math.mjs";

const require = createRequire(import.meta.url);
const naming = require("../tools/token-naming-model.js");
const values = require("../tools/token-values-model.js");
const clone = (v) => JSON.parse(JSON.stringify(v));
const px = (value) => ({ value, unit: "px" });
const rem = (value) => ({ value, unit: "rem" });
const ms = (value) => ({ value, unit: "ms" });

beforeEach(() => {
  naming.resetProject();
  values.clearValueHistory();
  values.setCalculator(cssMath);
});

// A category of one type with a token per step, in the given tier, which stays
// current.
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
const setParts = (tier, name, parts) => Object.entries(parts).forEach(([path, input]) => setOk(tier, name, input, path));
const row = (tier, name) => {
  naming.switchTier(tier);
  return values.valueList().flatMap((c) => c.tokens).find((t) => t.name === name);
};
const result = (tier, name) => row(tier, name).resolved;
const messages = (tier, name) => row(tier, name).errors.map((e) => e.message);
const open = (tier1, tier2 = {}) => {
  const entries = (map) => Object.fromEntries(Object.entries(map).map(([k, value]) => [k, { value }]));
  const project = { ...clone(naming.serializeProject()), values: { tier1: entries(tier1), tier2: entries(tier2) } };
  assert.equal(naming.loadProject(project), null);
};

/* ── Whole tokens ────────────────────────────────────── */

test("a spacing scale made from one base token follows it, on the page and in both exports", () => {
  addTokens("tier1", "space", "dimension", ["base", "md", "lg"]);
  setOk("tier1", "space.base", "4px");
  setOk("tier1", "space.md", "{space.base} * 2");
  setOk("tier1", "space.lg", "calc({space.md} + {space.base})");
  assert.equal(stored("tier1", "space.md"), "calc({space.base} * 2)");
  assert.deepEqual([result("tier1", "space.md"), result("tier1", "space.lg")], [px(8), px(12)]);
  assert.deepEqual([row("tier1", "space.md").status, row("tier1", "space.md").filled], ["calculated", true]);
  setOk("tier1", "space.base", "0.5rem");
  assert.deepEqual([result("tier1", "space.md"), result("tier1", "space.lg")], [rem(1), rem(1.5)]);
  const { space } = JSON.parse(values.exportTokens().json);
  assert.deepEqual(space.lg.$value, rem(1.5));
  assert.deepEqual(space.lg.$extensions, { "design-tokens-workshop": { calculation: "calc({space.md} + {space.base})" } });
  const { css } = values.exportCss();
  assert.match(css, /--space-base: 0\.5rem;\n  --space-md: calc\(var\(--space-base\) \* 2\);\n  --space-lg: calc\(var\(--space-md\) \+ var\(--space-base\)\);/);
});

test("a type scale works with pow()", () => {
  addTokens("tier1", "size", "dimension", ["base", "xl"]);
  addTokens("tier1", "ratio", "number", ["major"]);
  setOk("tier1", "size.base", "1rem");
  setOk("tier1", "ratio.major", "1.25");
  setOk("tier1", "size.xl", "calc({size.base} * pow({ratio.major}, 3))");
  assert.deepEqual(result("tier1", "size.xl"), rem(1.9531));
  setOk("tier1", "ratio.major", "1.5");
  assert.deepEqual(result("tier1", "size.xl"), rem(3.375));
});

/* ── Reading what was typed ──────────────────────────── */

// Tokens of each type that can be used, in Tier 1, and an empty one to set.
function tokens() {
  addTokens("tier1", "size", "dimension", ["px", "rem", "x", "empty"]);
  addTokens("tier1", "time", "duration", ["ms", "s", "x"]);
  addTokens("tier1", "num", "number", ["two", "half", "x"]);
  addTokens("tier1", "blue", "color", ["500"]);
  setOk("tier1", "size.px", "10px");
  setOk("tier1", "size.rem", "2rem");
  setOk("tier1", "time.ms", "150ms");
  setOk("tier1", "time.s", "0.2s");
  setOk("tier1", "num.two", "2");
  setOk("tier1", "num.half", "0.5");
  setOk("tier1", "blue.500", "#3366ff");
}

test("each function and way of writing is read, saved as tidy CSS and worked out", () => {
  tokens();
  const cases = [
    ["{size.px}*2", "calc({size.px} * 2)", px(20)],
    ["  CALC( { size.px }  *  2 ) ", "calc({size.px} * 2)", px(20)],
    ["{size.px}+{size.px}", "calc({size.px} + {size.px})", px(20)],
    ["{size.px} -4PX", "calc({size.px} - 4px)", px(6)],
    ["{size.px} − 4px", "calc({size.px} - 4px)", px(6)],
    ["{size.px} * -.5", "calc({size.px} * -0.5)", px(-5)],
    ["({size.px} + 2px) * 3", "calc(({size.px} + 2px) * 3)", px(36)],
    ["({size.px} + 2px)", "calc({size.px} + 2px)", px(12)],
    ["{size.px} / {num.two} / 2", "calc({size.px} / {num.two} / 2)", px(2.5)],
    ["min({size.px}, 8px)", "min({size.px}, 8px)", px(8)],
    ["max({size.px},8px,{size.px} * 3)", "max({size.px}, 8px, {size.px} * 3)", px(30)],
    ["clamp(12px, {size.px}, 20px)", "clamp(12px, {size.px}, 20px)", px(12)],
    ["round({size.px}, 4px)", "round({size.px}, 4px)", px(12)],
    ["round(Down, {size.px}, 4px)", "round(down, {size.px}, 4px)", px(8)],
    ["round(to-zero, {size.px} * -1, 4px)", "round(to-zero, {size.px} * -1, 4px)", px(-8)],
    ["{size.px} * pow(2, 3)", "calc({size.px} * pow(2, 3))", px(80)],
    ["calc({size.px} * calc(1 + 1))", "calc({size.px} * calc(1 + 1))", px(20)],
    ["{size.px} * 1e1", "calc({size.px} * 10)", px(100)],
  ];
  for (const [typed, saved, expected] of cases) {
    setOk("tier1", "size.x", typed);
    assert.equal(stored("tier1", "size.x"), saved, typed);
    assert.deepEqual(result("tier1", "size.x"), expected, typed);
    setOk("tier1", "size.x", saved);
    assert.equal(stored("tier1", "size.x"), saved, "saved text reads as the same");
  }
});

test("what can't be read is refused with why, and the saved value kept", () => {
  tokens();
  setOk("tier1", "size.x", "{size.px} * 2");
  const cases = [
    ["sin({size.px})", /^sin\(\) can't be used here\. A calculation can use calc\(\), min\(\), max\(\), clamp\(\), round\(\) and pow\(\)\.$/],
    ["minmax({size.px}, 2px)", /calc\(\), min\(\), max\(\), clamp\(\), round\(\) and pow\(\)/],
    ["4px * 2", /at least one token/],
    ["calc(4px + 2px)", /at least one token/],
    ["{ } * 2", /between the braces/],
    ["{size.px * 2", /brace on each side/],
    ["size.px * 2", /^size can't be used .* in braces/],
    ["{size.px} * pi", /^pi can't be used/],
    ["{size.px} *", /isn't finished/],
    ["{size.px} * * 2", /isn't finished/],
    ["{size.px} 2", /between two values/],
    ["{size.px}{size.px}", /between two values/],
    ["calc({size.px} * 2", /closing parenthesis/],
    ["{size.px} * 2)", /parenthesis too many/],
    ["{size.px}, 2px", /Commas/],
    ["-{size.px} * 2", /minus sign can only go before a number/],
    ["clamp({size.px}, 2px)", /three values/],
    ["pow({num.two})", /two numbers/],
    ["round({size.px})", /a value and the step/],
    ["calc({size.px}, 2px)", /one calculation/],
    ["min()", /isn't finished/],
  ];
  for (const [typed, message] of cases) assert.match(set("tier1", "size.x", typed).error ?? "", message, typed);
  assert.equal(stored("tier1", "size.x"), "calc({size.px} * 2)");
});

test("units that depend on the element or the screen are refused with the reason", () => {
  tokens();
  for (const unit of ["em", "%", "ch", "ex", "lh", "cqw", "cqmin"])
    assert.match(set("tier1", "size.x", `{size.px} + 2${unit}`).error, /depends on the element/, unit);
  for (const unit of ["vw", "vh", "vmin", "vmax", "svh", "lvw", "dvh"])
    assert.match(set("tier1", "size.x", `max({size.px}, 2${unit})`).error, /screen-size units .* aren't supported yet/, unit);
  assert.match(set("tier1", "size.x", "{size.px} + 2cm").error, /The units are px, rem, ms and s/);
});

test("Tier 1 takes px, rem, ms and s; Tier 2 only plain numbers", () => {
  tokens();
  addTokens("tier2", "gap", "dimension", ["card"]);
  addTokens("tier2", "wait", "duration", ["short"]);
  for (const [name, own, typed] of [["size.x", "gap.card", "{size.px} + 2px"], ["size.x", "gap.card", "{size.px} + 2rem"],
    ["time.x", "wait.short", "{time.ms} + 2ms"], ["time.x", "wait.short", "{time.ms} + 2s"]]) {
    setOk("tier1", name, typed);
    assert.match(set("tier2", own, typed).error, /belongs in Tier 1\. In Tier 2, a calculation can use tokens and plain numbers/, typed);
  }
  setOk("tier2", "gap.card", "{size.px} * 1.5");
  assert.deepEqual(result("tier2", "gap.card"), px(15));
  assert.match(set("tier2", "gap.card", "16px").error, /Raw values belong in Tier 1/);
});

/* ── Types ───────────────────────────────────────────── */

test("each type can use only its own kind of token and numbers", () => {
  tokens();
  const allowed = [
    ["size.x", "{size.px} * {num.two}", px(20)],
    ["size.x", "{num.two} * {size.px}", px(20)],
    ["time.x", "{time.ms} * {num.two}", ms(300)],
    ["num.x", "{num.two} + 1", 3],
    ["num.x", "pow({num.two}, {num.two}) / 3", 1.3333],
  ];
  for (const [name, typed, expected] of allowed) {
    setOk("tier1", name, typed);
    assert.deepEqual(result("tier1", name), expected, typed);
  }
  const refused = [
    ["size.x", "{time.ms} * 2", "Calculated from time.ms, which is a duration, not a dimension or number."],
    ["size.x", "{blue.500} * 2", "Calculated from blue.500, which is a color, not a dimension or number."],
    ["time.x", "{size.px} * 2", "Calculated from size.px, which is a dimension, not a duration or number."],
    ["num.x", "{size.px} * 2", "Calculated from size.px, which is a dimension, not a number."],
    ["size.x", "{size.px} + 2ms", "ms is for a duration, so it can't be used to calculate a size."],
    ["num.x", "{num.two} * 2px", "px is for a size, so it can't be used to calculate a number."],
    ["size.x", "{size.px} / {size.rem}", "A size can't be divided by a size, only by a number."],
    ["size.x", "2 / {size.px}", "A number can't be divided by a size, only by a number."],
    ["size.x", "{size.px} * {size.rem}", "A size can't be multiplied by a size. One of them has to be a number."],
    ["size.x", "{size.px} + 2", "A size and a number can't be added or subtracted."],
    ["size.x", "min({size.px}, {num.two})", "The values in min() must all be of one kind, not a size and a number."],
    ["size.x", "pow({size.px}, 2)", "pow() takes only numbers, not a size."],
    ["size.x", "{num.two} * 2", "This works out to a number, not a size."],
    ["size.x", "{size.empty} / {size.px}", "A size can't be divided by a size, only by a number."],
  ];
  for (const [name, typed, error] of refused) assert.deepEqual(set("tier1", name, typed), { error }, typed);
});

test("types with no calculations refuse one, and a font family can still have a comma", () => {
  addTokens("tier1", "weight", "fontWeight", ["a", "b"]);
  addTokens("tier1", "border", "border", ["a"]);
  addTokens("tier1", "words", "string", ["a"]);
  assert.match(set("tier1", "weight.b", "{weight.a} + 100").error, /^Only colors, sizes, durations and numbers/);
  assert.match(set("tier1", "border.a", "calc({weight.a} * 2)").error, /^Only colors, sizes, durations and numbers/);
  setOk("tier1", "words.a", "calc({weight.a} * 2)");
  assert.equal(row("tier1", "words.a").status, "raw");
});

/* ── The result ──────────────────────────────────────── */

test("a size is in rem only when every length is, through every token, and a duration in s likewise", () => {
  tokens();
  addTokens("tier1", "chain", "dimension", ["a", "b"]);
  const cases = [
    ["size.x", "{size.rem} * 2", rem(4)],
    ["size.x", "{size.rem} + 1rem", rem(3)],
    ["size.x", "{size.rem} + {size.px}", px(42)],
    ["size.x", "{size.rem} + 1px", px(33)],
    ["size.x", "min({size.rem}, {size.px})", px(10)],
    ["time.x", "{time.s} * 2", { value: 0.4, unit: "s" }],
    ["time.x", "{time.s} + {time.ms}", ms(350)],
    ["time.x", "{time.s} + 50ms", ms(250)],
  ];
  for (const [name, typed, expected] of cases) {
    setOk("tier1", name, typed);
    assert.deepEqual(result("tier1", name), expected, typed);
  }
  setOk("tier1", "chain.a", "{size.rem} + 0px");
  setOk("tier1", "chain.b", "{chain.a} + 1rem");
  assert.deepEqual(result("tier1", "chain.b"), px(48));
});

test("a result is rounded to four decimals, but not before another calculation uses it", () => {
  tokens();
  addTokens("tier1", "chain", "dimension", ["a", "b", "c"]);
  setOk("tier1", "chain.a", "{size.px} / 3");
  setOk("tier1", "chain.b", "{chain.a}");
  setOk("tier1", "chain.c", "{chain.b} * 3000");
  assert.deepEqual(result("tier1", "chain.a"), px(3.3333));
  assert.deepEqual(result("tier1", "chain.c"), px(10000));
  setOk("tier1", "size.x", "{size.px} * -0.0000001");
  assert.ok(Object.is(result("tier1", "size.x").value, 0), "never -0");
});

test("a calculation that gives no finite number, or that the browser can't read, is refused", () => {
  tokens();
  assert.match(set("tier1", "size.x", "{size.px} / 0").error, /finite number.*division by 0/);
  assert.match(set("tier1", "num.x", "pow({num.two}, 5000)").error, /finite number/);
  values.setCalculator(() => null);
  assert.match(set("tier1", "size.x", "{size.px} * 2").error, /This browser can't work this out/);
});

test("the browser is asked once for the same CSS, and only ever about px", () => {
  tokens();
  const asked = [];
  values.setCalculator((css) => (asked.push(css), cssMath(css)));
  setOk("tier1", "size.x", "{size.rem} + 1px");
  setOk("tier1", "time.x", "{time.s} * 2");
  setOk("tier1", "num.x", "{num.two} * 2");
  for (let i = 0; i < 3; i++) row("tier1", "size.x");
  assert.deepEqual(asked, ["calc(32px + 1px)", "calc(200px * 2)", "calc(calc(2 * 2) * 1px)"]);
});

test("a preview gives the result while typing, and saves nothing", () => {
  tokens();
  addTokens("tier1", "line", "border", ["thin"]);
  naming.switchTier("tier1");
  assert.deepEqual(values.previewCalculation("size.x", "{size.px} * 2"), { text: "20px" });
  assert.deepEqual(values.previewCalculation("line.thin", "{size.px} / 4", "width"), { text: "2.5px" });
  assert.match(values.previewCalculation("size.x", "{size.px} *").error, /isn't finished/);
  assert.match(values.previewCalculation("line.thin", "{size.px} * -1", "width").error, /0 or more/);
  assert.deepEqual(values.previewCalculation("size.x", "{size.empty} * 2"), { waiting: "size.empty" });
  for (const typed of ["", "12px", "{size.px}", "-4"]) assert.equal(values.previewCalculation("size.x", typed), null, typed);
  assert.equal(values.previewCalculation("blue.500", "{blue.500} * 2"), null);
  open({ "size.px": px(10), "size.empty": "calc({size.gone} * 2)" });
  naming.switchTier("tier1");
  const broken = "size.empty is calculated from size.gone, which isn't in Tier 1.";
  assert.deepEqual(values.previewCalculation("size.x", "{size.empty} * 2"), { error: broken }, "one a token further on has");
  assert.equal(stored("tier1", "size.x"), undefined);
  assert.equal(stored("tier1", "line.thin"), undefined);
});

/* ── Chains, circles and tiers ───────────────────────── */

test("missing tokens, tokens with no value and circles get the usual errors", () => {
  tokens();
  addTokens("tier1", "loop", "dimension", ["a", "b"]);
  assert.equal(set("tier1", "size.x", "{size.gone} * 2").error, "Calculated from size.gone, which isn't in Tier 1.");
  assert.equal(set("tier1", "size.x", "{size.x} * 2").error, "Circular reference: size.x → size.x.");
  setOk("tier1", "size.x", "{size.empty} * 2");
  assert.deepEqual(row("tier1", "size.x").waiting, [{ path: "", target: "size.empty" }]);
  assert.equal(row("tier1", "size.x").status, "flagged");
  setOk("tier1", "loop.a", "{size.px} * 2");
  setOk("tier1", "loop.b", "{loop.a} * 2");
  assert.equal(set("tier1", "loop.a", "{size.px} + {loop.b}").error, "Circular reference: loop.a → loop.b → loop.a.");
  open({ "loop.a": "calc({loop.b} * 2)", "loop.b": "{loop.a}" });
  assert.deepEqual(messages("tier1", "loop.a"), ["Circular reference: loop.a → loop.b → loop.a."]);
  assert.equal(values.exportCss().css, null);
});

test("Tier 2 calculates from both tiers, but not a name both have; Tier 1 only from Tier 1", () => {
  tokens();
  addTokens("tier2", "gap", "dimension", ["card", "wide"]);
  addTokens("tier2", "size", "dimension", ["px"]);
  setOk("tier2", "gap.card", "{size.rem} * 2");
  setOk("tier2", "gap.wide", "{gap.card} + {size.rem}");
  assert.deepEqual(result("tier2", "gap.wide"), rem(6));
  assert.match(set("tier2", "gap.wide", "{size.px} * 2").error, /is a name in both tiers/);
  assert.equal(set("tier1", "size.x", "{gap.card} * 2").error, "Calculated from gap.card, which isn't in Tier 1.");
  setOk("tier1", "size.rem", "3rem");
  assert.deepEqual(result("tier2", "gap.wide"), rem(9));
});

/* ── Choosing tokens from a list ─────────────────────── */

test("text that ends in an operator is a calculation that isn't finished, so a token can be added to it", () => {
  tokens();
  for (const text of ["16px + ", "16px+", "16px -", "2 * ", "{size.px} + "])
    assert.deepEqual(values.previewCalculation("size.x", text), { error: "This calculation isn't finished." }, text);
  for (const text of ["16px", "-", "1e-", "-5px", "1e-3px"]) assert.equal(values.previewCalculation("size.x", text), null, text);
});

const offered = (tier, type, forName, query) => {
  naming.switchTier(tier);
  return values.mathTargets(type, forName, query).map((t) => `${t.tier}:${t.name}`);
};

test("the list for a calculation has only tokens its field can use, those of its own type first", () => {
  addTokens("tier1", "num", "number", ["two"]);
  addTokens("tier1", "size", "dimension", ["a", "b"]);
  addTokens("tier1", "time", "duration", ["a"]);
  addTokens("tier1", "blue", "color", ["500"]);
  addTokens("tier1", "bold", "fontWeight", ["a"]);
  assert.deepEqual(offered("tier1", "dimension"), ["tier1:size.a", "tier1:size.b", "tier1:num.two"]);
  assert.deepEqual(offered("tier1", "duration"), ["tier1:time.a", "tier1:num.two"]);
  assert.deepEqual(offered("tier1", "number"), ["tier1:num.two"]);
  assert.deepEqual(offered("tier1", "dimension", "size.a"), ["tier1:size.b", "tier1:num.two"], "not the token itself");
  assert.deepEqual(offered("tier1", "dimension", null, "size-b"), ["tier1:size.b"]);
  for (const type of ["color", "fontWeight", "border", "toString"]) assert.deepEqual(offered("tier1", type), [], type);
});

test("in Tier 2 the list has both tiers, and marks a name both have", () => {
  addTokens("tier1", "size", "dimension", ["a", "b"]);
  addTokens("tier1", "num", "number", ["two"]);
  addTokens("tier2", "gap", "dimension", ["a", "b"]);
  addTokens("tier2", "scale", "number", ["x"]);
  addTokens("tier2", "size", "dimension", ["b"]);
  assert.deepEqual(offered("tier2", "dimension", "gap.a"), ["tier1:size.a", "tier1:size.b", "tier2:gap.b", "tier1:num.two", "tier2:scale.x"]);
  assert.deepEqual(offered("tier2", "number"), ["tier1:num.two", "tier2:scale.x"]);
  assert.deepEqual(offered("tier1", "dimension"), ["tier1:size.a", "tier1:size.b", "tier1:num.two"], "Tier 1 has only its own");
  naming.switchTier("tier2");
  assert.deepEqual(values.mathTargets("dimension").filter((t) => t.clash).map((t) => t.name), ["size.b"]);
  assert.match(values.mathTargetProblem("dimension", "gap.a", "size.b"), /is a name in both tiers/);
});

test("a token that would make a circle can't be chosen, and any other can, whatever its type or value", () => {
  tokens();
  addTokens("tier1", "line", "border", ["a"]);
  setOk("tier1", "size.x", "{size.px} * 2");
  setOk("tier1", "size.empty", "{size.x} * 2");
  const problem = (name, target, type = "dimension") => values.mathTargetProblem(type, name, target);
  assert.equal(problem("size.px", "size.x"), "Circular reference: size.px → size.x → size.px.");
  assert.equal(problem("size.px", "size.empty"), "Circular reference: size.px → size.empty → size.x → size.px.");
  assert.equal(problem("size.x", "size.rem"), null);
  assert.equal(problem("size.x", "num.two"), null, "a number can start a size");
  assert.equal(problem("size.x", "num.x"), null, "one with no value yet");
  assert.equal(problem("line.a", "size.x"), null, "a part of a composite");
  assert.equal(problem(null, "size.x"), null, "several tokens at once");
  assert.match(problem("size.x", "time.ms"), /is a duration, not a dimension or number/);
  assert.match(problem("size.x", "size.gone"), /isn't in Tier 1/);
  // One with a circle of its own isn't this token's problem.
  open({ "size.px": "{size.rem}", "size.rem": "{size.px}" });
  assert.equal(problem("size.x", "size.px"), null);
});

test("a calculation that can't be read, from a file, is an error that blocks both exports", () => {
  tokens();
  open({ "size.px": px(10), "size.x": "calc({size.px} * 2em)" });
  assert.equal(row("tier1", "size.x").filled, false);
  assert.match(messages("tier1", "size.x")[0], /depends on the element/);
  assert.equal(values.exportCss().css, null);
  assert.equal(values.exportTokens().json, null);
});

test("CSS from a file with no spaces around + is written with them, as CSS needs", () => {
  tokens();
  open({ "size.px": px(10), "size.x": "calc({size.px}+2px)" });
  assert.deepEqual(result("tier1", "size.x"), px(12));
  assert.match(values.exportCss().css, /--size-x: calc\(var\(--size-px\) \+ 2px\);/);
});

/* ── Results and aliases a field doesn't accept ──────── */

// Whole border, shadow, typography, transition and gradient tokens in Tier 1.
function composites() {
  addTokens("tier1", "size", "dimension", ["a", "neg", "deep"]);
  addTokens("tier1", "time", "duration", ["a", "neg"]);
  addTokens("tier1", "num", "number", ["a", "neg", "two"]);
  addTokens("tier1", "line", "border", ["thin"]);
  addTokens("tier1", "drop", "shadow", ["low"]);
  addTokens("tier1", "type", "typography", ["body"]);
  addTokens("tier1", "move", "transition", ["in"]);
  addTokens("tier1", "fade", "gradient", ["down"]);
  for (const [name, value] of [["size.a", "4px"], ["time.a", "100ms"], ["num.a", "0.5"], ["num.two", "2"]]) setOk("tier1", name, value);
  for (const [name, value] of [["size.neg", "-4px"], ["size.deep", "{size.neg}"], ["time.neg", "-100ms"], ["num.neg", "-1"]]) setOk("tier1", name, value);
  setParts("tier1", "line.thin", { color: "#000000", width: "1px", style: "solid" });
  setParts("tier1", "drop.low", { color: "#000000", offsetX: "0", offsetY: "1px", blur: "2px", spread: "0" });
  setParts("tier1", "type.body", { fontFamily: "Inter", fontSize: "16px", fontWeight: "400", letterSpacing: "0", lineHeight: "1.5" });
  setParts("tier1", "move.in", { duration: "100ms", delay: "0ms", timingFunction: "0, 0, 1, 1" });
  values.addGradientStop("fade.down");
  setParts("tier1", "fade.down", { "0.color": "#000000", "0.position": "0" });
}

test("each part that can be calculated is, and the rest of the value stays", () => {
  composites();
  const cases = [
    ["type.body", "fontSize", "{size.a} * 5", px(20)],
    ["type.body", "letterSpacing", "{size.a} * -0.1", px(-0.4)],
    ["type.body", "lineHeight", "{num.a} * 3", 1.5],
    ["line.thin", "width", "{size.a} / 2", px(2)],
    ["drop.low", "offsetX", "{size.a} * -1", px(-4)],
    ["drop.low", "offsetY", "{size.a} + 1px", px(5)],
    ["drop.low", "blur", "max({size.a}, 8px)", px(8)],
    ["drop.low", "spread", "{size.a} * -2", px(-8)],
    ["move.in", "duration", "{time.a} * 2", ms(200)],
    ["move.in", "delay", "{time.a} * -1", ms(-100)],
    ["fade.down", "0.position", "{num.a} / 2", 0.25],
  ];
  const at = (value, path) => path.split(".").reduce((v, key) => v[key], value);
  for (const [name, path, typed, expected] of cases) {
    setOk("tier1", name, typed, path);
    const t = row("tier1", name);
    assert.deepEqual(at(t.resolved, path), expected, `${name} ${path}`);
    assert.deepEqual([t.errors, t.filled], [[], true]);
    assert.ok(values.valueFields(t.type, t.value).find((f) => f.path === path).calculated);
  }
  assert.match(set("tier1", "type.body", "{size.a} * 100", "fontWeight").error, /^Only colors, sizes, durations and numbers/);
  const file = JSON.parse(values.exportTokens().json);
  assert.deepEqual(file.drop.low.$extensions["design-tokens-workshop"].calculation, {
    offsetX: "calc({size.a} * -1)", offsetY: "calc({size.a} + 1px)", blur: "max({size.a}, 8px)", spread: "calc({size.a} * -2)",
  });
  assert.deepEqual(file.drop.low.$value.blur, px(8));
  const { css } = values.exportCss();
  assert.match(css, /--type-body: normal 400 calc\(var\(--size-a\) \* 5\)\/calc\(var\(--num-a\) \* 3\) Inter;/);
  assert.match(css, /--type-body-letter-spacing: calc\(var\(--size-a\) \* -0\.1\);/);
  assert.match(css, /--line-thin: calc\(var\(--size-a\) \/ 2\) solid /);
  assert.match(css, /--fade-down: .* calc\(calc\(var\(--num-a\) \/ 2\) \* 100%\);/);
});

// Each field with a limit, with an alias and a calculation past it.
const OUT_OF_RANGE = [
  ["type.body", "fontSize", "{size.neg}", "{size.a} * -1", "-4px", "0 or more"],
  ["type.body", "lineHeight", "{num.neg}", "{num.a} * -2", "-1", "0 or more"],
  ["line.thin", "width", "{size.neg}", "{size.a} * -1", "-4px", "0 or more"],
  ["drop.low", "blur", "{size.neg}", "{size.a} * -1", "-4px", "0 or more"],
  ["move.in", "duration", "{time.neg}", "{time.a} * -1", "-100ms", "0 or more"],
  ["fade.down", "0.position", "{num.two}", "{num.a} * 4", "2", "from 0 to 1"],
  ["fade.down", "0.position", "{num.neg}", "{num.a} * -2", "-1", "from 0 to 1"],
];

test("an alias or a calculation to a value its field doesn't accept is refused when typed", () => {
  composites();
  for (const [name, path, alias, calc, value, limit] of OUT_OF_RANGE) {
    const target = alias.slice(1, -1);
    assert.equal(set("tier1", name, alias, path).error, `Points to ${target}, which is ${value}. It has to be ${limit} here.`);
    assert.equal(set("tier1", name, calc, path).error, `Works out to ${value}. It has to be ${limit} here.`);
  }
  assert.equal(set("tier1", "line.thin", "{size.deep}", "width").error, "Points to size.deep, which is -4px. It has to be 0 or more here.");
  // The same tokens are fine where a negative is.
  setOk("tier1", "drop.low", "{size.neg}", "spread");
  setOk("tier1", "type.body", "{size.neg}", "letterSpacing");
  setOk("tier1", "move.in", "{time.neg}", "delay");
});

test("one that goes out of range later is an error on its row, and blocks both exports", () => {
  composites();
  setOk("tier1", "line.thin", "{size.a}", "width");
  setOk("tier1", "drop.low", "{size.a} * 2", "blur");
  addTokens("tier2", "edge", "border", ["card"]);
  setOk("tier2", "edge.card", "{line.thin}");
  assert.deepEqual(values.exportCss().problems, []);
  setOk("tier1", "size.a", "-1px");
  assert.deepEqual(row("tier1", "line.thin").errors.map((e) => [e.path, e.message]), [["width", "Points to size.a, which is -1px. It has to be 0 or more here."]]);
  assert.deepEqual(row("tier1", "drop.low").errors.map((e) => [e.path, e.message]), [["blur", "Works out to -2px. It has to be 0 or more here."]]);
  assert.equal(row("tier1", "line.thin").status, "flagged");
  assert.equal(row("tier1", "size.a").status, "raw", "the negative size itself is fine");
  assert.deepEqual(messages("tier2", "edge.card"), ["line.thin points to size.a, which is -1px. It has to be 0 or more here."]);
  for (const { css = null, json = null, problems } of [values.exportCss(), values.exportTokens()]) {
    assert.deepEqual([css, json], [null, null]);
    assert.deepEqual(problems.map((p) => [p.name, p.message]), [
      ["line.thin", "Width: Points to size.a, which is -1px. It has to be 0 or more here."],
      ["drop.low", "Blur: Works out to -2px. It has to be 0 or more here."],
      ["edge.card", "line.thin points to size.a, which is -1px. It has to be 0 or more here."],
    ]);
  }
  setOk("tier1", "size.a", "1px");
  assert.deepEqual(values.exportCss().problems, []);
});

test("an alias out of range from a file, or in an unfinished value, blocks the exports too", () => {
  composites();
  open({ "size.neg": px(-4), "line.thin": { width: "{size.neg}" } });
  for (const { problems } of [values.exportCss(), values.exportTokens()])
    assert.deepEqual(problems.map((p) => p.message), ["Width: Points to size.neg, which is -4px. It has to be 0 or more here."]);
});

test("an import skips an alias to a value its field doesn't accept", () => {
  composites();
  const { skipped } = values.importTokens({
    line: { thin: { $type: "border", $value: { color: "#000000", width: "{size.neg}", style: "solid" } } },
  });
  assert.deepEqual(skipped.map((s) => s.reason), ["Width: Points to size.neg, which is -4px. It has to be 0 or more here."]);
});

/* ── Everywhere else a value goes ────────────────────── */

test("applying a calculation sets it on each token, and skips one it would make a circle in", () => {
  composites();
  addTokens("tier1", "gap", "dimension", ["a", "b"]);
  naming.switchTier("tier1");
  const applied = values.applyToTokens(["gap.a", "gap.b", "size.a"], { kind: "value", type: "dimension", parts: { "": "{size.a} * 2" } });
  assert.deepEqual([applied.changes, applied.skipped], [["gap.a", "gap.b"], [{ name: "size.a", reason: "Circular reference: size.a → size.a." }]]);
  assert.equal(stored("tier1", "gap.b"), "calc({size.a} * 2)");
  const apply = (parts) => values.previewApply(["line.thin"], { kind: "value", type: "border", parts });
  assert.deepEqual(apply({ width: "{size.a} * -1" }), { error: "Works out to -4px. It has to be 0 or more here.", path: "width" });
  assert.deepEqual(apply({ width: "{size.neg}" }), { error: "Points to size.neg, which is -4px. It has to be 0 or more here.", path: "width" });
  values.undoValueChange();
  assert.equal(stored("tier1", "gap.b"), undefined);
  values.redoValueChange();
  assert.equal(stored("tier1", "gap.b"), "calc({size.a} * 2)");
});

test("a calculation to apply to many tokens has a preview too", () => {
  composites();
  naming.switchTier("tier1");
  assert.deepEqual(values.previewAppliedCalculation("border", "{size.a} / 2", "width"), { text: "2px" });
  assert.deepEqual(values.previewAppliedCalculation("dimension", "{size.a} * -2"), { text: "-8px" });
  assert.match(values.previewAppliedCalculation("border", "{size.a} * -2", "width").error, /0 or more/);
  for (const [type, typed, path] of [["border", "4px", "width"], ["border", "{size.a}", "width"], ["color", "{size.a} * 2", ""], ["gradient", "{size.a} * 2", ""]])
    assert.equal(values.previewAppliedCalculation(type, typed, path), null, typed);
});

test("renaming a token renames it in the calculations that use it, in both tiers and inside composites", () => {
  composites();
  addTokens("tier2", "gap", "dimension", ["card"]);
  setOk("tier1", "line.thin", "{size.a} / 2", "width");
  setOk("tier2", "gap.card", "clamp({size.a}, {size.a} * 2, {size.deep} * -1)");
  naming.switchTier("tier1");
  const { axes, categories } = naming.serializeProject().tiers.tier1;
  const c = categories.find((x) => x.name === "size");
  naming.renameGroupValue(c.id, axes.at(-1).id, c.values[axes.at(-1).id].groups[0].id, 0, "base");
  assert.equal(stored("tier1", "line.thin").width, "calc({size.base} / 2)");
  assert.equal(stored("tier2", "gap.card"), "clamp({size.base}, {size.base} * 2, {size.deep} * -1)");
  assert.deepEqual(row("tier2", "gap.card").errors, []);
});

test("a decision record's How names the tokens a calculation uses, and they name it", () => {
  composites();
  addTokens("tier1", "gap", "dimension", ["a"]);
  setOk("tier1", "gap.a", "{size.a} * {num.two} + {size.a}");
  assert.match(values.decisionRecord("gap.a").answers.how.text, /^Calculated from \{size\.a\} and \{num\.two\}\./);
  assert.match(values.decisionRecord("num.two").answers.how.text, /^Used by 1 token: gap\.a\./);
});

test("an unattached calculation is of the type it works out to, not a color", () => {
  tokens();
  open({
    "size.px": px(10), "time.ms": ms(150), "num.two": 2,
    "old.a": "calc({size.px} * 2)", "old.b": "calc({time.ms} * {num.two})", "old.c": "pow({num.two}, 2)",
    "old.d": "calc({size.gone} * 2)", "old.e": "oklch(from {blue.500} l c h)",
  });
  naming.switchTier("tier1");
  const list = values.unattachedList().values;
  assert.deepEqual(list.map((v) => v.type), ["dimension", "duration", "number", null, "color"]);
  assert.deepEqual(list.slice(0, 3).map((v) => v.resolved), [px(20), ms(300), 4]);
  assert.ok(values.unattachedTargets(list[0].id).every((t) => t.name.startsWith("size.")));
  assert.deepEqual(values.reassignUnattached(list[0].id, "size.x"), {});
  assert.deepEqual(result("tier1", "size.x"), px(20));
});

test("a row shows a calculation without calc(), and with short names", () => {
  assert.equal(values.valueText("dimension", "calc({m.space.base} * 2)", true), "{space.base} * 2");
  assert.equal(values.valueText("dimension", "min({m.space.base}, 8px)", true), "min({space.base}, 8px)");
  assert.equal(values.valueText("dimension", "calc({m.space.base} * 2)"), "calc({m.space.base} * 2)");
  assert.equal(values.valueText("border", { width: "calc({m.space.base} * 2)", style: "solid" }, true), "base * 2 · solid");
});

test("an opacity can come from a calculated number, and the color follows it", () => {
  tokens();
  addTokens("tier1", "scrim", "color", ["a"]);
  setOk("tier1", "num.x", "{num.half} / 2");
  setOk("tier1", "scrim.a", "oklch(from {blue.500} l c h / {num.x})");
  assert.equal(result("tier1", "scrim.a").alpha, 0.25);
});

test("changing a token's type leaves its calculation as an error, not as another kind", () => {
  tokens();
  open({ "size.px": px(10), "blue.500": "calc({size.px} * 2)", "size.x": "oklch(from {blue.500} l c h)" });
  assert.match(messages("tier1", "blue.500")[0], /lightness, chroma or hue/);
  assert.match(messages("tier1", "size.x")[0], /^oklch\(\) can't be used here/);
});
