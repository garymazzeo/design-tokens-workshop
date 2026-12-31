// Tests for token documents as HTML, which the page prints to save them as
// PDF: that they say the same as the Markdown, their swatches, and that nothing
// the author wrote becomes HTML. Through the values model, as the page uses it.
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cssMath } from "./css-math.mjs";

const require = createRequire(import.meta.url);
const naming = require("../tools/token-naming-model.js");
const values = require("../tools/token-values-model.js");

// The example's Tier 2 is current.
beforeEach(() => {
  naming.resetProject();
  values.setCalculator(cssMath);
  values.openExampleProject();
  naming.switchTier("tier2");
});

const htmlOf = (name) => values.tokenDocumentHtml(name)?.html ?? null;

/* ── What a reader sees ────────────────────────────── */

const oneLine = (text) => text.replace(/\s+/g, " ").trim();
const DETAILS = /<p class="details">(.*?)<\/p>/;
const unescaped = (html) => html.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&nbsp;", " ").replaceAll("&amp;", "&");
const INLINE_TAG = /<\/?(wbr|code|strong|em|a|span)\b[^>]*>/g;

// The text of some HTML, with a space between blocks.
const seenInHtml = (html) => oneLine(unescaped(html.replace(/<svg.*?<\/svg>/gs, "").replace(INLINE_TAG, "").replace(/<[^>]*>/g, " ")));

// The text a Markdown reader shows for one of our files, without the YAML.
function seenInMarkdown(markdown) {
  const kept = []; // what is escaped or in code, which isn't Markdown
  const keep = (t) => `\ue000${kept.push(t) - 1}\ue001`;
  const text = markdown
    .replace(/^---\n.*?\n---\n/s, "")
    .replace(/\\([^\w\s])/g, (_, c) => keep(c))
    .replace(/`([^`]*)`/g, (_, code) => keep(code))
    .replace(/^\|( --- \|)+$/gm, "")
    .replace(/^ *- \[x\] /gm, "☑ ")
    .replace(/^ *- \[ \] /gm, "☐ ")
    .replace(/^( *- |#+ )/gm, "")
    .replace(/<a id="[^"]*"><\/a>/g, "")
    .replace(/\[([^\]]*)\]\(#[^)]*\)/g, "$1")
    .replaceAll("<br />", " ")
    .replace(/[|*]/g, (c) => (c === "|" ? " " : ""));
  return oneLine(unescaped(text.replace(/\ue000(\d+)\ue001/g, (_, i) => kept[i])));
}

/* ── One document ──────────────────────────────────── */

// Runs fn for the name of every token in both tiers, with its tier current.
function eachToken(fn) {
  for (const tier of ["tier1", "tier2"]) {
    naming.switchTier(tier);
    values.valueList().forEach((c) => c.tokens.forEach((t) => fn(t.name)));
  }
  naming.switchTier("tier2");
}

test("a document says the same as its Markdown, in the same order", () => {
  let compared = 0;
  eachToken((name) => {
    const { markdown } = values.exportTokenDocument(name);
    if (markdown === null) return assert.equal(htmlOf(name), null);
    assert.equal(seenInHtml(htmlOf(name).replace(DETAILS, "")), seenInMarkdown(markdown));
    compared++;
  });
  assert.ok(compared > 50);
  assert.equal(htmlOf("tp.nothing"), null);
});

test("the tier, type, version and number of tokens are normal text under the title", () => {
  const fill = "tp.color.action.primary.fill";
  values.setProjectSettings({ projectVersion: "" });
  assert.equal(DETAILS.exec(htmlOf(fill))[1], "Tier 2 (semantic) · color · 3 tokens");
  values.setProjectSettings({ projectVersion: "1.2.0" });
  assert.equal(DETAILS.exec(htmlOf(fill))[1], "Tier 2 (semantic) · color · Version 1.2.0 · 3 tokens");
  assert.ok(oneLine(seenInHtml(htmlOf(fill))).startsWith(`${fill} Tier 2 (semantic)`));
});

/* ── Swatches ──────────────────────────────────────── */

// The colors of the swatches in each row of a document's table, by token.
function swatches(html) {
  const rows = [...html.matchAll(/<tr><td>.*?<\/tr>/gs)].map(([row]) => row);
  return Object.fromEntries(rows.map((row) => [seenInHtml(row).split(" ")[0], [...row.matchAll(/<rect [^>]*fill="([^"]*)"/g)].map(([, color]) => color)]));
}

const setColor = (name, text) => assert.deepEqual(values.setTokenValue(name, text), {});

test("plain, calculated and see-through colors have a swatch of what they work out to", () => {
  naming.switchTier("tier1");
  setColor("tp.color.teal.500", "oklch(0.5 0.1 200)");
  setColor("tp.color.teal.700", "oklch(from {tp.color.teal.500} calc(l - 0.1) c h)");
  setColor("tp.color.teal.900", "oklch(0.5 0.1 200 / 0.4)");
  const found = swatches(htmlOf("tp.color.teal.500"));
  assert.deepEqual(found["tp.color.teal.500"], ["oklch(0.5 0.1 200 / 1)"]);
  assert.deepEqual(found["tp.color.teal.700"], ["oklch(0.4 0.1 200 / 1)"]);
  assert.deepEqual(found["tp.color.teal.900"], ["oklch(0.5 0.1 200 / 0.4)"]);
});

test("each color in a shadow or border has a swatch, and nothing else has one", () => {
  naming.switchTier("tier1");
  assert.equal(swatches(htmlOf("tp.shadow.sm"))["tp.shadow.sm"].length, 1);
  assert.equal(swatches(htmlOf("tp.shadow.lg"))["tp.shadow.lg"].length, 2);
  assert.doesNotMatch(htmlOf("tp.space.4"), /<svg/);
  naming.switchTier("tier2");
  assert.equal(swatches(htmlOf("tp.outline.field"))["tp.outline.field"].length, 1);
});

test("a swatch stays on a line with the start of its color", () => {
  assert.match(htmlOf("tp.color.action.primary.fill"), /<code><span class="keep"><svg [^\n]*?<\/svg> oklch\(0\.52<\/span> 0\.08 205\)<\/code>/);
});

test("a color with no value, or that can’t be worked out, has no swatch", () => {
  naming.switchTier("tier1");
  values.clearTokenValue("tp.color.teal.500");
  const found = swatches(htmlOf("tp.color.teal.500"));
  assert.deepEqual(found["tp.color.teal.500"], []);
  assert.deepEqual(found["tp.color.teal.700"], []);
});

/* ── What the author wrote ─────────────────────────── */

const NASTY = `<img src=x onerror="alert(1)"> & </td></section><script>alert(2)</script> &lt;b&gt; 'x' <!--`;

// The tags in some HTML, each as it is written.
const tagsIn = (html) => [...new Set(html.match(/<[^>]*>/g))];

test("nothing the author wrote becomes HTML, and it reads as typed", () => {
  const link = "tp.color.text.link";
  naming.switchTier("tier1");
  const allowed = new Set([...tagsIn(htmlOf("tp.space.4")), "<strong>", "</strong>", "<em>", "</em>", "<br />", "<ul>", `<span class="keep">`, "</span>"]);
  naming.switchTier("tier2");
  values.updateRecord(link, {
    what: NASTY, why: NASTY, status: "deprecated", reason: NASTY, situation: NASTY,
    answers: { how: NASTY, where: { scope: "component", detail: NASTY } },
  });
  values.setTokenDescription(link, NASTY);
  values.setStateMeaning("hover", NASTY);
  for (const name of [link, "tp.color.action.primary.fill"]) {
    const html = htmlOf(name);
    assert.deepEqual(tagsIn(html.replace(/<svg.*?<\/svg>/gs, "")).filter((tag) => !allowed.has(tag)), []);
    assert.ok(seenInHtml(html).includes(oneLine(NASTY)));
  }
  assert.equal(seenInHtml(htmlOf(link)).split(oneLine(NASTY)).length - 1, 7, "each answer is there once");
});

test("names and string values with HTML in them come out as text", () => {
  const { categories, axes } = naming.serializeProject().tiers.tier2;
  const shape = categories.find((c) => c.name === "shape");
  const family = axes.find((a) => a.name === "family").id;
  naming.addGroupValue(shape.id, family, shape.values[family].groups[0].id, "<b>");
  const html = htmlOf("tp.shape.<b>");
  assert.equal(values.tokenDocumentHtml("tp.shape.<b>").name, "tp.shape.-b-", "the PDF is named as the Markdown file is");
  assert.doesNotMatch(html, /<b>/);
  assert.ok(seenInHtml(html).startsWith("tp.shape.<b> "));
});

test("empty lines in an answer separate paragraphs, and other line breaks stay", () => {
  values.updateRecord("tp.shape", { what: "One\r\ntwo\n\n\n\nthree *four*" });
  assert.ok(htmlOf("tp.shape.card").includes("<p>One<br />two</p>\n<p>three *four*</p>"));
});

test("a long name can break after its dots, and a number can’t", () => {
  const html = htmlOf("tp.space.inset.sm");
  assert.ok(html.includes("<h1>tp.<wbr />space.<wbr />inset.<wbr />sm</h1>"));
  assert.doesNotMatch(html, /\d\.<wbr \/>\d/);
});

/* ── All documents ─────────────────────────────────── */

const LINK = /<a href="#([^"]*)">(.*?)<\/a>/g;

test("all documents say the same as the one Markdown file, in the same order", () => {
  values.setProjectSettings({ projectVersion: "1.2.0" });
  const html = values.allDocumentsHtml();
  assert.equal(seenInHtml(html.replace(new RegExp(DETAILS, "g"), "")), seenInMarkdown(values.exportAllDocuments().markdown));
});

test("the project’s version and numbers come first, and each document has its own details", () => {
  values.setProjectSettings({ projectVersion: "1.2.0" });
  const html = values.allDocumentsHtml();
  const { count, files } = values.exportAllDocuments();
  const tokens = files.reduce((sum, f) => sum + Number(/^tokens: (\d+)$/m.exec(f.text)[1]), 0);
  const details = [...html.matchAll(new RegExp(DETAILS, "g"))].map(([, text]) => text);
  assert.equal(details[0], `Version 1.2.0 · ${count} documents · ${tokens} tokens`);
  assert.equal(details.length, 1 + count);
  assert.ok(details.includes("Tier 2 (semantic) · color · Version 1.2.0 · 3 tokens"));
});

test("the contents list and each document start a page, with a tier or category on its first document’s", () => {
  const pages = values.allDocumentsHtml().split('<section class="page">').slice(1);
  assert.equal(pages.length, 1 + values.exportAllDocuments().count);
  const headingsOf = (page) => [...page.matchAll(/<h([1-4])\b[^>]*>(.*?)<\/h/g)].map(([, level, text]) => `${level} ${seenInHtml(text)}`);
  assert.equal(headingsOf(pages[0])[1], "2 Contents");
  assert.deepEqual(headingsOf(pages[1]), ["2 Tier 1 (primitive)", "3 color", "4 tp.color.teal"]);
  assert.deepEqual(headingsOf(pages[2]), ["4 tp.color.gray"]);
  pages.slice(1).forEach((page) => assert.equal(headingsOf(page).filter((h) => h.startsWith("4")).length, 1));
});

test("every link in the contents leads to its heading", () => {
  const html = values.allDocumentsHtml();
  const links = [...html.matchAll(LINK)].map(([, anchor, text]) => [anchor, text]);
  const targets = [...html.matchAll(/<h\d id="([^"]*)">(.*?)<\/h\d>/g)].map(([, anchor, text]) => [anchor, text]);
  assert.deepEqual(links, targets);
  assert.equal(new Set(links.map(([anchor]) => anchor)).size, links.length);
  assert.ok(links.length > values.exportAllDocuments().count);
});

test("with no records there is nothing to print", () => {
  naming.resetProject();
  assert.equal(values.allDocumentsHtml(), null);
});

test("writing the HTML twice gives the same, and changes nothing", () => {
  const before = JSON.stringify(naming.serializeProject());
  assert.equal(values.allDocumentsHtml(), values.allDocumentsHtml());
  assert.equal(JSON.stringify(naming.serializeProject()), before);
});
