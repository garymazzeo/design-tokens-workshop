/*
 * Token values — model.
 *
 * What the values page works on without a DOM: the current tier's tokens with
 * their values, what each token type accepts as a value, and the page's own
 * undo history. Token names come only from the naming model, which also keeps
 * the values so they are saved with the names.
 *
 * Values are kept in the form the 2025.10 Design Tokens format gives them. The
 * one addition is in typography: fontStyle, textTransform and textDecoration
 * sit beside the standard sub-values.
 *
 * Loaded as a classic script after token-naming-model.js, whose functions are
 * then global. Node loads both files as CommonJS, for tests/.
 */

const namingModel =
  typeof module === "object" && module.exports ? require("./token-naming-model.js") : globalThis;

const isValueObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const copyValue = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ── Reading numbers ───────────────────────────────── */
const NUMBER_PATTERN = "[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?";

function readNumber(text) {
  const value = new RegExp(`^${NUMBER_PATTERN}$`, "i").test(text) ? Number(text) : NaN;
  return Number.isFinite(value) ? value : null;
}

// Splits "1, 2, 3" or "1 2 3".
const splitList = (text) => text.trim().split(/\s*,\s*|\s+/);

// A number with a unit, such as a dimension. 0 needs no unit.
function readUnit(text, units) {
  const match = text.match(new RegExp(`^(${NUMBER_PATTERN})\\s*([a-z]*)$`, "i"));
  const value = match && readNumber(match[1]);
  if (value === null) return null;
  const unit = match[2].toLowerCase() || (value === 0 ? units[0] : "");
  return units.includes(unit) ? { value, unit } : null;
}

const unitText = (units) => (v) =>
  isValueObject(v) && typeof v.value === "number" && units.includes(v.unit) ? `${v.value}${v.unit}` : "";

/* ── Colors ────────────────────────────────────────── */
// Each color space's components, as [name, lowest, highest]. A hue stops short
// of 360. css writes the components for a CSS color function; a space without
// it uses color().
const ANY = Infinity;
const RGB = [["red", 0, 1], ["green", 0, 1], ["blue", 0, 1]];
const XYZ = [["X", 0, 1], ["Y", 0, 1], ["Z", 0, 1]];
const HUE = ["hue", 0, 360];
const LAB = (top) => [["lightness", 0, top], ["a", -ANY, ANY], ["b", -ANY, ANY]];
const LCH = (top) => [["lightness", 0, top], ["chroma", 0, ANY], HUE];
const COLOR_SPACES = {
  srgb: RGB,
  oklch: LCH(1),
  oklab: LAB(1),
  hsl: [HUE, ["saturation", 0, 100], ["lightness", 0, 100]],
  hwb: [HUE, ["whiteness", 0, 100], ["blackness", 0, 100]],
  lch: LCH(100),
  lab: LAB(100),
  "display-p3": RGB,
  "srgb-linear": RGB,
  "a98-rgb": RGB,
  "prophoto-rgb": RGB,
  rec2020: RGB,
  "xyz-d65": XYZ,
  "xyz-d50": XYZ,
};
const CSS_COLOR_FUNCTIONS = new Set(["oklch", "oklab", "hsl", "hwb", "lch", "lab"]);

function colorHint(space) {
  return COLOR_SPACES[space]
    .map(([name, min, max]) => {
      if (min === -ANY) return name;
      if (name === "hue") return `hue from ${min} to under ${max}`;
      return max === ANY ? `${name} from ${min}` : `${name} ${min}–${max}`;
    })
    .join(", ");
}

function inColorSpace(space, components) {
  return (
    Object.hasOwn(COLOR_SPACES, space) &&
    Array.isArray(components) &&
    components.length === 3 &&
    COLOR_SPACES[space].every(([name, min, max], i) => {
      const n = components[i];
      if (n === "none") return true;
      return Number.isFinite(n) && n >= min && n <= max && !(name === "hue" && n === max);
    })
  );
}

const isAlpha = (v) => Number.isFinite(v) && v >= 0 && v <= 1;

function isColor(v) {
  return (
    isValueObject(v) &&
    inColorSpace(v.colorSpace, v.components) &&
    (v.alpha === undefined || isAlpha(v.alpha)) &&
    (v.hex === undefined || /^#[0-9a-f]{6}$/i.test(v.hex))
  );
}

// #rgb, #rgba, #rrggbb or #rrggbbaa, with or without the #. The format's own
// hex has no alpha, so that goes in alpha.
function readHex(text, current) {
  const match = text.trim().match(/^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (!match) return { error: "Enter a hex color, such as #3366ff.", part: "hex" };
  let hex = match[1].toLowerCase();
  if (hex.length < 6) hex = hex.replace(/./g, "$&$&");
  const [r, g, b, a] = hex.match(/../g).map((pair) => Number((parseInt(pair, 16) / 255).toFixed(4)));
  const alpha = a === undefined ? current?.alpha : a;
  return {
    value: {
      colorSpace: "srgb",
      components: [r, g, b],
      ...(isAlpha(alpha) && { alpha }),
      hex: `#${hex.slice(0, 6)}`,
    },
  };
}

// Takes a hex color, or { colorSpace, components, alpha } as typed.
function readColor(input, current) {
  if (typeof input === "string") return readHex(input, current);
  const { colorSpace } = input;
  const [componentText, alphaText] = [input.components.trim(), input.alpha.trim()];
  if (!Object.hasOwn(COLOR_SPACES, colorSpace))
    return { error: "Choose a color space from the list.", part: "colorSpace" };
  const components = splitList(componentText).map((t) => (t === "none" ? t : readNumber(t)));
  if (!inColorSpace(colorSpace, components)) {
    // Emptying the components clears the color, but not while changing its
    // space: the old color stays until the new components are in.
    if (!componentText && !alphaText && (!isColor(current) || current.colorSpace === colorSpace))
      return { value: undefined };
    return { error: `Enter three ${colorSpace} components: ${colorHint(colorSpace)}.`, part: "components" };
  }
  const alpha = alphaText ? readNumber(alphaText) : undefined;
  if (alphaText && !isAlpha(alpha)) return { error: "Enter an alpha from 0 to 1.", part: "alpha" };
  const value = { colorSpace, components, ...(alphaText && { alpha }) };
  const sameColor =
    isColor(current) && current.colorSpace === colorSpace && sameValue(current.components, components);
  if (sameColor && current.hex) value.hex = current.hex;
  return { value };
}

function colorText(v) {
  if (!isColor(v)) return "";
  const color = v.hex || `${v.colorSpace} ${v.components.join(", ")}`;
  return v.alpha === undefined ? color : `${color} / ${v.alpha}`;
}

// The color as CSS for a swatch, or null. Made only from checked parts, since
// a project file can hold anything.
function cssColor(v) {
  if (!isColor(v)) return null;
  const isPercent = v.colorSpace === "hsl" || v.colorSpace === "hwb";
  const parts = v.components.map((n, i) => (isPercent && i > 0 && n !== "none" ? `${n}%` : n)).join(" ");
  const alpha = v.alpha ?? 1;
  return CSS_COLOR_FUNCTIONS.has(v.colorSpace)
    ? `${v.colorSpace}(${parts} / ${alpha})`
    : `color(${v.colorSpace} ${parts} / ${alpha})`;
}

/* ── Token types ───────────────────────────────────── */
const STROKE_STYLES = ["solid", "dashed", "dotted", "double", "groove", "ridge", "outset", "inset"];
const CUSTOM_STROKE = "custom"; // a dash pattern in place of a style name
const FONT_WEIGHTS = [
  "thin", "hairline", "extra-light", "ultra-light", "light", "normal", "regular", "book", "medium",
  "semi-bold", "demi-bold", "bold", "extra-bold", "ultra-bold", "black", "heavy", "extra-black", "ultra-black",
];

// Reads names with commas between them. A name that has a comma is in quotes.
function readFontFamily(text) {
  const item = /\s*(?:"([^"]+)"|'([^']+)'|([^\s,"'][^,"]*))\s*(,|$)/y;
  const names = [];
  for (let comma = ","; comma; ) {
    const match = item.exec(text);
    if (!match) return null;
    names.push((match[1] || match[2] || match[3]).trim());
    comma = match[4];
  }
  return names.length > 1 ? names : names[0];
}

function fontFamilyText(v) {
  const names = [v].flat();
  return names.every((name) => typeof name === "string")
    ? names.map((name) => (name.includes(",") ? `"${name}"` : name)).join(", ")
    : "";
}

function readLink(text) {
  try {
    new URL(text, "https://example.com/");
    return /\s/.test(text) ? null : text;
  } catch (e) {
    return null;
  }
}

const textOnly = (v) => (typeof v === "string" ? v : "");
const numberText = (v) => (typeof v === "number" ? String(v) : "");

// The types edited in one field. read turns what was typed into a value, or
// null when it can't; text turns a value back into what reads as the same
// value, or "" when the value isn't one of this type.
const SIMPLE_TYPES = {
  color: { text: colorText }, // read by readColor
  dimension: {
    read: (text) => readUnit(text, ["px", "rem"]),
    text: unitText(["px", "rem"]),
    error: "Enter a number with px or rem, such as 16px.",
    placeholder: "16px",
  },
  duration: {
    read: (text) => readUnit(text, ["ms", "s"]),
    text: unitText(["ms", "s"]),
    error: "Enter a number with ms or s, such as 150ms.",
    placeholder: "150ms",
  },
  number: { read: readNumber, text: numberText, error: "Enter a number, such as 1.5.", placeholder: "1.5" },
  fontFamily: {
    read: readFontFamily,
    text: fontFamilyText,
    error: "Enter font names with a comma between them, such as Inter, sans-serif.",
    placeholder: "Inter, sans-serif",
  },
  fontWeight: {
    read(text) {
      const n = readNumber(text);
      if (n !== null) return n >= 1 && n <= 1000 ? n : null;
      return FONT_WEIGHTS.includes(text.toLowerCase()) ? text.toLowerCase() : null;
    },
    text: (v) => (FONT_WEIGHTS.includes(v) ? v : numberText(v)),
    error: "Enter a weight from 1 to 1000, or a name such as bold.",
    placeholder: "400",
  },
  cubicBezier: {
    read(text) {
      const points = splitList(text).map(readNumber);
      const inRange = (x) => x >= 0 && x <= 1;
      return points.length === 4 && !points.includes(null) && inRange(points[0]) && inRange(points[2]) ? points : null;
    },
    text: (v) => (Array.isArray(v) && v.every(Number.isFinite) ? v.join(", ") : ""),
    error: "Enter four numbers, such as 0.25, 0.1, 0.25, 1. The first and third go from 0 to 1.",
    placeholder: "0.25, 0.1, 0.25, 1",
  },
  link: {
    read: readLink,
    text: textOnly,
    error: "Enter a web address or file path, with no spaces.",
    placeholder: "https://example.com/logo.svg",
  },
  string: { read: (text) => text, text: textOnly, keepSpaces: true },
  dashArray: {
    read(text) {
      const dashes = text.split(",").map((t) => readUnit(t.trim(), ["px", "rem"]));
      return dashes.every((d) => d && d.value >= 0) ? dashes : null;
    },
    text: (v) => (Array.isArray(v) ? v.map(unitText(["px", "rem"])).join(", ") : ""),
    error: "Enter dash and gap lengths with a comma between them, such as 4px, 2px.",
    placeholder: "4px, 2px",
  },
  boolean: {
    options: ["true", "false"],
    read: (text) => text === "true",
    text: (v) => (typeof v === "boolean" ? String(v) : ""),
  },
  strokeStyle: { options: [...STROKE_STYLES, CUSTOM_STROKE], text: (v) => (isValueObject(v) ? CUSTOM_STROKE : textOnly(v)) },
  lineCap: { options: ["round", "butt", "square"], text: textOnly },
  fontStyle: { options: ["normal", "italic", "oblique"], text: textOnly },
  textTransform: { options: ["none", "uppercase", "lowercase", "capitalize"], text: textOnly },
  textDecoration: { options: ["none", "underline", "overline", "line-through"], text: textOnly },
};

// The sub-values of composite types, in the order they are stored and shown.
// A gradient is a list of gradientStop, and a stroke style has sub-values only
// when it is a custom dash pattern.
const SUB_VALUES = {
  border: {
    color: { type: "color" },
    width: { type: "dimension", min: 0 },
    style: { type: "strokeStyle" },
  },
  transition: {
    duration: { type: "duration", min: 0 },
    delay: { type: "duration" },
    timingFunction: { type: "cubicBezier" },
  },
  shadow: {
    color: { type: "color" },
    offsetX: { type: "dimension" },
    offsetY: { type: "dimension" },
    blur: { type: "dimension", min: 0 },
    spread: { type: "dimension" },
    inset: { type: "boolean", optional: true },
  },
  typography: {
    fontFamily: { type: "fontFamily" },
    fontSize: { type: "dimension", min: 0 },
    fontWeight: { type: "fontWeight" },
    letterSpacing: { type: "dimension" },
    lineHeight: { type: "number", min: 0 },
    fontStyle: { type: "fontStyle", optional: true },
    textTransform: { type: "textTransform", optional: true },
    textDecoration: { type: "textDecoration", optional: true },
  },
  gradientStop: {
    color: { type: "color" },
    position: { type: "number", min: 0, max: 1 },
  },
  strokeStyle: {
    dashArray: { type: "dashArray" },
    lineCap: { type: "lineCap" },
  },
};

const EDITABLE_TYPES = new Set([
  "color", "dimension", "fontFamily", "fontWeight", "duration", "cubicBezier", "number", "link", "boolean",
  "string", "strokeStyle", "border", "transition", "shadow", "gradient", "typography",
]);

// The sub-values a value of this type has, or null when it is a single one.
function subValues(type, value) {
  if (type === "strokeStyle" && !isValueObject(value)) return null;
  return SUB_VALUES[type] || null;
}

// Reads one field. Returns { value }, with no value when the field is empty,
// or { error }, with the part of a color that is wrong.
function readField(spec, input, current) {
  const simple = SIMPLE_TYPES[spec.type];
  const text = typeof input === "string" ? input : null;
  if (text !== null && !text.trim()) return { value: undefined };
  if (text !== null && /^\{[^{}]*\}$/.test(text.trim()))
    return { error: "Aliases can't be used yet. Enter the value itself." };
  if (spec.type === "color") return readColor(input, current);
  if (text === null) return { error: "Enter a value." };
  if (simple.options) {
    if (!simple.options.includes(text)) return { error: "Choose a value from the list." };
    if (text === CUSTOM_STROKE) return { value: isValueObject(current) ? current : { lineCap: "round" } };
    return { value: simple.read ? simple.read(text) : text };
  }
  const value = simple.read(simple.keepSpaces ? text : text.trim());
  if (value === null) return { error: simple.error };
  const size = isValueObject(value) ? value.value : value;
  if (size < spec.min || size > spec.max) {
    return { error: spec.max === undefined ? `Enter ${spec.min} or more.` : `Enter a number from ${spec.min} to ${spec.max}.` };
  }
  return { value };
}

// The value with one field changed. path leads to the field through the
// sub-values; an empty one is the value itself. Returns { value } or { error }.
function changeField(spec, value, path, input) {
  if (!path.length) return SIMPLE_TYPES[spec.type] ? readField(spec, input, value) : { error: "Enter each part on its own." };
  const [key, ...rest] = path;
  if (spec.type === "gradient") {
    if (!Array.isArray(value) || !Object.hasOwn(value, key)) return { error: "This color stop no longer exists." };
    const stop = changeField({ type: "gradientStop" }, value[key], rest, input);
    return stop.error ? stop : { value: value.map((s, i) => (i === Number(key) ? stop.value || {} : s)) };
  }
  const specs = SUB_VALUES[spec.type];
  if (!specs || !Object.hasOwn(specs, key)) return { error: `A ${spec.type} has no ${key}.` };
  const old = isValueObject(value) ? value : {};
  const part = changeField(specs[key], old[key], rest, input);
  if (part.error) return part;
  const changed = {};
  Object.keys(specs).forEach((k) => {
    const v = k === key ? part.value : old[k];
    if (v !== undefined) changed[k] = v;
  });
  return { value: Object.keys(changed).length ? changed : undefined };
}

// Whether a value is whole and valid for its type.
function isFilled(spec, value) {
  if (value === undefined) return false;
  if (spec.type === "gradient")
    return Array.isArray(value) && value.length > 0 && value.every((stop) => isFilled({ type: "gradientStop" }, stop));
  const specs = subValues(spec.type, value);
  if (specs)
    return Object.entries(specs).every(([key, sub]) =>
      value?.[key] === undefined ? sub.optional : isFilled(sub, value[key]),
    );
  if (spec.type === "color") return isColor(value);
  const text = SIMPLE_TYPES[spec.type]?.text(value);
  return !!text && "value" in readField(spec, text, value);
}

// The sub-values a composite value still needs. None for a value that has no
// sub-value of this type: it was left from another type, not started.
function missingParts(type, value) {
  if (type === "gradient" && Array.isArray(value) && !value.length) return ["color stop"];
  if (type === "gradient" && Array.isArray(value))
    return value.flatMap((stop, i) => missingParts("gradientStop", stop).map((part) => `stop ${i + 1} ${part}`));
  const specs = subValues(type, value);
  if (!specs || !isValueObject(value)) return [];
  if (type !== "gradientStop" && !Object.keys(specs).some((key) => key in value)) return [];
  return Object.keys(specs).filter((key) =>
    value[key] === undefined ? !specs[key].optional : !isFilled(specs[key], value[key]),
  );
}

// The fields to edit a value of this type with, each with its path and text.
// One with options is chosen from a list. A color's field also has its parts.
function valueFields(type, value) {
  if (!EDITABLE_TYPES.has(type)) return [];
  if (type === "gradient") {
    return (Array.isArray(value) ? value : []).flatMap((stop, i) =>
      fieldsAt({ type: "gradientStop" }, stop, [String(i)]).map((f) => ({ ...f, stop: i })),
    );
  }
  return fieldsAt({ type }, value, []);
}

function fieldsAt(spec, value, path) {
  const fields = [];
  const simple = SIMPLE_TYPES[spec.type];
  if (simple) {
    const field = {
      path: path.join("."),
      type: spec.type,
      optional: !!spec.optional,
      text: simple.text(value),
      options: simple.options,
      placeholder: simple.placeholder || "",
    };
    if (spec.type === "color") {
      const color = isColor(value) ? value : { colorSpace: "srgb", components: [] };
      field.text = field.hex = color.hex || "";
      field.color = {
        colorSpace: color.colorSpace,
        components: color.components.join(", "),
        alpha: color.alpha === undefined ? "" : String(color.alpha),
      };
    }
    fields.push(field);
  }
  const specs = subValues(spec.type, value);
  if (specs) {
    const parts = isValueObject(value) ? value : {};
    Object.keys(specs).forEach((key) => fields.push(...fieldsAt(specs[key], parts[key], [...path, key])));
  }
  return fields;
}

// A value on one line. One that doesn't suit its type is shown as it is.
function valueText(type, value) {
  if (value === undefined) return "";
  const specs = subValues(type, value);
  let text = "";
  if (type === "gradient") {
    if (Array.isArray(value)) text = value.map((stop) => partTexts("gradientStop", stop).join(" ")).join(", ");
  } else if (specs) {
    text = partTexts(type, value).join(type === "strokeStyle" ? " " : " · ");
  } else if (SIMPLE_TYPES[type]) {
    text = SIMPLE_TYPES[type].text(value);
  }
  return text || (typeof value === "object" ? JSON.stringify(value) : String(value));
}

function partTexts(type, value) {
  if (!isValueObject(value)) return [];
  return Object.entries(SUB_VALUES[type])
    .filter(([key]) => value[key] !== undefined)
    .map(([key, spec]) => (spec.type === "boolean" ? value[key] === true && key : valueText(spec.type, value[key])))
    .filter(Boolean);
}

/* ── The token list ────────────────────────────────── */
// The current tier's tokens, each once, by category in order. A token's name
// is what its value is stored under, and its label is the name as the naming
// builder shows it.
function tokensByCategory() {
  const tokens = namingModel.allTokens(); // same order as the preview's tokens
  let next = 0;
  return namingModel.tokenPreview().map((c) => {
    const byName = new Map();
    let depth = 0; // how many parts every name starts with: any namespace, then the category
    c.tokens.forEach(({ name: label, parts }) => {
      depth = parts.findIndex((p) => p.axisId === "category") + 1;
      const { path, type } = tokens[next++];
      const name = path.join(".");
      if (byName.has(name)) return;
      const value = namingModel.valueEntry(name)?.value;
      byName.set(name, {
        name,
        label,
        path,
        type,
        value,
        filled: isFilled({ type }, value),
        missing: missingParts(type, value),
      });
    });
    return { name: c.name, depth, tokens: [...byName.values()] };
  });
}

const countFilled = (tokens) => ({ filled: tokens.filter((t) => t.filled).length, total: tokens.length });

// Puts tokens in sections by name prefix, from the given depth down. A section
// holds two tokens or more, and is named by the longest prefix they share, so
// a prefix that would hold a single section is skipped. Returns tokens and
// sections in order; a section is { name, label, filled, total, items }.
function sectionTokens(tokens, depth) {
  const branches = new Map();
  tokens.forEach((t) => {
    const key = t.path.length > depth ? t.path[depth] : null; // null: named like the section itself
    if (!branches.has(key)) branches.set(key, []);
    branches.get(key).push(t);
  });
  return [...branches].flatMap(([key, held]) => {
    if (held.length === 1 || key === null) return held;
    let end = depth + 1;
    const [{ path }] = held;
    while (held.every((t) => t.path.length > end && t.path[end] === path[end])) end++;
    const prefix = path.slice(0, end);
    return [
      {
        name: prefix.join("."),
        label: prefix.join("-"),
        ...countFilled(held),
        items: sectionTokens(held, end),
      },
    ];
  });
}

function matchesQuery(token, query) {
  const q = String(query || "").trim().toLowerCase();
  return token.name.toLowerCase().includes(q) || token.label.toLowerCase().includes(q);
}

// Drops the tokens that aren't shown, and sections left with none.
function pruneItems(items, isShown) {
  return items.flatMap((item) => {
    if (!item.items) return isShown(item) ? [item] : [];
    const left = pruneItems(item.items, isShown);
    return left.length ? [{ ...item, items: left }] : [];
  });
}

const tokensIn = (items) => items.flatMap((item) => (item.items ? tokensIn(item.items) : [item]));

// The current tier's categories, each with its tokens as a flat list (tokens)
// and in sections (items), in the same order. query keeps tokens whose name
// contains it, and show keeps only "filled" or "unfilled" ones, along with the
// one named keep. Counts always cover every token.
function valueList({ query = "", show = "", keep = null } = {}) {
  const isShown = (t) =>
    matchesQuery(t, query) && (!show || t.filled === (show === "filled") || t.name === keep);
  return tokensByCategory().map(({ name, depth, tokens }) => {
    const items = pruneItems(sectionTokens(tokens, depth), isShown);
    return {
      name,
      ...countFilled(tokens),
      tokens: tokensIn(items),
      items,
    };
  });
}

// How many tokens have a value, in each tier and in the whole project.
function valueCounts() {
  const counts = { project: { filled: 0, total: 0 } };
  for (const mode of ["tier1", "tier2"]) {
    const tokens = namingModel.withTier(mode, tokensByCategory).flatMap((c) => c.tokens);
    counts[mode] = countFilled(tokens);
    counts.project.filled += counts[mode].filled;
    counts.project.total += counts[mode].total;
  }
  return counts;
}

// The first token without a whole value after the named one, going back to the
// top at the end, as { name, category }. A query limits it as in valueList.
// Returns null when there are none.
function nextUnfilled(after, query = "") {
  const all = valueList().flatMap((c) => c.tokens.map((t) => ({ ...t, category: c.name })));
  const start = all.findIndex((t) => t.name === after) + 1;
  const found = [...all.slice(start), ...all.slice(0, start)].find((t) => !t.filled && matchesQuery(t, query));
  return found ? { name: found.name, category: found.category } : null;
}

/* ── Changing values ───────────────────────────────── */
// Why a token of this type can't be given a value in the current tier: "tier",
// "type" when it has none, or null when it can.
function cannotEdit(type) {
  if (namingModel.currentTier() !== "tier1") return "tier";
  return EDITABLE_TYPES.has(type) ? null : "type";
}

const CANNOT_EDIT = {
  tier: "Tier 2 tokens can't be given a value yet.",
  type: "This token has no type, so it can't be given a value.",
};

// Changes one token's value in the current tier as one undo step. change takes
// the old value and returns { value } or { error }; no value clears it. Returns
// {} or the error; on error the saved value is kept.
function changeTokenValue(name, change) {
  const token = namingModel.allTokens().find((t) => t.path.join(".") === name);
  if (!token) return { error: "This token no longer exists." };
  const reason = cannotEdit(token.type);
  if (reason) return { error: CANNOT_EDIT[reason] };
  const from = namingModel.valueEntry(name);
  const { value, ...problem } = change(copyValue(from?.value), token.type);
  if (problem.error) return problem;
  if (sameValue(value, from?.value)) return {};
  const to = value === undefined ? null : { ...from, value };
  namingModel.setValueEntry(name, to);
  undoSteps.push({ tier: namingModel.currentTier(), name, from: copyValue(from), to: copyValue(to) });
  if (undoSteps.length > MAX_VALUE_STEPS) undoSteps.shift();
  redoSteps.length = 0;
  return {};
}

// Sets a token's value, or one of its sub-values, from what was typed; path is
// the field's path in valueFields. Empty input clears it. A color takes a hex
// color, or { colorSpace, components, alpha }.
function setTokenValue(name, input, path = "") {
  return changeTokenValue(name, (value, type) =>
    changeField({ type }, value, path ? path.split(".") : [], input),
  );
}

function clearTokenValue(name) {
  return changeTokenValue(name, () => ({ value: undefined }));
}

// Adds a color stop to the end of a gradient.
function addGradientStop(name) {
  return changeTokenValue(name, (value) => {
    const stops = Array.isArray(value) ? value : [];
    return { value: [...stops, { position: stops.length ? 1 : 0 }] };
  });
}

function removeGradientStop(name, index) {
  return changeTokenValue(name, (value) => {
    const stops = (Array.isArray(value) ? value : []).filter((stop, i) => i !== index);
    return { value: stops.length ? stops : undefined };
  });
}

/* ── Undo and redo ─────────────────────────────────── */
// The values page's own history, for both tiers. Each step is one token's
// entry before and after. Names are never part of it.
const MAX_VALUE_STEPS = 200;
const undoSteps = [];
const redoSteps = [];

// Makes the step's tier current, and returns the token it changed, or null
// when there is no step.
function takeValueStep(from, to, side) {
  const step = from.pop();
  if (!step) return null;
  namingModel.switchTier(step.tier);
  namingModel.setValueEntry(step.name, copyValue(step[side]));
  to.push(step);
  return { tier: step.tier, name: step.name };
}

const undoValueChange = () => takeValueStep(undoSteps, redoSteps, "from");
const redoValueChange = () => takeValueStep(redoSteps, undoSteps, "to");
const valueHistory = () => ({ canUndo: undoSteps.length > 0, canRedo: redoSteps.length > 0 });

function clearValueHistory() {
  undoSteps.length = 0;
  redoSteps.length = 0;
}

if (typeof module === "object" && module.exports) {
  module.exports = {
    COLOR_SPACES,
    colorHint,
    cssColor,
    valueFields,
    valueText,
    sectionTokens,
    valueList,
    valueCounts,
    nextUnfilled,
    cannotEdit,
    setTokenValue,
    clearTokenValue,
    addGradientStop,
    removeGradientStop,
    undoValueChange,
    redoValueChange,
    valueHistory,
    clearValueHistory,
  };
}
