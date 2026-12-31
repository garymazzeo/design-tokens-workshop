// Tests for the project settings, the reference viewport and base font size
// that static values are worked out for, and for the screen-size units that
// need them. Through the values model and the shared project, as the pages use
// them, with a stand-in for the browser, which works the results out there.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cssMath } from "./css-math.mjs";

const require = createRequire(import.meta.url);
const FILES = ["token-naming-model.js", "token-values-model.js", "project-store.js"].map((f) =>
  require.resolve(`../tools/${f}`),
);
const clone = (v) => JSON.parse(JSON.stringify(v));
const px = (value) => ({ value, unit: "px" });
const rem = (value) => ({ value, unit: "rem" });
const DEFAULTS = { projectVersion: "", viewportWidth: 1440, viewportHeight: 900, baseFontSize: 16 };

// What one open page has: its own copy of the models, and a store on the
// browser storage it shares with the other pages.
function openPage(storage) {
  FILES.forEach((f) => delete require.cache[f]);
  const [naming, values, { createProjectStore }] = FILES.map((f) => require(f));
  values.setCalculator(cssMath);
  naming.resetProject();
  const store = createProjectStore({ model: naming, storage: () => storage });
  store.load();
  return { naming, values, store };
}

function fakeStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
}

let storage, page, naming, values;
beforeEach(() => {
  storage = fakeStorage();
  page = openPage(storage);
  ({ naming, values } = page);
  addTokens("tier1", "size", "dimension", ["sm", "lg", "rem", "dialog", "x"]);
  addTokens("tier1", "num", "number", ["two", "x"]);
  addTokens("tier2", "gap", "dimension", ["page"]);
  setOk("tier1", "size.sm", "16px");
  setOk("tier1", "size.lg", "40px");
  setOk("tier1", "size.rem", "2rem");
  setOk("tier1", "size.dialog", "1000px");
  setOk("tier1", "num.two", "2");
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
const set = (tier, name, input) => {
  naming.switchTier(tier);
  return values.setTokenValue(name, input);
};
const setOk = (...args) => assert.deepEqual(set(...args), {}, JSON.stringify(args));
const resultOn = (p, tier, name) =>
  p.naming.withTier(tier, () => p.values.valueList().flatMap((c) => c.tokens).find((t) => t.name === name).resolved);
const result = (tier, name) => resultOn(page, tier, name);
const saved = () => clone(naming.serializeProject()).settings;

/* ── Screen-size units ───────────────────────────────── */

test("each screen-size unit is worked out at the reference viewport, in px", () => {
  const percent = { w: 14.4, h: 9, min: 9, max: 14.4 };
  for (const [side, one] of Object.entries(percent))
    for (const size of ["", "s", "l", "d"]) {
      const unit = `${size}v${side}`;
      for (const [tier, name] of [["tier1", "size.x"], ["tier2", "gap.page"]]) {
        setOk(tier, name, `{size.sm} + 2${unit}`);
        assert.deepEqual(result(tier, name), px(16 + 2 * one), `${unit} in ${tier}`);
      }
    }
  assert.deepEqual(values.setProjectSettings({ viewportWidth: "400", viewportHeight: "800" }), {});
  setOk("tier1", "size.x", "{size.sm} + 1vmin");
  assert.deepEqual(result("tier1", "size.x"), px(20));
  setOk("tier1", "size.x", "{size.sm} + 1VMAX");
  assert.deepEqual(result("tier1", "size.x"), px(24));
});

test("a static value is in px when a screen-size unit is used, through every token, and in rem still when none is", () => {
  setOk("tier1", "size.x", "min({size.rem}, 90vh)");
  assert.deepEqual(result("tier1", "size.x"), px(32));
  setOk("tier2", "gap.page", "{size.x} * 2");
  assert.deepEqual(result("tier2", "gap.page"), px(64));
  setOk("tier2", "gap.page", "{size.rem} * 2");
  assert.deepEqual(result("tier2", "gap.page"), rem(4));
});

test("a calculation with a screen-size unit needs a token, and gives a size", () => {
  assert.match(set("tier1", "size.x", "min(10px, 2vw)").error, /at least one token/);
  assert.match(set("tier2", "gap.page", "calc(2vw * 2)").error, /at least one token/);
  assert.equal(set("tier1", "num.x", "{num.two} * 2vw").error, "vw is for a size, so it can't be used to calculate a number.");
  setOk("tier1", "size.x", "{num.two} * 2vw");
  assert.deepEqual(result("tier1", "size.x"), px(57.6));
});

test("Tier 2 takes screen-size units but still no other sizes", () => {
  setOk("tier2", "gap.page", "clamp({size.sm}, 2vw, {size.lg})");
  assert.deepEqual(result("tier2", "gap.page"), px(28.8));
  assert.match(set("tier2", "gap.page", "clamp({size.sm}, 1rem + 2vw, {size.lg})").error, /in rem belongs in Tier 1.*screen-size units/);
});

test("units that follow the writing direction are refused, with what to use", () => {
  for (const [unit, other] of [["vi", "vw"], ["dvb", "dvh"]])
    assert.equal(
      set("tier1", "size.x", `{size.sm} + 2${unit}`).error,
      `2${unit} can't be used, as ${unit} depends on the direction the page is written in. Use ${other}.`,
    );
});

/* ── The settings ────────────────────────────────────── */

test("the reference height changes a static value on the page and in tokens.json, and not the CSS file", () => {
  setOk("tier2", "gap.page", "min({size.dialog}, 90vh)");
  assert.deepEqual(result("tier2", "gap.page"), px(810));
  const { css } = values.exportCss();
  assert.match(css, /--gap-page: min\(var\(--size-dialog\), 90vh\);/);

  assert.deepEqual(values.setProjectSettings({ viewportHeight: "700" }), {});
  assert.deepEqual(result("tier2", "gap.page"), px(630));
  const { gap } = JSON.parse(values.exportTokens().json);
  assert.deepEqual(gap.page.$value, px(630));
  assert.deepEqual(gap.page.$extensions, { "design-tokens-workshop": { calculation: "min({size.dialog}, 90vh)" } });
  assert.equal(values.exportCss().css, css);
});

test("a rem size mixed with a px one follows the base font size, and one only in rem doesn't", () => {
  setOk("tier1", "size.x", "{size.rem} + 1px");
  setOk("tier2", "gap.page", "{size.rem} * 2");
  assert.deepEqual(result("tier1", "size.x"), px(33));
  values.setProjectSettings({ baseFontSize: "20" });
  assert.deepEqual(result("tier1", "size.x"), px(41));
  assert.deepEqual(result("tier2", "gap.page"), rem(4));
});

test("an import works static values out again for this project's settings", () => {
  setOk("tier2", "gap.page", "min({size.dialog}, 90vh)");
  const file = JSON.parse(values.exportTokens().json);
  values.setProjectSettings({ viewportHeight: "500" });
  naming.switchTier("tier2");
  values.clearTokenValue("gap.page");
  assert.deepEqual(values.importTokens(file).changes.map((c) => c.name), ["gap.page"]);
  assert.deepEqual(result("tier2", "gap.page"), px(450));
});

test("settings are read as px, and a wrong one is refused with why and changes nothing", () => {
  assert.deepEqual(values.projectSettings(), DEFAULTS);
  assert.deepEqual(values.setProjectSettings({ viewportWidth: " 390 ", viewportHeight: "844px", baseFontSize: "17.5" }), {});
  const now = { ...DEFAULTS, viewportWidth: 390, viewportHeight: 844, baseFontSize: 17.5 };
  assert.deepEqual(values.projectSettings(), now);

  const { errors } = values.setProjectSettings({ viewportWidth: "0", viewportHeight: "-5", baseFontSize: "" });
  assert.deepEqual(errors, {
    viewportWidth: "Enter a width above 0, in px.",
    viewportHeight: "Enter a height above 0, in px.",
    baseFontSize: "Enter a font size above 0, in px.",
  });
  for (const wrong of ["1rem", "wide", "1e999", "10 20"])
    assert.deepEqual(Object.keys(values.setProjectSettings({ viewportWidth: "500", baseFontSize: wrong }).errors), ["baseFontSize"], wrong);
  assert.deepEqual(values.projectSettings(), now);
});

test("changing the settings is one undo step, and stays in the tier shown", () => {
  values.setProjectSettings({ viewportWidth: "390", viewportHeight: "844", baseFontSize: "18" });
  naming.switchTier("tier1");
  assert.deepEqual(values.undoValueChange(), { tier: "tier1", settings: null });
  assert.deepEqual(values.projectSettings(), DEFAULTS);
  assert.equal(values.valueHistory().canUndo, false);
  assert.deepEqual(values.redoValueChange(), { tier: "tier1", settings: null });
  assert.deepEqual(values.projectSettings(), { ...DEFAULTS, viewportWidth: 390, viewportHeight: 844, baseFontSize: 18 });
  values.setProjectSettings({ viewportWidth: "390" });
  values.undoValueChange();
  assert.deepEqual(values.projectSettings(), DEFAULTS, "setting the same again added no step");
});

/* ── The project file and other pages ────────────────── */

test("the project file holds the settings, and gives them back when opened", () => {
  assert.equal(saved(), undefined, "a project with the defaults has nothing to save");
  values.setProjectSettings({ viewportHeight: "700", baseFontSize: "18" });
  const file = clone(naming.serializeProject());
  assert.deepEqual(file.settings, { viewportHeight: 700, baseFontSize: 18 });
  naming.resetProject();
  assert.deepEqual(values.projectSettings(), DEFAULTS);
  assert.equal(naming.loadProject(file), null);
  assert.deepEqual(clone(naming.serializeProject()), file);
  values.setProjectSettings({ viewportHeight: "900", baseFontSize: "16" });
  assert.equal(saved(), undefined);
});

test("older files open with the defaults, and one with only one tier's names keeps the settings", () => {
  values.setProjectSettings({ viewportHeight: "700" });
  const { settings, ...v5 } = clone(naming.serializeProject());
  const oneTier = { ...clone(naming.serializeTier()), tierMode: "tier1" };
  assert.equal(naming.loadProject(oneTier), null);
  assert.equal(values.projectSettings().viewportHeight, 700);
  for (const older of [v5, { ...v5, version: 4 }]) {
    values.setProjectSettings({ viewportHeight: "700" });
    assert.equal(naming.loadProject(older), null);
    assert.deepEqual(values.projectSettings(), DEFAULTS);
  }
});

test("a file with bad settings is refused and the project is kept", () => {
  values.setProjectSettings({ viewportHeight: "700" });
  const before = clone(naming.serializeProject());
  for (const settings of [[], "x", 0, { viewportWidth: 0 }, { viewportHeight: "900" }, { baseFontSize: -16 }, { baseFontSize: null }]) {
    assert.match(naming.loadProject({ ...before, projectTitle: "Bad", settings }) ?? "", /settings/, JSON.stringify(settings));
    assert.deepEqual(clone(naming.serializeProject()), before);
  }
});

test("an open page picks up settings changed on another, and a save from the naming builder keeps them", () => {
  setOk("tier2", "gap.page", "min({size.dialog}, 90vh)");
  page.store.save();
  const builder = openPage(storage);
  const other = openPage(storage);
  values.setProjectSettings({ viewportHeight: "700" });
  page.store.save();
  assert.deepEqual(other.store.sync(), { names: false, values: true });
  assert.deepEqual(resultOn(other, "tier2", "gap.page"), px(630));

  builder.naming.setNamespace("m"); // it hasn't seen the change yet
  builder.store.save();
  page.store.sync();
  for (const p of [page, builder, openPage(storage)]) assert.equal(p.values.projectSettings().viewportHeight, 700);
});

test("settings changed on two pages are both kept, and one put back to its default is on the other too", () => {
  page.store.save();
  const other = openPage(storage);
  values.setProjectSettings({ viewportHeight: "700" }); // not saved yet
  other.values.setProjectSettings({ baseFontSize: "18" });
  other.store.save();
  page.store.save();
  other.store.sync();
  for (const p of [page, other]) assert.deepEqual(p.values.projectSettings(), { ...DEFAULTS, viewportHeight: 700, baseFontSize: 18 });
  other.values.setProjectSettings({ viewportHeight: "900", baseFontSize: "16" });
  other.store.save();
  page.store.save();
  for (const p of [page, openPage(storage)]) assert.deepEqual(p.values.projectSettings(), DEFAULTS);
});

test("undoing names leaves the settings, and undoing an import in the naming builder puts them back", () => {
  const names = clone(naming.serializeNames());
  values.setProjectSettings({ viewportHeight: "700" });
  const back = naming.applyStep(names);
  assert.equal(values.projectSettings().viewportHeight, 700);
  naming.applyStep(back);

  const before = naming.serializeProject();
  naming.resetProject();
  const redo = naming.applyStep(naming.undoStep(before));
  assert.equal(values.projectSettings().viewportHeight, 700);
  naming.applyStep(redo);
  assert.deepEqual(values.projectSettings(), DEFAULTS);
});

/* ── From the naming builder ─────────────────────────── */
// It has no values model, so it changes them through the naming model and keeps
// the step back in its own history.

test("a setting changed on the naming builder changes static values on an open values page, and so do undo and redo", () => {
  setOk("tier2", "gap.page", "min({size.dialog}, 90vh)");
  page.store.save();
  const builder = openPage(storage);
  const height = (expected) => {
    builder.store.save();
    assert.deepEqual(page.store.sync(), { names: false, values: true });
    assert.deepEqual(result("tier2", "gap.page"), px(expected));
  };
  const { step, errors } = builder.naming.changeSettings({ viewportHeight: "700" });
  assert.equal(errors, undefined);
  height(630);
  const redo = builder.naming.applyStep(step);
  height(810);
  builder.naming.applyStep(redo);
  height(630);
});

test("both pages refuse the same settings, with the same messages", () => {
  for (const wrong of ["", "0", "-5", "1rem", "wide", "1e999", "10 20", "0x10"]) {
    const typed = { viewportWidth: wrong, viewportHeight: wrong, baseFontSize: wrong };
    const { errors, step } = naming.changeSettings(typed);
    assert.deepEqual(Object.keys(errors), Object.keys(typed), wrong);
    assert.deepEqual(values.setProjectSettings(typed), { errors });
    assert.equal(step, undefined);
  }
  assert.equal(naming.changeSettings({ viewportWidth: "0" }).errors.viewportWidth, "Enter a width above 0, in px.");
  assert.deepEqual(naming.projectSettings(), DEFAULTS);
});

test("setting what is already set gives the naming builder no step", () => {
  assert.deepEqual(naming.changeSettings({ viewportWidth: "1440px" }), {});
});

test("undoing a setting in the naming builder leaves the tier shown, names, values and other settings", () => {
  naming.switchTier("tier1");
  const { step } = naming.changeSettings({ viewportHeight: "700" });
  naming.changeSettings({ baseFontSize: "18" });
  naming.switchTier("tier2");
  setOk("tier2", "gap.page", "{size.sm}");
  const { settings, ...rest } = clone(naming.serializeProject());
  naming.applyStep(step);
  const now = clone(naming.serializeProject());
  assert.deepEqual(now.settings, { baseFontSize: 18 });
  delete now.settings;
  assert.deepEqual(now, rest);
});
