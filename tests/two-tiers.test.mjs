// Tests for a project holding both tiers: switching, project files, and the
// combined exports.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import model from "../tools/token-naming-model.js";
import { presetProject } from "./preset-projects.mjs";

const clone = (v) => JSON.parse(JSON.stringify(v));
const current = () => model.serializeProject().tierMode;

function loadPresets(tier1, tier2) {
  for (const key of [tier1, tier2])
    assert.equal(model.loadTierState(presetProject(key)), null);
  model.switchTier("tier1");
}

// A tier with one category and one axis of literal values.
function tier(mode, category, type, values) {
  return {
    version: 3,
    tierMode: mode,
    namespaceEnabled: false,
    namespaceValue: "",
    axes: [
      { id: "category", name: "category", locked: true, slot: "category" },
      { id: "scale", name: "scale", locked: true, slot: "scale" },
    ],
    categories: [
      {
        id: "cat1",
        name: category,
        dtcgType: type,
        values: { scale: { groups: [{ id: "g1", condition: {}, generator: { type: "custom", config: {}, list: values } }] } },
      },
    ],
  };
}

function loadTiers(a, b) {
  assert.equal(model.loadTierState(a), null);
  assert.equal(model.loadTierState(b), null);
  model.switchTier("tier1");
}

beforeEach(() => model.resetProject());

/* ── Switching ───────────────────────────────────────── */

test("a new project opens on Tier 1 with two empty tiers", () => {
  const p = model.serializeProject();
  assert.equal(p.tierMode, "tier1");
  assert.equal(p.projectTitle, "Design Tokens");
  for (const mode of ["tier1", "tier2"]) {
    assert.deepEqual(p.tiers[mode].categories.map((c) => c.name), ["color"]);
    assert.equal(model.tierTokenCount(mode), 0);
  }
});

test("switching shows each tier's own names and changes neither", () => {
  loadPresets("full", "multi-brand-semantic");
  const before = model.serializeProject();
  const tier1 = model.allTokenNames();
  model.switchTier("tier2");
  assert.ok(model.allTokenNames().every((n) => n.startsWith("mds-")));
  model.switchTier("tier1");
  assert.deepEqual(model.allTokenNames(), tier1);
  assert.deepEqual(model.serializeProject(), before);
});

test("namespace, axes and categories are edited in one tier only", () => {
  loadPresets("full", "semantic-color");
  const tier2 = clone(model.serializeProject().tiers.tier2);
  model.setNamespace("core");
  model.insertAxis("density");
  model.addCategory("motion", "duration");
  assert.deepEqual(model.serializeProject().tiers.tier2, tier2);
  model.switchTier("tier2");
  model.setNamespace("app");
  assert.equal(model.serializeProject().tiers.tier1.namespaceValue, "core");
  assert.equal(model.serializeProject().tiers.tier2.namespaceValue, "app");
});

test("Clear empties the current tier only", () => {
  loadPresets("full", "semantic-color");
  const count = model.tierTokenCount("tier2");
  model.clearTier();
  assert.equal(model.tierTokenCount("tier1"), 0);
  assert.equal(model.tierTokenCount("tier2"), count);
});

test("tierTokenCount follows edits to either tier without switching", () => {
  loadPresets("full", "semantic-color");
  assert.equal(model.tierTokenCount("tier2"), 9);
  assert.equal(current(), "tier1");
  model.switchTier("tier2");
  model.clearTier();
  model.switchTier("tier1");
  assert.equal(model.tierTokenCount("tier2"), 0);
});

/* ── Project files ───────────────────────────────────── */

test("a project file brings back both tiers, the title and the shown tier", () => {
  loadPresets("families", "multi-brand-semantic");
  model.switchTier("tier2");
  const file = clone({ ...model.serializeProject(), projectTitle: "Mosaic" });
  assert.equal(file.version, 5);
  model.resetProject();
  assert.equal(model.loadProject(clone(file)), null);
  assert.deepEqual(model.serializeProject(), file);
});

test("an older file replaces its own tier and leaves the other alone", () => {
  const old = (name) =>
    JSON.parse(readFileSync(new URL(`../docs/fixtures/naming-builder/${name}/project.json`, import.meta.url), "utf8"));
  assert.equal(model.projectFileTier(old("basic")), "tier1");
  assert.equal(model.projectFileTier(old("multi-brand-semantic")), "tier2");
  assert.equal(model.projectFileTier(model.serializeProject()), null);

  assert.equal(model.loadProject(old("basic")), null);
  const tier1 = clone(model.serializeProject().tiers.tier1);
  assert.equal(model.loadProject(old("multi-brand-semantic")), null);
  assert.equal(current(), "tier2");
  assert.deepEqual(model.serializeProject().tiers.tier1, tier1);
  assert.ok(model.tierTokenCount("tier1") > 0 && model.tierTokenCount("tier2") > 0);
});

test("an older file's title is used only when the project has no title of its own", () => {
  const load = (projectTitle) => {
    model.loadProject({ ...tier("tier1", "space", "dimension", ["4"]), projectTitle });
    return model.serializeProject().projectTitle;
  };
  assert.equal(load("Tier 1 Tokens"), "Design Tokens");
  assert.equal(load("Acme"), "Acme");
  assert.equal(load("Other"), "Acme");
});

test("a bad project file is refused and the project is kept", () => {
  loadPresets("full", "semantic-color");
  const before = model.serializeProject();
  const bad = (change) => {
    const p = clone(before);
    change(p);
    return p;
  };
  const cases = [
    [null, /Invalid project data/],
    [bad((p) => (p.version = 6)), /version 1 to 5/],
    [bad((p) => (p.tierMode = "tier3")), /Invalid tier/],
    [bad((p) => delete p.tiers), /missing its tiers/],
    [bad((p) => delete p.tiers.tier2), /missing Tier 2/],
    [bad((p) => (p.tiers.tier1.axes = [])), /^Tier 1: /],
    [bad((p) => (p.tiers.tier2.categories[0].dtcgType = "nope")), /^Tier 2: Unknown token type/],
  ];
  for (const [file, message] of cases) {
    assert.match(model.loadProject(file), message);
    assert.deepEqual(model.serializeProject(), before);
  }
});

/* ── Combined exports ────────────────────────────────── */

// Every token in a tokens.json tree as "path: type", types inherited.
function dtcgTokens(json) {
  const out = [];
  (function walk(node, path, type) {
    type = node.$type || type;
    if ("$value" in node) out.push(`${path.join(".")}: ${type}`);
    Object.keys(node).forEach((k) => k.startsWith("$") || walk(node[k], [...path, k], type));
  })(JSON.parse(json), [], "");
  return out.sort();
}

test("combined CSS and Markdown hold both tiers", () => {
  loadPresets("full", "semantic-color");
  const names = [...model.buildProjectCss().matchAll(/^  --(\S+): ;$/gm)].map((m) => m[1]);
  assert.equal(names.length, model.tierTokenCount("tier1") + model.tierTokenCount("tier2"));
  assert.ok(names.includes("color-blue-100") && names.includes("color-action-primary"));
  const spec = model.buildProjectSpec();
  assert.deepEqual(spec.match(/^##? .*/gm), [
    "# Design Tokens",
    "## Tier 1 · Primitive Naming Convention",
    "## Tier 2 · Semantic Naming Convention",
  ]);
  assert.equal(spec.match(/Generated with/g).length, 1);
  assert.equal(current(), "tier1");
});

test("combined tokens.json holds every token of both tiers with its type", () => {
  loadPresets("full", "semantic-color");
  const tier1 = dtcgTokens(model.buildDtcgExport());
  model.switchTier("tier2");
  const tier2 = dtcgTokens(model.buildDtcgExport());
  assert.deepEqual(dtcgTokens(model.buildProjectDtcg()), [...tier1, ...tier2].sort());
});

test("a category typed differently in each tier keeps both types", () => {
  loadTiers(tier("tier1", "border", "dimension", ["1", "2"]), tier("tier2", "border", "border", ["card"]));
  assert.deepEqual(dtcgTokens(model.buildProjectDtcg()), [
    "border.1: dimension",
    "border.2: dimension",
    "border.card: border",
  ]);
});

test("a tier with no tokens is left out of the combined export", () => {
  loadPresets("full", "semantic-color");
  const alone = model.buildDtcgExport();
  model.switchTier("tier2");
  model.clearTier();
  assert.equal(model.buildProjectDtcg(), alone);
  assert.ok(!model.buildProjectCss().includes("Tier 2"));
});

test("a name both tiers make is a collision", () => {
  loadTiers(tier("tier1", "space", "dimension", ["sm", "md"]), tier("tier2", "space", "dimension", ["md", "lg"]));
  assert.deepEqual(model.projectCollisions(), ["space-md (in both tiers)"]);
  loadPresets("full", "semantic-color");
  assert.deepEqual(model.projectCollisions(), []);
});

test("$type comes before the tokens, even when their names are numbers", () => {
  loadTiers(tier("tier1", "space", "dimension", ["4", "8"]), tier("tier2", "color", "color", ["text"]));
  for (const json of [model.buildDtcgExport(), model.buildProjectDtcg()])
    assert.match(json, /"space": \{\n\s+"\$type": "dimension",\n\s+"4": /);
});
