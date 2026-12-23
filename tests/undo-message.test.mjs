// Tests for the message both pages show after a change: its Undo reverses only
// that change, so it goes once anything else changes. Runs the pages' shared
// scripts together, as a page does, with a stand-in for the browser.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const FILES = ["token-naming-model.js", "color-model.js", "calculation-model.js", "token-values-model.js", "project-store.js", "project-pages.js"];
const SCRIPTS = FILES.map((f) => new vm.Script(readFileSync(new URL(`../tools/${f}`, import.meta.url), "utf8"), { filename: f }));

// A page with its own history, as the values page has. saves what is typed with
// type(), which is not saved until the page is left or Undo is pressed.
function openPage(storage) {
  const elements = {};
  const element = () => ({ hidden: true, innerHTML: "", textContent: "", title: "", classList: { toggle() {} } });
  const page = vm.createContext({
    console,
    URL,
    localStorage: storage,
    document: { getElementById: (i) => (elements[i] ??= element()), addEventListener() {}, hidden: false },
    window: { addEventListener() {} },
    setTimeout: () => 0,
    clearTimeout() {},
  });
  SCRIPTS.forEach((s) => s.runInContext(page));
  const run = (code) => vm.runInContext(code, page);
  run(`
    let typed = null;
    const undo = () => { undoValueChange(); saveToStorage(); };
    const redo = () => { redoValueChange(); saveToStorage(); };
    const onProjectSynced = ({ values }) => values && clearValueHistory();
    const change = (name, value, message) => {
      const { error } = setTokenValue(name, value);
      if (error) throw new Error(error);
      saveToStorage();
      if (message) showToast(message);
    };
    resetProject();
    projectStore.load();
    persistEnabled = true;
    initProjectSync(() => { if (typed) change(...typed); typed = null; });
  `);
  return {
    run,
    change: (...args) => run(`change(...${JSON.stringify(args)})`),
    shown: () => !elements.toast.hidden,
    pressUndo: () => run("undoFromToast()"),
    value: (name) => run(`serializeProject().values.tier1["${name}"]?.value`),
  };
}

let storage, page;
beforeEach(() => {
  const data = new Map();
  storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  page = openPage(storage);
  page.run(`
    addCategory("n", "number");
    const c = serializeProject().tiers.tier1.categories.find((x) => x.name === "n");
    for (const v of ["a", "b"]) addGroupValue(c.id, "scale", c.values.scale.groups[0].id, v);
    saveToStorage();
  `);
  page.change("n.a", "1");
});

test("Undo in a fresh message reverses only that change", () => {
  page.change("n.b", "2", "Set b.");
  assert.ok(page.shown());
  page.pressUndo();
  assert.deepEqual([page.value("n.a"), page.value("n.b")], [1, undefined]);
  assert.ok(!page.shown());
  page.pressUndo();
  assert.equal(page.value("n.a"), 1, "pressing it again does nothing");
});

test("undo, redo or another change hides a message with Undo", () => {
  page.change("n.b", "2", "Set b.");
  page.run("undo()");
  assert.ok(!page.shown(), "undo");
  page.run(`redo(); showToast("Again.")`);
  page.run("undo()");
  page.run(`showToast("Undone.")`);
  page.run("redo()");
  assert.ok(!page.shown(), "redo");
  page.run(`showToast("Again.")`);
  page.change("n.a", "3");
  assert.ok(!page.shown(), "another change");
  page.change("n.a", "4", "Set a.");
  assert.ok(page.shown(), "a change with its own message shows it");
});

test("saving again, or showing the other tier, changes nothing, so the message stays", () => {
  page.change("n.b", "2", "Set b.");
  page.run(`saveToStorage(); switchTier("tier2"); saveToStorage(); scheduleAutoSave()`);
  assert.ok(page.shown());
});

test("a change taken in from another page hides it, whatever it changed", () => {
  for (const edit of [`change("n.b", "7")`, `addCategory("more", "number"); saveToStorage()`]) {
    page.change("n.a", String(Math.random()), "Set a.");
    openPage(storage).run(edit);
    page.run("projectSynced(projectStore.sync())");
    assert.ok(!page.shown(), edit);
  }
});

test("something typed but not saved is another change, so Undo leaves the older one", () => {
  page.change("n.b", "2", "Set b.");
  page.run(`typed = ["n.a", "5"]`);
  page.pressUndo();
  assert.deepEqual([page.value("n.a"), page.value("n.b")], [5, 2]);
  assert.ok(!page.shown());
});

test("a message without Undo stays until its time is up", () => {
  page.run(`showToast("Nothing to undo.", false)`);
  page.change("n.a", "6");
  page.run("undo()");
  assert.ok(page.shown());
});

test("Undo in the message after an import takes the whole import back", () => {
  page.run(`
    importTokens({ n: { $type: "number", a: { $value: 8 }, b: { $value: 9, $deprecated: true } } });
    saveToStorage();
    showToast("Imported 2 tokens.");
  `);
  assert.deepEqual([page.value("n.a"), page.value("n.b")], [8, 9]);
  page.pressUndo();
  assert.deepEqual([page.value("n.a"), page.value("n.b")], [1, undefined]);
  assert.equal(page.run("JSON.stringify(serializeProject().records.tier1)"), "{}");
});
