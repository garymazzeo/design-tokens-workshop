// Tests for token values: version 5 project files, the values model, and one
// saved project shared by the naming builder and the values page.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { PRESETS, presetProject } from "./preset-projects.mjs";

const require = createRequire(import.meta.url);
const FILES = ["token-naming-model.js", "token-values-model.js", "project-store.js"].map((f) =>
  require.resolve(`../tools/${f}`),
);

// What one open page has: its own copy of the models, and a store on the
// browser storage it shares with the other pages.
function openPage(storage) {
  FILES.forEach((f) => delete require.cache[f]);
  const [naming, values, { createProjectStore }] = FILES.map((f) => require(f));
  naming.resetProject();
  const store = createProjectStore({ model: naming, storage: () => storage });
  return { naming, values, store, error: store.load().error };
}

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    writes: 0,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem(k, v) {
      this.writes++;
      data.set(k, String(v));
    },
  };
}

const clone = (v) => JSON.parse(JSON.stringify(v));
const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../docs/fixtures/naming-builder/${name}`, import.meta.url)));
const NO_VALUES = { tier1: {}, tier2: {} };

// Tier 1 with number tokens opacity.<values>.
function nameNumbers({ naming }, ...list) {
  naming.switchTier("tier1");
  naming.addCategory("opacity", "number");
  list.forEach((v) => addNumber({ naming }, v));
}

function tier1Category(naming, name) {
  return naming.serializeProject().tiers.tier1.categories.find((c) => c.name === name);
}

function addNumber({ naming }, value) {
  const c = tier1Category(naming, "opacity");
  assert.notEqual(naming.addGroupValue(c.id, "scale", c.values.scale.groups[0].id, value), false);
}

const valueOf = (page, name) => page.naming.serializeProject().values.tier1[name]?.value;
const names = (page) => page.naming.allTokens().map((t) => t.path.join("."));

let page;
beforeEach(() => {
  page = openPage(fakeStorage());
  nameNumbers(page, "half", "full");
});

/* ── Project files ───────────────────────────────────── */

test("a project file is version 5 and gives its values back when opened", () => {
  assert.deepEqual(page.values.setTokenValue("opacity.half", "0.5"), {});
  const file = clone(page.naming.serializeProject());
  assert.equal(file.version, 5);
  assert.deepEqual(file.values, { tier1: { "opacity.half": { value: 0.5, type: "number" } }, tier2: {} });

  page.naming.resetProject();
  assert.deepEqual(page.naming.serializeProject().values, NO_VALUES);
  assert.equal(page.naming.loadProject(file), null);
  assert.deepEqual(clone(page.naming.serializeProject()), file);
});

test("a version 4 file loads both tiers with no values", () => {
  page.naming.loadTierState(presetProject("semantic-color"));
  const { values, ...v4 } = clone({ ...page.naming.serializeProject(), version: 4 });
  page.naming.switchTier("tier1");
  page.values.setTokenValue("opacity.half", "0.5");

  assert.equal(page.naming.projectFileTier(v4), null);
  assert.equal(page.naming.loadProject(v4), null);
  const loaded = page.naming.serializeProject();
  assert.deepEqual(loaded.tiers, v4.tiers);
  assert.deepEqual(loaded.values, NO_VALUES);
});

test("files from before version 4 open with their names and no values", () => {
  for (const file of ["basic/project.json", "legacy-v1-families/source.json", "nested-branches-tier2/source.json"]) {
    page.naming.resetProject();
    assert.equal(page.naming.loadProject(fixture(file)), null);
    assert.ok(page.naming.tokenCount() > 0, file);
    assert.deepEqual(page.naming.serializeProject().values, NO_VALUES);
  }
});

test("a one-tier file replaces that tier's names and loses no values", () => {
  page.values.setTokenValue("opacity.half", "0.5");
  assert.equal(page.naming.loadProject(fixture("basic/project.json")), null);
  assert.equal(valueOf(page, "opacity.half"), 0.5);
});

test("a file with bad values is refused and the project is kept", () => {
  page.values.setTokenValue("opacity.half", "0.5");
  const before = clone(page.naming.serializeProject());
  for (const values of [[], "x", { tier1: [] }, { tier1: { "opacity.half": 1 } }, { tier2: { a: {} } }]) {
    assert.match(page.naming.loadProject({ ...before, projectTitle: "Bad", values }), /values/);
    assert.deepEqual(clone(page.naming.serializeProject()), before);
  }
});

test("what a later version adds beside a value is kept", () => {
  const file = clone(page.naming.serializeProject());
  file.values.tier1["opacity.half"] = { value: 1, modes: { dark: 2 } };
  page.naming.loadProject(file);
  page.values.setTokenValue("opacity.half", "3");
  assert.deepEqual(page.naming.serializeProject().values.tier1["opacity.half"], { value: 3, modes: { dark: 2 }, type: "number" });
});

/* ── Naming edits ────────────────────────────────────── */

test("naming undo and redo leave values alone", () => {
  const before = clone(page.naming.serializeNames());
  addNumber(page, "quarter");
  const after = clone(page.naming.serializeNames());
  page.values.setTokenValue("opacity.half", "0.5");

  assert.equal(page.naming.loadNames(before), null);
  assert.deepEqual(names(page), ["opacity.half", "opacity.full"]);
  assert.equal(valueOf(page, "opacity.half"), 0.5);
  assert.equal(page.naming.loadNames(after), null);
  assert.equal(names(page).length, 3);
  assert.equal(valueOf(page, "opacity.half"), 0.5);
});

test("undoing an import brings the old values back, but keeps values entered since", () => {
  const { naming, values } = page;
  values.setTokenValue("opacity.half", "0.5");
  values.setTokenValue("opacity.full", "1");
  const before = clone(naming.serializeProject());
  const other = clone(before);
  other.projectTitle = "Other";
  other.values.tier1 = { "opacity.half": { value: 5 } };
  naming.loadProject(other);
  const step = naming.undoStep(before);
  values.setTokenValue("opacity.half", "0.7");

  const redo = naming.applyStep(step);
  assert.equal(naming.serializeProject().projectTitle, "Design Tokens");
  assert.equal(valueOf(page, "opacity.half"), 0.7);
  assert.equal(valueOf(page, "opacity.full"), 1);
  naming.applyStep(redo);
  assert.equal(naming.serializeProject().projectTitle, "Other");
  assert.equal(valueOf(page, "opacity.half"), 0.7);
  assert.equal(valueOf(page, "opacity.full"), undefined);
});

/* ── The values model ────────────────────────────────── */

test("the list shows the current tier's categories, names, types and values", () => {
  const NO_ALIAS = { aliased: false, resolved: undefined, errors: [], waiting: [], flagged: false, parts: null, description: "", ownDescription: "", recordStatus: null };
  page.values.setTokenValue("opacity.half", "0.5");
  const [color, opacity] = page.values.valueList();
  assert.deepEqual([color.name, color.tokens, color.filled, color.total], ["color", [], 0, 0]);
  assert.deepEqual([opacity.filled, opacity.total], [1, 2]);
  assert.deepEqual(opacity.tokens, [
    { name: "opacity.half", path: ["opacity", "half"], lastPart: "half", type: "number", value: 0.5, filled: true, missing: [], ...NO_ALIAS, resolved: 0.5, status: "raw" },
    { name: "opacity.full", path: ["opacity", "full"], lastPart: "full", type: "number", value: undefined, filled: false, missing: [], ...NO_ALIAS, status: "unfilled" },
  ]);
  page.naming.switchTier("tier2");
  assert.deepEqual(page.values.valueList().map((c) => [c.name, c.tokens.length]), [["color", 0]]);
});

test("numbers are read as numbers, and an empty field clears the value", () => {
  for (const [text, value] of [["12", 12], [" -0.25 ", -0.25], [".5", 0.5], ["1e3", 1000], ["0", 0]]) {
    assert.deepEqual(page.values.setTokenValue("opacity.half", text), {});
    assert.equal(valueOf(page, "opacity.half"), value);
  }
  assert.deepEqual(page.values.setTokenValue("opacity.half", "  "), {});
  assert.deepEqual(page.naming.serializeProject().values, NO_VALUES);
});

test("invalid input gives an error and keeps the saved value", () => {
  page.values.setTokenValue("opacity.half", "0.5");
  for (const text of ["abc", "12px", "1,5", "0x10", "Infinity", "1e999", "--1"]) {
    assert.match(page.values.setTokenValue("opacity.half", text).error, /number/i, text);
    assert.equal(valueOf(page, "opacity.half"), 0.5);
  }
});

test("only a token that exists and has a type can be given a value", () => {
  const { naming, values } = page;
  assert.match(values.setTokenValue("opacity.nope", "1").error, /no longer exists/);
  assert.equal(values.canEdit("number"), true);
  naming.setCategoryType(tier1Category(naming, "opacity").id, "");
  assert.equal(values.canEdit(""), false);
  assert.match(values.setTokenValue("opacity.half", "1").error, /no type/);
  assert.deepEqual(naming.serializeProject().values, NO_VALUES);
});

/* ── One project, two pages ──────────────────────────── */

// The naming builder and the values page, open on the same saved project.
function openBoth() {
  const storage = fakeStorage();
  const a = openPage(storage);
  nameNumbers(a, "half", "full");
  a.store.save();
  return { storage, a, b: openPage(storage) };
}

test("loading and saving a project again changes nothing, so it never looks edited", () => {
  const { naming } = page;
  for (const { key } of PRESETS) {
    naming.resetProject();
    const fresh = clone(naming.serializeProject());
    naming.switchTier("tier2");
    naming.switchTier("tier1");
    assert.deepEqual(naming.serializeProject(), fresh);
    assert.equal(naming.loadTierState(presetProject(key)), null);
    const saved = clone(naming.serializeProject());
    naming.loadProject(saved);
    assert.deepEqual(clone(naming.serializeProject()), saved, key);
    const mode = saved.tierMode;
    naming.switchTier(mode === "tier1" ? "tier2" : "tier1");
    naming.switchTier(mode);
    assert.deepEqual(clone(naming.serializeProject()), saved, key);
  }
});

test("a saved value is still there after a reload", () => {
  const { storage, b } = openBoth();
  b.values.setTokenValue("opacity.half", "0.5");
  b.store.save();
  assert.equal(valueOf(openPage(storage), "opacity.half"), 0.5);
});

test("each open page picks up what the other saved", () => {
  const { a, b } = openBoth();
  b.values.setTokenValue("opacity.half", "0.5");
  b.store.save();
  assert.deepEqual(a.store.sync(), { names: false, values: true });
  assert.equal(valueOf(a, "opacity.half"), 0.5);

  addNumber(a, "quarter");
  a.store.save();
  assert.deepEqual(b.store.sync(), { names: true, values: false });
  assert.deepEqual(names(b), ["opacity.half", "opacity.full", "opacity.quarter"]);
  assert.deepEqual(b.store.sync(), { names: false, values: false });
  assert.equal(b.store.status().savedAt, a.store.status().savedAt);
});

test("neither page overwrites newer work it has not seen", () => {
  const { storage, a, b } = openBoth();
  addNumber(a, "quarter"); // not saved yet
  b.values.setTokenValue("opacity.half", "0.5");
  b.store.save();
  a.store.save();
  b.values.setTokenValue("opacity.full", "1");
  b.store.save();
  a.naming.setNamespace("m");
  a.naming.setNamespace("");
  a.store.save();

  for (const p of [a, b, openPage(storage)]) {
    p.store.sync();
    assert.deepEqual(names(p), ["opacity.half", "opacity.full", "opacity.quarter"]);
    assert.equal(valueOf(p, "opacity.half"), 0.5);
    assert.equal(valueOf(p, "opacity.full"), 1);
  }
});

test("records and state meanings written on two pages are both kept", () => {
  const { storage, a, b } = openBoth();
  a.values.updateRecord("opacity.half", { what: "Half." }); // not saved yet
  a.values.setStateMeaning("hover", "Pointed at.");
  b.values.updateRecord("opacity", { what: "Opacities." });
  b.values.setStateMeaning("pressed", "Held down.");
  b.store.save();
  a.store.save();
  b.values.updateRecord("opacity", { why: "Plain." });
  b.store.save();
  for (const p of [a, b, openPage(storage)]) {
    p.store.sync();
    const { records, stateMeanings } = p.naming.serializeProject();
    assert.deepEqual(records.tier1, {
      "opacity.half": { status: "experimental", what: "Half." },
      opacity: { status: "experimental", what: "Opacities.", why: "Plain." },
    });
    assert.deepEqual(stateMeanings, { hover: "Pointed at.", pressed: "Held down." });
  }
});

test("a description and a value written for one token on two pages are both kept", () => {
  const { storage, a, b } = openBoth();
  a.values.setTokenDescription("opacity.half", "Half see-through."); // not saved yet
  b.values.setTokenValue("opacity.half", "0.5");
  b.store.save();
  a.store.save();
  for (const p of [a, b, openPage(storage)]) {
    p.store.sync();
    assert.deepEqual(p.naming.serializeProject().values.tier1["opacity.half"], { value: 0.5, type: "number", description: "Half see-through." });
  }
});

test("an unsaved edit survives picking up the other page's changes", () => {
  const { a, b } = openBoth();
  addNumber(a, "quarter");
  b.values.setTokenValue("opacity.half", "0.5");
  b.store.save();
  a.store.sync();
  assert.ok(names(a).includes("opacity.quarter"));
  a.store.save();
  b.store.sync();
  assert.ok(names(b).includes("opacity.quarter"));
});

test("clearing a value clears it on the other page, and is not brought back", () => {
  const { a, b } = openBoth();
  b.values.setTokenValue("opacity.half", "0.5");
  b.store.save();
  a.store.sync();
  b.values.setTokenValue("opacity.half", "");
  b.store.save();
  addNumber(a, "quarter");
  a.store.save();
  assert.equal(valueOf(a, "opacity.half"), undefined);
  b.store.sync();
  assert.equal(valueOf(b, "opacity.half"), undefined);
});

test("each page keeps its own tier, and they don't save back and forth", () => {
  const { storage, a, b } = openBoth();
  b.naming.switchTier("tier2");
  b.store.save();
  assert.equal(openPage(storage).naming.currentTier(), "tier2");
  const { writes } = storage;
  for (let i = 0; i < 3; i++) {
    for (const p of [a, b]) {
      p.store.sync();
      p.store.save();
    }
  }
  assert.equal(storage.writes, writes);
  assert.equal(a.naming.currentTier(), "tier1");
  assert.equal(b.naming.currentTier(), "tier2");
});

test("opening a project file on one page replaces the project on both", () => {
  const { a, b } = openBoth();
  a.values.setTokenValue("opacity.full", "1");
  a.store.save();
  const other = openPage(fakeStorage());
  nameNumbers(other, "low");
  other.values.setTokenValue("opacity.low", "0.1");
  assert.equal(b.store.open(clone(other.naming.serializeProject())), null);
  a.store.sync();
  for (const p of [a, b]) {
    assert.deepEqual(names(p), ["opacity.low"]);
    assert.deepEqual(p.naming.serializeProject().values.tier1, { "opacity.low": { value: 0.1, type: "number" } });
  }
  assert.match(b.store.open({ version: 99 }), /version/);
  assert.deepEqual(names(b), ["opacity.low"]);
});

test("a project saved by the one-tier or version 4 builder is picked up, and left as it was", () => {
  const { values, ...v4 } = clone({ ...page.naming.serializeProject(), version: 4 });
  for (const key of ["tier-naming-builder:v2", "tier1-axis-builder:v1"]) {
    const storage = fakeStorage({ [key]: JSON.stringify(v4) });
    const p = openPage(storage);
    assert.deepEqual(names(p), ["opacity.half", "opacity.full"]);
    p.values.setTokenValue("opacity.half", "0.5");
    p.store.save();
    assert.equal(storage.getItem(key), JSON.stringify(v4));
    assert.equal(valueOf(openPage(storage), "opacity.half"), 0.5);
  }
});

test("storage that refuses to save is reported, and the work stays on the page", () => {
  const storage = fakeStorage();
  const p = openPage(storage);
  nameNumbers(p, "half");
  storage.setItem = () => {
    throw new Error("full");
  };
  p.store.save();
  assert.equal(p.store.status().failed, true);
  assert.deepEqual(names(p), ["opacity.half"]);
  assert.equal(openPage({ getItem() { throw new Error("blocked"); } }).error, null);
});

test("saved data that can't be opened is reported, and kept aside when new work is saved", () => {
  for (const bad of ["{oops", JSON.stringify({ version: 99, tiers: {} })]) {
    const storage = fakeStorage({ "design-tokens-project": bad });
    const p = openPage(storage);
    assert.ok(p.error);
    assert.equal(storage.getItem("design-tokens-project"), bad);
    nameNumbers(p, "half");
    p.store.save();
    assert.equal(p.store.status().failed, false);
    assert.equal(storage.getItem("design-tokens-project:unreadable"), bad);
    assert.deepEqual(names(openPage(storage)), ["opacity.half"]);
    assert.equal(p.store.open(clone(page.naming.serializeProject())), null);
    assert.equal(storage.getItem("design-tokens-project:unreadable"), bad);
    assert.equal(names(openPage(storage)).length, 2);
  }
});

test("a rename on one page reaches the other with its values and unattached list", () => {
  const { a, b } = openBoth();
  b.values.setTokenValue("opacity.half", "0.5");
  b.values.setTokenValue("opacity.full", "1");
  b.store.save();
  a.store.sync();
  const c = tier1Category(a.naming, "opacity");
  const group = c.values.scale.groups[0].id;
  // Two groups would be needed for a clash, so remove full and rename half to it.
  a.naming.removeGroupValue(c.id, "scale", group, 1);
  a.naming.renameGroupValue(c.id, "scale", group, 0, "full");
  a.store.save();
  assert.deepEqual(b.store.sync(), { names: true, values: true });
  assert.deepEqual(b.naming.serializeProject().values.tier1, { "opacity.full": { value: 0.5, type: "number" } });
  assert.deepEqual(b.values.unattachedList().values.map((v) => [v.name, v.text]), [["opacity.full", "1"]]);
  // Deleting it on one page while the other saves something else first.
  b.values.deleteUnattached([b.values.unattachedList().values[0].id]);
  a.values.setTokenDescription("opacity.full", "Half, renamed.");
  a.store.save();
  b.store.save();
  a.store.sync();
  for (const p of [a, b]) {
    assert.equal(p.naming.serializeProject().unattached, undefined);
    assert.equal(p.naming.serializeProject().values.tier1["opacity.full"].description, "Half, renamed.");
  }
});
