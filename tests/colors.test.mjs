// Tests for reading, writing and converting colors, and for the hex fallback.
//
// Usage: node --test tests/*.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const colors = require("../tools/color-model.js");

const color = (colorSpace, ...components) => ({ colorSpace, components });
const RED = color("srgb", 1, 0, 0);

// Within a little of each other, component by component.
function near(actual, expected, within = 0.01) {
  assert.equal(actual.length, expected.length);
  actual.forEach((n, i) => assert.ok(Math.abs(n - expected[i]) <= within, `${actual} is not ${expected}`));
}

test("sRGB red converts to the values CSS Color 4 gives in each space", () => {
  const expected = {
    oklch: [0.628, 0.2577, 29.23],
    oklab: [0.628, 0.2249, 0.1258],
    lab: [54.29, 80.8, 69.89],
    lch: [54.29, 106.84, 40.85],
    hsl: [0, 100, 50],
    hwb: [0, 0, 0],
    "display-p3": [0.9175, 0.2003, 0.1387],
    "a98-rgb": [0.8587, 0, 0],
    "prophoto-rgb": [0.7022, 0.2757, 0.1036],
    rec2020: [0.7919, 0.231, 0.0739],
    "srgb-linear": [1, 0, 0],
    "xyz-d65": [0.4124, 0.2126, 0.0193],
    "xyz-d50": [0.436, 0.2225, 0.0139],
  };
  for (const [space, components] of Object.entries(expected)) {
    const { color: out, exact } = colors.convertColor(RED, space);
    assert.equal(out.colorSpace, space);
    assert.ok(exact, space);
    near(out.components, components, space.startsWith("l") ? 0.1 : 0.002);
  }
});

test("every space converts back to the color it came from", () => {
  const start = color("oklch", 0.62, 0.05, 200); // inside every space
  for (const space of Object.keys(colors.COLOR_SPACES)) {
    const there = colors.convertColor(start, space).color;
    near(colors.convertColor(there, "oklab").color.components, colors.convertColor(start, "oklab").color.components, 0.003);
  }
});

test("a converted color keeps its alpha", () => {
  assert.equal(colors.convertColor({ ...RED, alpha: 0.5 }, "oklch").color.alpha, 0.5);
  assert.equal("alpha" in colors.convertColor(RED, "oklch").color, false);
});

test("a space that can't show a color gets the nearest one it can", () => {
  const { color: out, exact } = colors.convertColor(color("display-p3", 1, 0, 0), "srgb");
  assert.equal(exact, false);
  assert.ok(colors.inColorSpace("srgb", out.components));
});

test("the hex fallback is worked out from the color", () => {
  assert.deepEqual(colors.hexFallback(RED), { hex: "#ff0000", exact: true });
  assert.deepEqual(colors.hexFallback(color("oklch", 1, 0, 0)), { hex: "#ffffff", exact: true });
  assert.deepEqual(colors.hexFallback(color("oklch", 0, 0, 0)), { hex: "#000000", exact: true });
  assert.deepEqual(colors.hexFallback(color("hsl", 225, 100, 60)), { hex: "#3366ff", exact: true });
  assert.deepEqual(colors.hexFallback(color("lab", 54.29, 80.8, 69.89)), { hex: "#ff0000", exact: true });
  assert.deepEqual(colors.hexFallback(color("oklch", 0.628, 0.2577, "none")).exact, false);
});

test("a color outside sRGB gets the closest hex, and says so", () => {
  const vivid = color("oklch", 0.7, 0.35, 150);
  const { hex, exact } = colors.hexFallback(vivid);
  assert.equal(exact, false);
  assert.match(hex, /^#[0-9a-f]{6}$/);
  // It keeps the lightness and hue, and only lowers the chroma.
  const back = colors.readColorText(hex).color.components;
  near([back[0], back[2]], [0.7, 150], 0.5);
  assert.ok(back[1] < 0.35);
  // So does a color that is too light.
  assert.equal(colors.hexFallback(color("display-p3", 1, 0, 0)).exact, false);
});

test("OKLCH is read from oklch(), or from the three numbers alone", () => {
  const read = (text) => colors.readColorText(text).color;
  assert.deepEqual(read("oklch(0.58 0.22 264)"), color("oklch", 0.58, 0.22, 264));
  assert.deepEqual(read("  OKLCH( 0.58, 0.22, 264deg ) "), color("oklch", 0.58, 0.22, 264));
  assert.deepEqual(read("0.58 0.22 264"), color("oklch", 0.58, 0.22, 264));
  assert.deepEqual(read("58% 0.22 264"), color("oklch", 0.58, 0.22, 264));
  assert.deepEqual(read("oklch(58% 0.22 264)"), color("oklch", 0.58, 0.22, 264));
  assert.deepEqual(read("0.5 0 -90"), color("oklch", 0.5, 0, 270));
  assert.deepEqual(read("0.5 0 none"), color("oklch", 0.5, 0, "none"));
  assert.deepEqual(read("oklch(0.58 0.22 264 / 50%)"), { ...color("oklch", 0.58, 0.22, 264), alpha: 0.5 });
  assert.deepEqual(read("0.58 0.22 264 / 0.25"), { ...color("oklch", 0.58, 0.22, 264), alpha: 0.25 });
});

test("a hex color is converted to OKLCH, and back to the same hex", () => {
  const { color: blue, hex } = colors.readColorText("#3366ff");
  assert.equal(hex, "#3366ff");
  assert.equal(blue.colorSpace, "oklch");
  near(blue.components, [0.5726, 0.23375, 265.28], 0.0001);
  assert.equal(colors.readColorText("36f").color.components.join(), blue.components.join());
  assert.equal(colors.readColorText("#3366ff80").color.alpha, 0.502);
  for (let i = 0; i < 4096; i++) {
    const typed = `#${i.toString(16).padStart(3, "0").replace(/./g, "$&$&")}`;
    const oklch = colors.readColorText(typed).color;
    assert.deepEqual(colors.hexFallback(oklch), { hex: typed, exact: true }, typed);
  }
});

test("a hex color is converted into the space it is typed in, and sRGB keeps it", () => {
  assert.deepEqual(colors.readColorText("#ff0000", "srgb").color, RED);
  near(colors.readColorText("#ff0000", "lab").color.components, [54.29, 80.8, 69.89], 0.1);
  assert.equal(colors.readColorText("#ff0000", "display-p3").color.colorSpace, "display-p3");
});

test("a CSS color keeps its own space", () => {
  const read = (text) => colors.readColorText(text, "oklch").color;
  assert.deepEqual(read("color(display-p3 1 0 0)"), color("display-p3", 1, 0, 0));
  assert.deepEqual(read("hsl(225 100% 60%)"), color("hsl", 225, 100, 60));
  assert.deepEqual(read("lab(54 80 70)"), color("lab", 54, 80, 70));
  assert.deepEqual(read("color(xyz-d50 0.4 0.2 0.01 / 1)"), { ...color("xyz-d50", 0.4, 0.2, 0.01), alpha: 1 });
  // Bare numbers are read in the space being edited.
  assert.deepEqual(colors.readColorText("225 100 60", "hsl").color, color("hsl", 225, 100, 60));
});

test("what can't be a color says what to enter", () => {
  for (const text of ["", "blue", "#12", "oklch(0.5 0.1)", "rgb(1 2 3)", "color(oklch 1 0 0)", "0.5 0.1 264 / 200", "1 2"]) {
    assert.ok(colors.readColorText(text).error, text);
  }
  assert.match(colors.readColorText("2 0.1 264").error, /lightness 0–1/);
  assert.match(colors.readColorText("oklch(0.5 0.1 264 / 200%)").error, /opacity/);
  assert.match(colors.readColorText("1 0", "srgb").error, /hex/);
});

test("a color is written the way it is typed", () => {
  assert.equal(colors.colorText(color("oklch", 0.58, 0.22, 264)), "oklch(0.58 0.22 264)");
  assert.equal(colors.colorText({ ...RED, hex: "#ff0000" }), "#ff0000");
  assert.equal(colors.colorText(color("srgb", 0.2, 0.4, 1)), "#3366ff");
  assert.equal(colors.colorText(color("hsl", 225, 100, 60)), "hsl(225 100% 60%)");
  assert.equal(colors.colorText(color("display-p3", 1, 0, "none")), "color(display-p3 1 0 none)");
  assert.equal(colors.colorText({ ...color("lab", 50, 1, 2), alpha: 0.5 }, true), "lab(50 1 2) / 50%");
  assert.equal(colors.colorText({ ...color("lab", 50, 1, 2), alpha: 0.5 }), "lab(50 1 2)");
  assert.equal(colors.colorText("red"), "");
  for (const space of Object.keys(colors.COLOR_SPACES)) {
    const c = colors.convertColor(color("oklch", 0.6, 0.1, 30), space).color;
    assert.deepEqual(colors.readColorText(colors.colorText(c, true), space).color, space === "srgb" ? colors.readColorText(colors.colorText(c), "srgb").color : c, space);
  }
});

test("opacity is read as a percent or a fraction", () => {
  assert.equal(colors.readAlpha("50%"), 0.5);
  assert.equal(colors.readAlpha("0.25"), 0.25);
  assert.equal(colors.readAlpha("80"), 0.8);
  assert.equal(colors.readAlpha("1"), 1);
  assert.equal(colors.readAlpha("150%"), null);
  assert.equal(colors.readAlpha("half"), null);
  assert.equal(colors.alphaText(0.5), "50%");
  assert.equal(colors.alphaText(undefined), "100%");
});

test("a color's CSS is only made from a valid color", () => {
  assert.equal(colors.cssColor(color("srgb", 0.2, 0.4, 1)), "color(srgb 0.2 0.4 1 / 1)");
  assert.equal(colors.cssColor({ ...color("hsl", 10, "none", 50), alpha: 0.5 }), "hsl(10 none 50% / 0.5)");
  assert.equal(colors.cssColor(color("oklch", 0.6, 0.2, 250)), "oklch(0.6 0.2 250 / 1)");
  for (const bad of [undefined, "red", color("srgb", "0;x", 0, 0), color("x;", 0, 0, 0), { ...RED, alpha: ";" }]) {
    assert.equal(colors.cssColor(bad), null);
  }
});
