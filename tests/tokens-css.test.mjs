// Tests for the CSS file on the values page: how each value is written, what
// is left out, noted or refused, and that text from the project stays inside
// its string or comment. All through the values model, as the page uses it.
//
// The exported file is compared with docs/fixtures/values-page/tokens.css.
// After a change to the file, write it again with
//   UPDATE_FIXTURES=1 node --test tests/tokens-css.test.mjs
//
// Usage: node --test tests/*.test.mjs

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { cssMath } from "./css-math.mjs";

const require = createRequire(import.meta.url);
const naming = require("../tools/token-naming-model.js");
const values = require("../tools/token-values-model.js");
const FIXTURE = new URL("../docs/fixtures/values-page/tokens.css", import.meta.url);
const clone = (v) => JSON.parse(JSON.stringify(v));

beforeEach(() => {
  naming.resetProject();
  values.clearValueHistory();
  values.setCalculator(cssMath);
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
const set = (tier, name, input, path) => {
  naming.switchTier(tier);
  assert.deepEqual(values.setTokenValue(name, input, path), {}, `${name} ${path || ""}`);
};
const record = (tier, prefix, patch) => {
  naming.switchTier(tier);
  assert.deepEqual(values.updateRecord(prefix, patch), {});
};
// Loads the project again with some Tier 1 values changed as only a file, or a
// change to the names, can leave them.
const reloadWith = (change) => {
  const project = clone(naming.serializeProject());
  change(project.values.tier1);
  assert.equal(naming.loadProject(project), null);
};
const exported = () => {
  const result = values.exportCss();
  assert.deepEqual(result.problems, []);
  return result.css;
};
// What a property is declared as, with any comment after it.
const declared = (css, property) => {
  const lines = css.split("\n").filter((line) => line.startsWith(`  ${property}: `));
  assert.equal(lines.length, 1, `${property} is declared once`);
  return lines[0].slice(property.length + 4);
};
const reasonFor = (list, name) => list.find((x) => x.name === name)?.reason;

test("a raw value is written out, and an alias is a var() of the token it names", () => {
  addTokens("tier1", "size", "dimension", ["sm", "base"]);
  addTokens("tier2", "gap", "dimension", ["card"]);
  set("tier1", "size.sm", "4px");
  set("tier1", "size.base", "{size.sm}");
  set("tier2", "gap.card", "{size.base}");
  const css = exported();
  assert.equal(declared(css, "--size-sm"), "4px;");
  assert.equal(declared(css, "--size-base"), "var(--size-sm);");
  assert.equal(declared(css, "--gap-card"), "var(--size-base);", "not the token at the end");
  assert.equal(css.match(/:root \{/g).length, 1);
  assert.equal(values.exportCss().count, 3);
});

/* ── Left out, and blocked ───────────────────────────── */

test("tokens without a value or a type are left out and listed", () => {
  addTokens("tier1", "size", "dimension", ["sm", "md"]);
  addTokens("tier1", "misc", "", ["a"]);
  set("tier1", "size.sm", "4px");
  const { css, count, skipped, problems } = values.exportCss();
  assert.deepEqual([count, problems], [1, []]);
  assert.ok(!css.includes("size-md"));
  assert.deepEqual(skipped.find((s) => s.name === "size.md"), { tier: "tier1", name: "size.md", reason: "It has no value." });
  assert.match(reasonFor(skipped, "misc.a"), /no token type/);
});

test("with nothing to write there is no file", () => {
  addTokens("tier1", "size", "dimension", ["sm"]);
  const { css, count, problems } = values.exportCss();
  assert.deepEqual([css, count, problems], [null, 0, []]);
});

test("missing aliases, circular references and aliases to a token with no value block the export", () => {
  addTokens("tier1", "size", "dimension", ["a", "b", "c", "d", "e"]);
  for (const s of ["a", "b", "c", "d"]) set("tier1", `size.${s}`, "4px");
  reloadWith((v) => {
    v["size.a"].value = "{size.gone}";
    v["size.b"].value = "{size.c}";
    v["size.c"].value = "{size.b}";
    v["size.d"].value = "{size.e}";
  });
  const { css, count, problems } = values.exportCss();
  assert.deepEqual([css, count], [null, 0]);
  assert.deepEqual(problems.map((p) => [p.tier, p.name, p.message]), [
    ["tier1", "size.a", "Points to size.gone, which isn't in Tier 1."],
    ["tier1", "size.b", "Circular reference: size.b → size.c → size.b."],
    ["tier1", "size.c", "Circular reference: size.c → size.b → size.c."],
    ["tier1", "size.d", "Leads to size.e, which has no value."],
  ]);
});

test("a name in both tiers blocks the export", () => {
  addTokens("tier1", "size", "dimension", ["sm"]);
  addTokens("tier2", "size", "dimension", ["sm"]);
  set("tier1", "size.sm", "4px");
  const { css, problems } = values.exportCss();
  assert.equal(css, null);
  assert.match(problems[0].message, /size-sm \(in both tiers\)/);
});

test("two names that differ only in dots and dashes block the export, as they would be one property", () => {
  addTokens("tier1", "a", "dimension", ["b-c"]);
  addTokens("tier1", "a-b", "dimension", ["c"]);
  set("tier1", "a.b-c", "1px");
  assert.deepEqual(values.exportCss().problems, [], "only one of them is in the file");
  set("tier1", "a-b.c", "2px");
  const { css, problems } = values.exportCss();
  assert.equal(css, null);
  assert.deepEqual(problems, [
    { tier: "tier1", name: "a-b.c", message: "Has the same CSS name as a.b-c: --a-b-c. Rename one in the naming builder." },
  ]);
  assert.deepEqual(values.exportTokens().problems, [], "tokens.json tells them apart");
});

test("two categories with one name, as a file can have, block the export", () => {
  addTokens("tier1", "size", "dimension", ["sm"]);
  addTokens("tier1", "other", "dimension", ["sm"]);
  set("tier1", "size.sm", "4px");
  const project = clone(naming.serializeProject());
  project.tiers.tier1.categories.find((c) => c.name === "other").name = "size";
  assert.equal(naming.loadProject(project), null);
  const { css, problems } = values.exportCss();
  assert.equal(css, null);
  assert.deepEqual(problems, [{ tier: "tier1", name: "size.sm", message: "This is the name of more than one token. Rename one in the naming builder." }]);
});

test("a dot in one part of a name blocks the export, as it does for tokens.json", () => {
  addTokens("tier1", "size", "dimension", ["0.5"]);
  set("tier1", "size.0.5", "2px");
  assert.match(values.exportCss().problems[0].message, /can’t have a dot/);
});

/* ── Colors ──────────────────────────────────────────── */

test("colors are written in their own color space, with an opacity only when they are see-through", () => {
  addTokens("tier1", "ink", "color", ["ok", "hex", "p3", "hsl", "clear", "none"]);
  set("tier1", "ink.ok", "oklch(0.58 0.22 264)");
  set("tier1", "ink.hex", "#3366ff");
  set("tier1", "ink.hex", { colorSpace: "srgb" });
  set("tier1", "ink.p3", "color(display-p3 0.9 0.95 1 / 50%)");
  set("tier1", "ink.hsl", "hsl(210 40% 50%)");
  set("tier1", "ink.clear", "oklch(0 0 0 / 0%)");
  set("tier1", "ink.none", "oklch(0.5 0 none)");
  const css = exported();
  assert.equal(declared(css, "--ink-ok"), "oklch(0.58 0.22 264);");
  assert.equal(declared(css, "--ink-hex"), "color(srgb 0.2 0.4 1);");
  assert.equal(declared(css, "--ink-p3"), "color(display-p3 0.9 0.95 1 / 0.5);");
  assert.equal(declared(css, "--ink-hsl"), "hsl(210 40% 50%);");
  assert.equal(declared(css, "--ink-clear"), "oklch(0 0 0 / 0);");
  assert.equal(declared(css, "--ink-none"), "oklch(0.5 0 none);");
  assert.ok(!css.includes("#"), "no hex fallback");
});

test("a calculated color stays live, with its base and its opacity token as var()", () => {
  addTokens("tier1", "blue", "color", ["500", "900"]);
  addTokens("tier1", "opacity", "number", ["half"]);
  addTokens("tier2", "surface", "color", ["base", "hover", "scrim", "veil"]);
  set("tier1", "blue.500", "oklch(0.58 0.22 264)");
  set("tier1", "blue.900", "oklch(from {blue.500} calc(l - 0.2) calc(c * 0.8) h)");
  set("tier1", "opacity.half", "0.5");
  set("tier2", "surface.base", "{blue.500}");
  set("tier2", "surface.hover", "oklch(from {surface.base} calc(l - 0.05) c h)");
  set("tier2", "surface.scrim", "oklch(from {blue.900} l c h / {opacity.half})");
  set("tier2", "surface.veil", "oklch(from {blue.900} l c h / 40%)");
  const css = exported();
  assert.equal(declared(css, "--blue-900"), "oklch(from var(--blue-500) calc(l - 0.2) calc(c * 0.8) h);");
  assert.equal(declared(css, "--surface-hover"), "oklch(from var(--surface-base) calc(l - 0.05) c h);");
  assert.equal(declared(css, "--surface-scrim"), "oklch(from var(--blue-900) l c h / var(--opacity-half));");
  assert.equal(declared(css, "--surface-veil"), "oklch(from var(--blue-900) l c h / 40%);");
});

test("swatches still get a color with its opacity, even when it is opaque", () => {
  const { cssColor } = require("../tools/color-model.js");
  assert.equal(cssColor({ colorSpace: "oklch", components: [0.5, 0.1, 20] }), "oklch(0.5 0.1 20 / 1)");
  assert.equal(cssColor({ colorSpace: "srgb", components: [1, 0, 0], alpha: 0.5 }), "color(srgb 1 0 0 / 0.5)");
});

/* ── The other single values ─────────────────────────── */

test("a font weight name is written as its number, with the name in a comment", () => {
  const names = {
    thin: 100, hairline: 100, "extra-light": 200, "ultra-light": 200, light: 300, normal: 400, regular: 400, book: 400,
    medium: 500, "semi-bold": 600, "demi-bold": 600, bold: 700, "extra-bold": 800, "ultra-bold": 800, black: 900,
    heavy: 900, "extra-black": 950, "ultra-black": 950,
  };
  addTokens("tier1", "weight", "fontWeight", [...Object.keys(names), "n", "alias"]);
  Object.keys(names).forEach((name) => set("tier1", `weight.${name}`, name));
  set("tier1", "weight.n", "650");
  set("tier1", "weight.alias", "{weight.bold}");
  const css = exported();
  for (const [name, n] of Object.entries(names)) assert.equal(declared(css, `--weight-${name}`), `${n}; /* ${name} */`);
  assert.equal(declared(css, "--weight-n"), "650;");
  assert.equal(declared(css, "--weight-alias"), "var(--weight-bold);");
  assert.equal(JSON.parse(values.exportTokens().json).weight["semi-bold"].$value, "semi-bold", "tokens.json keeps the name");
});

test("font family names are quoted only where CSS needs it, and generic families never", () => {
  addTokens("tier1", "font", "fontFamily", ["body", "digits", "comma", "keyword", "system", "one"]);
  set("tier1", "font.body", "Helvetica Neue, Arial, sans-serif");
  set("tier1", "font.digits", "Source Sans 3, 'sans-serif'");
  set("tier1", "font.comma", '"Foo, Bar", serif');
  set("tier1", "font.keyword", "inherit, Default, monospace");
  set("tier1", "font.system", "-apple-system, BlinkMacSystemFont, system-ui, ui-monospace");
  set("tier1", "font.one", "Exo 2");
  const css = exported();
  assert.equal(declared(css, "--font-body"), "Helvetica Neue, Arial, sans-serif;");
  assert.equal(declared(css, "--font-digits"), '"Source Sans 3", sans-serif;');
  assert.equal(declared(css, "--font-comma"), '"Foo, Bar", serif;');
  assert.equal(declared(css, "--font-keyword"), '"inherit", "Default", monospace;');
  assert.equal(declared(css, "--font-system"), "-apple-system, BlinkMacSystemFont, system-ui, ui-monospace;");
  assert.equal(declared(css, "--font-one"), '"Exo 2";');
});

test("durations, numbers, easing curves and stroke styles are written as CSS has them", () => {
  addTokens("tier1", "time", "duration", ["fast"]);
  addTokens("tier1", "num", "number", ["leading"]);
  addTokens("tier1", "ease", "cubicBezier", ["out"]);
  addTokens("tier1", "line", "strokeStyle", ["dot"]);
  set("tier1", "time.fast", "150ms");
  set("tier1", "num.leading", "1.4");
  set("tier1", "ease.out", "0, 0, 0.2, 1");
  set("tier1", "line.dot", "dotted");
  const css = exported();
  assert.equal(declared(css, "--time-fast"), "150ms;");
  assert.equal(declared(css, "--num-leading"), "1.4;");
  assert.equal(declared(css, "--ease-out"), "cubic-bezier(0, 0, 0.2, 1);");
  assert.equal(declared(css, "--line-dot"), "dotted;");
});

test("a custom dash pattern is written as dashed and listed, and an alias to it isn't", () => {
  addTokens("tier1", "line", "strokeStyle", ["dash", "alias", "plain"]);
  set("tier1", "line.dash", "custom");
  set("tier1", "line.dash", "4px, 2px", "dashArray");
  set("tier1", "line.dash", "butt", "lineCap");
  set("tier1", "line.alias", "{line.dash}");
  set("tier1", "line.plain", "dashed");
  const css = exported();
  assert.equal(declared(css, "--line-dash"), "dashed;");
  assert.equal(declared(css, "--line-alias"), "var(--line-dash);");
  assert.deepEqual(values.exportCss().notes, [
    { tier: "tier1", name: "line.dash", reason: "Its custom dash pattern is written as dashed, as CSS has none." },
  ]);
});

test("a stroke style saved as custom with no pattern isn't a value", () => {
  addTokens("tier1", "line", "strokeStyle", ["a", "b"]);
  set("tier1", "line.a", "solid");
  set("tier1", "line.b", "solid");
  reloadWith((v) => (v["line.b"].value = "custom"));
  const { css, skipped } = values.exportCss();
  assert.ok(!css.includes("--line-b"));
  assert.equal(reasonFor(skipped, "line.b"), "Its value doesn’t suit a strokeStyle.");
});

test("links, strings and booleans are in the file, and so are aliases to them", () => {
  addTokens("tier1", "logo", "link", ["a"]);
  addTokens("tier1", "copy", "string", ["hi"]);
  addTokens("tier1", "flag", "boolean", ["on", "off"]);
  addTokens("tier2", "brand", "link", ["logo"]);
  set("tier1", "logo.a", "logo.svg");
  set("tier1", "copy.hi", "Hello");
  set("tier1", "flag.on", "true");
  set("tier1", "flag.off", "false");
  set("tier2", "brand.logo", "{logo.a}");
  const css = exported();
  assert.equal(declared(css, "--logo-a"), 'url("logo.svg");');
  assert.equal(declared(css, "--copy-hi"), '"Hello";');
  assert.equal(declared(css, "--flag-on"), "true;");
  assert.equal(declared(css, "--flag-off"), "false;");
  assert.equal(declared(css, "--brand-logo"), "var(--logo-a);");
  assert.deepEqual(values.exportCss().skipped, []);
});

/* ── Values with several parts ───────────────────────── */

// item is the shadow layer or color stop the parts are in, from 0.
const setParts = (tier, name, parts, item) => {
  for (const [key, input] of Object.entries(parts)) set(tier, name, input, item === undefined ? key : `${item}.${key}`);
};
// Every property the file declares, in order.
const propertiesIn = (css) => [...css.matchAll(/^ {2}(--(?:\\.|[^\s:\\])+): /gm)].map((m) => m[1]);

// One token of each type that a composite's parts can point to.
function addPartTokens() {
  addTokens("tier1", "ink", "color", ["base"]);
  addTokens("tier1", "size", "dimension", ["sm"]);
  addTokens("tier1", "num", "number", ["mid"]);
  addTokens("tier1", "family", "fontFamily", ["body"]);
  addTokens("tier1", "weight", "fontWeight", ["strong"]);
  addTokens("tier1", "time", "duration", ["fast"]);
  addTokens("tier1", "ease", "cubicBezier", ["out"]);
  addTokens("tier1", "line", "strokeStyle", ["dot"]);
  set("tier1", "ink.base", "oklch(0.5 0.1 20)");
  set("tier1", "size.sm", "4px");
  set("tier1", "num.mid", "0.5");
  set("tier1", "family.body", "Inter, sans-serif");
  set("tier1", "weight.strong", "bold");
  set("tier1", "time.fast", "150ms");
  set("tier1", "ease.out", "0, 0, 0.2, 1");
  set("tier1", "line.dot", "dotted");
}
const RAW_TYPE = { fontFamily: "Source Sans 3, serif", fontSize: "1.5rem", fontWeight: "semi-bold", letterSpacing: "0", lineHeight: "1.2" };
const RAW_SHADOW = { color: "oklch(0 0 0 / 20%)", offsetX: "0", offsetY: "1px", blur: "2px", spread: "-1px" };

test("a border is its width, style and color, and a transition its duration, easing and delay", () => {
  addPartTokens();
  addTokens("tier1", "edge", "border", ["raw", "alias"]);
  addTokens("tier1", "move", "transition", ["raw", "alias"]);
  setParts("tier1", "edge.raw", { color: "oklch(0.8 0 0)", width: "1px", style: "solid" });
  setParts("tier1", "edge.alias", { color: "{ink.base}", width: "{size.sm}", style: "{line.dot}" });
  setParts("tier1", "move.raw", { duration: "1s", delay: "0", timingFunction: "0.4, 0, 1, 1" });
  setParts("tier1", "move.alias", { duration: "{time.fast}", delay: "{time.fast}", timingFunction: "{ease.out}" });
  const css = exported();
  assert.equal(declared(css, "--edge-raw"), "1px solid oklch(0.8 0 0);");
  assert.equal(declared(css, "--edge-alias"), "var(--size-sm) var(--line-dot) var(--ink-base);");
  assert.equal(declared(css, "--move-raw"), "1s cubic-bezier(0.4, 0, 1, 1) 0ms;");
  assert.equal(declared(css, "--move-alias"), "var(--time-fast) var(--ease-out) var(--time-fast);");
  assert.deepEqual(propertiesIn(css).filter((p) => /edge|move/.test(p)), ["--edge-raw", "--edge-alias", "--move-raw", "--move-alias"]);
});

test("a custom dash pattern in a border is dashed and listed, and an alias to one isn't", () => {
  addPartTokens();
  addTokens("tier1", "edge", "border", ["dash", "alias"]);
  set("tier1", "line.dot", "custom");
  set("tier1", "line.dot", "4px, 2px", "dashArray");
  setParts("tier1", "edge.dash", { color: "{ink.base}", width: "1px", style: "custom", "style.dashArray": "4px, 2px", "style.lineCap": "butt" });
  setParts("tier1", "edge.alias", { color: "{ink.base}", width: "1px", style: "{line.dot}" });
  const { css, notes } = values.exportCss();
  assert.equal(declared(css, "--edge-dash"), "1px dashed var(--ink-base);");
  assert.equal(declared(css, "--edge-alias"), "1px var(--line-dot) var(--ink-base);");
  assert.deepEqual(notes.map((n) => n.name), ["line.dot", "edge.dash"]);
  assert.equal(notes[1].reason, notes[0].reason);
});

test("a shadow is written in the project's order, with commas between layers", () => {
  addPartTokens();
  addTokens("tier1", "lift", "shadow", ["one", "two", "alias"]);
  setParts("tier1", "lift.one", RAW_SHADOW);
  setParts("tier1", "lift.two", { ...RAW_SHADOW, inset: "true" });
  values.addShadowLayer("lift.two");
  const second = { color: "{ink.base}", offsetX: "{size.sm}", offsetY: "{size.sm}", blur: "{size.sm}", spread: "{size.sm}", inset: "false" };
  setParts("tier1", "lift.two", second, 1);
  set("tier1", "lift.alias", "{lift.two}");
  const css = exported();
  assert.equal(declared(css, "--lift-one"), "0px 1px 2px -1px oklch(0 0 0 / 0.2);");
  assert.equal(
    declared(css, "--lift-two"),
    "inset 0px 1px 2px -1px oklch(0 0 0 / 0.2), var(--size-sm) var(--size-sm) var(--size-sm) var(--size-sm) var(--ink-base);",
  );
  assert.equal(declared(css, "--lift-alias"), "var(--lift-two);");
});

test("inset from a boolean token is the word or left out, wherever that token leads", () => {
  addTokens("tier1", "flag", "boolean", ["on", "off", "alsoOn", "alsoOff"]);
  addTokens("tier1", "lift", "shadow", ["on", "off", "layers"]);
  set("tier1", "flag.on", "true");
  set("tier1", "flag.off", "false");
  set("tier1", "flag.alsoOn", "{flag.on}");
  set("tier1", "flag.alsoOff", "{flag.off}");
  setParts("tier1", "lift.on", { ...RAW_SHADOW, inset: "{flag.alsoOn}" });
  setParts("tier1", "lift.off", { ...RAW_SHADOW, inset: "{flag.alsoOff}" });
  setParts("tier1", "lift.layers", { ...RAW_SHADOW, inset: "{flag.off}" });
  values.addShadowLayer("lift.layers");
  setParts("tier1", "lift.layers", { ...RAW_SHADOW, inset: "{flag.alsoOn}" }, 1);
  const css = exported();
  const plain = "0px 1px 2px -1px oklch(0 0 0 / 0.2)";
  assert.equal(declared(css, "--lift-on"), `inset ${plain};`);
  assert.equal(declared(css, "--lift-off"), `${plain};`);
  assert.equal(declared(css, "--lift-layers"), `${plain}, inset ${plain};`);
});

test("a gradient is its color stops, with positions as percentages", () => {
  addPartTokens();
  addTokens("tier1", "fade", "gradient", ["a"]);
  ["0", "0.07", "{num.mid}", "1"].forEach((position, i) => {
    values.addGradientStop("fade.a");
    set("tier1", "fade.a", i ? "{ink.base}" : "oklch(1 0 0)", `${i}.color`);
    set("tier1", "fade.a", position, `${i}.position`);
  });
  assert.equal(
    declared(exported(), "--fade-a"),
    "oklch(1 0 0) 0%, var(--ink-base) 7%, var(--ink-base) calc(var(--num-mid) * 100%), var(--ink-base) 100%;",
  );
});

test("a calculated color in a part stays live", () => {
  addPartTokens();
  addTokens("tier2", "edge", "border", ["a"]);
  addTokens("tier2", "lift", "shadow", ["a"]);
  addTokens("tier2", "fade", "gradient", ["a"]);
  const scrim = "oklch(from {ink.base} l c h / {num.mid})";
  const live = "oklch(from var(--ink-base) l c h / var(--num-mid))";
  const size = "{size.sm}";
  setParts("tier2", "edge.a", { color: scrim, width: size, style: "solid" });
  setParts("tier2", "lift.a", { color: scrim, offsetX: size, offsetY: size, blur: size, spread: size });
  values.addGradientStop("fade.a");
  set("tier2", "fade.a", scrim, "0.color");
  const css = exported();
  assert.equal(declared(css, "--edge-a"), `var(--size-sm) solid ${live};`);
  assert.equal(declared(css, "--lift-a"), `var(--size-sm) var(--size-sm) var(--size-sm) var(--size-sm) ${live};`);
  assert.ok(declared(css, "--fade-a").startsWith(`${live} 0%`));
});

test("typography is the font shorthand, with a property for each part set that font can't hold", () => {
  addPartTokens();
  addTokens("tier1", "type", "typography", ["raw", "alias"]);
  setParts("tier1", "type.raw", { ...RAW_TYPE, fontStyle: "italic", textTransform: "uppercase", textDecoration: "none" });
  setParts("tier1", "type.alias", {
    fontFamily: "{family.body}", fontSize: "{size.sm}", fontWeight: "{weight.strong}", letterSpacing: "{size.sm}", lineHeight: "{num.mid}",
  });
  const { css, count, extras, notes } = values.exportCss();
  assert.ok(
    css.includes(`
  --type-raw: italic 600 1.5rem/1.2 "Source Sans 3", serif;
  /* Parts of type.raw that font can't hold */
  --type-raw-letter-spacing: 0px;
  --type-raw-text-transform: uppercase;
  --type-raw-text-decoration: none;
  --type-alias: normal var(--weight-strong) var(--size-sm)/var(--num-mid) var(--family-body);
  /* Parts of type.alias that font can't hold */
  --type-alias-letter-spacing: var(--size-sm);
`),
    css,
  );
  assert.equal(count, 10, "tokens, not properties");
  assert.deepEqual(notes, []);
  assert.deepEqual(extras, [
    { tier: "tier1", name: "type.raw", properties: ["--type-raw-letter-spacing", "--type-raw-text-transform", "--type-raw-text-decoration"] },
    { tier: "tier1", name: "type.alias", properties: ["--type-alias-letter-spacing"] },
  ]);
});

// The message about the extra properties, with its code in backticks.
const extrasText = () => {
  const { extrasNote } = values.exportCss();
  return extrasNote && [extrasNote.title, extrasNote.text.map((x) => (typeof x === "string" ? x : `\`${x.code}\``)).join("")];
};

test("the message about text styles that need a second property says which part, and what to use", () => {
  addTokens("tier1", "size", "dimension", ["sm"]);
  set("tier1", "size.sm", "4px");
  assert.equal(extrasText(), null, "there are no text styles");
  addTokens("tier1", "type", "typography", ["body", "title"]);
  setParts("tier1", "type.body", RAW_TYPE);
  assert.deepEqual(extrasText(), [
    "1 text style needs a second property.",
    "CSS’s `font` can’t include letter spacing, so use both `--type-body` and `--type-body-letter-spacing`.",
  ]);
  setParts("tier1", "type.title", RAW_TYPE);
  assert.deepEqual(extrasText(), [
    "2 text styles need a second property.",
    "CSS’s `font` can’t include letter spacing, so use both, such as `--type-body` and `--type-body-letter-spacing`.",
  ]);
});

test("the message names each part that is there, with a text style that shows the most of them", () => {
  addTokens("tier1", "type", "typography", ["body", "title"]);
  setParts("tier1", "type.title", { ...RAW_TYPE, textTransform: "uppercase" });
  assert.deepEqual(extrasText(), [
    "1 text style needs extra properties.",
    "CSS’s `font` can’t include letter spacing or text transform, so use all of `--type-title`, `--type-title-letter-spacing` and `--type-title-text-transform`.",
  ]);
  setParts("tier1", "type.body", RAW_TYPE);
  assert.deepEqual(extrasText(), [
    "2 text styles need extra properties.",
    "CSS’s `font` can’t include letter spacing or text transform, so use all of a style’s properties, such as `--type-title`, `--type-title-letter-spacing` and `--type-title-text-transform`.",
  ]);
  setParts("tier1", "type.body", { textDecoration: "underline" });
  assert.match(extrasText()[1], /^CSS’s `font` can’t include letter spacing, text transform or text decoration, so /);
  set("tier1", "type.title", "", "textTransform");
  assert.match(extrasText()[1], /^CSS’s `font` can’t include letter spacing or text decoration, so .* such as `--type-body`, `--type-body-letter-spacing` and `--type-body-text-decoration`\.$/);
});

test("an alias to a whole typography token has the same extra properties, each an alias to the next", () => {
  addTokens("tier1", "type", "typography", ["base", "copy"]);
  addTokens("tier2", "text", "typography", ["1/2"]);
  setParts("tier1", "type.base", { ...RAW_TYPE, textTransform: "uppercase" });
  set("tier1", "type.copy", "{type.base}");
  set("tier2", "text.1/2", "{type.copy}");
  const css = exported();
  assert.equal(declared(css, "--type-copy"), "var(--type-base);");
  assert.equal(declared(css, "--type-copy-letter-spacing"), "var(--type-base-letter-spacing);");
  assert.equal(declared(css, "--text-1\\/2"), "var(--type-copy);");
  assert.equal(declared(css, "--text-1\\/2-letter-spacing"), "var(--type-copy-letter-spacing);");
  assert.equal(declared(css, "--text-1\\/2-text-transform"), "var(--type-copy-text-transform);");
  assert.ok(!css.includes("text-decoration"));
});

test("an extra typography property with the same name as a token in either tier blocks the export", () => {
  addTokens("tier1", "type", "typography", ["body"]);
  addTokens("tier1", "type-body", "dimension", ["letter-spacing"]);
  addTokens("tier2", "type-body-text", "dimension", ["transform"]);
  setParts("tier1", "type.body", { ...RAW_TYPE, textTransform: "uppercase" });
  assert.deepEqual(values.exportCss().problems, [], "the others aren't in the file");
  set("tier1", "type-body.letter-spacing", "1px");
  set("tier2", "type-body-text.transform", "{type-body.letter-spacing}");
  const { css, extras, problems } = values.exportCss();
  assert.deepEqual([css, extras], [null, []]);
  const message = (part, name, property) =>
    `Its ${part} needs a property of its own, ${property}, which is also the CSS name of ${name}. Rename one in the naming builder.`;
  assert.deepEqual(problems, [
    { tier: "tier1", name: "type.body", message: message("letter spacing", "type-body.letter-spacing", "--type-body-letter-spacing") },
    { tier: "tier1", name: "type.body", message: message("text transform", "type-body-text.transform", "--type-body-text-transform") },
  ]);
  set("tier1", "type.body", "", "textTransform");
  assert.equal(values.exportCss().problems.length, 1, "a part that isn't set needs no property");
  assert.deepEqual(values.exportTokens().problems, [], "tokens.json has no such properties");
});

test("a composite missing a part is left out and listed, and a broken alias in one blocks", () => {
  addTokens("tier1", "size", "dimension", ["sm"]);
  addTokens("tier1", "lift", "shadow", ["low", "part"]);
  addTokens("tier1", "type", "typography", ["part"]);
  set("tier1", "size.sm", "4px");
  setParts("tier1", "lift.low", { ...RAW_SHADOW, blur: "{size.sm}" });
  set("tier1", "lift.part", "1px", "blur");
  set("tier1", "type.part", "1px", "letterSpacing");
  const { css, count, skipped, extras, problems } = values.exportCss();
  assert.deepEqual([count, problems, extras], [2, [], []]);
  assert.deepEqual(propertiesIn(css), ["--size-sm", "--lift-low"]);
  assert.equal(reasonFor(skipped, "lift.part"), "It still needs color, offset x, offset y and spread.");
  assert.match(reasonFor(skipped, "type.part"), /^It still needs font family/);
  reloadWith((v) => (v["lift.low"].value.blur = "{size.gone}"));
  assert.deepEqual(values.exportCss().problems.map((p) => p.message), ["Blur: Points to size.gone, which isn't in Tier 1."]);
});

/* ── Names and text from the project ─────────────────── */

test("characters CSS doesn't allow in a name are escaped, where it is declared and used", () => {
  addTokens("tier1", "size", "dimension", ["1/2", "50%", "a b", "é", "×2", "Mixed_1", "x\ny"]);
  addTokens("tier2", "gap", "dimension", ["card"]);
  for (const s of ["1/2", "50%", "a b", "é", "×2", "Mixed_1", "x\ny"]) set("tier1", `size.${s}`, "4px");
  set("tier2", "gap.card", "{size.1/2}");
  const css = exported();
  for (const property of ["--size-1\\/2", "--size-50\\%", "--size-a\\ b", "--size-é", "--size-\\×2", "--size-Mixed_1", "--size-x\\a y"])
    assert.equal(declared(css, property), "4px;");
  assert.equal(declared(css, "--gap-card"), "var(--size-1\\/2);");
});

test("quotes, backslashes and line breaks can't end a string or link early", () => {
  addTokens("tier1", "copy", "string", ["a", "b", "c"]);
  addTokens("tier1", "logo", "link", ["a"]);
  set("tier1", "copy.a", 'Say "hi"; } */');
  set("tier1", "copy.b", "ends in \\");
  set("tier1", "copy.c", "one\r\ntwo\0");
  set("tier1", "logo.a", 'a.svg?q="\\);}');
  const css = exported();
  assert.equal(declared(css, "--copy-a"), String.raw`"Say \"hi\"; } */";`);
  assert.equal(declared(css, "--copy-b"), String.raw`"ends in \\";`);
  assert.equal(declared(css, "--copy-c"), String.raw`"one\d \a two\0 ";`);
  assert.equal(declared(css, "--logo-a"), String.raw`url("a.svg?q=\"\\);}");`);
});

/* ── Comments ────────────────────────────────────────── */

test("the file starts with what it is and how to override it", () => {
  addTokens("tier1", "size", "dimension", ["sm"]);
  set("tier1", "size.sm", "4px");
  const header = exported().match(/^\/\*([^]*?)\*\/\n:root \{/)[1];
  assert.match(header, /Design Tokens/);
  assert.match(header, /:root/);
  assert.match(header, /data-theme/);
  assert.match(header, /loads after/);
});

test("each tier and category with tokens in the file has a heading, and descriptions stay out", () => {
  addTokens("tier1", "size", "dimension", ["sm", "md"]);
  addTokens("tier1", "time", "duration", ["fast"]);
  addTokens("tier1", "empty", "duration", ["a"]);
  addTokens("tier2", "gap", "dimension", ["card"]);
  set("tier1", "size.sm", "4px");
  set("tier1", "size.md", "8px");
  set("tier1", "time.fast", "1s");
  set("tier2", "gap.card", "{size.sm}");
  naming.switchTier("tier1");
  values.setTokenDescription("size.sm", "The smallest one.");
  const css = exported();
  assert.equal(
    css.slice(css.indexOf(":root {")),
    `:root {
  /* ===== Tier 1 (primitive) ===== */

  /* size */
  --size-sm: 4px;
  --size-md: 8px;

  /* time */
  --time-fast: 1s;

  /* ===== Tier 2 (semantic) ===== */

  /* gap */
  --gap-card: var(--size-sm);
}
`,
  );
});

test("a deprecated token has a comment with its reason, which can't end the comment early", () => {
  addTokens("tier1", "size", "dimension", ["sm", "md", "lg"]);
  for (const s of ["sm", "md", "lg"]) set("tier1", `size.${s}`, "4px");
  record("tier1", "size.sm", { status: "deprecated", reason: "Use md */ } body { color: red }\n**/ instead." });
  record("tier1", "size.md", { status: "deprecated" });
  const css = exported();
  assert.ok(css.includes("  /* Deprecated: Use md * / } body { color: red } ** / instead. */\n  --size-sm: 4px;\n"));
  assert.ok(css.includes("  /* Deprecated */\n  --size-md: 4px;\n  --size-lg: 4px;\n"));
});

test("the project's title and category names can't end a comment early", () => {
  addTokens("tier1", "si*/ze", "dimension", ["sm"]);
  set("tier1", "si*/ze.sm", "4px");
  const project = clone(naming.serializeProject());
  project.projectTitle = "Mine */ :root { --x: 1 }";
  assert.equal(naming.loadProject(project), null);
  const css = exported();
  assert.ok(css.includes("Mine * / :root"));
  assert.ok(css.includes("  /* si* /ze */\n"));
  assert.equal(css.match(/\*\//g).length, 3, "the header's and the two headings'");
});

/* ── The recorded example ────────────────────────────── */

test("the exported file for both tiers matches the recorded example", () => {
  addTokens("tier1", "blue", "color", ["100", "300", "600", "800"]);
  addTokens("tier1", "opacity", "number", ["scrim"]);
  addTokens("tier1", "size", "dimension", ["sm", "md", "1/2"]);
  addTokens("tier1", "font", "fontFamily", ["body"]);
  addTokens("tier1", "weight", "fontWeight", ["strong", "text"]);
  addTokens("tier1", "time", "duration", ["fast"]);
  addTokens("tier1", "ease", "cubicBezier", ["out"]);
  addTokens("tier1", "stroke", "strokeStyle", ["line", "dash"]);
  addTokens("tier1", "logo", "link", ["mark"]);
  addTokens("tier1", "quote", "string", ["open"]);
  addTokens("tier1", "motion", "boolean", ["on"]);
  addTokens("tier1", "leading", "number", ["normal"]);
  addTokens("tier1", "stop", "number", ["middle"]);
  addTokens("tier1", "type", "typography", ["heading"]);
  addTokens("tier1", "shadow", "shadow", ["raised"]);
  addTokens("tier2", "button", "color", ["fill", "hover", "scrim"]);
  addTokens("tier2", "gap", "dimension", ["card", "list"]);
  addTokens("tier2", "edge", "strokeStyle", ["focus"]);
  addTokens("tier2", "title", "typography", ["page", "card"]);
  addTokens("tier2", "outline", "border", ["card"]);
  addTokens("tier2", "fade", "transition", ["quick"]);
  addTokens("tier2", "lift", "shadow", ["card", "pressed"]);
  addTokens("tier2", "gradient", "gradient", ["brand"]);
  addTokens("tier1", "space", "dimension", ["base", "lg"]);
  addTokens("tier1", "ratio", "number", ["major"]);
  addTokens("tier2", "inset", "dimension", ["card"]);
  addTokens("tier2", "wait", "duration", ["long"]);
  addTokens("tier2", "headline", "typography", ["page"]);
  addTokens("tier2", "glow", "gradient", ["edge"]);
  set("tier1", "blue.100", "color(display-p3 0.9 0.95 1 / 50%)");
  set("tier1", "blue.300", "oklch(0.78 0.12 264)");
  set("tier1", "blue.600", "oklch(0.58 0.22 264)");
  set("tier1", "blue.800", "oklch(from {blue.600} calc(l - 0.2) calc(c * 0.8) h)");
  set("tier1", "opacity.scrim", "0.4");
  set("tier1", "size.sm", "4px");
  set("tier1", "size.md", "1.5rem");
  set("tier1", "size.1/2", "{size.sm}");
  set("tier1", "font.body", "Source Sans 3, Helvetica Neue, sans-serif");
  set("tier1", "weight.strong", "semi-bold");
  set("tier1", "weight.text", "450");
  set("tier1", "time.fast", "150ms");
  set("tier1", "ease.out", "0, 0, 0.2, 1");
  set("tier1", "stroke.line", "dotted");
  set("tier1", "stroke.dash", "custom");
  set("tier1", "stroke.dash", "4px, 2px", "dashArray");
  set("tier1", "stroke.dash", "butt", "lineCap");
  set("tier1", "logo.mark", "https://example.com/logo.svg");
  set("tier1", "quote.open", 'He said "*/"');
  set("tier1", "motion.on", "true");
  set("tier2", "button.fill", "{blue.600}");
  set("tier2", "button.hover", "oklch(from {button.fill} calc(l - 0.1) c h)");
  set("tier2", "button.scrim", "oklch(from {blue.800} l c h / {opacity.scrim})");
  set("tier2", "gap.card", "{size.1/2}");
  set("tier2", "gap.list", "{size.md}");
  set("tier2", "edge.focus", "{stroke.dash}");
  set("tier1", "leading.normal", "1.5");
  set("tier1", "stop.middle", "0.4");
  setParts("tier1", "type.heading", {
    fontFamily: "{font.body}", fontSize: "{size.md}", fontWeight: "semi-bold", letterSpacing: "-0.5px", lineHeight: "1.2", textTransform: "uppercase",
  });
  setParts("tier1", "shadow.raised", RAW_SHADOW);
  values.addShadowLayer("shadow.raised");
  const under = { color: "oklch(from {blue.800} l c h / {opacity.scrim})", offsetX: "0", offsetY: "{size.sm}", blur: "{size.md}", spread: "0" };
  setParts("tier1", "shadow.raised", under, 1);
  set("tier2", "title.page", "{type.heading}");
  setParts("tier2", "title.card", {
    fontFamily: "{font.body}", fontSize: "{size.md}", fontWeight: "{weight.strong}", letterSpacing: "{size.sm}", lineHeight: "{leading.normal}", fontStyle: "italic",
  });
  setParts("tier2", "outline.card", { color: "{blue.300}", width: "{size.sm}", style: "solid" });
  setParts("tier2", "fade.quick", { duration: "{time.fast}", delay: "{time.fast}", timingFunction: "{ease.out}" });
  set("tier2", "lift.card", "{shadow.raised}");
  setParts("tier2", "lift.pressed", {
    color: "{blue.800}", offsetX: "{size.sm}", offsetY: "{size.sm}", blur: "{size.md}", spread: "{size.sm}", inset: "{motion.on}",
  });
  [["{blue.300}", "0"], ["{blue.600}", "{stop.middle}"], ["{blue.800}", "1"]].forEach(([color, position], i) => {
    values.addGradientStop("gradient.brand");
    set("tier2", "gradient.brand", color, `${i}.color`);
    set("tier2", "gradient.brand", position, `${i}.position`);
  });
  set("tier1", "space.base", "0.5rem");
  set("tier1", "space.lg", "{space.base} * 3 + 1rem");
  set("tier1", "ratio.major", "1.25");
  set("tier2", "inset.card", "clamp({size.1/2}, {space.lg} / 2, {size.md})");
  set("tier2", "wait.long", "{time.fast} * 2");
  setParts("tier2", "headline.page", {
    fontFamily: "{font.body}", fontSize: "{size.md} * pow({ratio.major}, 3)", fontWeight: "{weight.strong}",
    letterSpacing: "{size.sm} * -0.1", lineHeight: "{leading.normal} * 0.8",
  });
  values.addGradientStop("glow.edge");
  setParts("tier2", "glow.edge", { "0.color": "{blue.300}", "0.position": "{stop.middle} / 2" });
  record("tier2", "gap.list", { status: "deprecated", reason: "Use gap.card instead." });
  const { css, count, skipped, notes, extras, problems } = values.exportCss();
  assert.deepEqual([problems, skipped, notes.length, count], [[], [], 1, 42]);
  const names = new Set(propertiesIn(css));
  assert.equal(names.size, count + extras.flatMap((t) => t.properties).length);
  for (const [, target] of css.matchAll(/var\((--[^)]+)\)/g)) assert.ok(names.has(target), `${target} is in the file`);
  if (process.env.UPDATE_FIXTURES) writeFileSync(FIXTURE, css);
  assert.equal(css, readFileSync(FIXTURE, "utf8"));
});
