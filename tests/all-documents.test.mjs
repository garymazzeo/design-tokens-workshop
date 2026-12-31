// Tests for exporting every token document at once: the files in the zip, the
// one Markdown file, and what is listed before exporting. Through the values
// model, as the export window uses it.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cssMath } from "./css-math.mjs";
import { presetProject } from "./preset-projects.mjs";
import { readZip } from "./read-zip.mjs";

const require = createRequire(import.meta.url);
const naming = require("../tools/token-naming-model.js");
const values = require("../tools/token-values-model.js");
const { writeZip } = require("../tools/zip-file.js");

// The example's Tier 2 is current.
beforeEach(() => {
  naming.resetProject();
  values.setCalculator(cssMath);
  values.openExampleProject();
  naming.switchTier("tier2");
});

const all = () => values.exportAllDocuments();
const FOLDERS = { tier1: "tier-1", tier2: "tier-2" };

// Runs fn for the name of every token in both tiers, with its tier current.
function eachToken(fn) {
  for (const tier of ["tier1", "tier2"]) {
    naming.switchTier(tier);
    values.valueList().forEach((c) => c.tokens.forEach((t) => fn(t.name, tier)));
  }
  naming.switchTier("tier2");
}

/* ── The files in the zip ──────────────────────────── */

test("the zip has every document of both tiers, each the same file as from the record panel", () => {
  const expected = new Map();
  eachToken((name, tier) => {
    const { markdown, filename } = values.exportTokenDocument(name);
    if (markdown !== null) expected.set(`${FOLDERS[tier]}/${filename}`, markdown);
  });
  const { files, count } = all();
  assert.deepEqual(new Map(files.map((f) => [f.path, f.text])), expected);
  assert.equal(files.length, expected.size, "each is there once");
  assert.equal(count, expected.size);
  assert.ok(expected.has("tier-1/tp.space.md") && expected.has("tier-2/tp.color.action.primary.fill.md"));
  assert.deepEqual(readZip(writeZip(files)), files);
});

test("the same title in both tiers is a file in each folder", () => {
  const { tiers, ...project } = naming.serializeProject();
  assert.equal(naming.loadProject({ ...project, tiers: { tier1: tiers.tier2, tier2: tiers.tier2 } }), null);
  for (const tier of ["tier1", "tier2"]) {
    naming.switchTier(tier);
    values.updateRecord("tp.shape", { what: `For ${tier}.` });
  }
  const same = all().files.filter((f) => f.path.endsWith("/tp.shape.card.md"));
  assert.deepEqual(same.map((f) => f.path), ["tier-1/tp.shape.card.md", "tier-2/tp.shape.card.md"]);
  assert.match(same[0].text, /For tier1\./);
  assert.match(same[1].text, /For tier2\./);
});

/* ── What is listed before exporting ───────────────── */

test("records without a What, a Why or a needed reason are listed, and still exported", () => {
  const before = all();
  assert.equal(before.unfinished.length, 1, "the example leaves one unfinished");
  values.updateRecord("tp.shape", { what: "", why: " " });
  values.updateRecord("tp.color.text.link", { status: "deprecated", reason: "" });
  const { unfinished, count } = all();
  const reasons = Object.fromEntries(unfinished.map((r) => [r.name, r.reason]));
  assert.equal(reasons["tp.shape"], "What and Why aren’t written.");
  assert.equal(reasons["tp.color.text.link"], "The reason it is deprecated isn’t written.");
  assert.equal(count, before.count);
  const shape = unfinished.find((r) => r.name === "tp.shape");
  assert.equal(shape.tier, "tier2");
  assert.match(values.exportTokenDocument(shape.token).markdown, /Not written yet/, "it leads to one of its tokens");
});

test("tokens that no record covers are counted, in both tiers", () => {
  const before = all();
  let without = 0;
  eachToken((name) => (without += values.exportTokenDocument(name).markdown === null));
  assert.equal(before.withoutRecord, without);
  const covered = values.decisionRecord("tp.shape.card").covers;
  values.deleteRecord("tp.shape");
  assert.equal(all().withoutRecord, without + covered);
});

test("records whose names are gone are listed and left out", () => {
  assert.deepEqual(all().leftOut, []);
  const { categories } = naming.serializeProject().tiers.tier2;
  naming.removeCategory(categories.find((c) => c.name === "shape").id);
  const { leftOut, files } = all();
  assert.deepEqual(leftOut, [{ tier: "tier2", name: "tp.shape", token: null, reason: "Unattached: no Tier 2 token name starts with it." }]);
  assert.ok(!files.some((f) => f.path.includes("tp.shape")));
});

test("a record with nothing left to cover is listed too, as it is in no document", () => {
  naming.switchTier("tier2");
  const names = values.valueList().flatMap((c) => c.tokens.map((t) => t.name)).filter((n) => n.startsWith("tp.shape."));
  names.forEach((name) => values.updateRecord(name, { what: "Its own.", why: "Its own." }));
  assert.deepEqual(all().leftOut, [{ tier: "tier2", name: "tp.shape", token: names[0], reason: "Longer name prefixes have their own records, which cover all its tokens." }]);
});

test("with no records there is nothing to export", () => {
  naming.resetProject();
  naming.switchTier("tier1");
  assert.equal(naming.loadTierState(presetProject("basic")), null);
  const { files, markdown, count, withoutRecord, unfinished } = all();
  assert.deepEqual({ files, markdown, count, unfinished }, { files: [], markdown: null, count: 0, unfinished: [] });
  assert.equal(withoutRecord, naming.tokenCount());
});

/* ── One file ──────────────────────────────────────── */

const LINK = /\[((?:\\.|[^\]\\])*)\]\(#([^)]*)\)/g;
const HEADING = /^(#+) (?:<a id="([^"]*)"><\/a>)?(.*)$/gm;
const headings = (markdown) => [...markdown.matchAll(HEADING)].map(([, marks, anchor, text]) => ({ level: marks.length, anchor, text }));
const contentsOf = (markdown) => markdown.split("\n## Contents\n\n")[1].split("\n\n## ")[0];

test("the one file starts with details of the whole project", () => {
  values.setProjectSettings({ projectVersion: "1.2.0" });
  const { markdown, count, files } = all();
  const tokens = files.reduce((sum, f) => sum + Number(/^tokens: (\d+)$/m.exec(f.text)[1]), 0);
  const { projectTitle } = naming.serializeProject();
  assert.ok(markdown.startsWith(`---\ntitle: "${projectTitle}"\nversion: "1.2.0"\ndocuments: ${count}\ntokens: ${tokens}\n---\n\n# ${projectTitle}\n\n## Contents\n\n`));
  values.setProjectSettings({ projectVersion: "" });
  assert.doesNotMatch(all().markdown.split("\n---\n")[0], /version/);
});

test("the one file has Tier 1 then Tier 2, by category, with every heading of a document below its title", () => {
  const { markdown, files } = all();
  const found = headings(markdown);
  assert.equal(found.filter((h) => h.level === 1).length, 1);
  assert.deepEqual(found.filter((h) => h.level === 2).map((h) => h.text), ["Contents", "Tier 1 (primitive)", "Tier 2 (semantic)"]);
  const { tiers } = naming.serializeProject();
  const inOrder = ["tier1", "tier2"].flatMap((tier) => tiers[tier].categories.map((c) => c.name));
  const shown = found.filter((h) => h.level === 3).map((h) => h.text);
  assert.deepEqual(shown, inOrder.filter((name) => shown.includes(name)));
  assert.deepEqual(found.filter((h) => h.level === 4).map((h) => h.text), files.map((f) => f.path.split("/")[1].slice(0, -3)));
  let category = "";
  found.forEach((h) => {
    if (h.level === 3) category = h.text;
    if (h.level === 4) assert.ok(h.text.startsWith(`tp.${category}`), `${h.text} is under ${category}`);
  });
  const parts = found.filter((h) => h.level === 5).map((h) => h.text);
  assert.deepEqual(parts.slice(0, 7), ["What", "Why", "Who", "Where", "When", "How", "Systems checks"]);
  assert.equal(parts.length, files.length * 7);
});

test("a document says the same in the one file as in its own", () => {
  const { markdown, files } = all();
  for (const { text } of files) {
    const body = text.split("\n---\n\n")[1].replace(/^# .*\n/, "").replace(/^## /gm, "##### ");
    assert.ok(markdown.includes(body.trimEnd()));
  }
});

// Every link in the contents, checked against the heading it leads to.
function checkContents(markdown) {
  const links = [...contentsOf(markdown).matchAll(LINK)].map(([, text, anchor]) => ({ text, anchor }));
  const targets = headings(markdown).filter((h) => h.anchor !== undefined);
  assert.deepEqual(links, targets.map(({ text, anchor }) => ({ text, anchor })));
  assert.equal(new Set(links.map((l) => l.anchor.toLowerCase())).size, links.length, "no two lead to the same place");
  links.forEach((l) => assert.match(l.anchor, /^[a-z0-9-]+$/));
  return links;
}

test("every link in the contents leads to its document, and every document has one", () => {
  const { markdown, files } = all();
  const links = checkContents(markdown);
  for (const { path } of files) assert.ok(links.some((l) => l.text === path.split("/")[1].slice(0, -3)));
});

test("links still work for names that are alike, have other letters or are the same as their category", () => {
  naming.resetProject();
  naming.switchTier("tier1");
  assert.equal(naming.loadTierState(presetProject("basic")), null);
  const { categories, axes } = naming.serializeProject().tiers.tier1;
  const space = categories.find((c) => c.name === "space");
  const scale = axes.find((a) => a.name === "scale").id;
  naming.convertToLiteralList(space.id, scale, space.values[scale].groups[0].id);
  ["a-b", "a/b", "A_b", "色", "[x](#y)", "<b>"].forEach((v) => {
    naming.addGroupValue(space.id, scale, space.values[scale].groups[0].id, v);
    values.updateRecord(`space.${v}`, { what: "One." });
  });
  values.updateRecord("space", { what: "The rest." });
  const { markdown, files } = all();
  const links = checkContents(markdown);
  assert.equal(files.length, 7);
  assert.equal(links.length, 1 + 1 + 7);
  assert.equal(links.filter((l) => l.text === "space").length, 2, "the category and its document");
});

/* ── The same each time ────────────────────────────── */

test("exporting twice with no changes gives the same files, and changes nothing", () => {
  const before = JSON.stringify(naming.serializeProject());
  const first = all();
  assert.deepEqual(all(), first);
  assert.deepEqual(writeZip(all().files), writeZip(first.files));
  assert.equal(JSON.stringify(naming.serializeProject()), before);
});
