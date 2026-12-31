// Tests for the questions the pages ask before they delete, remove or replace
// something: what each says, and whether it is still about the same thing after
// another page has changed the project. The page asks for the question again
// when it is answered, and goes ahead only if was is the same. Through the
// models and the shared project, as two open pages use them.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const FILES = ["example-project.js", "token-naming-model.js", "token-values-model.js", "project-store.js"].map((f) =>
  require.resolve(`../tools/${f}`),
);

// What one open page has: its own copy of the models, and a store on the
// browser storage it shares with the other pages. It shows Tier 2.
function openPage(storage) {
  FILES.forEach((f) => delete require.cache[f]);
  const [, naming, values, { createProjectStore }] = FILES.map((f) => require(f));
  naming.resetProject();
  const store = createProjectStore({ model: naming, storage: () => storage });
  store.load();
  naming.switchTier("tier2");
  return { naming, values, store };
}

function fakeStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
}

const category = (page, name) => page.naming.serializeTier().categories.find((c) => c.name === name);
const axisId = (page, name) => page.naming.serializeTier().axes.find((a) => a.name === name).id;

function addValues(page, categoryName, axis, list) {
  const c = category(page, categoryName);
  const group = c.values[axisId(page, axis)].groups[0].id;
  list.forEach((v) => page.naming.addGroupValue(c.id, axisId(page, axis), group, v));
}

function removeValue(page, axis, value) {
  const c = category(page, "color");
  const { id, generator } = c.values[axisId(page, axis)].groups[0];
  page.naming.removeGroupValue(c.id, axisId(page, axis), id, generator.list.indexOf(value));
}

// Two pages open on m.color.{family}.{role}, 3 × 2 tokens, and an empty
// category called space.
let mine, other;
beforeEach(() => {
  const storage = fakeStorage();
  mine = openPage(storage);
  mine.naming.setNamespace("m");
  ["family", "role"].forEach((a) => mine.naming.insertAxis(a));
  mine.naming.addCategory("space", "dimension");
  mine.naming.setAxisUnused(category(mine, "color").id, "scale", true);
  addValues(mine, "color", "family", ["brand", "neutral", "accent"]);
  addValues(mine, "color", "role", ["fill", "text"]);
  mine.store.save();
  other = openPage(storage);
});

// The other page makes a change, and this one takes it in.
function changeElsewhere(change) {
  change();
  other.store.save();
  mine.store.sync();
}

/* ── In the naming builder ───────────────────────────── */

test("deleting a category asks by its name, and is about the same one until its names change", () => {
  const { id } = category(mine, "color");
  const ask = () => mine.naming.deleteCategoryQuestion(id);
  const { title, about, was } = ask();
  assert.equal(title, 'Delete the "color" category?');
  assert.match(about, /You can undo this\.$/);
  changeElsewhere(() => addValues(other, "space", "family", ["page"]));
  assert.equal(ask().was, was, "another category changed");
  changeElsewhere(() => other.naming.switchTier("tier1"));
  assert.equal(ask().was, was, "the other page shows the other tier");
  changeElsewhere(() => (other.naming.switchTier("tier2"), addValues(other, "color", "role", ["border"])));
  assert.notEqual(ask().was, was, "it has a value it didn't have");
});

test("a category that is gone, renamed or replaced isn't the one asked about", () => {
  const { id } = category(mine, "color");
  const { was } = mine.naming.deleteCategoryQuestion(id);
  changeElsewhere(() => other.naming.renameCategory(id, "paint"));
  assert.notEqual(mine.naming.deleteCategoryQuestion(id).was, was);
  changeElsewhere(() => other.naming.openExample());
  assert.notEqual(mine.naming.deleteCategoryQuestion(id)?.was, was);
  changeElsewhere(() => {
    other.naming.clearProject();
    other.naming.addCategory("size", "dimension");
    other.naming.removeCategory(id);
  });
  assert.equal(mine.naming.deleteCategoryQuestion(id), null);
});

test("removing an axis lists the categories that lose values, as typed", () => {
  addValues(mine, "space", "family", ["page"]);
  const { title, about, list, more } = mine.naming.removeAxisQuestion(axisId(mine, "family"));
  assert.equal(title, 'Remove the "family" axis from the whole project?');
  assert.match(about, /will be removed:$/);
  assert.deepEqual(list, ["color", "space"]);
  assert.equal(more, "Groups whose condition uses family lose that part. You can undo this.");
  mine.naming.insertAxis("density");
  const unused = mine.naming.removeAxisQuestion(axisId(mine, "density"));
  assert.equal(unused.about, "No category has values on it.");
  assert.deepEqual(unused.list, []);
  assert.equal(mine.naming.removeAxisQuestion("category"), null, "fixed axes can't be removed");
});

test("an axis is the one asked about until its name or values change", () => {
  const id = axisId(mine, "family");
  const ask = () => mine.naming.removeAxisQuestion(id);
  const { was } = ask();
  changeElsewhere(() => addValues(other, "color", "role", ["border"]));
  assert.equal(ask().was, was, "another axis changed");
  changeElsewhere(() => other.naming.addCategory("motion", "duration"));
  assert.equal(ask().was, was, "a category without values on it was added");
  changeElsewhere(() => addValues(other, "color", "family", ["danger"]));
  assert.notEqual(ask().was, was, "it would lose a value the question wasn't about");
  const now = ask().was;
  changeElsewhere(() => other.naming.renameAxis(id, "hue"));
  assert.notEqual(ask().was, now);
  changeElsewhere(() => other.naming.removeAxis(id));
  assert.equal(ask(), null);
});

/* ── On the values page ──────────────────────────────── */

const FILL = "m.color.brand.fill";
const TEXT = "m.color.brand.text";
const calc = (l) => `oklch(from {m.color.accent.fill} ${l} c h)`;
const set = (page, name, l) => assert.deepEqual(page.values.setTokenValue(name, calc(l)), {}, name);
const record = (page, prefix, what) => assert.deepEqual(page.values.updateRecord(prefix, { what }), {}, prefix);
const recordsOf = (page) => page.naming.serializeProject().records.tier2;

// Values on both neutral tokens and a record on neutral, all unattached.
function leaveUnattached() {
  set(mine, "m.color.neutral.fill", 0.2);
  set(mine, "m.color.neutral.text", 0.3);
  record(mine, "m.color.neutral", "Greys.");
  removeValue(mine, "family", "neutral");
  mine.store.save();
  other.store.sync();
  const { values, records } = mine.values.unattachedList();
  return { fill: values[0].id, text: values[1].id, greys: records[0].id };
}

test("deleting unattached items asks by name for one, and by how many for several", () => {
  const { fill, text, greys } = leaveUnattached();
  const ask = (...ids) => mine.values.deleteUnattachedQuestion(ids);
  assert.equal(ask(fill).title, "Delete the value of m.color.neutral.fill?");
  assert.equal(ask(greys).title, "Delete the record for m.color.neutral?");
  assert.equal(ask(fill, text, greys).title, "Delete 3 unattached items?");
  assert.match(ask(fill).about, /You can undo this\.$/);
  assert.equal(ask("value:gone"), null);
  assert.equal(ask(), null);
});

test("unattached items are the ones asked about until one of them changes or goes", () => {
  const { fill, text } = leaveUnattached();
  const ask = () => mine.values.deleteUnattachedQuestion([fill]);
  const { was } = ask();
  changeElsewhere(() => set(other, FILL, 0.5));
  assert.equal(ask().was, was, "a token got a value");
  changeElsewhere(() => assert.deepEqual(other.values.deleteUnattached([text]), {}));
  assert.equal(ask().was, was, "another item was deleted");
  changeElsewhere(() => assert.deepEqual(other.values.deleteUnattached([fill]), {}));
  assert.equal(ask(), null);
});

test("an item with an id that now belongs to another isn't the one asked about", () => {
  // Two values left by names that clashed, so they are known by their place.
  const file = mine.naming.serializeProject();
  const entry = (l) => ({ name: "m.color.old.fill", entry: { value: calc(l), type: "color" } });
  file.unattached = { tier2: { values: [entry(0.1), entry(0.9)], records: [] } };
  assert.equal(mine.store.open({ ...file, tierMode: "tier2" }), null);
  other.store.sync();
  const [first] = mine.values.unattachedList().values;
  const question = mine.values.deleteUnattachedQuestion([first.id]);
  const reassign = (mine.values.setTokenValue(FILL, calc(0.5)), mine.values.reassignQuestion(first.id, FILL));
  mine.store.save();
  changeElsewhere(() => (other.store.sync(), other.values.deleteUnattached([first.id])));
  assert.equal(mine.values.unattachedList().values[0].id, first.id, "the next one has its id now");
  assert.notEqual(mine.values.deleteUnattachedQuestion([first.id]).was, question.was);
  assert.notEqual(mine.values.reassignQuestion(first.id, FILL).was, reassign.was);
});

test("reassigning asks only when something is there, and says what", () => {
  const { fill, greys } = leaveUnattached();
  assert.equal(mine.values.reassignQuestion(fill, FILL), null);
  assert.equal(mine.values.reassignQuestion(greys, "m.color.brand"), null);
  mine.values.setTokenDescription(TEXT, "Words.");
  set(mine, FILL, 0.5);
  record(mine, "m.color.brand", "Brand.");
  const says = (id, to) => {
    const { title, about } = mine.values.reassignQuestion(id, to);
    return [title, about];
  };
  assert.deepEqual(says(fill, FILL), [`Replace the value of ${FILL}?`, `${FILL} already has a value. You can undo this.`]);
  assert.deepEqual(says(fill, TEXT), [`Replace the description of ${TEXT}?`, `${TEXT} already has a description. You can undo this.`]);
  assert.deepEqual(says(greys, "m.color.brand"), [
    "Replace the decision record for m.color.brand?",
    "m.color.brand already has a decision record. You can undo this.",
  ]);
});

test("what reassigning would replace is the same until it changes on another page", () => {
  const { fill } = leaveUnattached();
  set(mine, FILL, 0.5);
  mine.store.save();
  other.store.sync();
  const ask = () => mine.values.reassignQuestion(fill, FILL);
  const { was } = ask();
  changeElsewhere(() => set(other, TEXT, 0.6));
  assert.equal(ask().was, was, "another token changed");
  changeElsewhere(() => set(other, FILL, 0.7));
  assert.notEqual(ask().was, was);
  changeElsewhere(() => removeValue(other, "role", "fill"));
  assert.equal(ask(), null, "the token is gone");
});

test("choosing a record asks only when it loses another, and is the same until that changes", () => {
  const ask = () => mine.values.chooseRecordQuestion(FILL, "m.color.brand");
  assert.equal(ask(), null);
  record(mine, FILL, "Fill.");
  assert.equal(ask(), null, "the record moves there");
  record(mine, "m.color.brand", "Brand.");
  mine.store.save();
  other.store.sync();
  const { title, about, was } = ask();
  assert.equal(title, "Use the record for the 2 tokens in brand?");
  assert.equal(about, "The record for this token will be deleted. You can undo this.");
  changeElsewhere(() => record(other, "m.color.accent", "Accent."));
  assert.equal(ask().was, was, "another record changed");
  changeElsewhere(() => record(other, FILL, "Fill, with much more to lose."));
  assert.notEqual(ask().was, was, "the record that would be deleted changed");
  changeElsewhere(() => other.values.deleteRecord("m.color.brand"));
  assert.equal(ask(), null, "the record to use is gone");
  assert.equal(recordsOf(mine)[FILL].what, "Fill, with much more to lose.");
});
