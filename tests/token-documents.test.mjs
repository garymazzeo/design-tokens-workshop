// Tests for token documents: which tokens share one, what it says, and that
// nothing the author wrote can break it. Through the values model, as the
// decision record panel uses it.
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

const documentOf = (name) => values.exportTokenDocument(name);
const allNames = () => values.valueList().flatMap((c) => c.tokens.map((t) => t.name));

/* ── Which tokens share a document ─────────────────── */

// Every document in the tier shown, as title: the names in it, from asking for
// each token's own.
function documents() {
  const found = {};
  allNames().forEach((name) => {
    const { title } = documentOf(name);
    (found[title] ??= []).push(name);
  });
  return found;
}

test("tokens that differ only by state share a document, named without the state", () => {
  const fill = "tp.color.action.primary.fill";
  const found = documents();
  assert.deepEqual(found[fill], [fill, `${fill}.hover`, `${fill}.disabled`]);
  assert.deepEqual(found["tp.color.action.primary.label"], ["tp.color.action.primary.label", "tp.color.action.primary.label.disabled"]);
  const { filename, count, markdown } = documentOf(`${fill}.hover`);
  assert.equal(filename, `${fill}.md`);
  assert.equal(count, 3);
  assert.equal(markdown, documentOf(fill).markdown, "it is the same document from any of its tokens");
});

test("a state with its own record gets its own document, with the full name", () => {
  const fill = "tp.color.action.primary.fill";
  values.updateRecord(`${fill}.hover`, { what: "Under the pointer." });
  const found = documents();
  assert.deepEqual(found[`${fill}.hover`], [`${fill}.hover`]);
  assert.deepEqual(found[fill], [fill, `${fill}.disabled`]);
});

test("a Tier 1 scale is one document, and a step with its own record another", () => {
  naming.switchTier("tier1");
  const steps = [1, 2, 3, 4, 5, 6].map((n) => `tp.space.${n}`);
  assert.deepEqual(documents()["tp.space"], steps);
  values.updateRecord("tp.space.4", { what: "The usual gap." });
  const found = documents();
  assert.deepEqual(found["tp.space.4"], ["tp.space.4"]);
  assert.deepEqual(found["tp.space"], steps.filter((s) => s !== "tp.space.4"));
  assert.deepEqual(found["tp.font.weight"], ["tp.font.weight.regular", "tp.font.weight.semibold"]);
  assert.deepEqual(found["tp.font.typeface.sans"], ["tp.font.typeface.sans"], "a scale of one step has nothing to leave out");
});

test("Tier 2 sizes and variants are separate documents", () => {
  const found = documents();
  for (const name of ["tp.space.inset.sm", "tp.space.inset.md", "tp.color.feedback.info.fill", "tp.color.feedback.critical.fill"])
    assert.deepEqual(found[name], [name]);
});

// A project whose names have the state before the role or the scale, and a
// record on its category and on the names without a state.
function stateInTheMiddle(tier, lastAxis, lastValues) {
  naming.resetProject();
  naming.switchTier(tier);
  const now = () => naming.serializeProject().tiers[tier];
  if (!now().categories.length) naming.addCategory("color", "color");
  const { id, name } = now().categories[0];
  if (tier === "tier2") naming.setAxisUnused(id, "scale", true);
  for (const [axisName, list] of [["state", ["[default]", "hover", "focus"]], [lastAxis, lastValues]]) {
    if (axisName !== "scale") naming.insertAxis(axisName);
    const axis = now().axes.find((a) => a.name === axisName).id;
    const group = now().categories[0].values[axis].groups[0];
    group.generator.list.forEach(() => naming.removeGroupValue(id, axis, group.id, 0));
    list.forEach((v) => naming.addGroupValue(id, axis, group.id, v));
  }
  return name;
}

test("documents under different records never have the same title, wherever the state is in the name", () => {
  let c = stateInTheMiddle("tier2", "role", ["fill", "text"]);
  values.updateRecord(c, { what: "All." });
  values.updateRecord(`${c}.fill`, { what: "The fill at rest." });
  assert.deepEqual(documents(), {
    [`${c}.fill`]: [`${c}.fill`],
    [`${c}.text`]: [`${c}.text`, `${c}.hover.text`, `${c}.focus.text`],
    [`${c}.hover.fill`]: [`${c}.hover.fill`, `${c}.focus.fill`],
  });
  c = stateInTheMiddle("tier1", "scale", ["1"]);
  values.updateRecord(c, { what: "All." });
  values.updateRecord(`${c}.1`, { what: "The step at rest." });
  assert.deepEqual(documents(), { [`${c}.1`]: [`${c}.1`], [`${c}.hover.1`]: [`${c}.hover.1`, `${c}.focus.1`] });
});

test("without a decision record there is no document, and it says why", () => {
  values.deleteRecord("tp.shape");
  const none = documentOf("tp.shape.card");
  assert.equal(none.markdown, null);
  assert.match(none.reason, /no decision record/i);
  assert.equal(documentOf("tp.nothing"), null);
});

test("a file name leaves out what file systems don't allow", () => {
  addShapes("1/2:Wide");
  const { title, filename } = documentOf("tp.shape.1/2:Wide");
  assert.equal(title, "tp.shape.1/2:Wide");
  assert.equal(filename, "tp.shape.1-2-Wide.md");
});

// Adds values to the family axis of the example's Tier 2 shape category, which
// one record covers.
function addShapes(...names) {
  const { categories, axes } = naming.serializeProject().tiers.tier2;
  const shape = categories.find((c) => c.name === "shape");
  const family = axes.find((a) => a.name === "family").id;
  names.forEach((name) => naming.addGroupValue(shape.id, family, shape.values[family].groups[0].id, name));
}

test("no two documents have the same file name, even where upper and lower case or accents typed another way are the same", () => {
  addShapes("Wide", "wide", "WIDE", "wide-2", "1/2", "1:2", "caf\u00e9", "cafe\u0301", "stra\u00dfe", "STRASSE", "STRA\u1e9eE", "\u0398", "\u03f4");
  const filenames = Object.keys(documents()).filter((title) => title.startsWith("tp.shape.")).map((title) => [title, documentOf(title).filename]);
  const named = Object.fromEntries(filenames);
  assert.equal(named["tp.shape.Wide"], "tp.shape.Wide.md", "the first one keeps its name");
  assert.equal(named["tp.shape.wide"], "tp.shape.wide-3.md", "and a number that is another's own name isn't used");
  assert.equal(named["tp.shape.WIDE"], "tp.shape.WIDE-4.md");
  assert.equal(named["tp.shape.wide-2"], "tp.shape.wide-2.md");
  assert.equal(named["tp.shape.1/2"], "tp.shape.1-2.md");
  assert.equal(named["tp.shape.1:2"], "tp.shape.1-2-2.md");
  assert.equal(named["tp.shape.STRASSE"], "tp.shape.STRASSE-2.md");
  assert.equal(named["tp.shape.STRA\u1e9eE"], "tp.shape.STRA\u1e9eE-3.md");
  assert.equal(named["tp.shape.\u03f4"], "tp.shape.\u03f4-2.md");
  assert.equal(named["tp.shape.cafe\u0301"], "tp.shape.cafe\u0301-2.md");
});

/* ── What a document says ──────────────────────────── */

const markdownOf = (name) => documentOf(name).markdown;
// The text under one of the document's headings.
const section = (name, heading) => markdownOf(name).split(`\n## ${heading}\n\n`)[1].split("\n\n## ")[0].trimEnd();
// The How table's rows, each as its cells, with the heading row first.
const rows = (name) =>
  section(name, "How")
    .split("\n")
    .filter((line) => line.startsWith("|") && !line.startsWith("| ---"))
    .map((line) => line.slice(2, -2).split(/(?<!\\) \| /));
const rowOf = (name) => rows(name).find(([first]) => first === `\`${name}\``);

test("a document has the details, status, six answers and checks, in order and in full", () => {
  const what = "The most important action on a page, such as Save or Book a visit. Not for links, or for a second action beside it: use tp.color.action.quiet.";
  const why =
    "It is the only place with solid brand color, so the next step is easy to find. We named it for its rank and not its color, as brand.teal would be wrong after a rebrand. White on the fill passes 4.5:1 at rest and on hover.";
  assert.equal(
    markdownOf("tp.color.action.primary.fill"),
    `---
title: "tp.color.action.primary.fill"
tier: 2
type: color
status: stable
version: "1.0.0"
tokens: 3
---

# tp.color.action.primary.fill

**Status:** Stable

## What

${what}

## Why

${why}

## Who

Designers and engineers

## Where

Component-scoped: Buttons

## When

Once in a view. If two actions look equally important, one of them should be quiet.

- **default:** Resting, before any interaction.
- **hover:** The pointer is over the element.
- **disabled:** The control can’t be used yet. Text beside it says what has to happen first.

## How

| Token | Value | Works out to | Description |
| --- | --- | --- | --- |
| \`tp.color.action.primary.fill\` | \`{tp.color.teal.500}\` | \`oklch(0.52 0.08 205)\` |  |
| \`tp.color.action.primary.fill.hover\` | \`oklch(from {tp.color.action.primary.fill} calc(l - 0.06) c h)\` | \`oklch(0.46 0.08 205)\` | The resting fill made a little darker, so it follows if the brand color changes. |
| \`tp.color.action.primary.fill.disabled\` | \`{tp.color.gray.300}\` | \`oklch(0.88 0.01 205)\` |  |

## Systems checks

- [x] The tier is right for this token’s job
- [x] The name would still be accurate if the value changed tomorrow
- [x] The name makes sense next to the others in its family
- [x] The name says meaning and position, not just the current value
`,
  );
});

test("a record that covers many tokens is written in full in each one's document", () => {
  const { what, why, situation } = values.decisionRecord("tp.color.feedback.info.fill");
  for (const name of ["critical.fill", "critical.label", "info.fill", "info.label"].map((n) => `tp.color.feedback.${n}`)) {
    assert.equal(documentOf(name).title, name);
    assert.equal(section(name, "What"), what);
    assert.equal(section(name, "Why"), why);
    assert.equal(section(name, "When"), situation);
  }
});

test("an unfinished record says what isn't written, and which checks aren't ticked", () => {
  const name = "tp.transition.control";
  assert.match(markdownOf(name), /^status: experimental$/m);
  assert.match(markdownOf(name), /^\*\*Status:\*\* Experimental$/m);
  assert.equal(section(name, "Why"), "*Not written yet*");
  assert.equal(
    section(name, "Systems checks"),
    `- [x] The tier is right for this token’s job
- [ ] **Not ticked:** The name would still be accurate if the value changed tomorrow
- [ ] **Not ticked:** The name makes sense next to the others in its family
- [ ] **Not ticked:** The name says meaning and position, not just the current value`,
  );
  values.updateRecord("tp.transition", { what: "" });
  assert.equal(section(name, "What"), "*Not written yet*");
});

test("a deprecated record has its reason before the answers and in the details", () => {
  const name = "tp.color.text.link";
  const reason = "Use tp.color.action.quiet.label instead. It is the same color, and it goes with the quiet button’s other states.";
  const text = markdownOf(name);
  assert.match(text, /^status: deprecated$/m);
  assert.ok(text.includes(`\nreason: "${reason}"\n---\n`));
  assert.ok(text.includes(`\n**Status:** Deprecated\n\n**Reason:** ${reason}\n\n## What\n`));
  values.updateRecord(name, { reason: "" });
  assert.doesNotMatch(markdownOf(name).split("\n---\n")[0], /reason/);
  assert.match(markdownOf(name), /^\*\*Reason:\*\* \*Not written yet\*$/m);
});

test("the version is only there when the project has one, in quotes so it stays text", () => {
  values.setProjectSettings({ projectVersion: "1.0" });
  assert.match(markdownOf("tp.shape.card"), /^version: "1\.0"$/m);
  values.setProjectSettings({ projectVersion: "" });
  assert.doesNotMatch(markdownOf("tp.shape.card"), /version/);
});

test("who, where and how are the record's own when it has them", () => {
  const name = "tp.shape.card";
  assert.equal(section(name, "Where"), "Global");
  values.updateRecord("tp.shape", {
    answers: { who: "internal", where: { scope: "contextual" }, how: "Follows the radius scale.\n\nNot the spacing one." },
  });
  assert.equal(section(name, "Who"), "Internal only. Used by other tokens, not directly in designs or code.");
  assert.equal(section(name, "Where"), "Contextual");
  assert.ok(section(name, "How").startsWith("Follows the radius scale.\n\nNot the spacing one.\n\n| Token |"));
  for (const [who, text] of [["designers", "Designers"], ["engineers", "Engineers"], ["both", "Designers and engineers"]]) {
    values.updateRecord("tp.shape", { answers: { who } });
    assert.equal(section(name, "Who"), text);
  }
});

test("When without a situation or a state says it always applies, and a state with no meaning says so", () => {
  assert.equal(section("tp.shape.card", "When"), "Always. It doesn’t depend on an interaction.");
  const { categories, axes } = naming.serializeProject().tiers.tier2;
  const shape = categories.find((c) => c.name === "shape");
  const state = axes.find((a) => a.name === "state").id;
  naming.setAxisUnused(shape.id, state, false);
  naming.addGroupValue(shape.id, state, shape.values[state].groups[0].id, "[default]");
  naming.addGroupValue(shape.id, state, shape.values[state].groups[0].id, "dragged");
  assert.equal(
    section("tp.shape.card", "When"),
    "- **default:** Resting, before any interaction.\n- **dragged:** What dragged means isn’t written yet.",
  );
});

/* ── The token table ───────────────────────────────── */

test("Tier 1 rows say how many tokens use each one, in either tier", () => {
  naming.switchTier("tier1");
  assert.deepEqual(rows("tp.color.red.500")[0], ["Token", "Value", "Works out to", "Used by"]);
  // 100: critical.fill. 500: the other two steps. 700: critical.label.
  assert.deepEqual(rows("tp.color.red.500").slice(1).map((r) => r[3]), ["1 token", "2 tokens", "1 token"]);
  values.clearTokenValue("tp.color.red.100");
  assert.equal(rowOf("tp.color.red.500")[3], "1 token");
  assert.equal(rowOf("tp.motion.duration.slow")[3], "No tokens");
});

test("calculations show as written, with what they work out to", () => {
  naming.switchTier("tier1");
  assert.deepEqual(rowOf("tp.space.3").slice(1, 3), ["`calc({tp.space.1} * 3)`", "`0.75rem`"]);
  assert.deepEqual(rowOf("tp.space.1").slice(1, 3), ["`0.25rem`", "`0.25rem`"]);
  // 1rem + 2vw at 1440px is 44.8px, between 24px and 48px.
  assert.deepEqual(rowOf("tp.font.size.xl").slice(1, 3), ["`clamp({tp.font.size.lg}, 1rem + 2vw, 3rem)`", "`44.8px`"]);
  naming.switchTier("tier2");
  assert.equal(rowOf("tp.color.surface.scrim")[2], "`oklch(0.24 0.02 205 / 0.6)`");
});

test("a composite value has a line for each part, and a list one for each item", () => {
  assert.deepEqual(rowOf("tp.outline.focus").slice(1, 3), [
    "color `{tp.color.teal.500}`<br />width `{tp.border.width.thick}`<br />style `solid`",
    "color `oklch(0.52 0.08 205)`<br />width `2px`<br />style `solid`",
  ]);
  assert.deepEqual(rowOf("tp.elevation.overlay").slice(1, 3), [
    "`{tp.shadow.lg}`",
    "shadow 1: color `oklch(0.24 0.02 205 / 0.16)`, offset x `0px`, offset y `2px`, blur `4px`, spread `0px`<br />" +
      "shadow 2: color `oklch(0.24 0.02 205 / 0.16)`, offset x `0px`, offset y `0.75rem`, blur `1.5rem`, spread `0px`",
  ]);
});

test("a missing, unfinished or broken value says so", () => {
  values.clearTokenValue("tp.shape.card");
  assert.deepEqual(rowOf("tp.shape.card").slice(1, 3), ["Not set", "–"]);
  values.setTokenValue("tp.outline.focus", "", "width");
  assert.deepEqual(rowOf("tp.outline.focus").slice(1, 3), [
    "color `{tp.color.teal.500}`<br />style `solid`<br />Not set: width",
    "color `oklch(0.52 0.08 205)`<br />style `solid`",
  ]);
  naming.switchTier("tier1");
  values.clearTokenValue("tp.space.2");
  naming.switchTier("tier2");
  assert.equal(rowOf("tp.space.inset.sm")[2], "Leads to tp.space.2, which has no value.");
});

test("a broken alias says what is wrong with it", () => {
  naming.switchTier("tier1");
  naming.removeGroupValue("cat3", "scale", "border-scale-1", 1); // radius.md
  naming.removeGroupValue("cat3", "scale", "border-scale-2", 1); // width.thick
  naming.switchTier("tier2");
  assert.deepEqual(rowOf("tp.shape.card").slice(1, 3), ["`{tp.border.radius.md}`", "Points to tp.border.radius.md, which isn't in Tier 1."]);
  assert.equal(
    rowOf("tp.outline.focus")[2],
    "color `oklch(0.52 0.08 205)`<br />style `solid`<br />width: Points to tp.border.width.thick, which isn't in Tier 1.",
  );
});

/* ── Text the author wrote ─────────────────────────── */

test("text can't break the details", () => {
  const reason = `Say "no": it's\n---\ntitle: x # not \\ this\u2028\u0085end`;
  values.updateRecord("tp.color.text.link", { reason });
  const [, details] = markdownOf("tp.color.text.link").split(/^---$/m);
  const line = details.split("\n").find((l) => l.startsWith("reason: "));
  assert.equal(details.trim().split("\n").length, 7, "one line for each detail");
  assert.match(line, /^reason: "[ -~]*"$/, "nothing YAML could end the line at");
  assert.equal(JSON.parse(line.slice("reason: ".length)), reason);
});

test("text can't make headings, lists, tables, links or HTML", () => {
  const typed = [
    "# Not a heading",
    "Title",
    "---",
    "===",
    "- item",
    "+ item",
    "1. first",
    "2) second",
    "> quote",
    "```js",
    "~~~",
    "a | b",
    ":-: | :-:",
    "*stars* _under_ snake_case `code` ~~gone~~",
    "[link](https://example.com) ![image](x.png)",
    "<script>alert(1)</script> &copy; R&D",
    "{tp.color} C:\\dir",
    "    indented",
  ].join("\n");
  values.updateRecord("tp.shape", { what: typed, why: "One.\r\n\r\n\r\nTwo." });
  assert.equal(
    section("tp.shape.card", "What"),
    [
      "\\# Not a heading",
      "Title",
      "\\---",
      "\\===",
      "\\- item",
      "\\+ item",
      "1\\. first",
      "2\\) second",
      "\\> quote",
      "\\`\\`\\`js",
      "\\~\\~\\~",
      "a \\| b",
      "\\:-: \\| :-:",
      "\\*stars\\* \\_under\\_ snake_case \\`code\\` \\~\\~gone\\~\\~",
      "\\[link\\](https://example.com) !\\[image\\](x.png)",
      "&lt;script>alert(1)&lt;/script> &amp;copy; R&D",
      "\\{tp.color\\} C:\\\\dir",
      "indented",
    ].join("  \n"),
  );
  assert.equal(section("tp.shape.card", "Why"), "One.\n\nTwo.");
});

test("text in other places can't break them either", () => {
  values.updateRecord("tp.color.action.primary", {
    situation: "## Once",
    answers: { where: { scope: "component", detail: "Buttons\n# and | links" }, how: "| a |\n| - |" },
  });
  values.setStateMeaning("hover", "Over it.\n\n# Then more");
  const fill = "tp.color.action.primary.fill";
  const headings = markdownOf(fill).match(/^#+ .*$/gm);
  assert.deepEqual(headings.map((h) => h.replace(/^#+ /, "")), [fill, "What", "Why", "Who", "Where", "When", "How", "Systems checks"]);
  assert.equal(section(fill, "Where"), "Component-scoped: Buttons  \n\\# and \\| links");
  assert.ok(section(fill, "When").startsWith("\\## Once\n\n- **default:**"));
  assert.ok(section(fill, "When").includes("- **hover:** Over it.\n\n  \\# Then more\n- **disabled:**"));
  assert.ok(section(fill, "How").startsWith("\\| a \\|  \n\\| - \\|\n\n| Token |"));
});

test("text can't break the table", () => {
  values.setTokenDescription("tp.shape.card", "Cards | menus\n\n`and` <b>dialogs</b>\\");
  const table = section("tp.shape.card", "How").split("\n");
  assert.equal(table.length, 3);
  assert.equal(rowOf("tp.shape.card")[3], "Cards \\| menus<br />\\`and\\` &lt;b>dialogs&lt;/b>\\\\");
});

test("a value with backticks or pipes stays one cell", () => {
  naming.switchTier("tier1");
  naming.addCategory("text", "string");
  const { categories, axes } = naming.serializeProject().tiers.tier1;
  const text = categories.find((c) => c.name === "text");
  const scale = axes.at(-1).id;
  ["ticks", "pipes"].forEach((v) => naming.addGroupValue(text.id, scale, text.values[scale].groups[0].id, v));
  values.updateRecord("tp.text", { what: "Words." });
  assert.deepEqual(values.setTokenValue("tp.text.ticks", "`a`` b"), {});
  assert.deepEqual(values.setTokenValue("tp.text.pipes", "a \\| *b*"), {});
  assert.equal(rowOf("tp.text.ticks")[1], "``` `a`` b ```");
  // A code span can't hold this in every Markdown reader, so it is plain text.
  assert.equal(rowOf("tp.text.pipes")[1], "a \\\\\\| \\*b\\*");
});

test("a string keeps its spaces and line breaks", () => {
  naming.switchTier("tier1");
  naming.addCategory("text", "string");
  const { categories, axes } = naming.serializeProject().tiers.tier1;
  const text = categories.find((c) => c.name === "text");
  const scale = axes.at(-1).id;
  ["a", "b"].forEach((v) => naming.addGroupValue(text.id, scale, text.values[scale].groups[0].id, v));
  values.updateRecord("tp.text", { what: "Words." });
  naming.setValueEntry("tp.text.a", { value: " a\nb ", type: "string" });
  naming.setValueEntry("tp.text.b", { value: "plain words", type: "string" });
  assert.equal(rowOf("tp.text.a")[1], '`" a\\nb "`');
  assert.equal(rowOf("tp.text.b")[1], "`plain words`");
});

/* ── The same each time ────────────────────────────── */

test("exporting twice with no changes gives identical files, and changes nothing", () => {
  const before = JSON.stringify(naming.serializeProject());
  for (const tier of ["tier1", "tier2"]) {
    naming.switchTier(tier);
    for (const name of allNames()) assert.deepEqual(documentOf(name), documentOf(name));
  }
  naming.switchTier("tier2");
  assert.equal(JSON.stringify(naming.serializeProject()), before);
});
