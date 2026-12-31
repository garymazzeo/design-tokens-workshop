// Tests for the status badges and filters in the values page's list: which
// tokens have a status to show, and how the list is narrowed to them. All
// through the values model, as the values page uses it.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cssMath } from "./css-math.mjs";

const require = createRequire(import.meta.url);
const naming = require("../tools/token-naming-model.js");
const values = require("../tools/token-values-model.js");

// The example's Tier 2 is current, with nothing to undo.
beforeEach(() => {
  naming.resetProject();
  values.setCalculator(cssMath);
  values.openExampleProject();
  naming.switchTier("tier2");
  values.clearValueHistory();
});

const tokens = (options) => values.valueList(options).flatMap((c) => c.tokens);
const statusOf = (name) => tokens().find((t) => t.name === name).recordStatus;
const withStatus = (status) => tokens().filter((t) => t.recordStatus === status).map((t) => t.name);

/* ── Each token's status ───────────────────────────── */

test("in the example, one token is deprecated, one is experimental and the rest are stable", () => {
  assert.deepEqual(withStatus("deprecated"), ["tp.color.text.link"]);
  assert.deepEqual(withStatus("experimental"), ["tp.transition.control"]);
  naming.switchTier("tier1");
  assert.ok(tokens().every((t) => t.recordStatus === "stable"));
});

test("a token has the status of the record on its longest prefix, and none without a record", () => {
  values.updateRecord("tp.color.text", { status: "experimental" });
  assert.equal(statusOf("tp.color.text.body"), "experimental");
  assert.equal(statusOf("tp.color.text.link"), "deprecated", "it has a record of its own");
  values.deleteRecord("tp.color.text.link");
  assert.equal(statusOf("tp.color.text.link"), "experimental", "the shorter prefix covers it now");
  values.deleteRecord("tp.color.text");
  assert.equal(statusOf("tp.color.text.link"), null);
});

/* ── Filters and their counts ──────────────────────── */

const category = (name, options) => values.valueList(options).find((c) => c.name === name);
const counts = (name, options) => {
  const { experimental, deprecated } = category(name, options);
  return { experimental, deprecated };
};
const shown = (options) => tokens(options).map((t) => t.name);

test("each category counts its experimental and deprecated tokens, whatever is shown", () => {
  assert.deepEqual(counts("color"), { experimental: 0, deprecated: 1 });
  assert.deepEqual(counts("transition"), { experimental: 1, deprecated: 0 });
  assert.deepEqual(counts("space"), { experimental: 0, deprecated: 0 });
  assert.deepEqual(counts("color", { show: "filled", query: "surface" }), { experimental: 0, deprecated: 1 });
});

test("a status filter keeps the tokens with that status, in every category", () => {
  assert.deepEqual(shown({ show: "deprecated" }), ["tp.color.text.link"]);
  assert.deepEqual(shown({ show: "experimental" }), ["tp.transition.control"]);
  assert.deepEqual(category("color", { show: "experimental" }).tokens, []);
});

test("a status filter works with the name search, and keeps the open token", () => {
  values.updateRecord("tp.color.feedback", { status: "deprecated" });
  assert.deepEqual(shown({ show: "deprecated", query: "critical" }), ["tp.color.feedback.critical.fill", "tp.color.feedback.critical.label"]);
  assert.deepEqual(shown({ show: "deprecated", query: "space" }), []);
  assert.deepEqual(shown({ show: "experimental", keep: "tp.shape.card" }), ["tp.shape.card", "tp.transition.control"]);
});

test("changing a record's status, and undoing it, changes every token it covers", () => {
  const feedback = shown({ query: "color.feedback" });
  assert.equal(feedback.length, 4);
  values.updateRecord("tp.color.feedback", { status: "experimental" });
  assert.deepEqual(shown({ show: "experimental" }), [...feedback, "tp.transition.control"]);
  assert.deepEqual(counts("color"), { experimental: 4, deprecated: 1 });
  values.undoValueChange();
  assert.deepEqual(shown({ show: "experimental" }), ["tp.transition.control"]);
  assert.deepEqual(counts("color"), { experimental: 0, deprecated: 1 });
  values.redoValueChange();
  assert.deepEqual(counts("color"), { experimental: 4, deprecated: 1 });
});

test("a status filter needs a record, not a value", () => {
  values.clearTokenValue("tp.color.text.link");
  assert.deepEqual(shown({ show: "deprecated" }), ["tp.color.text.link"], "it doesn't need a value");
  values.deleteRecord("tp.color.text.link");
  values.deleteRecord("tp.color.text");
  assert.deepEqual(counts("color"), { experimental: 0, deprecated: 0 });
});
