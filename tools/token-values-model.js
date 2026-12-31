/*
 * Token values — model.
 *
 * What the values page works on without a DOM: the current tier's tokens with
 * their values, what each token type accepts as a value in each tier, where
 * aliases lead, reading and writing tokens.json, writing the CSS file and token
 * documents, and the page's own undo history. Token names and the project's settings come only
 * from the naming model, which also keeps the values so they are saved with the
 * names.
 *
 * Values are kept in the form the 2025.10 Design Tokens format gives them. The
 * one addition is in typography: fontStyle, textTransform and textDecoration
 * sit beside the standard sub-values. An alias is a token name in braces, such
 * as "{color.blue.base}", and always points to a Tier 1 token. A calculation
 * is kept as its CSS, such as "oklch(from {color.blue.base} calc(l - 0.1) c h)";
 * the color it works out to is never saved, so it can't go out of date. Its
 * opacity can come from a number token, as in "oklch(from {…} l c h / {…})". A
 * color can also be mixed from two, as in "color-mix(in oklab, {…} 20%, {…})".
 * Sizes, durations and numbers can be calculated too, as in
 * "calc({space.base} * 2)". The browser works those out: see setCalculator.
 *
 * Loaded as a classic script after token-naming-model.js, whose functions are
 * then global, color-model.js and calculation-model.js. Node loads them all as
 * CommonJS, for tests/.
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
// Read, written and converted by the color model. Every color saved has its
// hex fallback, worked out from it.
const colorMath =
  typeof module === "object" && module.exports ? require("./color-model.js") : globalThis.colorModel;
const { COLOR_SPACES, isColor } = colorMath;

const withHex = ({ colorSpace, components, alpha }) => {
  const color = { colorSpace, components, ...(alpha !== undefined && { alpha }) };
  return { ...color, hex: colorMath.hexFallback(color).hex };
};

// Takes a color as typed, such as oklch(0.58 0.22 264), three numbers or a
// hex color, in the space of the color it replaces or OKLCH; or { colorSpace }
// to convert the color to another space; or { alpha } to change its opacity,
// where an empty one makes it opaque.
function readColor(input, current) {
  const old = isColor(current) ? current : null;
  if (typeof input === "string") {
    const read = colorMath.readColorText(input, old?.colorSpace || "oklch");
    if (read.error) return { error: read.error };
    const alpha = read.color.alpha ?? old?.alpha;
    return { value: withHex({ ...read.color, alpha }) };
  }
  if (!old) return { error: "Enter a color first." };
  if (input && "colorSpace" in input) {
    if (!Object.hasOwn(COLOR_SPACES, input.colorSpace)) return { error: "Choose a color space from the list." };
    if (input.colorSpace === old.colorSpace) return { value: old };
    return { value: withHex(colorMath.convertColor(old, input.colorSpace).color) };
  }
  if (input && typeof input.alpha === "string") {
    const text = input.alpha.trim();
    const alpha = text ? colorMath.readAlpha(text) : 1;
    if (alpha === null) return { error: BAD_ALPHA };
    return { value: withHex({ ...old, alpha: alpha === 1 ? undefined : alpha }) };
  }
  return { error: "Enter a color." };
}

// What the color field shows besides its text: its space, opacity and hex
// fallback, and whether that is the same color. A color in sRGB also has its
// OKLCH.
function colorDetails(color) {
  const { hex, exact } = colorMath.hexFallback(color);
  return {
    colorSpace: color.colorSpace,
    alpha: colorMath.alphaText(color.alpha),
    hex,
    exact,
    oklch: color.colorSpace === "srgb" ? colorMath.colorText(colorMath.convertColor({ ...color, alpha: undefined }, "oklch").color) : null,
  };
}

/* ── Token types ───────────────────────────────────── */
const calcMath =
  typeof module === "object" && module.exports ? require("./calculation-model.js") : globalThis.calculationModel;
const STROKE_STYLES = ["solid", "dashed", "dotted", "double", "groove", "ridge", "outset", "inset"];
const CUSTOM_STROKE = "custom"; // a dash pattern in place of a style name
// The weight names the format allows, with the number each stands for.
const FONT_WEIGHT_NUMBERS = {
  thin: 100, hairline: 100, "extra-light": 200, "ultra-light": 200, light: 300, normal: 400, regular: 400, book: 400,
  medium: 500, "semi-bold": 600, "demi-bold": 600, bold: 700, "extra-bold": 800, "ultra-bold": 800, black: 900,
  heavy: 900, "extra-black": 950, "ultra-black": 950,
};
const FONT_WEIGHTS = Object.keys(FONT_WEIGHT_NUMBERS);

// Reads names with commas between them. A name that has a comma is in quotes.
function readFontFamily(text) {
  const item = /\s*(?:"([^"]+)"|'([^']+)'|([^\s,"'][^,"]*))\s*(,|$)/y;
  const names = [];
  for (let comma = ","; comma; ) {
    const match = item.exec(text);
    if (!match || /[{}]/.test(match[0])) return null; // a list can't hold aliases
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
  color: { text: (v) => colorMath.colorText(v, true), placeholder: "oklch(0.58 0.22 264)" }, // read by readColor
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
// A gradient is a list of gradientStop, a shadow with several layers a list of
// shadowLayer, and a stroke style has sub-values only when it is a custom dash
// pattern.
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
    position: { type: "number", min: 0, max: 1, rawInTier2: true },
  },
  strokeStyle: {
    dashArray: { type: "dashArray" },
    lineCap: { type: "lineCap" },
  },
};
SUB_VALUES.shadowLayer = SUB_VALUES.shadow;

// The types whose value can be a list, with the type of what is in it and what
// one is called. The type of an item isn't a token type, so an item can't be an
// alias on its own.
const LISTS = {
  gradient: { item: "gradientStop", name: "stop", gone: "This color stop no longer exists." },
  shadow: { item: "shadowLayer", name: "shadow", gone: "This shadow no longer exists." },
};
// Whether a value is such a list. A shadow can also have a list left from
// another type, such as a font family's names, which isn't one of layers.
const isList = (type, value) =>
  Object.hasOwn(LISTS, type) && Array.isArray(value) && (type !== "shadow" || value.some(isValueObject));
const isListItem = (type) => Object.values(LISTS).some((list) => list.item === type);
const itemSpec = (type) => ({ type: LISTS[type].item });

const EDITABLE_TYPES = new Set([
  "color", "dimension", "fontFamily", "fontWeight", "duration", "cubicBezier", "number", "link", "boolean",
  "string", "strokeStyle", "border", "transition", "shadow", "gradient", "typography",
]);

// The sub-values a value of this type has, or null when it is a single one.
function subValues(type, value) {
  if (type === "strokeStyle" && !isValueObject(value)) return null;
  return SUB_VALUES[type] || null;
}

// A value as it is kept: a shadow is a list only when it has two layers or
// more, and one with nothing in it is no value.
function tidyValue(type, value) {
  if (type !== "shadow" || !isList(type, value) || value.length > 1) return value;
  return Object.keys(value[0]).length ? value[0] : undefined;
}

/* ── What a value can be ───────────────────────────── */
// The token name an alias points to, or null when the value isn't an alias.
function aliasTarget(value) {
  const match = typeof value === "string" && value.match(/^\{([^{}]*)\}$/);
  return match ? match[1] : null;
}

// Only what has a token type can be an alias. Typography's keywords, and the
// parts of a dash pattern, have none.
const canAlias = (spec) => EDITABLE_TYPES.has(spec.type);

// Tier 1 can hold any raw value. Tier 2 can hold only keywords, chosen from a
// list, and a gradient's stop positions.
const canBeRaw = (spec, tier) =>
  tier === "tier1" || !!spec.rawInTier2 || !!SIMPLE_TYPES[spec.type]?.options;

// A custom dash pattern is a raw value, though it is chosen from the same list
// as the stroke style names.
const canBeDashPattern = (tier) => tier === "tier1";

// Which types can be worked out from other tokens. Colors have their own kinds
// of calculation; the others are CSS math.
const isMathType = (type) => Object.hasOwn(calcMath.KINDS, type);
const canCalculate = (spec) => spec.type === "color" || isMathType(spec.type);

const USE_ALIAS = "Raw values belong in Tier 1. Choose a Tier 1 token instead.";
const NO_DASH_PATTERN = "Custom dash patterns belong in Tier 1. Choose a Tier 1 token instead.";

const isDashPattern = (spec, value) => spec.type === "strokeStyle" && isValueObject(value);

// The choices for a field that has a list.
const optionsIn = (spec, tier) =>
  SIMPLE_TYPES[spec.type].options?.filter((o) => o !== CUSTOM_STROKE || canBeDashPattern(tier));

// Reads one field. Returns { value }, with no value when the field is empty,
// or { error }, with the part of a color that is wrong.
function readField(spec, input, current, tier) {
  const text = typeof input === "string" ? input.trim() : null;
  if (text === "") return { value: undefined };
  const target = aliasTarget(text);
  if (target !== null) {
    if (!canAlias(spec)) return { error: "This can't be an alias. Choose a value from the list." };
    if (!target.trim()) return { error: NO_TOKEN_NAME };
    return { value: `{${target.trim()}}` };
  }
  if (spec.type === "color") {
    const calculation = readCalculationInput(input, current);
    const problem = calculation?.value && colorTierProblem(readCalculation(calculation.value), tier);
    if (problem) return { error: problem };
    if (calculation) return calculation;
  } else if (text !== null && isMathType(spec.type)) {
    if (LOOKS_LIKE_MATH.test(text)) {
      const calc = readMath(text, spec.type, tier);
      return calc.error ? { error: calc.error } : { value: calcMath.write(calc.root) };
    }
  } else if (text !== null && !["string", "link"].includes(spec.type) && (MATH_ON_TOKEN.test(text) || COLOR_FUNCTION.test(text))) {
    return { error: CANT_CALCULATE };
  }
  if (!SIMPLE_TYPES[spec.type]) return { error: "Enter each part on its own, or an alias for the whole value." };
  if (!canBeRaw(spec, tier)) return { error: USE_ALIAS };
  if (spec.type === "strokeStyle" && text === CUSTOM_STROKE && !canBeDashPattern(tier))
    return { error: NO_DASH_PATTERN };
  return readRaw(spec, input, current);
}

function readRaw(spec, input, current) {
  const simple = SIMPLE_TYPES[spec.type];
  const text = typeof input === "string" ? input : null;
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
  if (isOutOfRange(spec, size))
    return { error: spec.max === undefined ? `Enter ${spec.min} or more.` : `Enter a number from ${spec.min} to ${spec.max}.` };
  return { value };
}

const isOutOfRange = ({ min, max }, size) => size < min || size > max;

// What is wrong with what an alias or a calculation leads to, or null.
const rangeProblem = (spec, size) =>
  isOutOfRange(spec, size) ? `It has to be ${spec.max === undefined ? `${spec.min} or more` : `from ${spec.min} to ${spec.max}`} here.` : null;

// The value with one field changed. path leads to the field through the
// sub-values; an empty one is the value itself. Returns { value } or { error }.
function changeField(spec, value, path, input, tier) {
  if (!path.length) return readField(spec, input, value, tier);
  const [key, ...rest] = path;
  if (spec.type === "gradient" || isList(spec.type, value)) {
    if (!isList(spec.type, value) || !Object.hasOwn(value, key)) return { error: LISTS[spec.type].gone };
    const item = changeField(itemSpec(spec.type), value[key], rest, input, tier);
    return item.error ? item : { value: value.map((old, i) => (i === Number(key) ? item.value || {} : old)) };
  }
  if (spec.type === "strokeStyle" && !canBeDashPattern(tier)) return { error: NO_DASH_PATTERN };
  const specs = SUB_VALUES[spec.type];
  if (!specs || !Object.hasOwn(specs, key)) return { error: `A ${spec.type} has no ${key}.` };
  const old = isValueObject(value) ? value : {};
  const part = changeField(specs[key], old[key], rest, input, tier);
  if (part.error) return part;
  const changed = {};
  Object.keys(specs).forEach((k) => {
    const v = k === key ? part.value : old[k];
    if (v !== undefined) changed[k] = v;
  });
  return { value: Object.keys(changed).length ? changed : undefined };
}

// Whether a value is whole, and valid for its type and tier. An alias is, with
// no look at where it leads: resolveValue does that.
function isFilled(spec, value, tier) {
  if (value === undefined) return false;
  if (aliasTarget(value) !== null) return canAlias(spec);
  if (isCalculation(spec, value)) return isReadable(spec, value, tier);
  if (spec.type === "gradient" || isList(spec.type, value))
    return isList(spec.type, value) && value.length > 0 && value.every((item) => isFilled(itemSpec(spec.type), item, tier));
  const specs = subValues(spec.type, value);
  if (specs)
    return Object.entries(specs).every(([key, sub]) =>
      value?.[key] === undefined ? sub.optional : isFilled(sub, value[key], tier),
    );
  if (!canBeRaw(spec, tier)) return false;
  if (spec.type === "color") return isColor(value);
  // Choosing this starts a dash pattern. It isn't one of the names.
  if (spec.type === "strokeStyle" && value === CUSTOM_STROKE) return false;
  const text = SIMPLE_TYPES[spec.type]?.text(value);
  return !!text && "value" in readRaw(spec, text, value);
}

// The sub-values a composite value still needs. None for a value that has no
// sub-value of this type: it was left from another type, not started.
function missingParts(type, value, tier) {
  if (type === "gradient" && Array.isArray(value) && !value.length) return ["color stop"];
  if (isList(type, value)) {
    const { item, name } = LISTS[type];
    return value.flatMap((v, i) => missingParts(item, v, tier).map((part) => `${name} ${i + 1} ${part}`));
  }
  const specs = subValues(type, value);
  if (!specs || !isValueObject(value)) return [];
  if (!isListItem(type) && !Object.keys(specs).some((key) => key in value)) return [];
  return Object.keys(specs).filter((key) =>
    value[key] === undefined ? !specs[key].optional : !isFilled(specs[key], value[key], tier),
  );
}

// The fields to edit a value of this type with in the current tier, each with
// its path and text. One with options is chosen from a list. A color's field
// also has its parts. canAlias, canBeRaw and canCalculate say what a field can
// hold, and alias is the token it points to now, if any. calculated says it
// holds a calculation, and a color's also has its parts, in calculation. A
// composite value has a field for the whole of it, with an empty path, only
// while that is an alias. In a list, item says which color stop or shadow layer
// a field is in, from 0.
function valueFields(type, value) {
  if (!EDITABLE_TYPES.has(type)) return [];
  const tier = namingModel.currentTier();
  if (aliasTarget(value) !== null) return fieldsAt({ type }, value, [], tier);
  if (type === "gradient" || isList(type, value)) {
    return (isList(type, value) ? value : []).flatMap((v, i) =>
      fieldsAt(itemSpec(type), v, [String(i)], tier).map((f) => ({ ...f, item: i })),
    );
  }
  return fieldsAt({ type }, value, [], tier);
}

function fieldsAt(spec, value, path, tier) {
  const common = {
    path: path.join("."),
    type: spec.type,
    optional: !!spec.optional,
    canAlias: canAlias(spec),
    canBeRaw: canBeRaw(spec, tier),
    canCalculate: canCalculate(spec),
    calculated: isCalculation(spec, value),
    alias: canAlias(spec) ? aliasTarget(value) : null,
  };
  if (common.alias !== null) return [{ ...common, text: value }];
  if (common.calculated)
    return [{ ...common, text: value, ...(spec.type === "color" && { calculation: calculationFields(value) }) }];
  const fields = [];
  const simple = SIMPLE_TYPES[spec.type];
  if (simple) {
    const field = {
      ...common,
      text: simple.text(value),
      options: optionsIn(spec, tier),
      placeholder: simple.placeholder || "",
    };
    // The opacity has a field of its own.
    if (spec.type === "color") {
      field.text = colorMath.colorText(value);
      field.color = isColor(value) ? colorDetails(value) : null;
    }
    fields.push(field);
  }
  const specs = subValues(spec.type, value);
  if (specs && (spec.type !== "strokeStyle" || canBeDashPattern(tier))) {
    const parts = isValueObject(value) ? value : {};
    Object.keys(specs).forEach((key) => fields.push(...fieldsAt(specs[key], parts[key], [...path, key], tier)));
  }
  return fields;
}

// A value on one line, with its aliases as they are. One that doesn't suit its
// type is shown as it is. short gives the aliases in a composite value as the
// last part of their name, and only the first of a shadow's layers, as a row
// has little room; moreText says how many more there are.
function valueText(type, value, short = false) {
  if (value === undefined) return "";
  if (aliasTarget(value) !== null) return value;
  if (isCalculation({ type }, value)) return short ? shortCalculation({ type }, value) : value;
  const specs = subValues(type, value);
  let text = "";
  if (type === "gradient") {
    if (Array.isArray(value)) text = value.map((stop) => partTexts("gradientStop", stop, short).join(" ")).join(", ");
  } else if (isList(type, value)) {
    const layerText = (layer) => partTexts("shadowLayer", layer, short).join(" · ") || "Not set";
    text = (short ? value.slice(0, 1) : value).map(layerText).join(", ");
  } else if (specs) {
    text = partTexts(type, value, short).join(type === "strokeStyle" ? " " : " · ");
  } else if (SIMPLE_TYPES[type]) {
    text = SIMPLE_TYPES[type].text(value);
  }
  return text || (typeof value === "object" ? JSON.stringify(value) : String(value));
}

// What a shadow's short text leaves out, as "+ 1 more", or "".
const moreText = (type, value) =>
  type === "shadow" && isList(type, value) ? `+ ${value.length - 1} more` : "";

function partTexts(type, value, short) {
  if (!isValueObject(value)) return [];
  const text = (spec, v) => {
    const target = aliasTarget(v);
    if (short && target !== null) return target.split(".").at(-1);
    if (short && isCalculation(spec, v)) return shortCalculation(spec, v, true);
    return valueText(spec.type, v, short);
  };
  return Object.entries(SUB_VALUES[type])
    .filter(([key]) => value[key] !== undefined)
    .map(([key, spec]) => (value[key] === true || value[key] === false ? value[key] && key : text(spec, value[key])))
    .filter(Boolean);
}

/* ── Calculations ──────────────────────────────────── */
// Whether a value of this type is a calculation, readable or not.
const COLOR_CALCULATION = /\{|\bfrom\s|\bcalc\(|\bcolor-mix\(/i;
const MATH_CALCULATION = new RegExp(`\\{|\\b(${calcMath.FUNCTION_NAMES.join("|")})\\(`, "i");
function isCalculation(spec, value) {
  if (!canCalculate(spec) || typeof value !== "string" || aliasTarget(value) !== null) return false;
  return (spec.type === "color" ? COLOR_CALCULATION : MATH_CALCULATION).test(value);
}

// Whether a calculation can be read, and can be in this tier.
function isReadable(spec, value, tier) {
  if (spec.type !== "color") return !readMath(value, spec.type, tier).error;
  const calc = readCalculation(value);
  return !calc.error && !colorTierProblem(calc, tier);
}

// The names of the tokens a calculation uses, or [] when it can't be read.
function calculationNames(spec, value) {
  if (spec.type !== "color") return calcMath.read(value).names ?? [];
  const calc = readCalculation(value);
  if (calc.error) return [];
  if (calc.mix) return mixedNames(calc.mix);
  return [calc.base, aliasTarget(calc.alpha)].filter((name) => name !== null);
}

// A calculation as a row shows it: with the last two parts of each token's
// name, or only the last one for a part of a composite value.
const shortCalculation = (spec, value, lastPart = false) =>
  spec.type === "color" ? calculationSummary(value, lastPart) : mathSummary(value, lastPart);
const shortName = (name, lastPart) =>
  lastPart ? name.split(".").at(-1) : `{${name.split(".").slice(-2).join(".")}}`;

const CANT_CALCULATE = "Only colors, sizes, durations and numbers can be calculated.";

/* Colors */
// A color worked out from another color token, in CSS relative color syntax:
// oklch(from {name} L C H), with an optional opacity after "/". Lightness and
// hue are kept (l, h), set to a number, or changed by plus or minus a number.
// Chroma is kept (c), set to a number, or multiplied. The opacity is a percent
// or an opacity token, as {name}. Or a color mixed from two: see Mixes, below.
const MIX_EXAMPLE = "color-mix(in oklab, {color.blue.500} 20%, {color.gray.50})";
const SUPPORTED =
  `A color calculation can only change a color's lightness, chroma or hue, such as oklch(from {color.blue.500} calc(l - 0.1) calc(c * 1.1) h), with an optional opacity after /, or mix two colors, such as ${MIX_EXAMPLE}.`;
const NESTED = "One color calculation can't be inside another. Give the first its own token, then use that token here.";
const COLOR_FUNCTION = /^(?:[a-z-]+\(\s*from\s|color-mix\()/i;
const CHANNELS = [
  ["l", "lightness", "+-"],
  ["c", "chroma", "*"],
  ["h", "hue", "+-"],
];
const KEEP = { op: "keep" };
const NO_TOKEN_NAME = "Enter a token name between the braces.";
const BAD_ALPHA = "Enter an opacity from 0% to 100%.";

// One channel as written: kept, set, or changed.
function readChannel(text, [letter, , ops]) {
  if (text.toLowerCase() === letter) return KEEP;
  const n = readNumber(text);
  if (n !== null) return { op: "set", n };
  const match = text.match(new RegExp(`^calc\\(\\s*${letter}\\s*([-+*])\\s*(${NUMBER_PATTERN})\\s*\\)$`, "i"));
  if (!match || !ops.includes(match[1])) return null;
  const by = Number(match[2]);
  if (match[1] === "*") return by === 1 ? KEEP : { op: "times", n: by };
  const change = match[1] === "-" ? -by : by;
  return change === 0 ? KEEP : { op: "add", n: change };
}

// Reads a calculation's opacity, a percent or number or an opacity token.
// Returns { alpha } or { error }, where unread is the message for one that
// can't be read.
function readCalculationAlpha(text, unread) {
  const target = aliasTarget(text);
  if (target !== null) return target.trim() ? { alpha: `{${target.trim()}}` } : { error: NO_TOKEN_NAME };
  const alpha = colorMath.readAlpha(text);
  return alpha === null ? { error: unread } : { alpha };
}

// Reads a calculation's CSS. Returns { base, l, c, h, alpha }, { mix } or
// { error }. alpha is a number, an opacity token as {name}, or undefined to keep
// the base's. mix is as readMix has it.
function readCalculation(text) {
  if (IS_MIX.test(text)) return readMix(text);
  if (/\(\s*from\s+(?:color-mix\(|[a-z-]+\(\s*from\s)/i.test(text)) return { error: NESTED };
  const match = String(text).trim().replaceAll("−", "-").match(/^oklch\(\s*from\s+\{([^{}]*)\}\s+([^/]*?)\s*(?:\/\s*(\{[^{}]*\}|[^/{}]*?)\s*)?\)$/i);
  if (!match) return { error: SUPPORTED };
  const base = match[1].trim();
  if (!base) return { error: NO_TOKEN_NAME };
  const parts = match[2].match(/calc\([^()]*\)|[^\s]+/gi) || [];
  if (parts.length !== 3) return { error: SUPPORTED };
  const [l, c, h] = parts.map((p, i) => readChannel(p, CHANNELS[i]));
  if (!l || !c || !h) return { error: SUPPORTED };
  const opacity = match[3] === undefined ? {} : readCalculationAlpha(match[3], "Enter an opacity from 0% to 100% after the /.");
  if (opacity.error) return opacity;
  return { base, l, c, h, alpha: opacity.alpha };
}

// A calculation that sets lightness, chroma and hue takes nothing from its
// base but the opacity: in practice a raw color, which Tier 2 can't hold.
const FIXED_IN_TIER2 =
  "This sets lightness, chroma and hue, so it is a raw color, which belongs in Tier 1. Change at least one of them from the base.";

// Why a calculation that was read can't be in this tier, or null.
function colorTierProblem(calc, tier) {
  if (tier === "tier1" || calc.error) return null;
  if (!calc.mix) return [calc.l, calc.c, calc.h].every((x) => x.op === "set") ? FIXED_IN_TIER2 : null;
  const raw = calc.mix.colors.find((c) => c.css);
  return raw ? `${raw.css} is a raw color, which belongs in Tier 1. In Tier 2, both colors in a mix have to be tokens.` : null;
}

const numText = (n) => String(Number(n.toPrecision(12)));

// A calculation's opacity as written: a percent, an opacity token as {name}, or
// "" when it keeps the base's.
const alphaInCss = (alpha) => (alpha === undefined ? "" : aliasTarget(alpha) === null ? colorMath.alphaText(alpha) : alpha);

// The CSS for a calculation, as it is saved and written out.
function calculationText({ mix, base, alpha, ...channels }) {
  if (mix) return mixText(mix);
  const one = ([letter], { op, n }) => {
    if (op === "keep") return letter;
    if (op === "set") return numText(n);
    if (op === "times") return `calc(${letter} * ${numText(n)})`;
    return `calc(${letter} ${n < 0 ? "-" : "+"} ${numText(Math.abs(n))})`;
  };
  const shown = CHANNELS.map((ch) => one(ch, channels[ch[0]])).join(" ");
  return `oklch(from {${base}} ${shown}${alpha === undefined ? "" : ` / ${alphaInCss(alpha)}`})`;
}

// For a row: the base and only what changes, as {blue.500}  L −0.1  C ×1.1  50%,
// with the last two parts of a token's name. lastPart gives only the last one,
// for a part of a composite value.
function calculationSummary(text, lastPart = false) {
  const calc = readCalculation(text);
  if (calc.error) return text;
  if (calc.mix) return mixSummary(calc.mix, lastPart);
  const minus = (n) => (n < 0 ? `−${numText(-n)}` : numText(n));
  const change = (letter, { op, n }) => {
    if (op === "keep") return null;
    if (op === "set") return `${letter} =${minus(n)}`;
    if (op === "times") return `${letter} ×${numText(n)}`;
    return `${letter} ${n < 0 ? "−" : "+"}${numText(Math.abs(n))}`;
  };
  const short = (name) => shortName(name, lastPart);
  const opacityToken = aliasTarget(calc.alpha);
  return [
    short(calc.base),
    change("L", calc.l),
    change("C", calc.c),
    change("H", calc.h),
    opacityToken === null ? alphaInCss(calc.alpha) : short(opacityToken),
  ]
    .filter(Boolean)
    .join("  ");
}

// What the boxes for lightness, chroma and hue show, as typed: a change, or
// = and a number for one that is set.
function channelText([, name], { op, n }) {
  if (op === "keep") return name === "chroma" ? "1" : "0";
  if (op === "set") return `= ${numText(n)}`;
  if (op === "times") return numText(n);
  return n > 0 ? `+${numText(n)}` : numText(n);
}

function readChannelBox(text, [letter, name]) {
  const t = String(text).trim().replaceAll("−", "-");
  if (!t) return KEEP;
  if (t.startsWith("=")) {
    const n = readNumber(t.slice(1).trim());
    return n === null ? null : { op: "set", n };
  }
  const n = readNumber(t);
  if (n === null) return null;
  if (name === "chroma") return n === 1 ? KEEP : { op: "times", n };
  return n === 0 ? KEEP : { op: "add", n };
}

const BOX_ERRORS = {
  lightness: "Enter a change, such as +0.1 or -0.1, or = and a number. The result is kept to 0–1.",
  chroma: "Enter a number to multiply chroma by, such as 1.1, or = and a number.",
  hue: "Enter a change in degrees, such as +30 or -30, or = and a number.",
};

// Reads a calculation for a color field: its CSS as typed; { calculateFrom }
// to start one from a token, or move one to another token; or { lightness },
// { chroma }, { hue } or { alpha }, as typed in its boxes, where an empty alpha
// keeps the base's. A mix has no boxes. Returns null for anything else, which
// isn't a calculation.
function readCalculationInput(input, current) {
  const old = isCalculation({ type: "color" }, current) ? readCalculation(current) : null;
  const hasBoxes = old && !old.error && !old.mix;
  const ok = (calc) => ({ value: calculationText(calc) });
  if (typeof input === "string") {
    if (!isColorCalculation(input)) return null;
    const calc = readCalculation(input);
    return calc.error ? calc : ok(calc);
  }
  if (!isValueObject(input)) return null;
  if ("calculateFrom" in input) {
    const base = String(input.calculateFrom).trim();
    if (!base || /[{}]/.test(base)) return { error: "Choose a color token to calculate from." };
    return ok({ l: KEEP, c: KEEP, h: KEEP, ...(hasBoxes ? old : {}), base });
  }
  if (old && "alpha" in input) {
    if (!hasBoxes) return { error: "Calculate from a color first." };
    const text = String(input.alpha).trim();
    const opacity = text ? readCalculationAlpha(text, BAD_ALPHA) : { alpha: undefined };
    return opacity.error ? opacity : ok({ ...old, ...opacity });
  }
  const channel = CHANNELS.find(([, name]) => name in input);
  if (!channel) return null;
  if (!hasBoxes) return { error: "Calculate from a color first." };
  const read = readChannelBox(input[channel[1]], channel);
  return read ? ok({ ...old, [channel[0]]: read }) : { error: BOX_ERRORS[channel[1]] };
}

// Whether text typed for a color is meant as a calculation, finished or not.
const isColorCalculation = (text) =>
  isCalculation({ type: "color" }, text.trim()) || COLOR_FUNCTION.test(text.trim());

// What a calculated field shows: its base, its boxes and its CSS. opacityToken is
// the opacity token, if it has one. A mix is edited as text, so it has only its
// CSS, and isMix.
function calculationFields(text) {
  const calc = readCalculation(text);
  if (IS_MIX.test(text)) return { base: null, css: text, isMix: true, ...(calc.error && { error: calc.error }) };
  if (calc.error) return { base: null, css: text, error: calc.error };
  const boxes = Object.fromEntries(CHANNELS.map((ch) => [ch[1], channelText(ch, calc[ch[0]])]));
  return { base: calc.base, ...boxes, alpha: alphaInCss(calc.alpha), opacityToken: aliasTarget(calc.alpha), css: text };
}

// Works a calculation out from its base color, in OKLCH, with its opacity as a
// number or undefined: lightness kept to 0–1, chroma to 0 or more, and hue
// wrapped around 360.
function workOut({ l, c, h, alpha }, base) {
  const from = base.colorSpace === "oklch" ? base.components : colorMath.convertColor(base, "oklch").color.components;
  const apply = ({ op, n }, was) => (op === "keep" ? was : op === "set" ? n : op === "times" ? was * n : was + n);
  const [L, C, H] = from.map((n) => (n === "none" ? 0 : n));
  const round = (n, places) => Number(n.toFixed(places));
  const hue = round((((apply(h, H) % 360) + 360) % 360), 2);
  const components = [round(Math.min(1, Math.max(0, apply(l, L))), 4), round(Math.max(0, apply(c, C)), 5), hue === 360 ? 0 : hue];
  const a = alpha ?? base.alpha;
  return withHex({ colorSpace: "oklch", components, alpha: a === undefined || a === 1 ? undefined : a });
}

/* Mixes */
// A color mixed from two others: color-mix(in oklab, {name} 20%, {name}), with an
// optional percentage on either. Each color is a token or, in Tier 1, a raw
// color, and at least one is a token.
const IS_MIX = /^\s*color-mix\(/i;
const MIX_SPACES = ["oklab", "oklch", "srgb"];
const MIX_FORM = `Enter a color space and two colors, with commas between them, such as ${MIX_EXAMPLE}.`;
const BAD_SHARE = "The only thing that can go beside a color in a mix is one percentage, from 0% to 100%, such as 20%.";

// Reads a mix's CSS. Returns { mix } or { error }. mix is { space, colors }, and
// each of its two colors is { name } for a token or { css, color } for a raw
// color, with share, its percentage, or undefined when it has none.
function readMix(text) {
  const match = String(text).trim().replace(/\s+/g, " ").match(/^color-mix\((.*)\)$/i);
  if (!match) return { error: `This mix isn't finished. It ends with a ), such as ${MIX_EXAMPLE}.` };
  const [how, ...rest] = splitArguments(match[1]);
  const space = how.match(/^in (\S+)$/i)?.[1].toLowerCase();
  if (!MIX_SPACES.includes(space)) return { error: `A mix starts with the space it is made in: in oklab, in oklch or in srgb, such as ${MIX_EXAMPLE}.` };
  if (rest.length !== 2) return { error: MIX_FORM };
  const colors = rest.map(readMixColor);
  const { error } = colors.find((c) => c.error) ?? {};
  if (error) return { error };
  if (colors.every((c) => c.css)) return { error: "A mix needs at least one token, with its name in braces, such as {color.blue.500}." };
  if (colors.every((c) => c.share === 0)) return { error: "The two percentages in a mix can't both be 0%." };
  return { mix: { space, colors } };
}

// Splits at the commas that aren't inside parentheses or braces.
function splitArguments(text) {
  const parts = [""];
  let depth = 0;
  for (const char of text) {
    if (char === "(" || char === "{") depth++;
    if (char === ")" || char === "}") depth--;
    if (char === "," && depth === 0) parts.push("");
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim());
}

// One color of a mix. Its percentage can come before or after it.
function readMixColor(text) {
  if (!text) return { error: MIX_FORM };
  const percent = `(${NUMBER_PATTERN})%`;
  const before = text.match(new RegExp(`^${percent} (.+)$`));
  const after = !before && text.match(new RegExp(`^(.*[)}]|.*\\S(?= )) ?${percent}$`));
  const css = before ? before[2] : after ? after[1] : text;
  const share = before ? Number(before[1]) : after ? Number(after[2]) : undefined;
  if (share < 0 || share > 100) return { error: BAD_SHARE };
  const token = css.match(/^\{([^{}]*)\}(.*)$/);
  if (token?.[2]) return { error: BAD_SHARE };
  if (token) return token[1].trim() ? { name: token[1].trim(), share } : { error: NO_TOKEN_NAME };
  if (COLOR_FUNCTION.test(css)) return { error: NESTED };
  if (css.toLowerCase() === "currentcolor") return { error: "currentcolor depends on the element, so it can't be mixed here. Use a token." };
  const raw = colorMath.readCssColor(css);
  if (raw) return { ...raw, share };
  return { error: `“${css}” isn't a color a mix can use. Enter a token in braces, a color name such as white, a hex color such as #3366ff, or oklch(0.58 0.22 264).` };
}

const mixedNames = ({ colors }) => [...new Set(colors.filter((c) => c.name).map((c) => c.name))];

const mixPart = (color, share) => (share === undefined ? color : `${color} ${numText(share)}%`);

const mixText = ({ space, colors }) =>
  `color-mix(in ${space}, ${colors.map((c) => mixPart(c.css ?? `{${c.name}}`, c.share)).join(", ")})`;

// For a row: {blue.500} 20% + {gray.50}.
const mixSummary = ({ colors }, lastPart) =>
  colors.map((c) => mixPart(c.css ?? shortName(c.name, lastPart), c.share)).join(" + ");

// Works a mix out from its two colors, in order. A percentage left out is what
// the other leaves of 100. Two that make more or less than 100 are scaled to it,
// and less than 100 also makes the result that much more see-through. Returns
// { value, exact }: the result in OKLCH, and before that, in the mix's own space
// and not rounded, for a mix that uses this one.
function workOutMix({ space, colors }, [first, second]) {
  const [a, b] = colors.map((c) => c.share);
  const shareA = a ?? (b === undefined ? 50 : 100 - b);
  const shareB = b ?? 100 - shareA;
  const total = shareA + shareB;
  const exact = colorMath.mixColors(space, first, second, shareB / total);
  exact.alpha *= Math.min(1, total / 100);
  const alpha = Number(exact.alpha.toFixed(4));
  const { color } = colorMath.convertColor(exact, "oklch");
  return { value: withHex({ ...color, alpha: alpha === 1 ? undefined : alpha }), exact };
}

/* Sizes, durations and numbers */
// CSS math on other tokens, as text: calc(), min(), max(), clamp(), round()
// and pow(). The calculation model reads and checks it.

// Typed text that is meant as a calculation and not as one value: 1e-3, -5 and
// "16 px" are values, and "1e-" can still become one. "16px +" is a calculation
// that isn't finished.
const LOOKS_LIKE_MATH = /[{}()*/]|\S\s+[-+−]\s|[^\se]\s*[-+−]$/i;

// The same, on a token, for the types that can't be calculated. A list with an
// alias in it isn't one.
const MATH_ON_TOKEN = /\}\s*[-+*/−]|[-+*/−]\s*\{|\w\([^()]*\{/;

const MATH_IN_TIER2 = "belongs in Tier 1. In Tier 2, a calculation can use tokens, plain numbers and screen-size units.";

// Reads a calculation for a type and tier, as the calculation model does, with
// its units checked for both. Returns { root, names, units } or { error }.
function readMath(text, type, tier) {
  const calc = calcMath.read(text);
  if (calc.error) return calc;
  for (const unit of calc.units) {
    const kind = calcMath.kindOfUnit(unit);
    if (kind !== type) return { error: `${unit} is for a ${calcMath.KINDS[kind].word}, so it can't be used to calculate a ${calcMath.KINDS[type].word}.` };
    if (tier === "tier2" && !calcMath.isScreenUnit(unit)) return { error: `A ${calcMath.KINDS[kind].word} in ${unit} ${MATH_IN_TIER2}` };
  }
  return calc;
}

// For a row: without the calc() around the whole of it.
function mathSummary(text, lastPart) {
  const { root, error } = calcMath.read(text);
  if (error) return text;
  return calcMath.write(root.name === "calc" ? root.args[0] : root, (name) => shortName(name, lastPart));
}

// How many px or ms one of a unit is, with the project's settings. The small,
// large and dynamic versions of a screen-size unit are one size here, as the
// reference viewport has no toolbars that come and go.
function unitSize(unit) {
  if (unit === "s") return 1000;
  if (unit === "px" || unit === "ms") return 1;
  const { viewportWidth: w, viewportHeight: h, baseFontSize } = namingModel.projectSettings();
  if (unit === "rem") return baseFontSize;
  const side = unit.slice(unit.indexOf("v") + 1);
  return { w, h, min: Math.min(w, h), max: Math.max(w, h) }[side] / 100;
}

// Works out CSS math, which is the browser's job: see setCalculator.
let calculator = () => null;
const worked = new Map(); // what it has worked out, by CSS
const MAX_WORKED = 5000;

// Sets what works out calculations of sizes, durations and numbers. calculate
// takes CSS for a length, such as "calc(4px * 2)", with no other unit than px,
// and returns how many px it is; NaN when it isn't a finite number; or null
// when it can't be read. Durations and numbers are passed to it as lengths too.
function setCalculator(calculate) {
  calculator = calculate;
  worked.clear();
}

function workOutMath(css) {
  if (!worked.has(css)) {
    if (worked.size >= MAX_WORKED) worked.clear();
    worked.set(css, calculator(css));
  }
  return worked.get(css);
}

// A raw size, duration or number in px, ms or as it is.
const exactOf = (value) => (isValueObject(value) ? value.value * unitSize(value.unit) : value);

// The result of a calculation, as { value, exact } or { error }. value is as it
// is shown and saved, rounded; exact is before that, for calculations that use
// it. found has what each token leads to, by name, as { value, exact }. The
// larger unit is kept only when nothing was in the smaller one.
function mathResult(type, { root, units }, found) {
  const used = [...units, ...[...found.values()].map(({ value }) => value.unit).filter(Boolean)];
  const css = calcMath.write(
    root,
    (name) => `${found.get(name).exact}${isValueObject(found.get(name).value) ? "px" : ""}`,
    (n, unit) => (unit ? `${n * unitSize(unit)}px` : String(n)),
  );
  const exact = workOutMath(type === "number" ? `calc(${css} * 1px)` : css);
  if (exact === null) return { error: "This browser can't work this out. Try a newer version of it." };
  if (!Number.isFinite(exact)) return { error: "This doesn't work out to a finite number. Check for a division by 0." };
  const rounded = (n) => Number(n.toFixed(4)) + 0; // never -0
  if (type === "number") return { value: rounded(exact), exact };
  const [small, large] = calcMath.KINDS[type].units;
  const unit = used.every((u) => u === large) ? large : small;
  return { value: { value: rounded(exact / unitSize(unit)), unit }, exact };
}

/* ── Where aliases and calculations lead ───────────── */
// Every token of a tier, by name. Two tokens with one name share a value, and
// the first one's type counts, as in the token list.
function tierTokens(tier) {
  return namingModel.withTier(tier, () => {
    const byName = new Map();
    namingModel.allTokens().forEach(({ path, type }) => {
      const name = path.join(".");
      if (!byName.has(name)) byName.set(name, { type, value: tidyValue(type, namingModel.valueEntry(name)?.value) });
    });
    return byName;
  });
}

// What an alias or a calculation's base can name: every token of both tiers.
const tokenScope = () => ({ tier1: tierTokens("tier1"), tier2: tierTokens("tier2") });

const noAliases = (value) => ({ value, errors: [], waiting: [] });

// A token on a trail, as tier:name, and its name alone.
const trailKey = (tier, name) => `${tier}:${name}`;
const keyName = (key) => key.slice(key.indexOf(":") + 1);

// Follows every alias and calculation in a value, through others, to raw
// values. tier is the tier the value belongs to. trail is the tokens followed
// so far, as trailKey has them, starting with the one the value belongs to,
// and scope comes from tokenScope. Returns
//   value    the value with raw values in place of its aliases and
//            calculations, leaving out any that lead nowhere
//   errors   what stops one, as { path, message, via, circle, own }: path is
//            the sub-value it is in, part "alpha" when it is in a
//            calculation's opacity and not its base, via the token further on
//            that has the bad alias (none when it is this value's own),
//            circle the names in a circular reference, and own whether that
//            circle comes back to this value's token
//   waiting  the tokens it leads to that have no whole value yet, as
//            { path, target }, with part as in errors
//   exact    a calculated size, duration or number, or a mixed color, before it
//            was rounded, as mathResult and workOutMix have it, or undefined
// What an alias or a calculation leads to has to be one its field accepts, as
// what is typed there does.
function resolveValue(spec, value, trail, scope, tier) {
  const target = canAlias(spec) ? aliasTarget(value) : null;
  if (target !== null) {
    const end = followToken(spec.type, target, trail, scope, "tier1", "alias");
    return inRange(spec, end, (text) => `${leadIn(trail, "alias")} ${target}, which is ${text}.`);
  }
  if (isCalculation(spec, value)) {
    if (spec.type === "color") return followCalculation(value, trail, scope, tier);
    return inRange(spec, followMath(spec.type, value, trail, scope, tier), (text) => aboutCalculation(trail, `Works out to ${text}.`));
  }
  const listed = isList(spec.type, value);
  const specs = !listed && isValueObject(value) && subValues(spec.type, value);
  if (!listed && !specs) return noAliases(value);
  const found = noAliases(listed ? [] : {});
  Object.keys(value).forEach((key) => {
    const part = listed
      ? resolveValue(itemSpec(spec.type), value[key], trail, scope, tier)
      : Object.hasOwn(specs, key)
        ? resolveValue(specs[key], value[key], trail, scope, tier)
        : noAliases(value[key]);
    if (part.value !== undefined) found.value[key] = part.value;
    for (const list of ["errors", "waiting"])
      found[list].push(...part[list].map((x) => ({ ...x, path: x.path ? `${key}.${x.path}` : key })));
  });
  return found;
}

const chainError = (message, extra = {}) => ({
  ...noAliases(),
  errors: [{ path: "", message, via: null, circle: [], own: false, ...extra }],
});

// What an alias or a calculation leads to, or an error when its field doesn't
// accept it. lead gives the start of the message from the value as text.
function inRange(spec, end, lead) {
  const size = isValueObject(end.value) ? end.value.value : end.value;
  const problem = typeof size === "number" && rangeProblem(spec, size);
  return problem ? chainError(`${lead(SIMPLE_TYPES[spec.type].text(end.value))} ${problem}`) : end;
}

// A message about what a calculation works out to, which says whose it is when
// it is a token further on.
const aboutCalculation = (trail, message) => (trail.length > 1 ? `${keyName(trail.at(-1))}: ${message}` : message);

// The tier a token that a calculation uses is in. A Tier 1 calculation
// uses Tier 1 tokens; a Tier 2 one either tier, as long as only one has the
// name.
function usedTokenTier(target, scope, tier) {
  if (tier === "tier1") return { tier: "tier1" };
  const [in1, in2] = [scope.tier1.has(target), scope.tier2.has(target)];
  if (in1 && in2) return { error: "is a name in both tiers. Rename one in the naming builder to calculate from it" };
  return { tier: in2 ? "tier2" : "tier1" };
}

function followCalculation(text, trail, scope, tier) {
  const calc = readCalculation(text);
  const problem = calc.error || colorTierProblem(calc, tier);
  if (problem) return chainError(problem);
  if (calc.mix) return followMix(calc.mix, trail, scope, tier);
  const base = followFromCalculation("color", calc.base, trail, scope, tier, "base");
  const opacity = followOpacity(calc.alpha, trail, scope, tier);
  const isWhole = colorMath.isColor(base.value) && !opacity.errors.length && !opacity.waiting.length;
  const inAlpha = (x) => ({ ...x, part: "alpha" });
  return {
    value: isWhole ? workOut({ ...calc, alpha: opacity.value }, base.value) : undefined,
    errors: [...base.errors, ...opacity.errors.map(inAlpha)],
    waiting: [...base.waiting, ...opacity.waiting.map(inAlpha)],
  };
}

// Works a mix out, following each token it uses.
function followMix(mix, trail, scope, tier) {
  const found = new Map();
  const problems = noAliases();
  for (const name of mixedNames(mix)) {
    const end = followFromCalculation("color", name, trail, scope, tier, "base");
    problems.errors.push(...end.errors);
    problems.waiting.push(...end.waiting);
    if (colorMath.isColor(end.value)) found.set(name, end.exact ?? end.value);
  }
  const colors = mix.colors.map((c) => c.color ?? found.get(c.name));
  return colors.every(Boolean) ? { ...problems, ...workOutMix(mix, colors) } : problems;
}

// Works out a calculated size, duration or number, following each token it uses.
function followMath(type, text, trail, scope, tier) {
  const stopped = (message) => chainError(aboutCalculation(trail, message));
  const calc = readMath(text, type, tier);
  if (calc.error) return stopped(calc.error);
  const types = new Map();
  const found = new Map();
  const problems = noAliases();
  for (const name of calc.names) {
    const { its, end } = followInMath(type, name, trail, scope, tier);
    types.set(name, its);
    problems.errors.push(...end.errors);
    problems.waiting.push(...end.waiting);
    if (end.value !== undefined) found.set(name, { value: end.value, exact: end.exact ?? exactOf(end.value) });
  }
  if (problems.errors.length) return problems;
  const { kind, error } = calcMath.kindOf(calc.root, (name) => types.get(name));
  if (error) return stopped(error);
  if (kind !== type) return stopped(`This works out to a ${calcMath.KINDS[kind].word}, not a ${calcMath.KINDS[type].word}.`);
  if (found.size < calc.names.length) return problems;
  const result = mathResult(type, calc, found);
  return result.error ? stopped(result.error) : { ...noAliases(result.value), exact: result.exact };
}

// Follows a token that a calculated size, duration or number uses, as { its,
// end }: its own type, and where it leads. One of another type is refused in
// the usual words, "not a dimension or number".
function followInMath(type, target, trail, scope, tier) {
  const { uses } = calcMath.KINDS[type];
  const its = scope[usedTokenTier(target, scope, tier).tier]?.get(target)?.type;
  return { its, end: followFromCalculation(uses.includes(its) ? its : uses.join(" or "), target, trail, scope, tier, "base") };
}

// Follows a token a calculation uses, in whichever tier has it.
function followFromCalculation(type, target, trail, scope, tier, use) {
  const where = usedTokenTier(target, scope, tier);
  return where.error
    ? chainError(`${leadIn(trail, use)} ${target}, which ${where.error}.`)
    : followToken(type, target, trail, scope, where.tier, use);
}

// A calculation's opacity as a number, following its opacity token if it has
// one.
function followOpacity(alpha, trail, scope, tier) {
  const target = aliasTarget(alpha);
  if (target === null) return noAliases(alpha);
  const end = followFromCalculation("number", target, trail, scope, tier, "opacity");
  if (end.value === undefined || (end.value >= 0 && end.value <= 1)) return end;
  return chainError(`${leadIn(trail, "opacity")} ${target}, which is ${end.value}. An opacity goes from 0 to 1.`);
}

// How a value uses a token: as an alias to it, as a calculation's base, or as
// a calculation's opacity. Each is how a message starts, for the value itself
// and for a token further on.
const USES = {
  alias: ["Points to", "points to"],
  base: ["Calculated from", "is calculated from"],
  opacity: ["Takes its opacity from", "takes its opacity from"],
};

function leadIn(trail, use) {
  const [own, further] = USES[use];
  return trail.length > 1 ? `${keyName(trail.at(-1))} ${further}` : own;
}

// Follows a value that uses the token named target, in tier. use is one of
// USES.
function followToken(type, target, trail, scope, tier, use) {
  const lead = `${leadIn(trail, use)} ${target}, which`;
  const token = scope[tier].get(target);
  const where = tier === "tier1" && (use === "alias" || trail[0].startsWith("tier1:")) ? "Tier 1" : "Tier 1 or Tier 2";
  if (!token) return chainError(`${lead} isn't in ${where}.`);
  if (token.type !== type) return chainError(`${lead} ${token.type ? `is a ${token.type}, not a ${type}` : "has no type"}.`);
  const key = trailKey(tier, target);
  if (trail.includes(key)) {
    const circle = [...trail.slice(trail.indexOf(key)), key].map(keyName);
    return chainError(`Circular reference: ${circle.join(" → ")}.`, { circle, own: trail[0] === key });
  }
  if (!isFilled({ type }, token.value, tier)) return { ...noAliases(), waiting: [{ path: "", target }] };
  const end = resolveValue({ type }, token.value, [...trail, key], scope, tier);
  // path and part are where the problem is in that token, not in this value.
  return {
    value: end.value,
    exact: end.exact,
    errors: end.errors.map(({ part, ...e }) => ({ ...e, path: "", via: e.via || target })),
    waiting: end.waiting.map((w) => ({ path: "", target: w.target })),
  };
}

// The trail a token's own value starts with.
const trailFrom = (name, tier) => [trailKey(tier, name)];

// Whether a value holds an alias or a calculation anywhere, so depends on
// other tokens.
const usesTokens = (spec, value) => tokenUses(spec, value).length > 0;

// Every alias and calculation in a value, as { spec, value, calc }, where calc
// says it is a calculation.
function tokenUses(spec, value) {
  if (aliasTarget(value) !== null) return canAlias(spec) ? [{ spec, value, calc: false }] : [];
  if (isCalculation(spec, value)) return [{ spec, value, calc: true }];
  if (isList(spec.type, value)) return value.flatMap((item) => tokenUses(itemSpec(spec.type), item));
  const specs = isValueObject(value) && subValues(spec.type, value);
  return specs ? Object.keys(value).flatMap((key) => (Object.hasOwn(specs, key) ? tokenUses(specs[key], value[key]) : [])) : [];
}

/* ── The token list ────────────────────────────────── */
// The current tier's tokens, each once, by category in order. A token's name
// is what its value is stored under, with dots, as the naming builder shows
// it. lastPart is what its row shows, as the header has the rest. filled says
// whether its own value is whole. aliased says it has an alias or a
// calculation, so other tokens' values can change what it shows; where they
// lead is in resolved, errors and waiting, as resolveValue has them. flagged
// says one doesn't reach a whole value, filled or not. status sums it up for the row's badge,
// as tokenStatus has it, and parts counts a composite value's parts.
// description is the token's own, or else its decision record's What;
// ownDescription is the token's own alone, or "". recordStatus is that record's
// status, or null without a record.
function tokensByCategory() {
  const tier = namingModel.currentTier();
  const scope = tokenScope();
  const records = namingModel.recordEntries();
  const tokens = namingModel.allTokens(); // same order as the preview's tokens
  let next = 0;
  return namingModel.tokenPreview().map((c) => {
    const byName = new Map();
    c.tokens.forEach(() => {
      const { path, type } = tokens[next++];
      const name = path.join(".");
      if (byName.has(name)) return;
      const entry = namingModel.valueEntry(name);
      const value = tidyValue(type, entry?.value);
      const ownDescription = typeof entry?.description === "string" ? entry.description : "";
      const covering = recordPrefix(path, records);
      const record = readRecord(covering === null ? undefined : records[covering]);
      const aliased = EDITABLE_TYPES.has(type) && usesTokens({ type }, value);
      const end = aliased
        ? resolveValue({ type }, value, trailFrom(name, tier), scope, tier)
        : noAliases(value);
      const token = {
        name,
        path,
        lastPart: path.at(-1),
        type,
        value,
        filled: isFilled({ type }, value, tier),
        missing: missingParts(type, value, tier),
        aliased,
        resolved: end.value,
        errors: end.errors,
        waiting: end.waiting,
        flagged: end.errors.length > 0 || end.waiting.length > 0,
        parts: partCount(type, value, tier),
        description: ownDescription || record.what,
        ownDescription,
        recordStatus: record.status,
      };
      byName.set(name, { ...token, status: tokenStatus(token) });
    });
    return { name: c.name, tokens: [...byName.values()] };
  });
}

// How many of a composite value's parts are set, of those it needs, as
// { set, total }; null for a value that isn't made of parts. A shadow's count
// covers all its layers.
function partCount(type, value, tier) {
  if (type === "gradient") return null;
  // Something else in the list, from a file, is a layer with nothing set.
  const layers = (isList(type, value) ? value : [value]).map((layer) => (isValueObject(layer) ? layer : {}));
  const specs = subValues(type, value);
  if (!specs || !layers.some((layer) => Object.keys(specs).some((key) => key in layer))) return null;
  const needed = Object.keys(specs).filter((key) => !specs[key].optional);
  const set = layers.flatMap((layer) => needed.filter((key) => isFilled(specs[key], layer[key], tier))).length;
  return { set, total: needed.length * layers.length };
}

// Whether every part of a value that can be an alias is one. Keywords, and
// the other raw values Tier 2 allows, don't count.
function isAllAliases(spec, value) {
  if (aliasTarget(value) !== null) return canAlias(spec);
  if (isCalculation(spec, value)) return true;
  if (isList(spec.type, value)) return value.length > 0 && value.every((item) => isAllAliases(itemSpec(spec.type), item));
  const specs = isValueObject(value) && subValues(spec.type, value);
  if (!specs) return false;
  const counted = Object.keys(value).filter(
    (key) => Object.hasOwn(specs, key) && canAlias(specs[key]) && !specs[key].rawInTier2 && !SIMPLE_TYPES[specs[key].type]?.options,
  );
  return counted.length > 0 && counted.every((key) => isAllAliases(specs[key], value[key]));
}

// A token's state, for its row: "flagged" when an alias or calculation
// doesn't reach a whole value, "partial" when some of a composite's parts are
// set, "unfilled", "calculated" when it is all aliases and calculations with
// at least one calculation, "aliased" or "raw". A token with no type has none.
function tokenStatus(t) {
  if (!canEdit(t.type)) return null;
  if (t.flagged) return "flagged";
  if (!t.filled) return t.parts?.set ? "partial" : "unfilled";
  if (!isAllAliases({ type: t.type }, t.value)) return "raw";
  return tokenUses({ type: t.type }, t.value).some((use) => use.calc) ? "calculated" : "aliased";
}

const countFilled = (tokens) => ({
  filled: tokens.filter((t) => t.filled).length,
  total: tokens.length,
  flagged: tokens.filter((t) => t.flagged).length,
});

// Puts tokens in sections, each headed by the name prefix its tokens share:
// everything but the last part of the name. Sections never hold others, and
// come where their first token does. Returns them as { name, type, filled,
// total, flagged, tokens }, where type is the token type they all have, or
// null when they don't share one.
function sectionTokens(tokens) {
  const sections = new Map();
  tokens.forEach((t) => {
    const name = t.path.slice(0, -1).join(".");
    if (!sections.has(name)) sections.set(name, { name, tokens: [] });
    sections.get(name).tokens.push(t);
  });
  return [...sections.values()].map((s) => {
    const types = new Set(s.tokens.map((t) => t.type));
    return { ...s, type: types.size === 1 ? s.tokens[0].type || null : null, ...countFilled(s.tokens) };
  });
}

// A name with dashes, as in a CSS custom property, finds it too.
function matchesQuery(token, query) {
  const q = String(query || "").trim().toLowerCase();
  const name = token.name.toLowerCase();
  return name.includes(q) || name.replaceAll(".", "-").includes(q);
}

// What the list can be limited to, by its name, and which tokens pass.
const SHOWS = {
  filled: (t) => t.filled,
  unfilled: (t) => !t.filled,
  flagged: (t) => t.flagged,
  experimental: (t) => t.recordStatus === "experimental",
  deprecated: (t) => t.recordStatus === "deprecated",
};

// The current tier's categories, each with its tokens in sections, and as a
// flat list in the same order. query keeps tokens whose name contains it, and
// show keeps only the ones that pass one of SHOWS, along with the one named
// keep. Counts always cover every token in the category, whatever is shown:
// total, and one for each of SHOWS.
function valueList({ query = "", show = "", keep = null } = {}) {
  const isShown = (t) => matchesQuery(t, query) && (!show || SHOWS[show](t) || t.name === keep);
  return tokensByCategory().map(({ name, tokens }) => {
    const sections = sectionTokens(tokens)
      .map((s) => ({ ...s, tokens: s.tokens.filter(isShown) }))
      .filter((s) => s.tokens.length);
    const counts = Object.fromEntries(Object.entries(SHOWS).map(([key, passes]) => [key, tokens.filter(passes).length]));
    return { name, total: tokens.length, ...counts, tokens: sections.flatMap((s) => s.tokens), sections };
  });
}

// The Tier 1 tokens of one type, to choose an alias from, as valueList has
// them. A query limits them as it does there. The current tier's token named
// for is left out when it is a Tier 1 token, as it can't point to itself. So
// are names with braces in them, which an alias can't hold.
function aliasTargets(type, forName = null, query = "") {
  const own = namingModel.currentTier() === "tier1" ? forName : null;
  return namingModel
    .withTier("tier1", tokensByCategory)
    .flatMap((c) => c.tokens)
    .filter((t) => t.type === type && t.name !== own && !/[{}]/.test(t.name) && matchesQuery(t, query));
}

// The tokens of these types a calculation in the current tier can use, as
// valueList has them, each with its tier: Tier 1's, and in Tier 2 its own
// after them. The token named for is left out. A name both tiers have is
// listed once, from Tier 1, with clash set, since it can't be chosen. A query
// limits them as in valueList.
function calculationTargets(types, forName, query) {
  const tier = namingModel.currentTier();
  const from = (mode) =>
    namingModel
      .withTier(mode, tokensByCategory)
      .flatMap((c) => c.tokens)
      .filter((t) => types.includes(t.type) && !(mode === tier && t.name === forName) && !/[{}]/.test(t.name))
      .map((t) => ({ ...t, tier: mode }));
  const tier1 = from("tier1");
  if (tier === "tier1") return tier1.filter((t) => matchesQuery(t, query));
  const scope = tokenScope();
  const both = (t) => scope.tier1.has(t.name) && scope.tier2.has(t.name);
  return [...tier1.map((t) => ({ ...t, clash: both(t) })), ...from("tier2").filter((t) => !both(t))].filter((t) =>
    matchesQuery(t, query),
  );
}

// The colors a calculation can start from.
const calculationBases = (forName = null, query = "") => calculationTargets(["color"], forName, query);

// The tokens a calculated size, duration or number can use, with those of its
// own type first. None for a type that isn't calculated with CSS math.
function mathTargets(type, forName = null, query = "") {
  if (!isMathType(type)) return [];
  const { uses } = calcMath.KINDS[type];
  return calculationTargets(uses, forName, query).sort((a, b) => uses.indexOf(a.type) - uses.indexOf(b.type));
}

// Why the token named target can't go in a calculation of this type, a mix for a
// color, in the current tier's token named name, such as a circle it would make,
// or null. No name is for many tokens at once, where a circle is up to each. What
// is wrong with the target's own value is left for its own row.
function calculationTargetProblem(type, name, target) {
  const tier = namingModel.currentTier();
  const follow = type === "color" ? followFromCalculation : (...args) => followInMath(...args).end;
  const { errors } = follow(type, target, trailFrom(name ?? "", tier), tokenScope(), tier, "base");
  return errors.find((e) => !e.via || e.own)?.message ?? null;
}

// The numbers a calculation can take its opacity from, with the likely ones
// first: those that work out to 0 to 1, then those with no value yet, then the
// rest. Each of the three keeps the project's order.
function opacityTargets(forName = null, query = "") {
  const rank = ({ resolved, filled, errors, waiting }) => {
    if (typeof resolved === "number" && resolved >= 0 && resolved <= 1) return 0;
    return !errors.length && (!filled || waiting.length) ? 1 : 2;
  };
  return calculationTargets(["number"], forName, query).sort((a, b) => rank(a) - rank(b));
}

// How many tokens have a value and how many are flagged, in each tier.
function valueCounts() {
  const counts = {};
  for (const mode of ["tier1", "tier2"])
    counts[mode] = countFilled(namingModel.withTier(mode, tokensByCategory).flatMap((c) => c.tokens));
  return counts;
}

// The first item that passes, from start to the end and then from the top.
const findFrom = (list, start, passes) => [...list.slice(start), ...list.slice(0, start)].find(passes);

// The first token without a whole value after the named one, going back to the
// top at the end, as { name, category }. A query limits it as in valueList.
// Returns null when there are none.
function nextUnfilled(after, query = "") {
  const all = valueList().flatMap((c) => c.tokens.map((t) => ({ ...t, category: c.name })));
  const start = all.findIndex((t) => t.name === after) + 1;
  const found = findFrom(all, start, (t) => !t.filled && matchesQuery(t, query));
  return found ? { name: found.name, category: found.category } : null;
}

/* ── Changing values ───────────────────────────────── */
// The current tier's token with this name, as allTokens has it, or undefined.
const tokenNamed = (name) => namingModel.allTokens().find((t) => t.path.join(".") === name);

// Whether tokens of this type can be given a value. One with no type can't.
const canEdit = (type) => EDITABLE_TYPES.has(type);

// Changes one token's value in the current tier as one undo step. change takes
// the old value and returns { value } or { error }; no value clears it. Returns
// {} or the error; on error the saved value is kept.
function changeTokenValue(name, change) {
  return changeEntry(name, (from, type) => {
    if (!canEdit(type)) return { error: "This token has no type, so it can't be given a value." };
    const { value, ...problem } = change(tidyValue(type, copyValue(from?.value)), type);
    if (problem.error) return problem;
    const { value: _old, ...rest } = from || {};
    return { entry: value === undefined ? rest : { ...rest, value } };
  });
}

// Changes one token's entry in the current tier, its value and description, as
// one undo step. change takes the entry, or undefined, and the token's type,
// and returns { entry } or { error }. An entry left with nothing in it goes.
// An entry with a value keeps its token's type beside it, so the value can be
// told apart once it is unattached. Its extensions, what other tools keep in an
// imported token's $extensions, stay whatever else changes.
function changeEntry(name, change) {
  const token = tokenNamed(name);
  if (!token) return { error: "This token no longer exists." };
  const from = namingModel.valueEntry(name);
  const { entry, ...problem } = change(copyValue(from), token.type);
  if (problem.error) return problem;
  const to = entryToStore(entry, token.type);
  if (sameContent(to, from || null)) return {};
  namingModel.setValueEntry(name, to);
  addStep({ kind: "value", tier: namingModel.currentTier(), key: name, from, to });
  return {};
}

// An entry as it is saved: with its token's type beside a value, or null when
// nothing is left in it.
function entryToStore(entry, type) {
  const { type: _type, ...rest } = entry || {};
  const typed = rest.value === undefined ? rest : { ...rest, type };
  return Object.keys(typed).length ? typed : null;
}

// Sets a token's own description; empty text clears it, so the token's
// decision record's What describes it again.
function setTokenDescription(name, text) {
  const description = String(text ?? "").trim();
  return changeEntry(name, (from) => {
    const { description: _old, ...rest } = from || {};
    return { entry: description ? { ...rest, description } : rest };
  });
}

// Sets a token's value, or one of its sub-values, from what was typed; path is
// the field's path in valueFields, or empty for the whole value. Empty input
// clears it. A color takes a hex color, or { colorSpace, components, alpha },
// and anything with a token type takes an alias, such as {color.blue.base}.
// One part of a color or calculation is typed as an object, such as
// { alpha: "50%" }: see readColor and readCalculationInput.
function setTokenValue(name, input, path = "") {
  return changeTokenValue(name, (value, type) => withTyped(name, type, value, input, path));
}

// A token's value with what was typed in one field, as { value } or { error }.
function withTyped(name, type, value, input, path) {
  const tier = namingModel.currentTier();
  const changed = changeField({ type }, value, path ? path.split(".") : [], input, tier);
  if (changed.error) return changed;
  // Changing one part of a calculation isn't stopped by what was already
  // wrong with another.
  const known = isValueObject(input) ? chainErrors(name, type, value, path, tier) : [];
  const error = chainErrors(name, type, changed.value, path, tier).find((message) => !known.includes(message));
  return error ? { error } : changed;
}

// What a calculation typed in a field would work out to, without saving it:
// { text }, with color too when it is one, { error }, or { waiting }, the name of
// a token it uses that has no value yet. Null when what was typed isn't one.
function previewCalculation(name, input, path = "") {
  const type = tokenNamed(name)?.type;
  const saved = tidyValue(type, copyValue(namingModel.valueEntry(name)?.value));
  const field = valueFields(type, saved).find((f) => f.path === path);
  if (!field || !isTypedCalculation(field, input)) return null;
  const { value, error } = withTyped(name, type, saved, input, path);
  if (error) return { error };
  return resultAt({ type }, value, path, field, trailFrom(name, namingModel.currentTier()));
}

// The same for one to apply to many tokens of a type, as in readParts.
function previewAppliedCalculation(type, input, path = "") {
  const field = applyFields(type).find((f) => f.path === path);
  if (!field || !isTypedCalculation(field, input)) return null;
  const { parts, error } = readParts(type, { [path]: input });
  if (error) return { error };
  const spec = path ? SUB_VALUES[type][path] : { type };
  return resultAt(spec, parts[path], "", field, [trailKey(namingModel.currentTier(), "")]);
}

function isTypedCalculation({ type }, input) {
  const text = String(input).trim();
  if (aliasTarget(text) !== null) return false;
  return type === "color" ? isColorCalculation(text) : isMathType(type) && LOOKS_LIKE_MATH.test(text);
}

// What the field at path in a value leads to, as previewCalculation returns it.
function resultAt(spec, value, path, field, trail) {
  const end = resolveValue(spec, value, trail, tokenScope(), namingModel.currentTier());
  const isHere = (x) => x.path === path;
  const [error, waiting] = [end.errors.find(isHere), end.waiting.find(isHere)];
  if (error) return { error: error.message };
  if (waiting) return { waiting: waiting.target };
  const result = path ? path.split(".").reduce((v, key) => v?.[key], end.value) : end.value;
  return { text: SIMPLE_TYPES[field.type].text(result), ...(field.type === "color" && { color: result }) };
}

// What is wrong with the alias or calculation at path in a token's value. An
// error further on that this token has no part in is left for its own row.
function chainErrors(name, type, value, path, tier) {
  if (!usesTokens({ type }, value)) return [];
  const { errors } = resolveValue({ type }, value, trailFrom(name, tier), tokenScope(), tier);
  return errors.filter((e) => e.path === path && (!e.via || e.own)).map((e) => e.message);
}

function clearTokenValue(name) {
  return changeTokenValue(name, () => ({ value: undefined }));
}

const NOT_GRADIENT = "Only a gradient has color stops.";

// Adds a color stop to the end of a gradient.
function addGradientStop(name) {
  return changeTokenValue(name, (value, type) => {
    if (type !== "gradient") return { error: NOT_GRADIENT };
    const stops = Array.isArray(value) ? value : [];
    return { value: [...stops, { position: stops.length ? 1 : 0 }] };
  });
}

function removeGradientStop(name, index) {
  return changeTokenValue(name, (value, type) => {
    if (type !== "gradient") return { error: NOT_GRADIENT };
    const stops = (Array.isArray(value) ? value : []).filter((stop, i) => i !== index);
    return { value: stops.length ? stops : undefined };
  });
}

// Changes a shadow's list of layers. change takes the layers, one for a single
// shadow, and returns { layers } or { error }.
function changeShadowLayers(name, change) {
  return changeTokenValue(name, (value, type) => {
    if (type !== "shadow") return { error: "Only a shadow has shadow layers." };
    if (aliasTarget(value) !== null) return { error: "The whole shadow is one alias. Remove it to add shadows." };
    const { layers, error } = change(isList(type, value) ? value : [isValueObject(value) ? value : {}]);
    return error ? { error } : { value: tidyValue(type, layers) };
  });
}

// Adds an empty layer under a shadow's others, which makes a single shadow a
// list.
function addShadowLayer(name) {
  return changeShadowLayers(name, (layers) => ({ layers: [...layers, {}] }));
}

// Takes a layer out of a list. The last one left is a single shadow again,
// which is cleared rather than removed.
function removeShadowLayer(name, index) {
  return changeShadowLayers(name, (layers) =>
    layers.length > 1 && index in layers ? { layers: layers.filter((_, i) => i !== index) } : { error: LISTS.shadow.gone },
  );
}

// Moves a layer by places in its list: -1 is one up, nearer the top, where the
// first layer is drawn.
function moveShadowLayer(name, index, places) {
  return changeShadowLayers(name, (layers) => {
    if (!(index in layers)) return { error: LISTS.shadow.gone };
    if (!(index + places in layers)) return { error: "This shadow can't move any further." };
    const moved = layers.filter((_, i) => i !== index);
    moved.splice(index + places, 0, layers[index]);
    return { layers: moved };
  });
}

/* ── Many tokens at once ───────────────────────────── */
// One value, description or clearing applied to several of the current tier's
// tokens as one undo step. Each token gets its own copy: nothing links them
// afterwards. A change is one of
//   { kind: "value", type, parts }  parts maps a sub-value's key to what was
//                                    typed for it, or "" to the whole value.
//                                    Only tokens of type change, and only in
//                                    those sub-values; empty input removes one.
//   { kind: "description", text }   empty text takes descriptions off
//   { kind: "clear" }               takes every value off, keeping descriptions

// The token types among names, in the order they first come, with how many
// tokens have each, as [{ type, count }]. Tokens with no type are left out.
function selectionTypes(names) {
  const counts = new Map();
  selectedTokens(names).forEach(({ type }) => canEdit(type) && counts.set(type, (counts.get(type) || 0) + 1));
  return [...counts].map(([type, count]) => ({ type, count }));
}

// The current tier's tokens among names, each once, in the order given, as
// { name, type }.
function selectedTokens(names) {
  const types = new Map();
  namingModel.allTokens().forEach(({ path, type }) => {
    const name = path.join(".");
    if (!types.has(name)) types.set(name, type);
  });
  return [...new Set(names)].filter((n) => types.has(n)).map((name) => ({ name, type: types.get(name) }));
}

// The fields to type a value for many tokens of a type in, as valueFields has
// them with no value: a composite's sub-values, or else the whole value. A
// gradient's stops and a custom dash pattern are set one token at a time, so
// a gradient takes only an alias, and a stroke style only a style's name.
function applyFields(type) {
  if (!EDITABLE_TYPES.has(type)) return [];
  const tier = namingModel.currentTier();
  if (type === "gradient")
    return [{ path: "", type, optional: false, canAlias: true, canBeRaw: false, canCalculate: false, calculated: false, alias: null, text: "" }];
  return fieldsAt({ type }, undefined, [], tier).map((f) =>
    f.options ? { ...f, options: f.options.filter((o) => o !== CUSTOM_STROKE) } : f,
  );
}

// What an apply would do, without saving it: { changes, replaced, skipped },
// where changes are the tokens whose entry would change, replaced those of
// them that lose a value or description they have, and skipped
// [{ name, reason }] the tokens of the type that can't take it. When what was
// typed can't be a value for any of them, { error, path } instead, with the
// sub-value's key, or "" for the whole value.
function previewApply(names, change) {
  const { entries, ...summary } = planApply(names, change);
  return summary;
}

// Applies a change to tokens of the current tier as one undo step, and returns
// what previewApply does.
function applyToTokens(names, change) {
  const { entries, ...summary } = planApply(names, change);
  if (summary.error || !summary.changes.length) return summary;
  const from = {};
  const to = {};
  summary.changes.forEach((name) => {
    from[name] = entries[name].from;
    to[name] = entries[name].to;
    namingModel.setValueEntry(name, to[name]);
  });
  addStep({ kind: "values", tier: namingModel.currentTier(), key: summary.changes, from, to });
  return summary;
}

// What an apply would do, with each changed token's entry before and after
// in entries.
function planApply(names, change) {
  const edit = applyEdit(change);
  if (edit.error) return edit;
  const plan = { changes: [], replaced: [], skipped: [], entries: {} };
  selectedTokens(names)
    .filter((t) => edit.applies(t.type))
    .forEach((t) => {
      const from = namingModel.valueEntry(t.name) ?? null;
      const result = edit.entry(copyValue(from) || {}, t);
      if (result.skip) return plan.skipped.push({ name: t.name, reason: result.skip });
      const to = entryToStore(result.entry, t.type);
      if (sameContent(from, to)) return;
      plan.changes.push(t.name);
      if (result.replaces) plan.replaced.push(t.name);
      plan.entries[t.name] = { from, to };
    });
  return plan;
}

// Whether two entries hold the same, whatever order their keys are in.
const canonical = (v) =>
  isValueObject(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : Array.isArray(v) ? v.map(canonical) : v;
const sameContent = (a, b) => sameValue(canonical(a), canonical(b));

// For a change: which token types it applies to, and how it changes one
// token's entry, as { entry, replaces } or { skip: reason }. Or { error, path }.
function applyEdit(change) {
  const kind = change?.kind;
  if (kind === "clear") {
    return {
      applies: () => true,
      entry: ({ value, ...rest }) => ({ entry: rest, replaces: value !== undefined }),
    };
  }
  if (kind === "description") {
    const text = String(change.text ?? "").trim();
    return {
      applies: () => true,
      entry: ({ description, ...rest }) => ({ entry: text ? { ...rest, description: text } : rest, replaces: !!description }),
    };
  }
  if (kind !== "value") return { error: "Choose what to apply.", path: "" };
  const { type } = change;
  if (!canEdit(type)) return { error: "Choose a type that can have a value.", path: "" };
  const read = readParts(type, change.parts);
  if (read.error) return read;
  const tier = namingModel.currentTier();
  return { applies: (t) => t === type, entry: (from, t) => applyValue(from, t, read.parts, tier) };
}

// Reads what was typed for each part once, so every token gets the same
// value, whatever it had before. An alias or calculation that can't lead to a
// value for any token is refused here; one that would lead back to a token
// itself is left for that token.
function readParts(type, parts) {
  const tier = namingModel.currentTier();
  const keys = Object.keys(isValueObject(parts) ? parts : {});
  if (!keys.length) return { error: "Choose a sub-value to apply.", path: "" };
  if (keys.includes("") && keys.length > 1)
    return { error: "Apply one alias for the whole value, or sub-values, not both.", path: "" };
  const specs = type === "gradient" ? null : SUB_VALUES[type];
  const scope = tokenScope();
  const read = {};
  for (const path of keys) {
    const spec = path === "" ? { type } : specs && Object.hasOwn(specs, path) ? specs[path] : null;
    if (!spec) return { error: `A ${type} has no ${path}.`, path };
    const input = parts[path];
    if (spec.type === "strokeStyle" && String(input).trim() === CUSTOM_STROKE)
      return { error: "Set a custom dash pattern one token at a time.", path };
    const result = readField(spec, input, undefined, tier);
    if (result.error) return { error: result.error, path };
    const problem =
      usesTokens(spec, result.value) &&
      resolveValue(spec, result.value, [trailKey(tier, "")], scope, tier).errors.find((e) => !e.via);
    if (problem) return { error: problem.message, path };
    read[path] = result.value;
  }
  return { parts: read };
}

// One token's entry with the parts read set in its value.
function applyValue({ value: saved, ...rest }, token, parts, tier) {
  const current = tidyValue(token.type, saved);
  const changed = (old, now) => old !== undefined && !sameContent(old, now);
  let value;
  let replaces;
  if ("" in parts) {
    value = copyValue(parts[""]);
    replaces = changed(current, value);
  } else {
    if (aliasTarget(current) !== null) return { skip: "Its whole value is one alias." };
    if (isList(token.type, current)) return { skip: "It has more than one shadow." };
    const old = isValueObject(current) ? current : {};
    value = {};
    Object.keys(SUB_VALUES[token.type]).forEach((key) => {
      const v = key in parts ? copyValue(parts[key]) : old[key];
      if (v !== undefined) value[key] = v;
    });
    if (!Object.keys(value).length) value = undefined;
    // A value left from another type is replaced too.
    replaces = Object.keys(parts).some((key) => changed(old[key], value?.[key])) || (current !== undefined && old !== current);
  }
  const [loop] = Object.keys(parts).flatMap((path) => chainErrors(token.name, token.type, value, path, tier));
  if (loop) return { skip: loop };
  return { entry: value === undefined ? rest : { ...rest, value }, replaces };
}

/* ── Decision records ──────────────────────────────── */
// A record belongs to a name prefix in one tier and covers every token whose
// name starts with it, part for part, unless a longer prefix has its own.
// What, Why, the status, the reason for deprecating, the systems checks and
// the situation are written. Who, Where and How are filled in from the token
// being looked at, unless the record chooses or writes its own for every token
// it covers. When is the situation followed by the token's state meaning.

// Each status and Where as people read it, and what internal means in Who.
const STATUS_NAMES = { stable: "Stable", experimental: "Experimental", deprecated: "Deprecated" };
const INTERNAL_HINT = "Used by other tokens, not directly in designs or code.";
const WHERE_NAMES = { global: "Global", contextual: "Contextual", component: "Component-scoped" };
const STATUSES = Object.keys(STATUS_NAMES);
const WHO_CHOICES = ["designers", "engineers", "both", "internal"];
const WHERE_SCOPES = Object.keys(WHERE_NAMES);
const SYSTEMS_CHECKS = [
  "The tier is right for this token’s job",
  "The name would still be accurate if the value changed tomorrow",
  "The name makes sense next to the others in its family",
  "The name says meaning and position, not just the current value",
];

// What each of the naming builder's default states means, until a project
// writes its own.
const DEFAULT_STATE_MEANINGS = {
  default: "Resting, before any interaction.",
  hover: "The pointer is over the element.",
  focus: "The element has focus.",
  "focus-visible": "The element has focus from the keyboard.",
  active: "The element, or one inside it, is being pressed.",
  disabled: "The element can’t be used.",
  visited: "The link has been visited.",
};
const missingMeaning = (state) => `What ${state} means isn’t written yet.`;
const NO_STATE = "Always. It doesn’t depend on an interaction.";

// A token's name prefixes, its whole name first.
const prefixesOf = (path) => path.map((_, i) => path.slice(0, path.length - i).join("."));

// The prefix of the record that covers a token, or null.
const recordPrefix = (path, records) => prefixesOf(path).find((p) => Object.hasOwn(records, p)) ?? null;

const textOf = (v) => (typeof v === "string" ? v : "");

// The record's own Where, or null: { scope, detail? }, never global.
function readWhere(where) {
  if (!isValueObject(where) || !WHERE_SCOPES.includes(where.scope) || where.scope === "global") return null;
  const detail = textOf(where.detail).trim();
  return detail ? { scope: where.scope, detail } : { scope: where.scope };
}

// A stored record with everything in place; status is null until it is saved.
// An older shape still reads: a When override is the situation, and a Who or
// Where that isn't one of the choices is dropped.
function readRecord(stored) {
  const answers = isValueObject(stored?.answers) ? stored.answers : {};
  const own = {};
  if (WHO_CHOICES.includes(answers.who)) own.who = answers.who;
  const where = readWhere(answers.where);
  if (where) own.where = where;
  if (textOf(answers.how)) own.how = answers.how;
  return {
    status: STATUSES.includes(stored?.status) ? stored.status : stored ? "experimental" : null,
    what: textOf(stored?.what),
    why: textOf(stored?.why),
    reason: textOf(stored?.reason),
    situation: textOf(stored?.situation) || textOf(answers.when),
    checks: SYSTEMS_CHECKS.map((_, i) => Array.isArray(stored?.checks) && stored.checks[i] === true),
    answers: own,
  };
}

// A record as it is saved, leaving out what is empty.
function recordToStore(r) {
  const out = { status: r.status ?? "experimental" };
  for (const k of ["what", "why", "reason", "situation"]) if (r[k]) out[k] = r[k];
  if (r.checks.some(Boolean)) out.checks = r.checks;
  if (Object.keys(r.answers).length) out.answers = r.answers;
  return out;
}

// The current tier's tokens, each once, as { name, path, state }.
function namedTokens() {
  const byName = new Map();
  namingModel.allTokens().forEach((t) => {
    const name = t.path.join(".");
    if (!byName.has(name)) byName.set(name, { name, path: t.path, state: t.state || null });
  });
  return [...byName.values()];
}

// A token's levels for a record, shortest first: every prefix from the
// category down, never the namespace on its own.
function levelsOf(path) {
  const skip = namingModel.currentNamespace() ? 1 : 0;
  return prefixesOf(path).reverse().slice(skip);
}

// How many of tokens a record on prefix covers, saved or not.
const coverCount = (prefix, tokens, records) => tokensCovered(prefix, tokens, records).length;

// How many of tokens a prefix starts, whichever record they use.
const startCount = (prefix, tokens) => tokens.filter((t) => prefixesOf(t.path).includes(prefix)).length;

// The tokens a record on prefix covers.
function tokensCovered(prefix, tokens, records) {
  const withIt = { ...records, [prefix]: {} };
  return tokens.filter((t) => recordPrefix(t.path, withIt) === prefix);
}

// The last parts of a prefix: as many as it takes to differ from the others.
function shortPrefix(prefix, others) {
  const end = (name, n) => name.split(".").slice(-n).join(".");
  let n = 1;
  while (others.some((other) => other !== prefix && end(other, n) === end(prefix, n))) n++;
  return end(prefix, n);
}

const countOf = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Which tokens a token's record can be for, the fewest first, as { prefix,
// name, label, under, saved }: the token alone, then each wider level, ending
// at the nearest one past the record in use that has a record, because that
// one would win over any further up. name is a short form of the prefix, and
// under how many tokens it starts, whichever record they use. A level with the
// same tokens as a longer one is left out, unless it has a record or is shown.
function recordChoices(path, tokens, records, shown) {
  const levels = levelsOf(path).reverse();
  const using = recordPrefix(path, records);
  // A file made by hand can have a record on the namespace alone.
  if (using !== null && !levels.includes(using)) levels.push(using);
  const inUse = levels.indexOf(using);
  const wider = inUse < 0 ? -1 : levels.findIndex((p, i) => i > inUse && Object.hasOwn(records, p));
  const listed = (wider < 0 ? levels : levels.slice(0, wider + 1))
    .map((prefix) => ({ prefix, under: startCount(prefix, tokens), saved: Object.hasOwn(records, prefix) }))
    .filter((c, i, all) => i === 0 || c.saved || c.prefix === shown || c.under !== all[i - 1].under);
  const names = listed.slice(1).map((c) => c.prefix);
  return listed.map((c, i) => {
    const name = shortPrefix(c.prefix, i ? names : []);
    const alone = c.under === 1 ? "Only this token" : `This token and ${countOf(c.under - 1, "longer name")}`;
    return { ...c, name, label: i ? `The ${countOf(c.under, "token")} in ${name}` : alone };
  });
}

// The tokens a value points to or is calculated from, as { name, tier, calc }.
function directTargets(spec, value, tier, scope) {
  return tokenUses(spec, value).flatMap((use) =>
    use.calc
      ? calculationNames(use.spec, use.value)
          .map((name) => ({ name, tier: usedTokenTier(name, scope, tier).tier, calc: true }))
          .filter((t) => t.tier)
      : [{ name: aliasTarget(use.value), tier: "tier1", calc: false }],
  );
}

// "a", "a and b", "a, b and c", or with another word in place of and
function listText(items, word = "and") {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}`;
}

const MAX_LISTED = 8;
const shortList = (items) =>
  listText(items.length > MAX_LISTED ? [...items.slice(0, MAX_LISTED - 1), `${items.length - MAX_LISTED + 1} more`] : items);

// The names of the tokens that point to each token or are calculated from it,
// Tier 1's first, by its trailKey.
function tokenUsers(scope) {
  const users = new Map();
  for (const mode of ["tier1", "tier2"])
    scope[mode].forEach(({ type, value }, name) => {
      const used = new Set(directTargets({ type }, value, mode, scope).map((t) => trailKey(t.tier, t.name)));
      used.forEach((key) => users.set(key, [...(users.get(key) ?? []), name]));
    });
  return users;
}

// How a token connects to others: what it points to, what points to it, and
// the tokens beside it under the same header.
function howText(token, tokens, tier, scope) {
  const { type, value } = scope[tier].get(token.name) ?? {};
  const targets = directTargets({ type }, value, tier, scope);
  const named = (calc) => [...new Set(targets.filter((t) => t.calc === calc).map((t) => `{${t.name}}`))];
  const sentences = [];
  if (named(false).length) sentences.push(`Points to ${shortList(named(false))}.`);
  if (named(true).length) sentences.push(`Calculated from ${shortList(named(true))}.`);
  const users = tokenUsers(scope).get(trailKey(tier, token.name)) ?? [];
  if (users.length)
    sentences.push(`Used by ${users.length} token${users.length === 1 ? "" : "s"}: ${shortList(users)}.`);
  else if (tier === "tier1") sentences.push("No tokens use it yet.");
  const header = token.path.slice(0, -1).join(".");
  const siblings = tokens.filter((t) => t !== token && t.path.slice(0, -1).join(".") === header).map((t) => t.path.at(-1));
  sentences.push(siblings.length ? `Next to ${shortList(siblings)}.` : "No siblings.");
  return sentences.join(" ");
}

// What a state means in this project: its own meaning, else the default one.
function stateMeaning(state) {
  const own = namingModel.stateMeaningEntries()[state];
  const meaning = typeof own === "string" ? own : DEFAULT_STATE_MEANINGS[state] || "";
  return { state, meaning, own: typeof own === "string", default: DEFAULT_STATE_MEANINGS[state] || "" };
}

// When: the record's situation, then what the token's state means.
function whenText(situation, state) {
  const meaning = state && (state.meaning || `In the ${state.state} state. ${missingMeaning(state.state)}`);
  return [situation, meaning].filter(Boolean).join(" ") || NO_STATE;
}

// The decision record for a token in the current tier, as the page shows it.
// Without a prefix, it is the record that covers the token; with one of the
// token's prefixes, that prefix's record. A prefix with no record gives an
// empty one, not saved until something is written in it: when nothing covers
// the token, that is its own full name. Returns null when the tier has no such
// token. Otherwise:
//   prefix    the record's prefix; saved, whether it has been saved
//   inEffect  the prefix of the record that covers the token, or null
//   covers    how many tokens it covers, or would once saved
//   under     how many tokens the prefix starts, with those a longer record covers
//   status    stable, experimental or deprecated, or null until it is saved
//   what, why, reason, situation, checks   as written
//   answers   who: { choice, filledIn, changed }
//             where: { scope, detail, filledIn, changed }
//             when: { text }, the situation and the state meaning together
//             how: { text, filledIn, changed }
//   state     the token's state with its meaning, as stateMeaning has it, or null
//   prefixes  the levels a record can be on, from the category down, shortest
//             first, as { prefix, saved, covers }
//   choices   which tokens the record can be for, as recordChoices has them,
//             each with current, whether it is the one shown
function decisionRecord(name, prefix = null) {
  const tier = namingModel.currentTier();
  const tokens = namedTokens();
  const token = tokens.find((t) => t.name === name);
  if (!token) return null;
  const records = namingModel.recordEntries();
  const levels = levelsOf(token.path);
  const inEffect = recordPrefix(token.path, records);
  const shown = levels.includes(prefix) ? prefix : inEffect ?? token.name;
  const choices = recordChoices(token.path, tokens, records, shown).map((c) => ({ ...c, current: c.prefix === shown }));
  const r = readRecord(records[shown]);
  const state = token.state ? stateMeaning(token.state) : null;
  const who = whoFilledIn(tier);
  const how = howText(token, tokens, tier, tokenScope());
  const where = r.answers.where ?? { scope: "global" };
  return {
    prefix: shown,
    saved: Object.hasOwn(records, shown),
    inEffect,
    covers: coverCount(shown, tokens, records),
    under: startCount(shown, tokens),
    status: r.status,
    what: r.what,
    why: r.why,
    reason: r.reason,
    situation: r.situation,
    checks: r.checks,
    answers: {
      who: { choice: r.answers.who ?? who, filledIn: who, changed: "who" in r.answers },
      where: { scope: where.scope, detail: where.detail ?? "", filledIn: "global", changed: "where" in r.answers },
      when: { text: whenText(r.situation, state) },
      how: { text: r.answers.how ?? how, filledIn: how, changed: "how" in r.answers },
    },
    state,
    prefixes: levels.map((p) => ({ prefix: p, saved: Object.hasOwn(records, p), covers: coverCount(p, tokens, records) })),
    choices,
  };
}

// Who a tier's tokens are for, until a record chooses.
const whoFilledIn = (tier) => (tier === "tier1" ? "internal" : "both");

const NOT_A_PREFIX = "No token name in this tier starts with this prefix.";

// Changes the current tier's record for a prefix as one undo step, saving it
// if it wasn't, as experimental unless a status is chosen. patch can hold
// what, why, reason and situation (text), status, checks (four true or
// false), and answers, where null goes back to the filled-in answer:
//   who    one of WHO_CHOICES
//   where  { scope, detail? }, scope one of WHERE_SCOPES; global has no detail
//   how    text
// Returns {} or { error }.
function updateRecord(prefix, patch = {}) {
  const tokens = namedTokens();
  if (!tokens.some((t) => prefixesOf(t.path).includes(prefix))) return { error: NOT_A_PREFIX };
  if (!tokens.some((t) => levelsOf(t.path).includes(prefix))) return { error: "A record can't be on the namespace alone." };
  if (patch.status !== undefined && !STATUSES.includes(patch.status))
    return { error: "A record's status is stable, experimental or deprecated." };
  const answers = patch.answers || {};
  if (answers.who != null && !WHO_CHOICES.includes(answers.who))
    return { error: "Who is designers, engineers, both or internal." };
  if (answers.where != null && !WHERE_SCOPES.includes(answers.where?.scope))
    return { error: "Where is global, contextual or component." };
  const from = namingModel.recordEntries()[prefix];
  const r = readRecord(from);
  for (const k of ["what", "why", "reason", "situation"]) if (patch[k] !== undefined) r[k] = String(patch[k] ?? "").trim();
  if (patch.status) r.status = patch.status;
  if (patch.checks) r.checks = SYSTEMS_CHECKS.map((_, i) => patch.checks[i] === true);
  // Choosing or writing the filled-in answer itself isn't an override.
  if ("who" in answers) setOwn(r.answers, "who", answers.who === whoFilledIn(namingModel.currentTier()) ? null : answers.who);
  if ("where" in answers) setOwn(r.answers, "where", readWhere(answers.where));
  if ("how" in answers) setOwn(r.answers, "how", String(answers.how ?? "").trim() || null);
  const to = recordToStore(r);
  // An empty record isn't saved until something is written in it or chosen.
  if (!from && patch.status === undefined && sameValue(to, recordToStore(readRecord()))) return {};
  return setRecord(prefix, from, to);
}

function setOwn(answers, k, value) {
  if (value == null) delete answers[k];
  else answers[k] = value;
}

// Deletes the current tier's record for a prefix, as one undo step.
function deleteRecord(prefix) {
  const from = namingModel.recordEntries()[prefix];
  return from ? setRecord(prefix, from, null) : {};
}

// Chooses which tokens a token's record is for, as one undo step: prefix is one
// of its choices, from decisionRecord. With no record yet it changes nothing;
// the page writes the first answer there. Otherwise:
//   fewer tokens              they get a copy, and the others keep the record.
//                             With no others left, the record moves instead.
//   more, without a record    the record moves there
//   more, with a record       the present record is deleted, and the token uses
//                             that one. This returns { confirm } with the
//                             question to ask, until called with replace.
// Longer records aren't touched. Returns {}, { error } or { confirm }.
function chooseRecord(name, prefix, { replace = false } = {}) {
  const r = decisionRecord(name);
  const to = r?.choices.find((c) => c.prefix === prefix);
  if (!to) return { error: "This can't be chosen for the token's record." };
  if (r.inEffect === null || prefix === r.inEffect) return {};
  const records = namingModel.recordEntries();
  const record = records[r.inEffect];
  const fewer = prefix.length > r.inEffect.length;
  if (fewer && coverCount(r.inEffect, namedTokens(), { ...records, [prefix]: record })) return changeRecords(prefix, { [prefix]: record });
  if (!to.saved) return changeRecords(prefix, { [r.inEffect]: null, [prefix]: record });
  if (replace) return changeRecords(r.inEffect, { [r.inEffect]: null });
  return unanswered(chooseRecordQuestion(name, prefix));
}

// What the page asks before chooseRecord deletes a record, as the naming model's
// questions are, or null when it wouldn't delete one.
function chooseRecordQuestion(name, prefix) {
  const r = decisionRecord(name);
  const to = r?.choices.find((c) => c.prefix === prefix);
  if (!to?.saved || r.inEffect === null || prefix === r.inEffect) return null;
  const title = `Use the record for ${inSentence(to.label)}?`;
  const about = `${lostRecordText(r)} You can undo this.`;
  return { title, about, was: JSON.stringify([title, about, r.inEffect, namingModel.recordEntries()[r.inEffect]]) };
}

// What a change returns in place of making it, until the question is answered.
const unanswered = ({ title, about }) => ({ confirm: `${title} ${about}` });

const inSentence = (label) => label[0].toLowerCase() + label.slice(1);

// Which tokens lose the record in use.
function lostRecordText({ choices, covers, under }) {
  const { label, name } = choices.find((c) => c.current);
  if (covers < under) return `The record that ${covers} of the ${under} tokens in ${name} use${covers === 1 ? "s" : ""} will be deleted.`;
  return `The record for ${under === 1 && choices[0].current ? "this token" : inSentence(label)} will be deleted.`;
}

// Several of the current tier's records as one undo step: to maps each prefix
// to its new record, or null. prefix is the one the step is about.
function changeRecords(prefix, to) {
  const records = namingModel.recordEntries();
  const from = Object.fromEntries(Object.keys(to).map((p) => [p, records[p] ?? null]));
  SET_STEP.records(prefix, to);
  addStep({ kind: "records", tier: namingModel.currentTier(), key: prefix, from, to });
  return {};
}

function setRecord(prefix, from, to) {
  if (sameValue(from ?? null, to)) return {};
  namingModel.setRecordEntry(prefix, to);
  addStep({ kind: "record", tier: namingModel.currentTier(), key: prefix, from, to });
  return {};
}

// Sets what a state means in this project, as one undo step. Empty text goes
// back to the default meaning, if the state has one.
function setStateMeaning(state, text) {
  const meaning = String(text ?? "").trim();
  const from = namingModel.stateMeaningEntries()[state];
  const to = !meaning || meaning === DEFAULT_STATE_MEANINGS[state] ? undefined : meaning;
  if (from === to) return {};
  namingModel.setStateMeaningEntry(state, to ?? null);
  // State meanings are the project's, so undoing one stays in the tier shown.
  addStep({ kind: "meaning", tier: null, key: state, from, to });
  return {};
}

/* ── Project settings and starting over ────────────── */
// The naming model makes both changes, for either page. Here each is a step in
// this page's history.

// Changes the settings given, as typed, in one undo step. Returns {}, or
// { errors } with a message for each one that is wrong, and then changes none.
function setProjectSettings(typed) {
  const { errors, step } = namingModel.changeSettings(typed);
  if (errors) return { errors };
  // They are the project's, so undoing them stays in the tier shown.
  if (step) addStep({ kind: "settings", tier: null, key: null, naming: step });
  return {};
}

// Clears the current tier's names in one undo step. Returns { left }, what
// that left unattached, as noticingUnattached does, or null when the tier was
// empty already.
function startOver() {
  const { left, step } = namingModel.replaceNames(namingModel.clearTier);
  if (!step) return null;
  const tier = namingModel.currentTier();
  addStep({ kind: "startOver", tier, key: tier, naming: step });
  return { left };
}

// Puts another project in place of this one in one undo step. Returns whether
// that changed anything.
function replaceProject(kind, change) {
  const { step } = namingModel.replaceNames(change);
  if (!step) return false;
  addStep({ kind, tier: namingModel.currentTier(), key: null, naming: step });
  return true;
}

// Clears everything in the project.
const startProjectOver = () => replaceProject("clearProject", namingModel.clearProject);

// Opens the example project.
const openExampleProject = () => replaceProject("openExample", namingModel.openExample);

/* ── Unattached values and records ─────────────────── */
// A value whose token name is gone, or a record whose prefix matches no token
// name, is unattached. Most stay under their old name, and are back on their
// token if the name comes back. Those a rename couldn't leave there are on the
// naming model's unattached list. Either way they are saved with the project,
// never exported, and can be reassigned or deleted here.

// The token type of a value saved before values kept their type, when the
// value shows it, or null. A calculation that isn't a color's is of the type it
// works out to, as long as the tokens it uses are still there.
function typeOfValue(value, tier, scope) {
  const alias = aliasTarget(value);
  if (alias !== null) return scope.tier1.get(alias)?.type || null;
  if (isColor(value) || (typeof value === "string" && COLOR_FUNCTION.test(value))) return "color";
  const { root, names } = typeof value === "string" ? calcMath.read(value) : {};
  if (!root) return null;
  const typeOf = (name) => scope[usedTokenTier(name, scope, tier).tier]?.get(name)?.type;
  return names.every((name) => isMathType(typeOf(name))) ? (calcMath.kindOf(root, typeOf).kind ?? null) : null;
}

// The current tier's unattached values and records, each with an id for
// reassignUnattached and deleteUnattached:
//   values   [{ id, kind: "value", name, type, text, resolved, description }],
//            where type is null when it isn't known, text is the value on one
//            line and resolved is it with raw values, as in valueList
//   records  [{ id, kind: "record", prefix, status, what, covered }], where
//            covered is the names it used to cover, or [] when they weren't kept
//   count    how many there are in all
function unattachedList() {
  const tokens = namedTokens();
  const names = new Set(tokens.map((t) => t.name));
  const prefixes = new Set(tokens.flatMap((t) => prefixesOf(t.path)));
  const lists = namingModel.unattachedEntries();
  const tier = namingModel.currentTier();
  const scope = tokenScope();
  const value = (id, name, entry) => {
    const type = EDITABLE_TYPES.has(entry.type) ? entry.type : typeOfValue(entry.value, tier, scope);
    const { value: resolved } = resolveValue({ type }, entry.value, trailFrom(name, tier), scope, tier);
    return { id, kind: "value", name, type, text: valueText(type, entry.value), resolved, description: textOf(entry.description) };
  };
  const record = (id, prefix, stored) => {
    const r = readRecord(stored);
    const covered = Array.isArray(stored.covered) ? stored.covered.filter((name) => typeof name === "string") : [];
    return { id, kind: "record", prefix, status: r.status, what: r.what, covered };
  };
  const values = [
    ...Object.entries(namingModel.valueEntries())
      .filter(([name, entry]) => !names.has(name) && !namingModel.isOnlyExtensions(entry))
      .map(([name, entry]) => value(`value:${name}`, name, entry)),
    ...lists.values.flatMap((v, i) => (namingModel.isOnlyExtensions(v.entry) ? [] : [value(`value#${i}`, v.name, v.entry)])),
  ];
  const records = [
    ...Object.entries(namingModel.recordEntries())
      .filter(([prefix]) => !prefixes.has(prefix))
      .map(([prefix, stored]) => record(`record:${prefix}`, prefix, stored)),
    ...lists.records.map((r, i) => record(`record#${i}`, r.prefix, r.record)),
  ];
  return { values, records, count: values.length + records.length };
}

// Where an id from unattachedList is, as { id, kind, key or index, data, name,
// item }, or null when it isn't an unattached item of the current tier. item is
// what unattachedList has for it.
function findUnattached(id) {
  const match = /^(value|record)(?::(.*)|#(\d+))$/s.exec(String(id));
  if (!match) return null;
  const [, kind, key, index] = match;
  const item = unattachedList()[`${kind}s`].find((x) => x.id === id);
  if (!item) return null;
  if (index !== undefined) {
    const entry = namingModel.unattachedEntries()[`${kind}s`][Number(index)];
    return { id, kind, index: Number(index), data: kind === "value" ? entry.entry : entry.record, name: entry.name ?? entry.prefix, item };
  }
  const data = kind === "value" ? namingModel.valueEntries()[key] : namingModel.recordEntries()[key];
  return { id, kind, key, data, name: key, item };
}

// The values, records and unattached list of the current tier as one undo
// step: changes maps each changed { values, records } key to its new entry or
// null, and lists is the new unattached list.
function changeUnattached(changes, lists) {
  const from = { values: {}, records: {}, lists: namingModel.unattachedEntries() };
  const entries = { values: namingModel.valueEntries(), records: namingModel.recordEntries() };
  for (const part of ["values", "records"])
    for (const key of Object.keys(changes[part])) from[part][key] = entries[part][key] ?? null;
  const to = { ...changes, lists };
  SET_STEP.unattached(null, to);
  addStep({ kind: "unattached", tier: namingModel.currentTier(), key: null, from, to });
  return {};
}

// Takes items off the current tier's unattached list, by index.
function withoutListed(found) {
  const lists = namingModel.unattachedEntries();
  for (const kind of ["value", "record"]) {
    const taken = new Set(found.filter((f) => f.kind === kind && f.index !== undefined).map((f) => f.index));
    lists[`${kind}s`] = lists[`${kind}s`].filter((_, i) => !taken.has(i));
  }
  return lists;
}

// What the page asks before deleteUnattached, as the naming model's questions
// are, or null when one of the items is gone.
function deleteUnattachedQuestion(ids) {
  const found = [...new Set(ids)].map(findUnattached);
  if (!found.length || found.includes(null)) return null;
  const [{ kind, name }] = found;
  const what = found.length > 1 ? `${found.length} unattached items` : kind === "value" ? `the value of ${name}` : `the record for ${name}`;
  return {
    title: `Delete ${what}?`,
    about: `${found.length > 1 ? "They" : "It"} will be gone from the project, even if the name comes back. You can undo this.`,
    was: JSON.stringify(found.map(contentOf)),
  };
}

// An unattached item without its id, which can become another item's.
const contentOf = ({ kind, name, data }) => [kind, name, data];

// Deletes unattached values and records, by their ids from unattachedList, as
// one undo step. Returns {} or { error }.
function deleteUnattached(ids) {
  const found = [...new Set(ids)].map(findUnattached);
  if (!found.length || found.includes(null)) return { error: "This is no longer in the unattached list." };
  const changes = { values: {}, records: {} };
  found.filter((f) => f.key !== undefined).forEach((f) => (changes[`${f.kind}s`][f.key] = null));
  return changeUnattached(changes, withoutListed(found));
}

// Why an unattached item can't go to a token name or prefix of the current
// tier, or null when it can. A value goes only to a token of its type; a value
// with no known type, to any token that can have a value. A record goes to any
// prefix a record can be on.
function reassignProblem(found, to) {
  if (found.kind === "record")
    return namedTokens().some((t) => levelsOf(t.path).includes(to)) ? null : "Choose a name prefix in this tier.";
  const token = tokenNamed(to);
  return token ? valueProblem(found, token) : "Choose a token in this tier.";
}

// The same for an unattached value and one of the tier's tokens.
function valueProblem(found, token) {
  const { type } = found.item;
  if (type ? token.type !== type : !canEdit(token.type)) return `Choose a ${type || "token that can have a value"}${type ? " token" : ""}.`;
  // A value saved with its type was made for this tier; one without is checked.
  const { value } = found.data;
  if (!type && value !== undefined && !isFilled({ type: token.type }, value, namingModel.currentTier()))
    return `This value doesn’t suit a ${token.type} token in this tier.`;
  if (namingModel.currentTier() === "tier1" && aliasTarget(value) === token.path.join(".")) return "A token can't point to itself.";
  return null;
}

// Where an unattached item can go, by its id from unattachedList: the current
// tier's tokens for a value, and for a record the levels one can be on, in list
// order with the closest first. Empty when the id isn't on the list. Each is
//   name      the token name or the prefix
//   closest   whether it is the closest of them all
//   has       what is there already, or null: "a value", "a description" or
//             "a record"
//   covers    for a record, how many tokens it would cover
//   resolved  for a value, the raw value the token has now, as in valueList
function unattachedTargets(id) {
  const found = findUnattached(id);
  if (!found) return [];
  const targets = found.kind === "value" ? valueTargets(found) : recordTargets(found);
  const closest = targets.find((t) => t.closest);
  return closest ? [closest, ...targets.filter((t) => t !== closest)] : targets;
}

function valueTargets(found) {
  const byName = new Map(tokensByCategory().flatMap((c) => c.tokens).map((t) => [t.name, t]));
  // Two tokens can share a name; the first one counts, as in tokenNamed.
  const tokens = new Map();
  namingModel.allTokens().forEach((t) => tokens.has(t.path.join(".")) || tokens.set(t.path.join("."), t));
  const names = [...tokens].filter(([, token]) => !valueProblem(found, token)).map(([name]) => name);
  const closest = closestName(found.name, names);
  return names.map((name) => ({ name, closest: name === closest, has: valueHeld(name) && `a ${valueHeld(name)}`, resolved: byName.get(name)?.resolved }));
}

function recordTargets(found) {
  const tokens = namedTokens();
  const records = namingModel.recordEntries();
  const levels = [...new Set(tokens.flatMap((t) => levelsOf(t.path)))].map((name) => ({ name, tokens: tokensCovered(name, tokens, records) }));
  const closest = closestLevel(found.name, found.item.covered, levels) ?? closestName(found.name, levels.map((l) => l.name));
  return levels.map(({ name, tokens }) => ({
    name,
    closest: name === closest,
    has: Object.hasOwn(records, name) ? "a record" : null,
    covers: tokens.length,
  }));
}

// What a token has that reassigning a value to it would replace, or null.
function valueHeld(name) {
  const entry = namingModel.valueEntry(name);
  return entry?.value !== undefined ? "value" : entry?.description ? "description" : null;
}

// How different two names are: the share of their parts that differ, from 0
// to 1. Names with different numbers of parts are as different as can be.
function nameDistance(a, b) {
  const [x, y] = [a.split("."), b.split(".")];
  return x.length === y.length ? x.filter((part, i) => part !== y[i]).length / x.length : 1;
}

// The first of the items with the lowest score, or null when none is below 1.
// Rounded, so that sums of fractions that should tie do.
function lowest(items, score) {
  let best = null;
  let least = 1;
  items.forEach((item) => {
    const n = Number(score(item).toFixed(9));
    if (n < least) [best, least] = [item, n];
  });
  return best;
}

// The name that differs from this one in the fewest parts, with the same
// number of parts, or null when none has any part in common.
const closestName = (name, names) => lowest(names, (n) => nameDistance(name, n));

// The level whose tokens best match the names a record covered, or null. Each
// name, on both sides, counts by its nearest one on the other, so a level that
// also covers unlike tokens is further. Of equal ones, the closest has the
// nearest number of tokens, then of parts to the record's old prefix, then the
// name nearest to it. levels are { name, tokens }.
function closestLevel(prefix, covered, levels) {
  if (!covered.length) return null;
  const distances = new Map();
  levels.forEach((l) => l.tokens.forEach((t) => distances.has(t.name) || distances.set(t.name, covered.map((c) => nameDistance(c, t.name)))));
  const score = ({ tokens }) => {
    if (!tokens.length) return 1;
    const rows = tokens.map((t) => distances.get(t.name));
    const fromLevel = rows.reduce((sum, row) => sum + Math.min(...row), 0);
    const fromCovered = covered.reduce((sum, _, i) => sum + rows.reduce((least, row) => Math.min(least, row[i]), 1), 0);
    return (fromLevel + fromCovered) / (tokens.length + covered.length);
  };
  const parts = (name) => name.split(".").length;
  const tieBreaks = [
    (l) => Math.abs(l.tokens.length - covered.length),
    (l) => Math.abs(parts(l.name) - parts(prefix)),
    (l) => nameDistance(l.name, prefix),
  ];
  const inOrder = [...levels].sort((a, b) => tieBreaks.reduce((order, by) => order || by(a) - by(b), 0));
  return lowest(inOrder, score)?.name ?? null;
}

// Gives an unattached value to a token, or an unattached record to a prefix,
// of the current tier, as one undo step: anywhere unattachedTargets offers.
// When something is already there, it returns { confirm } with the question to
// ask, and replaces it only when called again with replace. Returns {},
// { error } or { confirm }.
function reassignUnattached(id, to, { replace = false } = {}) {
  const found = findUnattached(id);
  if (!found) return { error: "This is no longer in the unattached list." };
  const error = reassignProblem(found, to);
  if (error) return { error };
  const changes = { values: {}, records: {} };
  if (found.kind === "value") {
    const there = namingModel.valueEntry(to);
    if (valueHeld(to) && !replace) return unanswered(reassignQuestion(id, to));
    const type = tokenNamed(to).type;
    const { type: _type, ...entry } = found.data;
    // Data from other tools on the token there is about that token, so it stays.
    const extensions = { ...entry.extensions, ...there?.extensions };
    changes.values[to] = { ...there, ...entry, type, ...(Object.keys(extensions).length && { extensions }) };
  } else {
    if (namingModel.recordEntries()[to] && !replace) return unanswered(reassignQuestion(id, to));
    const { covered, ...record } = found.data; // it covers other names now
    changes.records[to] = record;
  }
  if (found.key !== undefined) changes[`${found.kind}s`][found.key] = null;
  return changeUnattached(changes, withoutListed([found]));
}

// What the page asks before reassignUnattached replaces something, as the naming
// model's questions are, or null when nothing is there or it can't go there.
function reassignQuestion(id, to) {
  const found = findUnattached(id);
  if (!found || reassignProblem(found, to)) return null;
  const isValue = found.kind === "value";
  const there = isValue ? namingModel.valueEntry(to) : namingModel.recordEntries()[to];
  const held = isValue ? valueHeld(to) : there ? "decision record" : null;
  if (!held) return null;
  return {
    title: `Replace the ${held} ${isValue ? "of" : "for"} ${to}?`,
    about: `${to} already has a ${held}. You can undo this.`,
    was: JSON.stringify([contentOf(found), to, there]),
  };
}

/* ── tokens.json ───────────────────────────────────── */
// The 2025.10 Design Tokens file for both tiers, written and read. What the
// format has no place for goes in a token's $extensions under this key, which
// can't change without breaking files already written:
//   calculation   a calculation's CSS, or an object of them by path, such as
//                 "color" or "1.blur", for the parts of a composite value
//   fontStyle, textTransform, textDecoration   typography's keywords
// The project's version, when it has one, is under the same key at the top of
// the file, as version. An import doesn't read it.
// docs/tokens-json.md describes it for other tools.
const EXTENSION_KEY = "design-tokens-workshop";
const TYPOGRAPHY_KEYWORDS = ["fontStyle", "textTransform", "textDecoration"];
// Types that come from Terrazzo. They are read from a file, but never written.
const NOT_IN_FORMAT = new Set(["link", "boolean", "string"]);
// What the format calls a token whose name is also the start of others'.
const ROOT = "$root";

// Both tiers' tokens, as tokensByCategory has them, each with its tier, its
// category, its saved entry, the prefix of the record that covers it, or null,
// and deprecated: the reason, true when none was given, or null.
function projectTokens() {
  return ["tier1", "tier2"].flatMap((tier) =>
    namingModel.withTier(tier, () => {
      const records = namingModel.recordEntries();
      return tokensByCategory()
        .flatMap((c) => c.tokens.map((t) => ({ ...t, category: c.name })))
        .map((t) => {
          const covering = recordPrefix(t.path, records);
          const { status, reason } = readRecord(records[covering]);
          return {
            ...t,
            tier,
            entry: copyValue(namingModel.valueEntry(t.name)) || {},
            covering,
            deprecated: status === "deprecated" ? reason || true : null,
          };
        });
    }),
  );
}

// A sub-value's key, or a part as missingParts names it, in words: "offset x".
const inWords = (key) => key.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);

// A sub-value's path in words: "shadow 2 offset x", or "" for a whole value.
function partWords(type, path) {
  const [first, ...rest] = path ? path.split(".") : [];
  if (first === undefined) return "";
  return /^\d+$/.test(first) ? [`${LISTS[type].name} ${Number(first) + 1}`, ...rest.map(inWords)].join(" ") : inWords(path);
}

const sentenceStart = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/* Writing */
// Which tokens go in an exported file, as { written, skipped, problems }: the
// tokens to write; the ones left out, as { tier, name, reason }; and what stops
// the export, as { tier, name, message }, where a problem with the names has no
// tier or name of its own. notInFormat is for tokens.json, the types the
// format doesn't have: their tokens are left out, and an alias to one is a
// problem.
function tokensToExport(tokens, notInFormat = new Set()) {
  const leftOut = new Map(tokens.filter((t) => notInFormat.has(t.type)).map((t) => [t.name, t.type]));
  const problems = namingModel
    .projectCollisions()
    .map((name) => ({ tier: null, name: null, message: `${name} is the name of more than one token.` }));
  const skipped = [];
  const written = [];
  tokens.forEach((t) => {
    const { tier, name } = t;
    const reason = leftOutReason(t, notInFormat);
    if (canEdit(t.type) && !leftOut.has(name)) {
      const found = exportProblems(t, !reason, leftOut);
      if (found.length) return problems.push(...found.map((message) => ({ tier, name, message })));
    }
    if (reason) skipped.push({ tier, name, reason });
    else written.push(t);
  });
  return { written, skipped, problems };
}

// The file, as { json, count, skipped, problems }: its text, how many tokens are
// in it, and the rest as tokensToExport has it. With a problem, or nothing to
// write, json is null.
function exportTokens() {
  const tokens = projectTokens();
  const { written, skipped, problems } = tokensToExport(tokens, NOT_IN_FORMAT);
  if (problems.length || !written.length) return { json: null, count: 0, skipped, problems };
  const refer = fileNames(tokens);
  const root = Object.create(null);
  root.$description = namingModel.serializeNames().projectTitle;
  const { projectVersion } = namingModel.projectSettings();
  if (projectVersion) root.$extensions = { [EXTENSION_KEY]: { version: projectVersion } };
  written.forEach((t) => placeInFile(root, refer(t.name) === t.name ? t.path : [...t.path, ROOT], fileToken(t, refer)));
  return { json: `${namingModel.stringifyDtcg(root)}\n`, count: written.length, skipped, problems };
}

// Why a token isn't in a file, or null when it is.
function leftOutReason({ type, value, filled, missing }, notInFormat) {
  if (!canEdit(type)) return "It has no token type. Give it one in the naming builder.";
  if (notInFormat.has(type)) return `${type} isn’t a type in the Design Tokens format.`;
  if (filled) return null;
  if (value === undefined) return "It has no value.";
  if (missing.length) return `It still needs ${listText(missing.map(inWords))}.`;
  return `Its value doesn’t suit a ${type}.`;
}

// What is wrong with a token that would make a broken file. In one that is
// left out, a sub-value waiting for another token's value breaks nothing.
function exportProblems(t, inFile, leftOut) {
  const found = t.errors.map((e) => [e.path, e.message]);
  if (inFile) {
    t.waiting.forEach((w) => found.push([w.path, `Leads to ${w.target}, which has no value.`]));
    aliasesIn(t.value).forEach(({ path, target }) => {
      if (leftOut.has(target)) found.push([path, `Points to ${target}, which is left out, as ${leftOut.get(target)} isn’t a type in the Design Tokens format.`]);
    });
    if (t.path.some((part) => /[.{}]|^\$/.test(part)))
      found.push(["", "A part of a name can’t have a dot or a brace in it, or start with $. Rename it in the naming builder."]);
  }
  const messages = found.map(([path, message]) => (path ? `${sentenceStart(partWords(t.type, path))}: ${message}` : message));
  return [...new Set(messages)];
}

// Every alias in a value, as { path, target }. Calculations aren't aliases.
function aliasesIn(value, path = []) {
  if (value && typeof value === "object") return Object.keys(value).flatMap((key) => aliasesIn(value[key], [...path, key]));
  const target = aliasTarget(value);
  return target === null ? [] : [{ path: path.join("."), target }];
}

// How the file names each token: with $root at the end when the name is also
// the start of another's, since a token can't hold others. Every token counts,
// with a value or not, so a token's name in the file doesn't change as others
// are filled in.
function fileNames(tokens) {
  const prefixes = new Set(tokens.flatMap((t) => prefixesOf(t.path).slice(1)));
  return (name) => (prefixes.has(name) ? `${name}.${ROOT}` : name);
}

function placeInFile(root, path, token) {
  let node = root;
  path.slice(0, -1).forEach((part) => (node = node[part] ??= Object.create(null)));
  node[path.at(-1)] = token;
}

function fileToken(t, refer) {
  const own = { calculations: {}, keywords: {} };
  const $value = fileValue({ type: t.type }, t.value, t.resolved, [], { refer, own });
  const paths = Object.keys(own.calculations);
  const ours = {
    ...t.entry.extensions?.[EXTENSION_KEY],
    ...(paths.length && { calculation: paths[0] === "" ? own.calculations[""] : own.calculations }),
    ...own.keywords,
  };
  const $extensions = { ...t.entry.extensions, ...(Object.keys(ours).length && { [EXTENSION_KEY]: ours }) };
  return {
    $type: t.type,
    $value,
    ...(t.description && { $description: t.description }),
    ...(t.deprecated && { $deprecated: t.deprecated }),
    ...(Object.keys($extensions).length && { $extensions }),
  };
}

// A value as the format has it: aliases by the names in the file, and in place
// of a calculation, what it works out to. resolved is the value with raw
// values throughout. The CSS and keywords left out of it are noted in own.
function fileValue(spec, value, resolved, path, { refer, own }) {
  const target = canAlias(spec) ? aliasTarget(value) : null;
  if (target !== null) return `{${refer(target)}}`;
  if (isCalculation(spec, value)) {
    own.calculations[path.join(".")] = value.replace(/\{([^{}]*)\}/g, (_, name) => `{${refer(name)}}`);
    return resolved;
  }
  if (spec.type === "color") return withHex(value);
  const part = (sub, key) => fileValue(sub, value[key], resolved[key], [...path, key], { refer, own });
  if (isList(spec.type, value)) return value.map((_, i) => part(itemSpec(spec.type), i));
  const specs = isValueObject(value) && subValues(spec.type, value);
  if (!specs) return value;
  const out = {};
  Object.keys(specs).forEach((key) => {
    if (value[key] === undefined) return;
    if (spec.type === "typography" && TYPOGRAPHY_KEYWORDS.includes(key)) own.keywords[key] = value[key];
    else out[key] = part(specs[key], key);
  });
  return out;
}

/* Reading */
// A file's tokens, as { tokens, notes } or { error }. A token is { name, type,
// raw, description, deprecated, extensions }, by the project's names, without
// $root. Its type and deprecation can come from a group it is in, and the type
// of an alias from the token it points to. notes are { name, reason } for what
// can't be read.
function readTokensFile(data) {
  if (isValueObject(data) && "version" in data && ("tiers" in data || "categories" in data))
    return { error: "This is a project file, not a tokens.json file. To open it, choose Import → Project file." };
  const tokens = [];
  const notes = [];
  const walk = (node, path, type, deprecated) => {
    const name = path.join(".");
    const note = (reason) => notes.push({ name: name || "The file", reason });
    if (!isValueObject(node)) return note("It isn’t a token or a group.");
    if (typeof node.$type === "string") type = node.$type;
    if (node.$deprecated !== undefined) deprecated = readDeprecated(node.$deprecated);
    if (Object.hasOwn(node, "$value")) {
      const { $value: raw, $description: description, $extensions: extensions } = node;
      tokens.push({ name, type, raw, description: textOf(description).trim(), deprecated, extensions: isValueObject(extensions) ? extensions : {} });
    } else if ("$ref" in node) note(USES_REF);
    if ("$extends" in node) note("It takes tokens from another group with $extends, which aren’t imported.");
    Object.keys(node).forEach((key) => {
      if (key === ROOT) walk(node[key], path, type, deprecated);
      else if (!key.startsWith("$")) walk(node[key], [...path, key], type, deprecated);
    });
  };
  if (isValueObject(data)) walk(data, [], undefined, null);
  if (!tokens.length) return { error: "There are no design tokens in this file." };
  const byName = new Map(tokens.map((t) => [t.name, t]));
  tokens.forEach((t) => {
    const followed = new Set();
    for (let next = t; next && !followed.has(next); next = byName.get(aliasTarget(withoutRoot(next.raw)))) {
      followed.add(next);
      if (next.type) t.type = next.type;
      if (t.type) break;
    }
  });
  return { tokens, notes };
}

const USES_REF = "It uses $ref, which can’t be imported.";

// $deprecated as the reason, true when it gives none, false when it says it
// isn't, or null.
const readDeprecated = (v) => (typeof v === "string" ? v.trim() || true : typeof v === "boolean" ? v : null);

// An alias or a calculation from a file, by the project's names.
const withoutRoot = (text) => (typeof text === "string" ? text.replace(/\{([^{}]*)\.\$root\}/g, "{$1}") : text);

// Reads a value from a file for a token of the project. Returns { value, unused },
// with no value when the file has none, or { error }. unused is what the
// extension has that the value has no place for, in words.
function valueFromFile({ raw, extensions }, { type, tier }) {
  const ours = isValueObject(extensions[EXTENSION_KEY]) ? extensions[EXTENSION_KEY] : {};
  const { calculation } = ours;
  const calculations = typeof calculation === "string" ? { "": calculation } : isValueObject(calculation) ? calculation : {};
  if (type === "typography" && isValueObject(raw)) {
    raw = { ...raw };
    TYPOGRAPHY_KEYWORDS.forEach((key) => ours[key] !== undefined && (raw[key] = ours[key]));
  }
  const used = new Set();
  const read = readFileValue({ type }, raw, [], { type, tier, calculations, used });
  if (read.error) return read;
  const unused = TYPOGRAPHY_KEYWORDS.filter((key) => ours[key] !== undefined && !(type === "typography" && isValueObject(raw))).map(inWords);
  if (Object.keys(calculations).some((path) => !used.has(path))) unused.push("calculation");
  return { value: tidyValue(type, read.value), unused };
}

function readFileValue(spec, raw, path, file) {
  const where = path.join(".");
  const its = path.length ? `Its ${partWords(file.type, where)}` : "Its value";
  const invalid = { error: `${its} isn’t a valid ${spec.type}.` };
  const cantHold = (what) => ({ error: `${its} is a ${what}, which Tier 2 can’t hold.` });
  if (Object.hasOwn(file.calculations, where)) {
    file.used.add(where);
    if (!canCalculate(spec)) return { error: `${its} is a calculation. ${CANT_CALCULATE}` };
    const { value, error } = readField(spec, withoutRoot(file.calculations[where]), undefined, file.tier);
    if (!isCalculation(spec, value))
      return { error: `Its calculation can’t be read. ${error || (spec.type === "color" ? SUPPORTED : "It isn’t CSS math on other tokens.")}` };
    return { value };
  }
  if (raw === undefined || raw === null || raw === "") return { value: undefined };
  if (isValueObject(raw) && "$ref" in raw) return { error: USES_REF };
  const text = withoutRoot(raw);
  if (aliasTarget(text) !== null || isCalculation(spec, text)) {
    const read = readField(spec, text, undefined, file.tier);
    return read.error ? { error: `${its} can’t be used. ${read.error}` } : read;
  }
  if (Object.hasOwn(LISTS, spec.type) && Array.isArray(raw)) return readFileList(spec, raw, path, file);
  if (spec.type === "gradient") return invalid;
  const isDashPattern = spec.type === "strokeStyle" && isValueObject(raw);
  if (isDashPattern && !canBeDashPattern(file.tier)) return cantHold("custom dash pattern");
  if (isDashPattern || !SIMPLE_TYPES[spec.type]) {
    if (!isValueObject(raw)) return invalid;
    const specs = SUB_VALUES[spec.type];
    const unknown = Object.keys(raw).find((key) => !Object.hasOwn(specs, key));
    if (unknown) return { error: `${its} has “${unknown}”, which a ${file.type} can’t have here.` };
    const value = {};
    for (const key of Object.keys(specs)) {
      const part = readFileValue(specs[key], raw[key], [...path, key], file);
      if (part.error) return part;
      if (part.value !== undefined) value[key] = part.value;
    }
    return { value: Object.keys(value).length || isListItem(spec.type) ? value : undefined };
  }
  if (!canBeRaw(spec, file.tier)) return cantHold(`raw ${spec.type}`);
  const value = readFileRaw(spec, raw);
  return value === undefined ? invalid : { value };
}

function readFileList(spec, raw, path, file) {
  const { name } = LISTS[spec.type];
  if (raw.some((item) => aliasTarget(item) !== null))
    return { error: `One of its ${name}s is only an alias. A list of ${name}s can’t hold one here.` };
  const items = raw.map((item, i) => readFileValue(itemSpec(spec.type), item ?? {}, [...path, String(i)], file));
  const wrong = items.find((item) => item.error);
  return wrong || { value: items.length ? items.map((item) => item.value ?? {}) : undefined };
}

// A raw value from a file as it is kept, or undefined when it isn't one of this
// type. Text is read as if it was typed, so a file with hex colors or "16px"
// from before 2025.10 works too.
function readFileRaw(spec, raw) {
  if (spec.type === "color" && typeof raw !== "string") {
    if (!isValueObject(raw)) return undefined;
    const { colorSpace, components, alpha } = raw;
    const color = { colorSpace, components, ...(alpha !== undefined && { alpha }) };
    return isColor(color) ? withHex(color) : undefined;
  }
  const text = typeof raw === "string" ? raw : SIMPLE_TYPES[spec.type].text(raw);
  if (!text.trim() || (spec.type === "strokeStyle" && text === CUSTOM_STROKE)) return undefined;
  return readRaw(spec, text).value;
}

// What an import of a tokens.json file, already parsed, would do, without doing
// it. Returns { error } when it isn't one. Otherwise:
//   changes    the tokens that would change, as { tier, name, type, parts,
//              replaces, missing }. parts are { kind, from, to, replaces },
//              where kind is value, description, deprecated or extensions and
//              from and to are text to show. missing is what a composite value
//              would still need.
//   skipped    what isn't imported, as { name, reason }
//   unchanged  how many tokens have it all already
function previewImport(data) {
  const { entries, records, ...summary } = planImport(data);
  return summary;
}

// Imports a tokens.json file into both tiers as one undo step, and returns what
// previewImport does. Names are never made or changed.
function importTokens(data) {
  const { entries, records, ...summary } = planImport(data);
  if (summary.error || !summary.changes.length) return summary;
  const [from, to] = ["from", "to"].map((side) =>
    Object.fromEntries(
      ["tier1", "tier2"].map((tier) => {
        const pick = (map) => Object.fromEntries(Object.entries(map[tier]).map(([key, change]) => [key, change[side]]));
        return [tier, { values: pick(entries), records: pick(records) }];
      }),
    ),
  );
  SET_STEP.imported(null, copyValue(to));
  addStep({ kind: "imported", tier: null, key: summary.changes.length, from, to });
  return summary;
}

// What previewImport returns, with the entries and records that change in each
// tier, by name and prefix, as { from, to }.
function planImport(data) {
  const file = readTokensFile(data);
  if (file.error) return { error: file.error };
  const byName = new Map();
  projectTokens().forEach((t) => byName.set(t.name, [...(byName.get(t.name) || []), t]));
  const skipped = [...file.notes];
  const skip = (name, reason) => skipped.push({ name, reason });
  let items = [];
  const seen = new Set();
  file.tokens.forEach((f) => {
    const reason = seen.has(f.name) ? "The file has it twice. The first one counts." : matchProblem(f, byName.get(f.name));
    seen.add(f.name);
    if (reason) return skip(f.name, reason);
    const [token] = byName.get(f.name);
    const { value, error, unused } = valueFromFile(f, token);
    if (error) return skip(f.name, error);
    if (unused.length) skip(f.name, `Its value has no place for the ${listText(unused)} in $extensions.`);
    if (f.deprecated === false && token.deprecated) skip(f.name, "The file says it isn’t deprecated. An import doesn’t take a deprecation away.");
    items.push({ file: f, token, value });
  });
  items = withoutBrokenAliases(items, skip);

  const plan = { changes: [], skipped, unchanged: 0, entries: { tier1: {}, tier2: {} }, records: { tier1: {}, tier2: {} } };
  const deprecations = importedDeprecations(items, [...byName.values()].flat(), skip);
  items.forEach(({ file: f, token: t, value }) => {
    const { entry, parts } = importedEntry(t, f, value);
    if (parts.length) plan.entries[t.tier][t.name] = { from: Object.keys(t.entry).length ? t.entry : null, to: entry };
    const deprecation = deprecations.get(t);
    if (deprecation) {
      plan.records[t.tier][t.name] = deprecation.record;
      parts.push(deprecation.part);
    }
    if (parts.length) {
      const missing = parts[0].kind === "value" ? missingParts(t.type, value, t.tier).map(inWords) : [];
      plan.changes.push({ tier: t.tier, name: t.name, type: t.type, replaces: parts.some((p) => p.replaces), missing, parts });
    } else if (value === undefined && !f.deprecated && (!f.description || f.description === namingModel.namingPlaceholder()))
      skip(f.name, "It has no value in the file.");
    else plan.unchanged++;
  });
  return plan;
}

// Why a token of the file can't go to the project's tokens with its name, or
// null.
function matchProblem({ type }, found = []) {
  if (!found.length) return "No token in the project has this name.";
  if (found.length > 1) return "Both tiers have a token with this name.";
  if (!canEdit(found[0].type)) return "It has no token type in the project.";
  if (!type) return "The file doesn’t give its type.";
  return type === found[0].type ? null : `It’s a ${type} in the file, but a ${found[0].type} in the project.`;
}

// Leaves out the items whose alias or calculation can't lead to a value, or
// goes in a circle, once everything else is imported. Leaving one out can
// break another that uses it, so it looks again until none is broken.
function withoutBrokenAliases(items, skip) {
  const scope = tokenScope();
  const isNew = ({ token, value }) => value !== undefined && !sameContent(token.value, value);
  const put = ({ token }, value) => scope[token.tier].set(token.name, { type: token.type, value });
  items.filter(isNew).forEach((item) => put(item, item.value));
  for (;;) {
    const problems = new Map();
    items.filter((item) => isNew(item) && usesTokens({ type: item.token.type }, item.value)).forEach((item) => {
      const { type, name, tier } = item.token;
      const { errors } = resolveValue({ type }, item.value, trailFrom(name, tier), scope, tier);
      const own = errors.find((e) => !e.via || e.own);
      if (own) problems.set(item, own.path ? `${sentenceStart(partWords(type, own.path))}: ${own.message}` : own.message);
    });
    if (!problems.size) return items;
    problems.forEach((reason, item) => {
      skip(item.token.name, reason);
      put(item, item.token.value);
    });
    items = items.filter((item) => !problems.has(item));
  }
}

// A token's entry with what the file has for it, and what that changes. What
// the file leaves out stays. A description the token already shows, from its
// record, isn't written on it again.
function importedEntry(t, { description, extensions }, value) {
  const parts = [];
  const entry = { ...t.entry };
  if (value !== undefined && !sameContent(t.value, value)) {
    entry.value = value;
    parts.push({ kind: "value", from: valueText(t.type, t.value), to: valueText(t.type, value), replaces: t.value !== undefined });
  }
  if (description && description !== t.description && description !== namingModel.namingPlaceholder()) {
    entry.description = description;
    parts.push({ kind: "description", from: t.ownDescription, to: description, replaces: !!t.ownDescription });
  }
  const others = { ...t.entry.extensions, ...unreadExtensions(extensions) };
  if (!sameContent(others, t.entry.extensions || {})) {
    entry.extensions = others;
    const replaces = Object.keys(t.entry.extensions || {}).some((key) => !sameContent(others[key], t.entry.extensions[key]));
    parts.push({ kind: "extensions", from: "", to: Object.keys(unreadExtensions(extensions)).join(", "), replaces });
  }
  return { entry: entryToStore(entry, t.type), parts };
}

// A token's $extensions without what the import reads from them.
function unreadExtensions({ [EXTENSION_KEY]: ours, ...others }) {
  if (!isValueObject(ours)) return ours === undefined ? others : { ...others, [EXTENSION_KEY]: ours };
  const rest = Object.fromEntries(Object.entries(ours).filter(([key]) => key !== "calculation" && !TYPOGRAPHY_KEYWORDS.includes(key)));
  return Object.keys(rest).length ? { ...others, [EXTENSION_KEY]: rest } : others;
}

// The records an import's deprecations make, by token, as { record: { from, to },
// part }. Each deprecated token that doesn't show the same already gets its own
// record, starting from the one that covers it now, so that its other answers
// stay. A record also covers the longer names that start with its token's, so
// one that would deprecate those as well isn't made.
function importedDeprecations(items, tokens, skip) {
  const found = new Map();
  for (const tier of ["tier1", "tier2"]) {
    const records = namingModel.withTier(tier, namingModel.recordEntries);
    const wanted = items
      .filter(({ token: t, file: f }) => t.tier === tier && f.deprecated && t.deprecated !== f.deprecated && !(t.deprecated && f.deprecated === true))
      .sort((a, b) => b.token.path.length - a.token.path.length);
    const after = { ...records };
    wanted.forEach(({ token }) => (after[token.name] = {}));
    wanted.forEach(({ token: t, file: f }) => {
      const others = tokens.filter((x) => x.tier === tier && x.name !== t.name && recordPrefix(x.path, after) === t.name).length;
      if (others) {
        if (!Object.hasOwn(records, t.name)) delete after[t.name];
        const longer = `${others} other token${others === 1 ? "" : "s"} with a longer name`;
        return skip(t.name, `Its deprecation wasn’t imported, as a record for it would also deprecate ${longer}.`);
      }
      const now = readRecord(records[t.covering]);
      const to = recordToStore({ ...now, status: "deprecated", reason: f.deprecated === true ? "" : f.deprecated });
      const text = (d) => (d === true ? "Deprecated" : d ? `Deprecated: ${d}` : "");
      const replaces = !!t.deprecated || Object.hasOwn(records, t.name);
      found.set(t, {
        record: { from: records[t.name] ?? null, to },
        part: { kind: "deprecated", from: text(t.deprecated) || (replaces ? sentenceStart(now.status) : ""), to: text(f.deprecated), replaces },
      });
    });
  }
  return found;
}

/* ── The CSS file ──────────────────────────────────── */
// Both tiers' tokens as custom properties, all at :root. docs/tokens-css.md
// describes it for developers.

// The parts of typography that CSS's font has no place for, with how the
// property each one gets of its own ends.
const NOT_IN_FONT = { letterSpacing: "letter-spacing", textTransform: "text-transform", textDecoration: "text-decoration" };

// The file, as { css, count, skipped, notes, extras, extrasNote, problems }.
// count is how many tokens are in it. notes are the tokens that CSS can't hold
// exactly, as { tier, name, reason }, and extras the typography tokens with
// properties for what font can't hold, as { tier, name, properties }.
// extrasNote says what those are for, as extrasMessage has it. The rest is as
// in exportTokens. What stops tokens.json stops it too, apart from what is only
// about types the format doesn't have.
function exportCss() {
  const { written, skipped, problems } = tokensToExport(projectTokens());
  problems.push(...cssNameClashes(written), ...extraClashes(written));
  if (problems.length || !written.length) return { css: null, count: 0, skipped, notes: [], extras: [], extrasNote: null, problems };
  const properties = new Map(written.map((t) => [t.name, cssName(t.path)]));
  const nameOf = (name) => properties.get(name);
  const notes = written
    .filter((t) => isDashPattern(t, t.value) || (t.type === "border" && isDashPattern(SUB_VALUES.border.style, t.value.style)))
    .map(({ tier, name }) => ({ tier, name, reason: "Its custom dash pattern is written as dashed, as CSS has none." }));
  const extras = written
    .map((t) => ({ tier: t.tier, name: t.name, properties: extraParts(t).map((key) => extraProperty(nameOf(t.name), key)) }))
    .filter((t) => t.properties.length);
  const css = `${cssHeader(namingModel.serializeNames().projectTitle, namingModel.projectSettings().projectVersion)}:root {\n${cssSections(written, nameOf)}}\n`;
  return { css, count: written.length, skipped, notes, extras, extrasNote: extrasMessage(written, nameOf), problems };
}

// What to do with the extra typography properties, as { title, text }, or null
// when there are none. text is a list of plain text and { code } in turn. Its
// example is the first typography token with the most of them.
function extrasMessage(tokens, nameOf) {
  const styles = tokens.map((t) => ({ name: nameOf(t.name), parts: extraParts(t) })).filter((s) => s.parts.length);
  if (!styles.length) return null;
  const one = styles.length === 1;
  const most = Math.max(...styles.map((s) => s.parts.length));
  const example = styles.find((s) => s.parts.length === most);
  const names = [example.name, ...example.parts.map((key) => extraProperty(example.name, key))];
  const missing = Object.keys(NOT_IN_FONT).filter((key) => styles.some((s) => s.parts.includes(key)));
  const use = most === 1 ? (one ? "both " : "both, such as ") : one ? "all of " : "all of a style’s properties, such as ";
  return {
    title: `${countOf(styles.length, "text style")} ${one ? "needs" : "need"} ${most === 1 ? "a second property" : "extra properties"}.`,
    text: [
      "CSS’s ",
      { code: "font" },
      ` can’t include ${listText(missing.map(inWords), "or")}, so use ${use}`,
      ...names.flatMap((code, i) => [...(i ? [i === names.length - 1 ? " and " : ", "] : []), { code }]),
      ".",
    ],
  };
}

// The parts of a typography token that get a property of their own: those that
// are set, in the token itself or in the one an alias leads to.
const extraParts = ({ type, resolved }) =>
  type === "typography" ? Object.keys(NOT_IN_FONT).filter((key) => resolved?.[key] !== undefined) : [];

const extraProperty = (property, key) => `${property}-${NOT_IN_FONT[key]}`;

// Extra typography properties that a token in either tier already has as its
// own.
function extraClashes(tokens) {
  const byProperty = new Map(tokens.map((t) => [cssName(t.path), t]));
  return tokens.flatMap((t) =>
    extraParts(t).flatMap((key) => {
      const property = extraProperty(cssName(t.path), key);
      const other = byProperty.get(property);
      if (!other) return [];
      const message = `Its ${inWords(key)} needs a property of its own, ${property}, which is also the CSS name of ${other.name}. Rename one in the naming builder.`;
      return [{ tier: t.tier, name: t.name, message }];
    }),
  );
}

// Tokens in different categories of a tier that would be one property: their
// names differ only in dots and dashes, or a file has two categories with one
// name. The naming model finds the rest: names shared by both tiers, or in one
// category.
function cssNameClashes(tokens) {
  const first = new Map();
  const found = [];
  tokens.forEach((t) => {
    const property = cssName(t.path);
    const key = trailKey(t.tier, property);
    const other = first.get(key);
    if (!other) first.set(key, t);
    else if (other.name === t.name)
      found.push({ tier: t.tier, name: t.name, message: "This is the name of more than one token. Rename one in the naming builder." });
    else if (other.category !== t.category)
      found.push({ tier: t.tier, name: t.name, message: `Has the same CSS name as ${other.name}: ${property}. Rename one in the naming builder.` });
  });
  return found;
}

const cssHeader = (title, version) => `/*
 * ${inComment(title)}${version && `\n * Version ${inComment(version)}`}
 * Design tokens as CSS custom properties, from the Token Value Builder.
 *
 * To change one, declare it again in a file that loads after this one. At
 * :root, or with data-theme on <html>, everything that uses it changes too. On
 * one section of a page, also declare again the tokens that use it.
 */
`;

const TIER_HEADINGS = { tier1: "Tier 1 (primitive)", tier2: "Tier 2 (semantic)" };

// The declarations, under a heading for each tier and each category in it.
function cssSections(tokens, nameOf) {
  let out = "";
  ["tier1", "tier2"].forEach((tier) => {
    const inTier = tokens.filter((t) => t.tier === tier);
    if (!inTier.length) return;
    out += `${out && "\n"}  /* ===== ${TIER_HEADINGS[tier]} ===== */\n`;
    inTier.forEach((t, i) => {
      if (t.category !== inTier[i - 1]?.category) out += `\n  /* ${inComment(t.category)} */\n`;
      out += cssDeclaration(t, nameOf);
    });
  });
  return out;
}

function cssDeclaration(t, nameOf) {
  const { name, type, value, resolved, deprecated } = t;
  // deprecated is null, true or a reason, as projectTokens has it.
  const reason = typeof deprecated === "string" ? `: ${inComment(deprecated)}` : "";
  const before = deprecated ? `  /* Deprecated${reason} */\n` : "";
  const after = type === "fontWeight" && Object.hasOwn(FONT_WEIGHT_NUMBERS, value) ? ` /* ${value} */` : "";
  return `${before}  ${nameOf(name)}: ${cssValue({ type }, value, nameOf, resolved)};${after}\n${extraDeclarations(t, nameOf)}`;
}

// The properties for what font can't hold. A token that is an alias has an
// alias to each of its target's.
function extraDeclarations(t, nameOf) {
  const keys = extraParts(t);
  if (!keys.length) return "";
  const target = aliasTarget(t.value);
  const lines = keys.map((key) => {
    const value =
      target === null ? cssValue(SUB_VALUES.typography[key], t.value[key], nameOf) : `var(${extraProperty(nameOf(target), key)})`;
    return `  ${extraProperty(nameOf(t.name), key)}: ${value};\n`;
  });
  return `  /* Parts of ${inComment(t.name)} that font can't hold */\n${lines.join("")}`;
}

// Text from the project on one line of a comment, which it can't end.
const inComment = (text) => text.trim().replace(/\s+/g, " ").replaceAll("*/", "* /");

// Characters that a backslash alone can't escape.
const CONTROLS = /[\0-\x1f\x7f]/g;
const hexEscape = (c) => `\\${c.codePointAt(0).toString(16)} `;

// What CSS doesn't allow in a name as it is, from CSS Syntax 3. A name after --
// can start with anything.
const NOT_IN_CSS_NAME =
  /[^\w\-\u00b7\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u037d\u037f-\u1fff\u200c\u200d\u203f\u2040\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd\u{10000}-\u{10ffff}]/gu;

// The custom property for a token's path, with dashes between its parts.
const cssName = (path) => `--${path.join("-").replace(NOT_IN_CSS_NAME, (c) => (c.search(CONTROLS) < 0 ? `\\${c}` : hexEscape(c)))}`;

// Text in quotes, which it can't end.
const cssString = (text) => `"${text.replace(/["\\]/g, "\\$&").replace(CONTROLS, hexEscape)}"`;

// A font family's name, in quotes only when it isn't a row of CSS identifiers.
// A generic family is always one, so it never has them.
const CSS_IDENTIFIERS = /^-?[a-z_][\w-]*( -?[a-z_][\w-]*)*$/i;
const RESERVED_IN_CSS = /(^| )(inherit|initial|unset|revert|revert-layer|default)( |$)/i;
const cssFamily = (name) => (CSS_IDENTIFIERS.test(name) && !RESERVED_IN_CSS.test(name) ? name : cssString(name));

// How a raw value is written, for the types whose CSS isn't the text that is
// typed for them.
const CSS_RAW = {
  color: colorMath.cssFileColor,
  fontFamily: (v) => [v].flat().map(cssFamily).join(", "),
  fontWeight: (v) => String(FONT_WEIGHT_NUMBERS[v] ?? v),
  cubicBezier: (v) => `cubic-bezier(${v.join(", ")})`,
  link: (v) => `url(${cssString(v)})`,
  string: cssString,
};

// How a composite value is written. part gives one of them as CSS, by
// its key; value is as saved, and resolved has raw values throughout.
const CSS_COMPOSITE = {
  border: (part) => ["width", "style", "color"].map(part).join(" "),
  transition: (part) => ["duration", "timingFunction", "delay"].map(part).join(" "),
  typography: (part, value) =>
    `${value.fontStyle === undefined ? "normal" : part("fontStyle")} ${part("fontWeight")} ${part("fontSize")}/${part("lineHeight")} ${part("fontFamily")}`,
  // CSS has inset as a word or not at all, so an alias can't stand for it.
  shadowLayer: (part, value, resolved) =>
    (resolved.inset === true ? "inset " : "") + ["offsetX", "offsetY", "blur", "spread", "color"].map(part).join(" "),
  gradientStop: (part, { position }) =>
    `${part("color")} ${typeof position === "number" ? `${numText(position * 100)}%` : `calc(${part("position")} * 100%)`}`,
};
CSS_COMPOSITE.shadow = CSS_COMPOSITE.shadowLayer;

// One value, or one part of a composite value, as CSS: an alias as the var() of
// the token it names, a calculation with a var() for each of its tokens, and
// otherwise the value itself. spec is its type, as in SUB_VALUES, and nameOf
// gives a token's custom property. resolved is the value with raw values
// throughout, which only a composite value needs. The value must be whole, as
// isFilled has it.
function cssValue(spec, value, nameOf, resolved) {
  const target = canAlias(spec) ? aliasTarget(value) : null;
  if (target !== null) return `var(${nameOf(target)})`;
  if (isCalculation(spec, value)) {
    // Written again from what was read, as CSS from a file can lack the spaces
    // CSS needs.
    const css = spec.type === "color" ? calculationText(readCalculation(value)) : calcMath.write(calcMath.read(value).root);
    return css.replace(/\{([^{}]*)\}/g, (_, name) => `var(${nameOf(name)})`);
  }
  if (isDashPattern(spec, value)) return "dashed"; // CSS has no dash patterns
  if (isList(spec.type, value))
    return value.map((item, i) => cssValue(itemSpec(spec.type), item, nameOf, resolved[i])).join(", ");
  const part = (key) => cssValue(SUB_VALUES[spec.type][key], value[key], nameOf);
  if (CSS_COMPOSITE[spec.type]) return CSS_COMPOSITE[spec.type](part, value, resolved);
  return (CSS_RAW[spec.type] ?? SIMPLE_TYPES[spec.type].text)(value);
}

/* ── Token documents ───────────────────────────────── */
// A decision record written out for the tokens that share a document, as
// Markdown to save and as HTML to print. What a document says and its order are
// in documentBlocks, for both. docs/token-documents.md describes the files.

// The axes that tokens in one document can differ by. A Tier 2 size is a token
// of its own, so its scale isn't one.
const SHARED_AXES = { tier1: ["state", "scale"], tier2: ["state"] };

// The current tier's tokens, each once, as tokensByCategory has them, with
// category, its name; state, or null; and axes, the name of the axis each part
// of the path is on.
function tokensWithAxes() {
  const axisNames = new Map(namingModel.serializeTier().axes.map((a) => [a.id, a.name]));
  const axes = new Map();
  namingModel.tokenPreview().forEach((c) =>
    c.tokens.forEach(({ name, parts }) => axes.has(name) || axes.set(name, parts.map((p) => axisNames.get(p.axisId) ?? p.axisId))),
  );
  const states = new Map(namedTokens().map((t) => [t.name, t.state]));
  const byName = new Map();
  tokensByCategory().forEach((c) =>
    c.tokens.forEach((t) => byName.has(t.name) || byName.set(t.name, { ...t, category: c.name, state: states.get(t.name), axes: axes.get(t.name) })),
  );
  return [...byName.values()];
}

// The part of a token's name on an axis, or undefined.
const partOn = (t, axis) => t.path[t.axes.indexOf(axis)];
const nameWithout = (t, axes) => t.path.filter((_, i) => !axes.includes(t.axes[i])).join(".");

// Every document in the current tier, in the order of their first tokens, each
// as { title, name, filename, prefix, tokens }, where name is the file name
// without .md. Its tokens are the ones that the
// record on prefix covers whose names are the same without the axes a document
// can share.
// The title leaves out only the axes they do differ by, so a state with its own
// record has its full name. Where the state isn't last in a name, that can be
// the title of a document with a longer prefix too. That one keeps it, and this
// one has the full name of its first token.
function documentsInTier(tokens) {
  const records = namingModel.recordEntries();
  const shared = SHARED_AXES[namingModel.currentTier()];
  const documents = new Map();
  tokens.forEach((t) => {
    const prefix = recordPrefix(t.path, records);
    if (prefix === null) return;
    const key = JSON.stringify([prefix, nameWithout(t, shared)]);
    if (!documents.has(key)) documents.set(key, { prefix, tokens: [] });
    documents.get(key).tokens.push(t);
  });
  const taken = new Set();
  [...documents.values()]
    .sort((x, y) => y.prefix.length - x.prefix.length)
    .forEach((d) => {
      const differ = shared.filter((axis) => new Set(d.tokens.map((t) => partOn(t, axis))).size > 1);
      const title = nameWithout(d.tokens[0], differ);
      d.title = taken.has(title) ? d.tokens[0].name : title;
      taken.add(d.title);
    });
  const list = [...documents.values()];
  const filenames = withoutRepeats(list.map((d) => filenameText(d.title)), sameFilename);
  return list.map((d, i) => ({ ...d, name: filenames[i], filename: `${filenames[i]}.md` }));
}

// The names, with a number after each one that is the same as another before
// it, by what sameAs makes of it. No number makes a name that is in the list.
function withoutRepeats(names, sameAs = (name) => name) {
  const listed = new Set(names.map(sameAs));
  const taken = new Set();
  return names.map((name) => {
    let own = name;
    for (let n = 2; taken.has(sameAs(own)) || (own !== name && listed.has(sameAs(own))); n++) own = `${name}-${n}`;
    taken.add(sameAs(own));
    return own;
  });
}

const NO_DOCUMENT = "No decision record covers this token yet, so it has no document.";

// The document for a token of the current tier as a Markdown file, as {
// markdown, filename, title, count }, where count is how many tokens are in it.
// Without a record, markdown is null and reason says why. Returns null when the
// tier has no such token.
function exportTokenDocument(name) {
  const tokens = tokensWithAxes();
  if (!tokens.some((t) => t.name === name)) return null;
  const found = documentOf(name, tokens);
  if (!found) return { markdown: null, reason: NO_DOCUMENT };
  const { title, filename } = found;
  return { markdown: documentMarkdown(documentContent(found)), filename, title, count: found.tokens.length };
}

// Every document in both tiers, as {
//   count          how many there are
//   files          one for each, as { path, text }, with a folder for each tier
//   markdown       all of them as one file, or null when there are none
//   unfinished     the records in them with something not written yet, as
//                  { tier, name, token, reason }: the record's prefix, and a
//                  token it covers
//   leftOut        the records in none, the same way; token is null when no
//                  token name starts with the prefix
//   withoutRecord  how many tokens no record covers }
function exportAllDocuments() {
  const tiers = documentsByTier();
  const documents = tiers.flatMap((t) => t.documents);
  return {
    count: documents.length,
    files: documents.map((d) => ({ path: `${TIER_FOLDERS[d.tier]}/${d.filename}`, text: documentMarkdown(d) })),
    markdown: documents.length ? allDocumentsMarkdown(tiers) : null,
    unfinished: tiers.flatMap((t) => t.unfinished),
    leftOut: tiers.flatMap((t) => t.leftOut),
    withoutRecord: tiers.reduce((sum, t) => sum + t.withoutRecord, 0),
  };
}

const documentOf = (tokenName, tokens) => documentsInTier(tokens).find((d) => d.tokens.some((t) => t.name === tokenName));

// The document for a token of the current tier to print, as { html, name },
// where name is its file name without an extension. Null when it has none.
function tokenDocumentHtml(name) {
  const found = documentOf(name, tokensWithAxes());
  return found ? { html: documentHtmlPage(documentContent(found)), name: found.name } : null;
}

const TIER_FOLDERS = { tier1: "tier-1", tier2: "tier-2" };

// Each tier as { tier, documents, unfinished, leftOut, withoutRecord }:
// documents as documentContent has them, and the rest as in exportAllDocuments.
// Which tokens use each one is worked out once, as that reads both tiers.
function documentsByTier() {
  const users = tokenUsers(tokenScope());
  return ["tier1", "tier2"].map((tier) =>
    namingModel.withTier(tier, () => {
      const tokens = tokensWithAxes();
      const documents = documentsInTier(tokens).map((d) => documentContent(d, users));
      return {
        tier,
        documents,
        unfinished: unfinishedRecords(tier, documents),
        leftOut: recordsLeftOut(tier, tokens, documents),
        withoutRecord: tokens.filter((t) => t.recordStatus === null).length,
      };
    }),
  );
}

const isWritten = (text) => markdownText(text) !== "";

// The records that a document says "Not written yet" for.
function unfinishedRecords(tier, documents) {
  const byPrefix = new Map();
  documents.forEach((d) => byPrefix.has(d.prefix) || byPrefix.set(d.prefix, d));
  return [...byPrefix.values()].flatMap(({ prefix, record, tokens }) => {
    const missing = [
      ...(isWritten(record.what) ? [] : ["What"]),
      ...(isWritten(record.why) ? [] : ["Why"]),
      ...(record.status === "deprecated" && !isWritten(record.reason) ? ["the reason it is deprecated"] : []),
    ];
    if (!missing.length) return [];
    const reason = `${sentenceStart(listText(missing))} ${missing.length === 1 ? "isn’t" : "aren’t"} written.`;
    return [{ tier, name: prefix, token: tokens[0].name, reason }];
  });
}

// The current tier's records that are in no document: the unattached ones, and
// those whose tokens all have a longer prefix with its own record.
function recordsLeftOut(tier, tokens, documents) {
  const used = new Set(documents.map((d) => d.prefix));
  const covered = Object.keys(namingModel.recordEntries()).flatMap((prefix) => {
    const under = tokens.find((t) => prefixesOf(t.path).includes(prefix));
    return used.has(prefix) || !under ? [] : [{ tier, name: prefix, token: under.name, reason: ALL_COVERED }];
  });
  const reason = `Unattached: no ${tier === "tier1" ? "Tier 1" : "Tier 2"} token name starts with it.`;
  return [...unattachedList().records.map((r) => ({ tier, name: r.prefix, token: null, reason })), ...covered];
}

const ALL_COVERED = "Longer name prefixes have their own records, which cover all its tokens.";

// What a document says, apart from how it is written: everything
// documentsInTier has for it, the tier, the token types, the project's
// version or "", the record as readRecord has it, who with what the tier fills
// in, each state its tokens have, as stateMeaning has it, and users, as
// tokenUsers has it.
function documentContent(found, users = tokenUsers(tokenScope())) {
  const tier = namingModel.currentTier();
  const record = readRecord(namingModel.recordEntries()[found.prefix]);
  const states = new Set(found.tokens.map((t) => t.state).filter(Boolean));
  return {
    ...found,
    tier,
    types: [...new Set(found.tokens.map((t) => t.type).filter(Boolean))],
    version: namingModel.projectSettings().projectVersion,
    record,
    who: record.answers.who ?? whoFilledIn(tier),
    states: [...states].map(stateMeaning),
    users,
  };
}

// The structured details at the top of the file, in order, as YAML. One with
// nothing to say is left out.
const DOCUMENT_DETAILS = {
  title: (d) => yamlText(d.title),
  tier: (d) => (d.tier === "tier1" ? "1" : "2"),
  type: (d) => d.types.join(", "),
  status: (d) => d.record.status,
  version: (d) => d.version && yamlText(d.version),
  tokens: (d) => String(d.tokens.length),
  reason: (d) => d.record.status === "deprecated" && d.record.reason && yamlText(d.record.reason),
};

const WHO_TEXT = {
  designers: "Designers",
  engineers: "Engineers",
  both: "Designers and engineers",
  internal: `Internal only. ${INTERNAL_HINT}`,
};
const NOT_WRITTEN = "Not written yet";

const documentMarkdown = (d) => markdownFile(DOCUMENT_DETAILS, d, [AS_MARKDOWN.heading(1, d.title), ...documentBlocks(AS_MARKDOWN, d, 2)]);

const documentHtmlPage = (d) => htmlPage([AS_HTML.heading(1, d.title), documentDetailsHtml(d), ...documentBlocks(AS_HTML, d, 2)]);
const htmlPage = (blocks) => `<section class="page">\n${blocks.join("\n")}\n</section>`;

// What the Markdown has only in its YAML, as text.
const detailsHtml = (details) => `<p class="details">${details.filter(Boolean).map(htmlInline).join(" · ")}</p>`;
const versionText = (version) => version && `Version ${version}`;
const documentDetailsHtml = (d) =>
  detailsHtml([TIER_HEADINGS[d.tier], d.types.join(", "), versionText(d.version), countOf(d.tokens.length, "token")]);
const projectDetailsHtml = ({ version, documents }) =>
  detailsHtml([versionText(version), countOf(documents.length, "document"), countOf(tokensIn(documents), "token")]);

// A file with its details, as DOCUMENT_DETAILS has them, and then the blocks.
function markdownFile(details, about, blocks) {
  const lines = Object.entries(details)
    .map(([key, read]) => [key, read(about)])
    .filter(([, text]) => text)
    .map(([key, text]) => `${key}: ${text}\n`);
  return `---\n${lines.join("")}---\n\n${blocks.join("\n\n")}\n`;
}

// What comes after a document's title, with its headings at this level. as is
// AS_MARKDOWN or AS_HTML.
function documentBlocks(as, d, level) {
  const { record } = d;
  const heading = (text) => as.heading(level, text);
  const written = (text, start) => (isWritten(text) ? as.text(text, start) : as.block(as.emphasis(NOT_WRITTEN), start));
  const where = record.answers.where ?? { scope: "global" };
  return [
    as.block(STATUS_NAMES[record.status], as.label("Status")),
    ...(record.status === "deprecated" ? [written(record.reason, as.label("Reason"))] : []),
    heading("What"),
    written(record.what),
    heading("Why"),
    written(record.why),
    heading("Who"),
    as.block(WHO_TEXT[d.who]),
    heading("Where"),
    where.detail ? as.text(where.detail, `${WHERE_NAMES[where.scope]}: `) : as.block(WHERE_NAMES[where.scope]),
    heading("When"),
    ...whenBlocks(as, d),
    heading("How"),
    ...(record.answers.how ? [as.text(record.answers.how)] : []),
    tokenTable(as, d),
    heading("Systems checks"),
    as.checklist(SYSTEMS_CHECKS.map((text, i) => [record.checks[i], record.checks[i] ? text : as.label("Not ticked") + text])),
  ];
}

// The structured details at the top of the file with every document, like
// DOCUMENT_DETAILS.
const ALL_DOCUMENTS_DETAILS = {
  title: (p) => yamlText(p.title),
  version: (p) => p.version && yamlText(p.version),
  documents: (p) => String(p.documents.length),
  tokens: (p) => String(tokensIn(p.documents)),
};
const tokensIn = (documents) => documents.reduce((sum, d) => sum + d.tokens.length, 0);

// Every document in one file, by tier and category, after a contents list with
// a link to each. The links lead to anchors of their own, as sites and editors
// don't agree on the ones they make from headings.
function allDocumentsMarkdown(tiers) {
  const project = projectOfDocuments(tiers);
  const parts = contentsParts(tiers);
  return markdownFile(ALL_DOCUMENTS_DETAILS, project, [
    AS_MARKDOWN.heading(1, project.title),
    AS_MARKDOWN.heading(2, "Contents"),
    parts.map((p) => `${"  ".repeat(p.depth)}- [${headingText(p.text)}](#${p.anchor})`).join("\n"),
    ...parts.flatMap((p) => partBlocks(AS_MARKDOWN, p)),
  ]);
}

// The same as HTML to print, or null when there are none. The contents list
// and each document start a page, with the tier and category above the first
// document in them.
function allDocumentsHtml() {
  const tiers = documentsByTier();
  const project = projectOfDocuments(tiers);
  if (!project.documents.length) return null;
  const parts = contentsParts(tiers);
  const contents = parts.map((p) => `<li class="depth-${p.depth}"><a href="#${p.anchor}">${breakableHtml(p.text)}</a></li>\n`);
  const pages = [
    [AS_HTML.heading(1, project.title), projectDetailsHtml(project), AS_HTML.heading(2, "Contents"), `<ul class="contents">\n${contents.join("")}</ul>`],
  ];
  let page = [];
  parts.forEach((p) => {
    page.push(...partBlocks(AS_HTML, p));
    if (!p.document) return;
    pages.push(page);
    page = [];
  });
  return pages.map(htmlPage).join("\n");
}

const projectOfDocuments = (tiers) => ({
  title: namingModel.serializeNames().projectTitle,
  version: namingModel.projectSettings().projectVersion,
  documents: tiers.flatMap((t) => t.documents),
});

// What the contents list has, in order: each tier with documents, its
// categories and their documents, as { depth, text, anchor, document }.
function contentsParts(tiers) {
  const parts = tiers.flatMap(({ tier, documents }) => {
    const byCategory = new Map();
    documents.forEach((d) => {
      const [{ category }] = d.tokens;
      byCategory.set(category, [...(byCategory.get(category) ?? []), d]);
    });
    const part = (depth, text, document) => ({ depth, text, slug: `${TIER_FOLDERS[tier]} ${depth ? text : ""}`, document });
    if (!documents.length) return [];
    return [part(0, TIER_HEADINGS[tier]), ...[...byCategory].flatMap(([name, list]) => [part(1, name), ...list.map((d) => part(2, d.title, d))])];
  });
  const anchors = withoutRepeats(parts.map((p) => p.slug.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")));
  return parts.map(({ slug, ...p }, i) => ({ ...p, anchor: anchors[i] }));
}

// A part's heading, and for a document what it says.
const partBlocks = (as, { depth, text, anchor, document }) => [
  as.heading(depth + 2, text, anchor),
  ...(document ? [...as.details(document), ...documentBlocks(as, document, depth + 3)] : []),
];

// The situation once, then each state with its meaning.
function whenBlocks(as, { record, states }) {
  const list = states.map(({ state, meaning }) => as.text(meaning || missingMeaning(state), as.label(state)));
  const blocks = [...(isWritten(record.situation) ? [as.text(record.situation)] : []), ...(list.length ? [as.list(list)] : [])];
  return blocks.length ? blocks : [as.block(NO_STATE)];
}

// A row for each token: its name, its value as written, what that works out to,
// how many tokens use a Tier 1 one, and descriptions when a token has its own.
function tokenTable(as, { tokens, tier, users }) {
  const columns = [
    ["Token", (t) => as.code(t.name)],
    ["Value", (t) => valueCell(as, t.type, t.value, { missing: t.missing }) || "Not set"],
    ["Works out to", (t) => workedOutCell(as, t) || "–"],
    ...(tier === "tier1" ? [["Used by", (t) => countOf(users.get(trailKey(tier, t.name))?.length ?? 0, "token").replace(/^0/, "No")]] : []),
    ...(tokens.some((t) => t.ownDescription) ? [["Description", (t) => as.cell(t.ownDescription)]] : []),
  ];
  return as.table(columns.map(([title]) => title), tokens.map((t) => columns.map(([, cell]) => cell(t))));
}

const LINE_IN_CELL = "<br />";

// A value in the table, with a line for each part of a composite one, or for
// each item of a list, and what it still needs. "" without one. swatches
// is whether to show its colors too, where that is possible.
function valueCell(as, type, value, { missing = [], swatches = false } = {}) {
  if (value === undefined) return "";
  const writtenPart = (partType, part) => as.code(partText(partType, part), swatches && partType === "color" ? part : null);
  const partsOf = (itemType, item) =>
    Object.entries(subValues(itemType, item) ?? {})
      .filter(([key]) => isValueObject(item) && item[key] !== undefined)
      .map(([key, spec]) => `${inWords(key)} ${writtenPart(spec.type, item[key])}`);
  const lines = isList(type, value)
    ? value.map((item, i) => `${LISTS[type].name} ${i + 1}: ${partsOf(LISTS[type].item, item).join(", ") || "not set"}`)
    : partsOf(type, value);
  if (!lines.length) lines.push(writtenPart(type, value));
  if (missing.length) lines.push(`Not set: ${missing.map(inWords).join(", ")}`);
  return lines.join(LINE_IN_CELL);
}

// One value on a line. A raw color is CSS here, with its opacity inside. A
// string is in quotes when it has spaces or line breaks that code would lose.
function partText(type, value) {
  if (type === "string" && typeof value === "string" && /^\s|\s$|\s\s|[^\S ]/.test(value)) return JSON.stringify(value);
  return (type === "color" && colorMath.cssFileColor(value)) || valueText(type, value);
}

// What a value works out to, and why any part of it doesn't. "" when nothing
// does.
function workedOutCell(as, { type, resolved, errors, waiting }) {
  const problems = [
    ...errors.map((e) => [e.path, e.message]),
    ...waiting.map((w) => [w.path, `Leads to ${w.target}, which has no value.`]),
  ].map(([path, message]) => as.cell(path ? `${partWords(type, path)}: ${message}` : message));
  return [valueCell(as, type, resolved, { swatches: true }), ...new Set(problems)].filter(Boolean).join(LINE_IN_CELL);
}

/* Text in a Markdown file */
// Text from the project is written so that it reads as it was typed. None of it
// can become Markdown, HTML or part of what is around it. Braces are escaped
// too, as some documentation sites run what is in them.

// Text in quotes for YAML. JSON's are the same, apart from a few characters
// that YAML doesn't allow or ends a line at.
const yamlText = (text) =>
  JSON.stringify(text).replace(/[\x7f-\x9f\u2028\u2029\ufeff\ufffe\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

// The lines of a text, without the space around each or any control characters.
const textLines = (text) =>
  text
    .replace(/\r\n?|[\v\f\x85\u2028\u2029]/g, "\n")
    .replace(/[\0-\x08\x0e-\x1f\x7f-\x9f]/g, "")
    .trim()
    .split("\n")
    .map((line) => line.trim());

// Text within a line. An underscore inside a word means nothing in Markdown.
const markdownInline = (text) =>
  textLines(text)
    .join(" ")
    .replace(/[\\`*[\]{}|~]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\$&")
    .replace(/&(?=#?\w+;)/g, "&amp;")
    .replaceAll("<", "&lt;");

// A heading's text. A # at the end of one would be left out.
const headingText = (text) => markdownInline(text).replaceAll("#", "\\#");

// Text of any length: empty lines separate paragraphs, and other line breaks
// stay, as two spaces at the end of a line. What would start a heading, list or
// the like at the start of a line is escaped.
const markdownText = (text) =>
  textLines(text)
    .map((line) => markdownInline(line).replace(/^(?=[#>+\-=:])|(?<=^\d+)(?=[.)](\s|$))/, "\\"))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/([^\n])\n(?=[^\n])/g, "$1  \n");

// Text in a table cell, which has to be one line.
const markdownCell = (text) => textLines(text).filter(Boolean).map(markdownInline).join(LINE_IN_CELL);

// A name or value as code, for a table cell. Markdown readers don't agree on a
// pipe in code there, so one with a pipe is plain text.
function markdownCode(text) {
  const line = textLines(text).join(" ");
  if (line.includes("|")) return markdownInline(line);
  const longest = Math.max(0, ...(line.match(/`+/g) ?? []).map((ticks) => ticks.length));
  const fence = "`".repeat(longest + 1);
  return longest ? `${fence} ${line} ${fence}` : `${fence}${line}${fence}`;
}

// The ways to write a document, each with the same functions. They give:
//   heading(level, text, anchor)  a heading, which links lead to if it has an anchor
//   details(document)     blocks under its title when it isn't in a file of its own
//   text(text, start)     paragraphs of what the author wrote, after start
//   block(content, start) a paragraph of ours, after start
//   emphasis(text)        words of ours that stand out, for a block
//   label(text)           a bold label, for a start
//   list(items)           a list of what text gave
//   checklist(items)      a list of [ticked, content]
//   table(titles, rows)   rows of cells, each from code, cell or our own words
//   code(text, color)     a name or value, with a swatch of the color if there is one
//   cell(text)            what the author wrote, for a table cell
// Our own words have nothing in them that either way would take for more than
// text.
const AS_MARKDOWN = {
  heading: (level, text, anchor) => `${"#".repeat(level)} ${anchor ? `<a id="${anchor}"></a>` : ""}${headingText(text)}`,
  details: () => [],
  text: (text, start = "") => start + markdownText(text),
  block: (content, start = "") => start + content,
  label: (text) => `**${markdownInline(text)}:** `,
  emphasis: (text) => `*${text}*`,
  list: (items) => items.map((item) => `- ${item.replace(/\n(?=.)/g, "\n  ")}`).join("\n"), // each line stays in its item
  checklist: (items) => items.map(([ticked, content]) => `- [${ticked ? "x" : " "}] ${content}`).join("\n"),
  table: (titles, rows) => [titles, titles.map(() => "---"), ...rows].map((cells) => `| ${cells.join(" | ")} |`).join("\n"),
  code: (text) => markdownCode(text), // Markdown has no swatches
  cell: markdownCell,
};

/* Text in HTML */
const htmlText = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const htmlInline = (text) => htmlText(textLines(text).join(" "));

const htmlList = (name, items) => `<ul${name && ` class="${name}"`}>\n${items.map((item) => `<li>${item}</li>\n`).join("")}</ul>`;
const htmlRow = (tag, cells) => `<tr>${cells.map((cell) => `<${tag}>${cell}</${tag}>`).join("")}</tr>\n`;

const AS_HTML = {
  heading: (level, text, anchor) => `<h${level}${anchor ? ` id="${anchor}"` : ""}>${breakableHtml(text)}</h${level}>`,
  details: (d) => [documentDetailsHtml(d)],
  text: (text, start = "") =>
    textLines(text)
      .join("\n")
      .split(/\n{2,}/)
      .map((paragraph, i) => `<p>${i ? "" : start}${htmlText(paragraph).replaceAll("\n", LINE_IN_CELL)}</p>`)
      .join("\n"),
  block: (content, start = "") => `<p>${start}${content}</p>`,
  label: (text) => `<strong>${htmlInline(text)}:</strong> `,
  emphasis: (text) => `<em>${text}</em>`,
  list: (items) => htmlList("", items),
  checklist: (items) => htmlList("checks", items.map(([ticked, content]) => `${ticked ? "☑" : "☐"} ${content}`)),
  table: (titles, rows) =>
    `<table>\n<thead>${htmlRow("th", titles)}</thead>\n<tbody>\n${rows.map((cells) => htmlRow("td", cells)).join("")}</tbody>\n</table>`,
  code: (text, color) => `<code>${color ? withSwatch(breakableHtml(text), color) : breakableHtml(text)}</code>`,
  cell: (text) => textLines(text).filter(Boolean).map(htmlText).join(LINE_IN_CELL),
};

// A color's text after a swatch, which stays on a line with the first word of
// it. The swatch is a drawing, as browsers leave backgrounds out of what they
// print. Checks show through a color that isn't opaque.
function withSwatch(html, value) {
  const color = colorMath.cssColor(value);
  if (!color) return html;
  const swatch = `<svg class="swatch" viewBox="0 0 12 12" aria-hidden="true"><path fill="#fff" d="M0 0h12v12H0z" /><path fill="#bbb" d="M0 0h6v6H0zM6 6h6v6H6z" /><rect width="12" height="12" fill="${htmlText(color)}" /></svg>`;
  return html.replace(/^\S+/, (word) => `<span class="keep">${swatch} ${word}</span>`);
}

// A name or value, which can go on to another line after a dot, but not one in a
// number.
const breakableHtml = (text) => htmlInline(text).replace(/(?<!\d)\./g, ".<wbr />");

/* File names */
// The title, without the characters that some file systems don't allow.
const filenameText = (title) => title.replace(/[/\\?%*:|"<>\0-\x1f\x7f]/g, "-");

// What two file names have in common when a file system that ignores upper and
// lower case, or how an accent is typed, takes them for the same one. Lower case
// comes first as a few capitals, such as ẞ, are only then the same as others.
const sameFilename = (name) => name.normalize("NFD").toLowerCase().toUpperCase().normalize("NFD");

/* ── Undo and redo ─────────────────────────────────── */
// The values page's own history, for both tiers. Each step is one thing
// before and after: a token's entry (kind "value", by token name), several
// tokens' entries applied at once ("values", by their names), a decision
// record ("record", by prefix), records copied or moved to other tokens
// ("records", by the one it is about) or a state meaning ("meaning", by state);
// or several of a tier's entries and records with its unattached list at once
// ("unattached"); or everything an import changed in both tiers ("imported").
// The project's settings ("settings"), starting over ("startOver", by tier),
// clearing the project ("clearProject") and opening the example
// ("openExample") hold the naming model's own step instead. All but the
// settings change names.
const MAX_VALUE_STEPS = 200;
const undoSteps = [];
const redoSteps = [];

function addStep({ from, to, ...rest }) {
  undoSteps.push({ ...rest, from: copyValue(from ?? null), to: copyValue(to ?? null) });
  if (undoSteps.length > MAX_VALUE_STEPS) undoSteps.shift();
  redoSteps.length = 0;
}

// Sets several of the current tier's entries and records, by name and prefix.
function setEntries({ values, records }) {
  Object.entries(values).forEach(([name, entry]) => namingModel.setValueEntry(name, entry));
  Object.entries(records).forEach(([prefix, record]) => namingModel.setRecordEntry(prefix, record));
}

const SET_STEP = {
  value: (key, entry) => namingModel.setValueEntry(key, entry),
  values: (_, entries) => Object.entries(entries).forEach(([name, entry]) => namingModel.setValueEntry(name, entry)),
  record: (key, record) => namingModel.setRecordEntry(key, record),
  records: (_, records) => setEntries({ values: {}, records }),
  meaning: (key, text) => namingModel.setStateMeaningEntry(key, text),
  unattached: (_, { lists, ...entries }) => {
    setEntries(entries);
    namingModel.setUnattachedEntries(lists);
  },
  imported: (_, tiers) =>
    Object.entries(tiers).forEach(([tier, entries]) => namingModel.withTier(tier, () => setEntries(entries))),
};

// Makes the step's tier current, and returns what it changed, or null when
// there is no step: { tier, name } for a token's entry, { tier, names } for
// several applied at once, { tier, prefix } for a
// record, { tier, state } for a state meaning, { tier, settings: null } for the
// project's settings, { tier, startOver } for starting over, { tier,
// clearProject: null } for clearing the project, { tier, openExample: null } for
// opening the example, { tier, unattached: null } for a change to the unattached
// list and { tier, imported }, how many tokens,
// for an import.
function takeValueStep(from, to, side) {
  const step = from.pop();
  if (!step) return null;
  if (step.tier) namingModel.switchTier(step.tier);
  if (step.naming) step.naming = namingModel.applyStep(step.naming);
  else SET_STEP[step.kind](step.key, copyValue(step[side]));
  to.push(step);
  const what = { value: "name", values: "names", record: "prefix", records: "prefix", meaning: "state", settings: "settings", startOver: "startOver", clearProject: "clearProject", openExample: "openExample", unattached: "unattached", imported: "imported" }[step.kind];
  return { tier: namingModel.currentTier(), [what]: step.key };
}

const undoValueChange = () => takeValueStep(undoSteps, redoSteps, "from");
const redoValueChange = () => takeValueStep(redoSteps, undoSteps, "to");
const valueHistory = () => ({ canUndo: undoSteps.length > 0, canRedo: redoSteps.length > 0 });

function clearValueHistory() {
  undoSteps.length = 0;
  redoSteps.length = 0;
}

// For when another page changed names. Undoing or redoing a step that changes
// names would take that back, so those go, with the ones only reached through
// them.
function forgetNameSteps() {
  for (const steps of [undoSteps, redoSteps]) steps.splice(0, steps.findLastIndex((s) => s.naming?.tiers) + 1);
}

if (typeof module === "object" && module.exports) {
  module.exports = {
    aliasTarget,
    valueFields,
    valueText,
    moreText,
    valueList,
    valueCounts,
    nextUnfilled,
    aliasTargets,
    calculationBases,
    mathTargets,
    calculationTargetProblem,
    opacityTargets,
    canEdit,
    setCalculator,
    setTokenValue,
    previewCalculation,
    previewAppliedCalculation,
    clearTokenValue,
    setTokenDescription,
    selectionTypes,
    applyFields,
    previewApply,
    applyToTokens,
    decisionRecord,
    updateRecord,
    chooseRecord,
    chooseRecordQuestion,
    deleteRecord,
    setStateMeaning,
    projectSettings: namingModel.projectSettings,
    setProjectSettings,
    startOver,
    startProjectOver,
    openExampleProject,
    unattachedList,
    reassignUnattached,
    reassignQuestion,
    unattachedTargets,
    deleteUnattached,
    deleteUnattachedQuestion,
    exportTokens,
    exportCss,
    exportTokenDocument,
    tokenDocumentHtml,
    exportAllDocuments,
    allDocumentsHtml,
    previewImport,
    importTokens,
    SYSTEMS_CHECKS,
    WHO_CHOICES,
    WHERE_SCOPES,
    addGradientStop,
    removeGradientStop,
    addShadowLayer,
    removeShadowLayer,
    moveShadowLayer,
    undoValueChange,
    redoValueChange,
    valueHistory,
    clearValueHistory,
    forgetNameSteps,
  };
}
