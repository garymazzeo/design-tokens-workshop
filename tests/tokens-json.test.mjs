// Tests for tokens.json on the values page: what the export writes, leaves out
// and refuses, and what an import fills in, replaces and lists as not
// imported. All through the values model, as the page uses it.
//
// The exported file is compared with docs/fixtures/values-page/tokens.json.
// After a change to the format, write it again with
//   UPDATE_FIXTURES=1 node --test tests/tokens-json.test.mjs
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { cssMath } from "./css-math.mjs";

const require = createRequire(import.meta.url);
const naming = require("../tools/token-naming-model.js");
const values = require("../tools/token-values-model.js");
const KEY = "design-tokens-workshop";
const FIXTURE = new URL("../docs/fixtures/values-page/tokens.json", import.meta.url);
const clone = (v) => JSON.parse(JSON.stringify(v));

beforeEach(() => {
  naming.resetProject();
  values.clearValueHistory();
  values.setCalculator(cssMath);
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
const set = (tier, name, input, path) => {
  naming.switchTier(tier);
  assert.deepEqual(values.setTokenValue(name, input, path), {}, `${name} ${path || ""}`);
};
const setParts = (tier, name, parts) => Object.entries(parts).forEach(([path, input]) => set(tier, name, input, path));
const describe = (tier, name, text) => {
  naming.switchTier(tier);
  assert.deepEqual(values.setTokenDescription(name, text), {});
};
const record = (tier, prefix, patch) => {
  naming.switchTier(tier);
  assert.deepEqual(values.updateRecord(prefix, patch), {});
};
const entry = (tier, name) => clone(naming.serializeProject().values[tier])[name];
const recordOf = (tier, prefix) => clone(naming.serializeProject().records[tier])[prefix];
const rows = () =>
  Object.fromEntries(
    ["tier1", "tier2"].map((tier) => [tier, naming.withTier(tier, () => values.valueList().flatMap((c) => c.tokens))]),
  );
const row = (tier, name) => rows()[tier].find((t) => t.name === name);
const exported = () => {
  const result = values.exportTokens();
  assert.deepEqual(result.problems, []);
  return JSON.parse(result.json);
};
const at = (file, name) => name.split(".").reduce((node, part) => node?.[part], file);
const skippedReason = (result, name) => result.skipped.find((s) => s.name === name)?.reason;
const file = (tree) => clone(tree);

// Both tiers, with every type the format has.
function names() {
  addTokens("tier1", "blue", "color", ["100", "500", "900"]);
  addTokens("tier1", "size", "dimension", ["sm", "md"]);
  addTokens("tier1", "font", "fontFamily", ["body"]);
  addTokens("tier1", "weight", "fontWeight", ["bold", "regular"]);
  addTokens("tier1", "num", "number", ["half", "leading"]);
  addTokens("tier1", "time", "duration", ["fast", "none"]);
  addTokens("tier1", "ease", "cubicBezier", ["out"]);
  addTokens("tier1", "stroke", "strokeStyle", ["dash", "line"]);
  addTokens("tier1", "elevation", "shadow", ["low", "high"]);
  addTokens("tier2", "surface", "color", ["base", "hover", "scrim"]);
  addTokens("tier2", "text", "typography", ["title", "alias"]);
  addTokens("tier2", "edge", "border", ["thin"]);
  addTokens("tier2", "move", "transition", ["in"]);
  addTokens("tier2", "fade", "gradient", ["down"]);
  addTokens("tier2", "lift", "shadow", ["card"]);
  addTokens("tier1", "type", "typography", ["base"]);
  addTokens("tier1", "space", "dimension", ["base", "lg"]);
  addTokens("tier1", "ratio", "number", ["major", "tight"]);
  addTokens("tier2", "gap", "dimension", ["card"]);
  addTokens("tier2", "wait", "duration", ["long"]);
  addTokens("tier2", "heading", "typography", ["page"]);
  addTokens("tier2", "outline", "border", ["bold"]);
}

function fill() {
  set("tier1", "blue.500", "oklch(0.58 0.22 264)");
  set("tier1", "blue.100", "color(display-p3 0.9 0.95 1 / 50%)");
  set("tier1", "blue.900", "oklch(from {blue.500} calc(l - 0.2) calc(c * 0.8) h)");
  set("tier1", "size.sm", "4px");
  set("tier1", "size.md", "1.5rem");
  set("tier1", "font.body", "Inter, sans-serif");
  set("tier1", "weight.bold", "700");
  set("tier1", "weight.regular", "regular");
  set("tier1", "num.half", "0.5");
  set("tier1", "num.leading", "1.4");
  set("tier1", "time.fast", "150ms");
  set("tier1", "time.none", "0s");
  set("tier1", "ease.out", "0, 0, 0.2, 1");
  set("tier1", "stroke.line", "dotted");
  set("tier1", "stroke.dash", "custom");
  setParts("tier1", "stroke.dash", { dashArray: "4px, 2px", lineCap: "butt" });
  setParts("tier1", "elevation.low", { color: "#00000033", offsetX: "0", offsetY: "1px", blur: "2px", spread: "0", inset: "true" });
  values.addShadowLayer("elevation.high");
  setParts("tier1", "elevation.high", {
    "0.color": "{blue.900}", "0.offsetX": "0", "0.offsetY": "{size.sm}", "0.blur": "8px", "0.spread": "0",
    "1.color": "oklch(from {blue.500} l c h / {num.half})", "1.offsetX": "0", "1.offsetY": "1px", "1.blur": "2px", "1.spread": "0",
  });
  setParts("tier1", "type.base", {
    fontFamily: "{font.body}", fontSize: "16px", fontWeight: "{weight.regular}", letterSpacing: "0", lineHeight: "{num.leading}",
  });
  set("tier2", "surface.base", "{blue.500}");
  set("tier2", "surface.hover", "oklch(from {surface.base} calc(l - 0.05) c h)");
  set("tier2", "surface.scrim", "oklch(from {blue.900} l c h / 40%)");
  setParts("tier2", "text.title", {
    fontFamily: "{font.body}", fontSize: "{size.md}", fontWeight: "{weight.bold}", letterSpacing: "{size.sm}", lineHeight: "{num.leading}",
    fontStyle: "italic", textTransform: "uppercase", textDecoration: "underline",
  });
  set("tier2", "text.alias", "{type.base}");
  setParts("tier2", "edge.thin", { color: "{blue.500}", width: "{size.sm}", style: "solid" });
  setParts("tier2", "move.in", { duration: "{time.fast}", delay: "{time.none}", timingFunction: "{ease.out}" });
  values.addGradientStop("fade.down");
  values.addGradientStop("fade.down");
  setParts("tier2", "fade.down", { "0.color": "{blue.100}", "1.color": "oklch(from {blue.500} calc(l + 0.1) c h)" });
  setParts("tier2", "lift.card", { "": "{elevation.high}" });
  set("tier1", "space.base", "0.5rem");
  set("tier1", "space.lg", "{space.base} * 3 + 1rem");
  set("tier1", "ratio.major", "1.25");
  set("tier1", "ratio.tight", "round({ratio.major} * 0.9, 0.05)");
  set("tier2", "gap.card", "clamp({size.sm}, {space.lg} / 2, {size.md})");
  set("tier2", "wait.long", "{time.fast} * 2");
  setParts("tier2", "heading.page", {
    fontFamily: "{font.body}", fontSize: "{size.md} * pow({ratio.major}, 3)", fontWeight: "{weight.bold}",
    letterSpacing: "{size.sm} * -0.1", lineHeight: "{num.leading} * {ratio.tight}",
  });
  setParts("tier2", "outline.bold", { color: "{blue.500}", width: "{size.sm} / 2", style: "solid" });
  describe("tier1", "blue.500", "The brand blue.");
  record("tier2", "surface", { what: "Backgrounds of large areas." });
  describe("tier2", "surface.hover", "Only under the pointer.");
  record("tier2", "edge", { status: "deprecated", reason: "Use surface instead." });
  record("tier1", "stroke", { status: "deprecated" });
}

// The same names with nothing written on them.
function emptyCopy() {
  const { values: _v, records: _r, stateMeanings: _s, unattached: _u, ...rest } = clone(naming.serializeProject());
  assert.equal(naming.loadProject({ ...rest, values: {} }), null);
  values.clearValueHistory();
}

/* ── Export ──────────────────────────────────────────── */

test("the exported file for both tiers matches the recorded example", () => {
  names();
  fill();
  const { json, count, skipped, problems } = values.exportTokens();
  assert.deepEqual([problems, skipped], [[], []]);
  assert.equal(count, rows().tier1.length + rows().tier2.length);
  if (process.env.UPDATE_FIXTURES) {
    mkdirSync(new URL(".", FIXTURE), { recursive: true });
    writeFileSync(FIXTURE, json);
  }
  assert.equal(json, readFileSync(FIXTURE, "utf8"));
});

test("importing the exported file into a copy with no values gives the same values, descriptions and deprecations", () => {
  names();
  fill();
  const seen = () => {
    const out = {};
    for (const [tier, list] of Object.entries(rows()))
      list.forEach((t) => {
        const r = naming.withTier(tier, () => values.decisionRecord(t.name));
        out[t.name] = [t.value, t.resolved, t.description, r.status === "deprecated" ? r.reason : null];
      });
    return clone(out);
  };
  const before = seen();
  const { json } = values.exportTokens();
  emptyCopy();
  const result = values.importTokens(JSON.parse(json));
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(seen(), before);
  assert.equal(values.exportTokens().json, json, "and exports the same file again");
});

test("each token has its type, and its description from itself or its record", () => {
  names();
  fill();
  const out = exported();
  assert.equal(out.blue["500"].$type, "color");
  assert.equal(out.blue["500"].$description, "The brand blue.");
  assert.equal(out.surface.base.$description, "Backgrounds of large areas.");
  assert.equal(out.surface.hover.$description, "Only under the pointer.");
  assert.ok(!("$description" in out.size.sm));
});

test("tokens under a deprecated record are deprecated with its reason, or true", () => {
  names();
  fill();
  const out = exported();
  assert.equal(out.edge.thin.$deprecated, "Use surface instead.");
  assert.equal(out.stroke.line.$deprecated, true);
  assert.ok(!("$deprecated" in out.surface.base));
  record("tier1", "stroke.line", { status: "stable" });
  assert.ok(!("$deprecated" in exported().stroke.line), "a longer record that isn't deprecated wins");
});

test("typography's keywords go under the project's key, not in its value", () => {
  names();
  fill();
  const { $value, $extensions } = exported().text.title;
  assert.deepEqual(Object.keys($value), ["fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight"]);
  assert.deepEqual($extensions, { [KEY]: { fontStyle: "italic", textTransform: "uppercase", textDecoration: "underline" } });
});

test("a calculated color writes the color it works out to, with its CSS under the project's key", () => {
  names();
  fill();
  const out = exported();
  assert.deepEqual(out.blue["900"].$value, row("tier1", "blue.900").resolved);
  assert.match(out.blue["900"].$value.hex, /^#[0-9a-f]{6}$/);
  assert.deepEqual(out.blue["900"].$extensions[KEY], { calculation: "oklch(from {blue.500} calc(l - 0.2) calc(c * 0.8) h)" });
  assert.equal(out.elevation.high.$value[1].color.alpha, 0.5);
  assert.deepEqual(out.elevation.high.$extensions[KEY], { calculation: { "1.color": "oklch(from {blue.500} l c h / {num.half})" } });
});

test("tokens without a whole value are left out and listed, with what they need", () => {
  names();
  set("tier1", "size.sm", "4px");
  set("tier1", "elevation.low", "4px", "blur");
  const result = values.exportTokens();
  assert.deepEqual(result.problems, []);
  assert.equal(result.count, 1);
  assert.deepEqual(Object.keys(JSON.parse(result.json)).filter((k) => k[0] !== "$"), ["size"]);
  assert.equal(result.skipped.length, rows().tier1.length + rows().tier2.length - 1);
  assert.equal(skippedReason(result, "size.md"), "It has no value.");
  assert.equal(skippedReason(result, "elevation.low"), "It still needs color, offset x, offset y and spread.");
  assert.deepEqual(result.skipped.find((s) => s.name === "text.title"), { tier: "tier2", name: "text.title", reason: "It has no value." });
});

test("with nothing to write there is no file", () => {
  names();
  const result = values.exportTokens();
  assert.deepEqual([result.json, result.count, result.problems], [null, 0, []]);
});

test("link, boolean and string tokens are left out and listed, without blocking", () => {
  addTokens("tier1", "size", "dimension", ["sm"]);
  addTokens("tier1", "logo", "link", ["a"]);
  addTokens("tier1", "flag", "boolean", ["on"]);
  addTokens("tier1", "copy", "string", ["hi"]);
  set("tier1", "size.sm", "4px");
  set("tier1", "logo.a", "logo.svg");
  set("tier1", "flag.on", "true");
  set("tier1", "copy.hi", "Hello");
  const result = values.exportTokens();
  assert.deepEqual(result.problems, []);
  assert.equal(result.count, 1);
  for (const [name, type] of [["logo.a", "link"], ["flag.on", "boolean"], ["copy.hi", "string"]])
    assert.equal(skippedReason(result, name), `${type} isn’t a type in the Design Tokens format.`);
  assert.equal(entry("tier1", "flag.on").value, true, "and they stay in the project");
});

test("a token with no type is left out and listed", () => {
  addTokens("tier1", "misc", "", ["a"]);
  assert.match(skippedReason(values.exportTokens(), "misc.a"), /no token type/);
});

test("a shadow's inset is exported, but an alias to a boolean token can't be", () => {
  names();
  fill();
  assert.equal(exported().elevation.low.$value.inset, true);
  addTokens("tier1", "flag", "boolean", ["on"]);
  set("tier1", "flag.on", "true");
  set("tier1", "elevation.low", "{flag.on}", "inset");
  const { json, problems } = values.exportTokens();
  assert.equal(json, null);
  assert.deepEqual(problems.map((p) => p.name), ["elevation.low"]);
  assert.match(problems[0].message, /flag\.on, which is left out/);
});

test("a missing alias, a circular reference and an alias to a token with no value block the export", () => {
  names();
  fill();
  const project = clone(naming.serializeProject());
  const values1 = project.values.tier1;
  values1["size.md"].value = "{size.gone}";
  values1["time.fast"].value = "{time.none}";
  values1["time.none"].value = "{time.fast}";
  delete values1["font.body"];
  assert.equal(naming.loadProject(project), null);
  const { json, count, problems } = values.exportTokens();
  assert.equal(json, null);
  assert.equal(count, 0);
  const of = (name) => problems.filter((p) => p.name === name).map((p) => p.message);
  assert.deepEqual(of("size.md"), ["Points to size.gone, which isn't in Tier 1."]);
  assert.deepEqual(of("time.fast"), ["Circular reference: time.fast → time.none → time.fast."]);
  assert.deepEqual(of("type.base"), ["Font family: Leads to font.body, which has no value."]);
  assert.equal(problems.find((p) => p.name === "text.alias").tier, "tier2");
});

test("a token left out can wait for a value, but a missing alias in it still blocks", () => {
  names();
  set("tier1", "num.half", "0.5");
  set("tier1", "elevation.low", "{size.sm}", "blur");
  assert.deepEqual(values.exportTokens().problems, [], "it isn't in the file, so nothing in the file is broken");
  const project = clone(naming.serializeProject());
  project.values.tier1["elevation.low"].value.blur = "{size.gone}";
  naming.loadProject(project);
  assert.deepEqual(values.exportTokens().problems.map((p) => p.message), ["Blur: Points to size.gone, which isn't in Tier 1."]);
});

test("colliding names block the export", () => {
  addTokens("tier1", "size", "dimension", ["sm"]);
  addTokens("tier2", "size", "dimension", ["sm"]);
  set("tier1", "size.sm", "4px");
  const { json, problems } = values.exportTokens();
  assert.equal(json, null);
  assert.match(problems[0].message, /size-sm \(in both tiers\)/);
});

test("a name part the format doesn't allow blocks the export once the token has a value", () => {
  addTokens("tier1", "size", "dimension", ["0.5", "1"]);
  set("tier1", "size.1", "4px");
  assert.deepEqual(values.exportTokens().problems, []);
  set("tier1", "size.0.5", "2px");
  assert.match(values.exportTokens().problems[0].message, /can’t have a dot/);
});

test("unattached values and records are never exported", () => {
  names();
  fill();
  const c = naming.serializeProject().tiers.tier2.categories.find((x) => x.name === "edge");
  naming.switchTier("tier2");
  naming.noticingUnattached(() => naming.removeCategory(c.id));
  assert.ok(values.unattachedList().count);
  assert.ok(!values.exportTokens().json.includes("edge"));
});

// Tier 1: ink.{role}.{scale}, where the first scale is left out of the name.
function nested() {
  addTokens("tier1", "ink", "color", ["[default]", "hover"]);
  naming.insertAxis("role");
  const { axes, categories } = naming.serializeProject().tiers.tier1;
  const c = categories.find((x) => x.name === "ink");
  const axis = axes.find((a) => a.name === "role").id;
  naming.addGroupValue(c.id, axis, c.values[axis].groups[0].id, "text");
  naming.addGroupValue(c.id, axis, c.values[axis].groups[0].id, "icon");
}

test("a token whose name starts another's is written as $root, and aliases follow", () => {
  nested();
  set("tier1", "ink.text", "oklch(0.2 0 0)");
  set("tier1", "ink.text.hover", "oklch(from {ink.text} calc(l + 0.1) c h)");
  set("tier1", "ink.icon", "{ink.text}");
  const { json } = values.exportTokens();
  const out = JSON.parse(json);
  assert.ok(!("$value" in out.ink.text));
  assert.equal(out.ink.text.$root.$value.colorSpace, "oklch");
  assert.equal(out.ink.icon.$root.$value, "{ink.text.$root}", "even while ink.icon.hover has no value");
  assert.equal(out.ink.text.hover.$extensions[KEY].calculation, "oklch(from {ink.text.$root} calc(l + 0.1) c h)");
  const before = clone(naming.serializeProject().values);
  emptyCopy();
  assert.deepEqual(values.importTokens(out).skipped, []);
  assert.deepEqual(clone(naming.serializeProject().values), before);
});

/* ── Import ──────────────────────────────────────────── */

const px = (value) => ({ value, unit: "px" });

test("an import says what it fills in and replaces before changing anything", () => {
  names();
  set("tier1", "size.sm", "4px");
  describe("tier1", "size.sm", "Small.");
  const before = clone(naming.serializeProject());
  const data = file({
    size: {
      $type: "dimension",
      sm: { $value: px(6), $description: "Small." },
      md: { $value: px(8), $description: "Medium." },
    },
  });
  const plan = values.previewImport(data);
  assert.deepEqual(clone(naming.serializeProject()), before);
  assert.deepEqual(plan.changes, [
    { tier: "tier1", name: "size.sm", type: "dimension", replaces: true, missing: [], parts: [{ kind: "value", from: "4px", to: "6px", replaces: true }] },
    {
      tier: "tier1", name: "size.md", type: "dimension", replaces: false, missing: [],
      parts: [{ kind: "value", from: "", to: "8px", replaces: false }, { kind: "description", from: "", to: "Medium.", replaces: false }],
    },
  ]);
  assert.deepEqual(values.importTokens(data), plan);
  assert.deepEqual(entry("tier1", "size.md"), { value: px(8), type: "dimension", description: "Medium." });
});

test("an import into both tiers is one undo step, and creates no names", () => {
  names();
  record("tier2", "surface", { what: "Backgrounds." });
  values.clearValueHistory();
  const before = clone(naming.serializeProject());
  const result = values.importTokens(file({
    blue: { 500: { $type: "color", $value: { colorSpace: "srgb", components: [0, 0, 1] } }, 700: { $type: "color", $value: "#00f" } },
    surface: { base: { $type: "color", $value: "{blue.500}", $deprecated: "Old." } },
  }));
  assert.equal(result.changes.length, 2);
  assert.equal(skippedReason(result, "blue.700"), "No token in the project has this name.");
  assert.equal(entry("tier1", "blue.500").value.hex, "#0000ff", "a hex fallback is worked out");
  const after = clone(naming.serializeProject());
  assert.deepEqual(after.tiers, before.tiers);
  assert.equal(values.undoValueChange().imported, 2);
  assert.deepEqual(clone(naming.serializeProject()), before);
  assert.equal(values.valueHistory().canUndo, false);
  values.redoValueChange();
  assert.deepEqual(clone(naming.serializeProject()), after);
});

test("types and deprecations come from the closest group that has them", () => {
  names();
  const result = values.importTokens(file({
    $type: "dimension",
    $deprecated: "All old.",
    size: { sm: { $value: px(1) }, md: { $value: px(2), $deprecated: false } },
    num: { $type: "number", $deprecated: true, half: { $value: 0.5 } },
  }));
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(recordOf("tier1", "size.sm"), { status: "deprecated", reason: "All old." });
  assert.equal(recordOf("tier1", "size.md"), undefined);
  assert.deepEqual(recordOf("tier1", "num.half"), { status: "deprecated" });
});

test("a deprecated token gets its own record, with what the one that covered it said", () => {
  names();
  record("tier2", "surface", { what: "Backgrounds.", why: "One place.", status: "stable", situation: "On pages." });
  values.importTokens(file({ surface: { hover: { $type: "color", $value: "", $deprecated: "Use base." } } }));
  assert.deepEqual(recordOf("tier2", "surface.hover"), {
    status: "deprecated", what: "Backgrounds.", why: "One place.", reason: "Use base.", situation: "On pages.",
  });
  assert.equal(recordOf("tier2", "surface").status, "stable");
  assert.equal(row("tier2", "surface.hover").description, "Backgrounds.");
  assert.equal(entry("tier2", "surface.hover"), undefined);
});

test("a deprecation the token already shows changes nothing", () => {
  names();
  fill();
  const { json } = values.exportTokens();
  values.clearValueHistory();
  const result = values.importTokens(JSON.parse(json));
  assert.deepEqual([result.changes, result.skipped], [[], []]);
  assert.equal(result.unchanged, rows().tier1.length + rows().tier2.length);
  assert.equal(values.valueHistory().canUndo, false);
  assert.equal(recordOf("tier2", "edge.thin"), undefined);
});

test("a deprecation that would also cover longer names is listed, and the rest is imported", () => {
  nested();
  const color = { colorSpace: "srgb", components: [0, 0, 0] };
  const result = values.importTokens(file({ ink: { $type: "color", text: { $root: { $value: color, $deprecated: true }, hover: { $value: color } } } }));
  assert.match(skippedReason(result, "ink.text"), /^Its deprecation wasn’t imported.*1 other token/);
  assert.ok(entry("tier1", "ink.text").value);
  assert.equal(recordOf("tier1", "ink.text"), undefined);
  // When the longer name is deprecated too, each has its own record.
  const both = values.importTokens(file({ ink: { $type: "color", $deprecated: true, text: { $root: { $value: color }, hover: { $value: color } } } }));
  assert.deepEqual(both.skipped, []);
  assert.ok(recordOf("tier1", "ink.text") && recordOf("tier1", "ink.text.hover"));
});

test("each reason a token isn't imported", () => {
  names();
  addTokens("tier1", "misc", "", ["a"]);
  addTokens("tier1", "twice", "number", ["a"]);
  addTokens("tier2", "twice", "number", ["a"]);
  set("tier1", "elevation.low", "4px", "blur");
  const kept = clone(naming.serializeProject().values);
  const layer = { color: "{blue.500}", offsetX: px(0), offsetY: px(1), blur: px(2), spread: px(0) };
  const result = values.importTokens(file({
    nope: { a: { $type: "number", $value: 1 } },
    misc: { a: { $type: "number", $value: 1 } },
    twice: { a: { $type: "number", $value: 1 } },
    size: { sm: { $type: "number", $value: 4 }, md: { $value: px(1) } },
    num: { $type: "number", half: { $value: "lots" }, leading: { $value: { $ref: "#/num/half/$value" } } },
    weight: { bold: { $type: "fontWeight", $value: 7000 }, regular: { $type: "fontWeight", $value: "{weight.gone}" } },
    time: { $type: "duration", fast: { $value: "{time.none}" }, none: { $value: "{time.fast}" } },
    elevation: { $type: "shadow", low: { $value: [layer, "{elevation.high}"] }, high: { $value: { ...layer, glow: px(1) } } },
    surface: {
      $type: "color",
      base: { $value: { colorSpace: "srgb", components: [1, 1, 1] } },
      hover: { $value: "{surface.base}" },
      scrim: { $value: { colorSpace: "srgb", components: [1, 1, 1] }, $extensions: { [KEY]: { calculation: "color-mix(in oklch, {blue.500}, white)" } } },
    },
    edge: { thin: { $type: "border", $value: { color: "{blue.500}", width: px(1), style: "solid" } } },
    stroke: { $extends: "{edge}", line: { $type: "strokeStyle", $value: "wavy" } },
    move: { in: { $ref: "#/x" } },
    font: "Inter",
  }));
  assert.deepEqual(result.changes, []);
  assert.deepEqual(clone(naming.serializeProject().values), kept, "every token keeps what it had");
  const reasons = Object.fromEntries(result.skipped.map((s) => [s.name, s.reason]));
  assert.deepEqual(reasons, {
    "nope.a": "No token in the project has this name.",
    "misc.a": "It has no token type in the project.",
    "twice.a": "Both tiers have a token with this name.",
    "size.sm": "It’s a number in the file, but a dimension in the project.",
    "size.md": "The file doesn’t give its type.",
    "num.half": "Its value isn’t a valid number.",
    "num.leading": "It uses $ref, which can’t be imported.",
    "weight.bold": "Its value isn’t a valid fontWeight.",
    "weight.regular": "Points to weight.gone, which isn't in Tier 1.",
    "time.fast": "Circular reference: time.fast → time.none → time.fast.",
    "time.none": "Circular reference: time.none → time.fast → time.none.",
    "elevation.low": "One of its shadows is only an alias. A list of shadows can’t hold one here.",
    "elevation.high": "Its value has “glow”, which a shadow can’t have here.",
    "surface.base": "Its value is a raw color, which Tier 2 can’t hold.",
    "surface.hover": "Points to surface.base, which isn't in Tier 1.",
    "surface.scrim": reasons["surface.scrim"],
    "edge.thin": "Its width is a raw dimension, which Tier 2 can’t hold.",
    stroke: "It takes tokens from another group with $extends, which aren’t imported.",
    "stroke.line": "Its value isn’t a valid strokeStyle.",
    "move.in": "It uses $ref, which can’t be imported.",
    font: "It isn’t a token or a group.",
  });
  assert.match(reasons["surface.scrim"], /^Its calculation can’t be read\./);
});

test("Tier 2 takes keywords and a gradient's positions, but no custom dash pattern", () => {
  names();
  addTokens("tier2", "rule", "strokeStyle", ["a", "b"]);
  const result = values.importTokens(file({
    rule: { $type: "strokeStyle", a: { $value: "dashed" }, b: { $value: { dashArray: [px(1)], lineCap: "round" } } },
    fade: { down: { $type: "gradient", $value: [{ color: "{blue.100}", position: 0.2 }] } },
  }));
  assert.equal(entry("tier2", "rule.a").value, "dashed");
  assert.deepEqual(entry("tier2", "fade.down").value, [{ color: "{blue.100}", position: 0.2 }]);
  assert.equal(skippedReason(result, "rule.b"), "Its value is a custom dash pattern, which Tier 2 can’t hold.");
});

test("a shadow can be one, a list, or a list of one, which becomes a single shadow", () => {
  names();
  const layer = (blur) => ({ color: "{blue.500}", offsetX: px(0), offsetY: px(1), blur: px(blur), spread: px(0) });
  const result = values.importTokens(file({
    elevation: { $type: "shadow", low: { $value: [layer(1)] }, high: { $value: [layer(1), layer(2)] } },
    lift: { card: { $type: "shadow", $value: "{elevation.high}" } },
  }));
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(entry("tier1", "elevation.low").value, layer(1));
  assert.deepEqual(entry("tier1", "elevation.high").value, [layer(1), layer(2)]);
  assert.equal(entry("tier2", "lift.card").value, "{elevation.high}");
});

test("typography's keywords are read from inside the value too, as the old value builder wrote them", () => {
  names();
  const $value = { fontFamily: ["Inter"], fontSize: px(16), fontWeight: 400, lineHeight: 1.5, textTransform: "uppercase", fontStyle: "italic" };
  const result = values.importTokens(file({ type: { base: { $type: "typography", $value, $extensions: { [KEY]: { fontStyle: "normal" } } } } }));
  assert.deepEqual(result.changes[0].missing, ["letter spacing"], "it is filled in as far as it goes");
  assert.deepEqual(entry("tier1", "type.base").value, {
    fontFamily: "Inter", fontSize: px(16), fontWeight: 400, lineHeight: 1.5, fontStyle: "normal", textTransform: "uppercase",
  });
});

test("link, boolean and string tokens are still imported", () => {
  addTokens("tier1", "logo", "link", ["a"]);
  addTokens("tier1", "flag", "boolean", ["on", "off"]);
  addTokens("tier1", "copy", "string", ["hi"]);
  const result = values.importTokens(file({
    logo: { a: { $type: "link", $value: "logo.svg" } },
    flag: { $type: "boolean", on: { $value: true }, off: { $value: false } },
    copy: { hi: { $type: "string", $value: "Hello, you" } },
  }));
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(["logo.a", "flag.on", "flag.off", "copy.hi"].map((n) => entry("tier1", n).value), ["logo.svg", true, false, "Hello, you"]);
});

test("the naming builder's file, with no values yet, brings in nothing", () => {
  names();
  const result = values.importTokens(JSON.parse(naming.buildProjectDtcg()));
  assert.deepEqual(result.changes, []);
  // It writes a category with no names yet as a token of its own.
  const named = result.skipped.filter((s) => s.name !== "color");
  assert.equal(named.length, rows().tier1.length + rows().tier2.length);
  assert.deepEqual([...new Set(named.map((s) => s.reason))], ["It has no value in the file."]);
});

test("a token's $extensions are kept through an edit, a reload and an export", () => {
  names();
  const theirs = { "com.figma": { id: "1:2" } };
  values.importTokens(file({ size: { sm: { $type: "dimension", $value: px(4), $extensions: { ...theirs, [KEY]: { later: 1 } } } } }));
  set("tier1", "size.sm", "5px");
  assert.equal(naming.loadProject(clone(naming.serializeProject())), null);
  assert.deepEqual(exported().size.sm, { $type: "dimension", $value: px(5), $extensions: { ...theirs, [KEY]: { later: 1 } } });
  // An import without them leaves them alone, and one with others adds to them.
  values.importTokens(file({ size: { sm: { $type: "dimension", $value: px(6), $extensions: { other: true } } } }));
  assert.deepEqual(exported().size.sm.$extensions, { ...theirs, [KEY]: { later: 1 }, other: true });
});

test("$extensions stay when the value is cleared, and aren't an unattached value on their own", () => {
  names();
  values.importTokens(file({ size: { sm: { $type: "dimension", $value: px(4), $extensions: { x: 1 } } } }));
  naming.switchTier("tier1");
  values.clearTokenValue("size.sm");
  assert.deepEqual(entry("tier1", "size.sm"), { extensions: { x: 1 } });
  assert.equal(naming.loadProject(clone(naming.serializeProject())), null, "the project still opens");
  const c = naming.serializeProject().tiers.tier1.categories.find((x) => x.name === "size");
  assert.equal(naming.noticingUnattached(() => naming.removeCategory(c.id)).left, null);
  assert.equal(values.unattachedList().count, 0);
});

test("a file that isn't tokens is refused with a message", () => {
  names();
  assert.match(values.previewImport(clone(naming.serializeProject())).error, /project file/);
  for (const data of [null, [], "x", {}, { a: { b: {} } }]) assert.match(values.previewImport(data).error, /no design tokens/);
});

test("a name the file has twice counts once, and a calculation needs a type that has them and a token", () => {
  names();
  const result = values.importTokens(file({
    num: { $type: "number", half: { $value: 0.5, $root: { $value: 0.6 } }, leading: { $value: 1.4, $extensions: { [KEY]: { calculation: "calc(1 + 1)" } } } },
    weight: { $type: "fontWeight", bold: { $value: 700, $extensions: { [KEY]: { calculation: "calc({num.half} * 2)" } } } },
  }));
  assert.equal(entry("tier1", "num.half").value, 0.5);
  assert.equal(skippedReason(result, "num.half"), "The file has it twice. The first one counts.");
  assert.match(skippedReason(result, "num.leading"), /^Its calculation can’t be read\. A calculation needs at least one token/);
  assert.match(skippedReason(result, "weight.bold"), /^Its value is a calculation\. Only colors, sizes, durations and numbers/);
});

test("what an import has no place for is listed, and the rest is imported", () => {
  names();
  record("tier1", "size", { status: "deprecated" });
  const result = values.importTokens(file({
    size: { sm: { $type: "dimension", $value: px(4), $deprecated: false } },
    num: { half: { $type: "number", $value: 0.5, $extensions: { [KEY]: { fontStyle: "italic" } } } },
    text: { alias: { $type: "typography", $value: "{type.base}", $extensions: { [KEY]: { textTransform: "uppercase" } } } },
    elevation: { low: { $type: "shadow", $value: { blur: px(2) }, $extensions: { [KEY]: { calculation: { "3.color": "oklch(from {blue.500} l c h)" } } } } },
  }));
  assert.equal(skippedReason(result, "size.sm"), "The file says it isn’t deprecated. An import doesn’t take a deprecation away.");
  assert.equal(skippedReason(result, "num.half"), "Its value has no place for the font style in $extensions.");
  assert.equal(skippedReason(result, "elevation.low"), "Its value has no place for the calculation in $extensions.");
  assert.deepEqual([entry("tier1", "size.sm").value, entry("tier1", "num.half").value], [px(4), 0.5]);
});

test("a reassigned value brings its $extensions, and the token keeps its own", () => {
  names();
  addTokens("tier1", "old", "number", ["a"]);
  values.importTokens(file({
    old: { a: { $type: "number", $value: 0.5, $extensions: { "org.a": 1, "org.b": 1 } } },
    num: { half: { $type: "number", $value: 1.4, $extensions: { "org.b": 2 } } },
  }));
  naming.switchTier("tier1");
  const c = naming.serializeProject().tiers.tier1.categories.find((x) => x.name === "old");
  naming.noticingUnattached(() => naming.removeCategory(c.id));
  const id = values.unattachedList().values[0].id;
  assert.deepEqual(values.reassignUnattached(id, "num.half", { replace: true }), {});
  assert.deepEqual([entry("tier1", "num.half").value, entry("tier1", "num.half").extensions], [0.5, { "org.a": 1, "org.b": 2 }]);
});
