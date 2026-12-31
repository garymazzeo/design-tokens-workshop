// Tests for what printing leaves on the page: its title, which is the file name
// while the print window is open. With a stand-in for the page.
//
// Usage: node --test tests/*.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SCRIPT = readFileSync(new URL("../tools/print-document.js", import.meta.url), "utf8");
let page;

function openPage(print) {
  const document = {
    title: "The page",
    body: { append() {} },
    createElement: () => ({ style: {}, setAttribute() {}, remove() {}, contentDocument: { open() {}, write() {}, close() {} }, contentWindow: { print } }),
  };
  page = vm.createContext({ document, setTimeout: (...a) => setTimeout(...a), clearTimeout: (...a) => clearTimeout(...a) });
  vm.runInContext(SCRIPT, page);
}

test("the page has the file name as its title while printing, and its own after", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let during;
  openPage(() => (during = page.document.title));
  page.printDocument("tp.space", "");
  assert.equal(during, "tp.space");
  t.mock.timers.tick(1000);
  assert.equal(page.document.title, "The page");
});

test("printing again straight away still leaves the page its own title", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  openPage(() => {});
  page.printDocument("tp.space", "");
  t.mock.timers.tick(500);
  page.printDocument("tp.color", "");
  t.mock.timers.tick(600);
  assert.equal(page.document.title, "tp.color", "not while it may still be needed");
  t.mock.timers.tick(2000);
  assert.equal(page.document.title, "The page");
});

test("a browser that can’t print leaves the page its own title", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  openPage(() => {
    throw new Error("no");
  });
  assert.throws(() => page.printDocument("tp.space", ""));
  t.mock.timers.tick(1000);
  assert.equal(page.document.title, "The page");
});
