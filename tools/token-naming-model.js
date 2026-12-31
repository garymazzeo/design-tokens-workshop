/*
 * Token Naming Builder — model.
 *
 * The project (a title and two tiers, each with its own axes, categories and
 * namespace, plus their tokens' values and the project's settings) and everything that works on it without a DOM: value generation, token-name generation,
 * migration/validation/loading of project files, and the CSS, tokens.json
 * and Markdown exports.
 *
 * Loaded as a classic script by tools/token-naming-builder.html and
 * tools/token-value-builder.html, so each page's inline script shares these top-level bindings and the page still
 * works when opened straight from disk. Node loads the same file as CommonJS
 * (see the export at the bottom), which is how scripts/check-naming-parity.mjs
 * and tests/ run the model without a browser.
 *
 * The state below is the current tier's. The other tier is parked as plain data
 * until switchTier makes it current, so most of this file works on one tier at
 * a time; "The project" section covers both.
 *
 * Terms (axis, group, condition, unused axis, …) are defined in CONTEXT.md.
 * In each category, each configurable axis holds an axis entry:
 *   { unused?: true, groups: Group[] }
 *   Group = { id, condition: { [axisId]: string[] }, generator, tokenType? }
 * Exactly one group per axis is the ALL group, whose condition is empty.
 */

/* ── State ──────────────────────────────────────────── */
const DEFAULT_PROJECT_TITLE = "Design Tokens";
// What untitled projects were called when a project held only one tier.
const OLD_DEFAULT_TITLES = new Set(["Tier 1 Tokens", "Tier 2 Tokens"]);
const TIERS = ["tier1", "tier2"];
const TIER_LABELS = { tier1: "Tier 1", tier2: "Tier 2" };
let projectTitle = DEFAULT_PROJECT_TITLE;
let parkedTiers = {}; // the tier that isn't current, as serializeTier wrote it
let projectValues = { tier1: {}, tier2: {} }; // see "Values" below
let projectRecords = { tier1: {}, tier2: {} }; // see "Decision records" below
let projectStateMeanings = {}; // see "Decision records" below
let projectOwnSettings = {}; // see "Project settings" below
let projectUnattached = emptyUnattached(); // see "Renamed and removed names" below
let tierMode = "tier1"; // the current tier: "tier1" | "tier2"
let namespaceEnabled = false;
let namespaceValue = "";
let axes = [
  { id: "category", name: "category", locked: true, slot: "category" },
  { id: "scale", name: "scale", locked: true, slot: "scale" },
];
let categories = []; // {id, name, dtcgType, values: {axisId: axis entry}}
let axisSeq = 0,
  catSeq = 0,
  groupSeq = 0;

const RESERVED_AXIS_NAMES = new Set(["category", "namespace"]);

const DTCG_FUNDAMENTAL_TYPES = [
  "color",
  "dimension",
  "fontFamily",
  "fontWeight",
  "duration",
  "cubicBezier",
  "number",
];
const DTCG_COMPOSITE_TYPES = [
  "strokeStyle",
  "border",
  "transition",
  "shadow",
  "gradient",
  "typography",
];
const TERRAZZO_EXTENSION_TYPES = ["link", "boolean", "string"];
const DTCG_TYPES = new Set([
  ...DTCG_FUNDAMENTAL_TYPES,
  ...DTCG_COMPOSITE_TYPES,
  ...TERRAZZO_EXTENSION_TYPES,
]);
const DTCG_LEAF_DESCRIPTION = "Naming placeholder — value TBD";

/* ── Axes ─────────────────────────────────────────── */
// Namespace and category are fixed positions in the formula; every other axis
// is configured per category.
function isConfigurableAxis(ax) {
  return ax.slot !== "namespace" && ax.slot !== "category";
}

function scaleAxisIndex() {
  return axes.findIndex((a) => a.slot === "scale");
}

function categoryAxisIndex() {
  return axes.findIndex((a) => a.slot === "category");
}

function axisIndexById(axId) {
  return axes.findIndex((a) => a.id === axId);
}

function firstConfigurableAxisIndex() {
  return axes.findIndex(isConfigurableAxis);
}

// The axis right after category: only groups whose condition includes it may
// set a token type.
function typeAxis() {
  return axes[firstConfigurableAxisIndex()] || null;
}

// Tier 1 keeps a locked scale axis last; Tier 2 treats scale as an ordinary
// axis. Moves and relabels the scale axis to match tierMode.
function syncScaleAxisSlots() {
  if (tierMode === "tier2") {
    axes.forEach((a) => {
      if (a.slot === "scale") {
        a.slot = "middle";
        a.locked = false;
      }
    });
    return;
  }

  let scaleAx = axes.find((a) => a.slot === "scale");
  if (!scaleAx) {
    scaleAx = axes.find((a) => a.name === "scale" && a.slot === "middle");
  }
  if (!scaleAx) {
    scaleAx = {
      id: "scale",
      name: "scale",
      locked: true,
      slot: "scale",
    };
    axes.push(scaleAx);
  } else {
    scaleAx.slot = "scale";
    scaleAx.locked = true;
    scaleAx.name = "scale";
  }
  axes = axes.filter((a) => a.id !== scaleAx.id);
  axes.push(scaleAx);
}

function syncScaleAxisForTier() {
  syncScaleAxisSlots();
  categories.forEach(normalizeCategory);
}

const SCALE_TYPES = {
  unused: { label: "Unused", desc: "Skip this axis for this category" },
  numeric: { label: "Numeric range", desc: "e.g. 4, 8, 12, 16…" },
  ordinal: { label: "Ordinal (100–900)", desc: "e.g. 100, 200…900" },
  tshirt: { label: "T-shirt sizes", desc: "e.g. xs, sm, md, lg, xl" },
  custom: { label: "Custom list", desc: "comma-separated values; use [default], [base], etc. to omit that segment from the name" },
};
const GENERATOR_TYPES = new Set(["numeric", "ordinal", "tshirt", "custom"]);
const TSHIRT_BASE = ["xs", "sm", "md", "lg", "xl"];

/* ── Groups ───────────────────────────────────────── */
function mkGenerator(list) {
  return { type: "custom", config: {}, list: list ? list.slice() : [] };
}

function mkGroup(condition, generator) {
  return { id: "g" + ++groupSeq, condition: condition || {}, generator: generator || mkGenerator() };
}

function mkAxisEntry() {
  return { groups: [mkGroup({}, mkGenerator())] };
}

function isAllGroup(group) {
  return !group.condition || !Object.keys(group.condition).length;
}

function allGroup(entry) {
  return entry.groups.find(isAllGroup);
}

function conditionalGroups(entry) {
  return entry.groups.filter((g) => !isAllGroup(g));
}

// chosen maps axis id → the raw value (e.g. "[default]") picked on that axis
// for the token name so far.
function groupMatches(group, chosen) {
  return Object.entries(group.condition).every(
    ([axId, vals]) => Object.prototype.hasOwnProperty.call(chosen, axId) && vals.includes(chosen[axId]),
  );
}

// The latest axis in the formula that a group's condition names.
function deepestConditionAxisId(group) {
  return Object.keys(group.condition).reduce((best, axId) =>
    best == null || axisIndexById(axId) > axisIndexById(best) ? axId : best,
  null);
}

function groupValues(groups) {
  return [...new Set(groups.flatMap((g) => genValues(g.generator)))];
}

function initCategoryValues(c) {
  axes.forEach((ax) => {
    if (isConfigurableAxis(ax) && !c.values[ax.id]) c.values[ax.id] = mkAxisEntry();
  });
}

// Brings a loaded or edited category back in line with the current axes: one
// entry per configurable axis, exactly one ALL group (listed first), and
// conditions that only name earlier axes. Conditional groups left with no
// condition (their axes were removed or moved later) are dropped, and so is a
// token type whose condition no longer includes the axis right after category.
function normalizeCategory(c) {
  if (!c.values || typeof c.values !== "object") c.values = {};
  if (typeof c.dtcgType !== "string" || !DTCG_TYPES.has(c.dtcgType)) {
    c.dtcgType = "";
  }
  const configurable = new Set(axes.filter(isConfigurableAxis).map((a) => a.id));
  Object.keys(c.values).forEach((k) => {
    if (!configurable.has(k)) delete c.values[k];
  });
  const firstAx = typeAxis();
  axes.forEach((ax, idx) => {
    if (!isConfigurableAxis(ax)) return;
    let entry = c.values[ax.id];
    if (!entry || !Array.isArray(entry.groups)) entry = c.values[ax.id] = mkAxisEntry();
    if (entry.unused) entry.unused = true; // stored as true or left out
    else delete entry.unused;
    const earlier = new Set(
      axes.slice(0, idx).filter(isConfigurableAxis).map((a) => a.id),
    );
    const all = entry.groups.find(isAllGroup) || mkGroup({}, mkGenerator());
    const conditional = entry.groups.filter((g) => g !== all && !isAllGroup(g));
    conditional.forEach((g) => {
      g.condition = Object.fromEntries(
        Object.entries(g.condition).filter(
          ([axId, vals]) => earlier.has(axId) && Array.isArray(vals) && vals.length,
        ),
      );
    });
    delete all.tokenType;
    // Conditional groups whose every condition was pruned are dropped.
    entry.groups = [all, ...conditional.filter((g) => !isAllGroup(g))];
    entry.groups.forEach((g) => {
      if (!g.generator || !GENERATOR_TYPES.has(g.generator.type)) g.generator = mkGenerator();
      if (
        g.tokenType &&
        (!DTCG_TYPES.has(g.tokenType) || !firstAx || !(firstAx.id in g.condition))
      ) {
        delete g.tokenType;
      }
      if (g.tokenType === "") delete g.tokenType;
    });
  });
}

function hasConditionalGroups() {
  return categories.some((c) =>
    Object.values(c.values).some((entry) => conditionalGroups(entry).length),
  );
}

/* ── Value generation ─────────────────────────────── */
function genValues(generator) {
  const cfg = generator.config || {};
  switch (generator.type) {
    case "numeric": {
      const start = parseFloat(cfg.start ?? 4),
        end = parseFloat(cfg.end ?? 64),
        step = parseFloat(cfg.step ?? 4);
      const out = [];
      if (step > 0)
        for (let v = start; v <= end + 1e-9; v += step)
          out.push(String(Math.round(v * 100) / 100));
      return out;
    }
    case "ordinal": {
      const start = parseInt(cfg.start ?? 100),
        end = parseInt(cfg.end ?? 900),
        step = parseInt(cfg.step ?? 100);
      const out = [];
      if (step > 0)
        for (let v = start; v <= end; v += step) out.push(String(v));
      return out;
    }
    case "tshirt": {
      const extra = normalizeTshirtExtra(cfg.extra ?? 0);
      const extrasBelow = [];
      const extrasAbove = [];
      for (let i = extra; i >= 2; i--) extrasBelow.push(i + "xs");
      for (let i = 2; i <= extra; i++) extrasAbove.push(i + "xl");
      return [...extrasBelow, ...TSHIRT_BASE, ...extrasAbove];
    }
    case "unused":
      return [];
    case "custom":
    default:
      return generator.list && generator.list.length ? generator.list : [];
  }
}

function parseCustomList(str) {
  return str
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

const OMITTED_AXIS_VALUE_RE = /^\[[^\]]+\]$/;

function isOmittedAxisValue(val) {
  return OMITTED_AXIS_VALUE_RE.test(String(val).trim());
}

function tokenPart(val) {
  return isOmittedAxisValue(val) ? "" : val;
}

function joinTokenParts(parts) {
  return parts.filter(Boolean).join("-");
}

function normalizeTshirtExtra(val) {
  const n = parseInt(val, 10);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n === 1) return 2;
  return n;
}

/* ── Token generation ─────────────────────────────── */
// Every token in a category as a list of named segments ({ax, val, dtcgType?}),
// leaving out namespace, category and omitted values. At each axis the values
// come from the conditional groups matching the token name so far, or from
// ALL when none match. An axis that is unused, or has no values, adds nothing.
//
// A matching group with a token type gives that type to the segment of the
// latest axis its condition names; the token takes the type of its latest
// typed segment (see allTokens).
//
// With withChoices, each token is { segments, chosen } instead, where chosen
// has the value taken on each axis by id, omitted values included.
function tokenSegmentPaths(category, withChoices = false) {
  const out = [];
  (function walk(axisIdx, segments, chosen, types) {
    if (axisIdx >= axes.length) {
      if (segments.length) {
        const typed = segments.map((s) => (types[s.ax.id] ? { ...s, dtcgType: types[s.ax.id] } : s));
        out.push(withChoices ? { segments: typed, chosen } : typed);
      }
      return;
    }
    const ax = axes[axisIdx];
    const entry = isConfigurableAxis(ax) ? category.values[ax.id] : null;
    if (!entry || entry.unused) {
      walk(axisIdx + 1, segments, chosen, types);
      return;
    }
    const matched = conditionalGroups(entry).filter((g) => groupMatches(g, chosen));
    let nextTypes = types;
    matched.forEach((g) => {
      if (g.tokenType && DTCG_TYPES.has(g.tokenType)) {
        nextTypes = { ...nextTypes, [deepestConditionAxisId(g)]: g.tokenType };
      }
    });
    const vals = groupValues(matched.length ? matched : [allGroup(entry)]);
    if (!vals.length) {
      walk(axisIdx + 1, segments, chosen, nextTypes);
      return;
    }
    for (const raw of vals) {
      const seg = tokenPart(raw);
      walk(
        axisIdx + 1,
        seg ? [...segments, { ax, val: seg }] : segments,
        { ...chosen, [ax.id]: raw },
        nextTypes,
      );
    }
  })(0, [], {}, {});
  return out;
}

// For each axis that appears in the category's names: the axis and every
// named value it can take, across all its groups.
function getActiveAxisData(category) {
  const parts = [];
  if (namespaceEnabled && namespaceValue) {
    parts.push({
      ax: axes.find((a) => a.slot === "namespace") || {
        slot: "namespace",
        name: "namespace",
      },
      vals: [namespaceValue],
    });
  }
  parts.push({
    ax: axes.find((a) => a.slot === "category") || {
      slot: "category",
      name: "category",
    },
    vals: [category.name],
  });
  axes.forEach((ax) => {
    if (!isConfigurableAxis(ax)) return;
    const entry = category.values[ax.id];
    if (!entry || entry.unused) return;
    const vals = groupValues(entry.groups).filter((v) => !isOmittedAxisValue(v));
    if (vals.length) parts.push({ ax, vals });
  });
  return parts;
}

function allTokensForCategory(category) {
  const prefix = [];
  if (namespaceEnabled && namespaceValue) prefix.push(namespaceValue);
  prefix.push(category.name);
  return tokenSegmentPaths(category).map((segments) =>
    joinTokenParts([...prefix, ...segments.map((segment) => segment.val)]),
  );
}

function tokenPathCollisions(category) {
  const seen = new Set();
  const collisions = new Set();
  tokenSegmentPaths(category).forEach((segments) => {
    const name = joinTokenParts(segments.map((segment) => segment.val));
    if (seen.has(name)) collisions.add(name);
    seen.add(name);
  });
  return [...collisions];
}

function buildCssExport() {
  let out = `/* ${TIER_LABELS[tierMode]} token names only — values added elsewhere */\n:root {\n`;
  categories.forEach((c) => {
    allTokensForCategory(c).forEach((token) => {
      out += `  --${token}: ;\n`;
    });
  });
  out += "}\n";
  return out;
}

// The description the names-only export gives every token.
function namingPlaceholder() {
  return DTCG_LEAF_DESCRIPTION;
}

function dtcgHasNonMetaKeys(obj) {
  return Object.keys(obj).some((k) => !k.startsWith("$"));
}

function applyDtcgLeafPlaceholders(node) {
  node.$description = DTCG_LEAF_DESCRIPTION;
  node.$value = "";
}

function clearDtcgLeafPlaceholders(node) {
  delete node.$description;
  delete node.$value;
}

function dtcgEnsurePath(root, parts) {
  if (!parts.length) {
    applyDtcgLeafPlaceholders(root);
    return;
  }
  let node = root;
  for (let i = 0; i < parts.length; i++) {
    const key = parts[i];
    const isLeaf = i === parts.length - 1;
    if (!node[key]) {
      node[key] = {};
      if (isLeaf) applyDtcgLeafPlaceholders(node[key]);
    } else if (isLeaf) {
      if (!dtcgHasNonMetaKeys(node[key])) {
        applyDtcgLeafPlaceholders(node[key]);
      }
    } else if (!dtcgHasNonMetaKeys(node[key])) {
      clearDtcgLeafPlaceholders(node[key]);
    }
    node = node[key];
  }
}

function dtcgApplySegmentTypes(root, segments) {
  let node = root;
  segments.forEach((segment) => {
    if (!segment.val) return;
    node = node[segment.val];
    if (segment.dtcgType && DTCG_TYPES.has(segment.dtcgType)) {
      node.$type = segment.dtcgType;
    }
  });
}

// Writes a tokens.json tree with each group's $ keys first. JSON.stringify
// would put number-like names (4, 100) before them, which leaves $type at the
// end of a long scale.
function stringifyDtcg(node, indent = "") {
  if (!isPlainObject(node)) return JSON.stringify(node);
  const keys = Object.keys(node);
  if (!keys.length) return "{}";
  const inner = indent + "  ";
  const isMeta = (k) => k.startsWith("$");
  const lines = [...keys.filter(isMeta), ...keys.filter((k) => !isMeta(k))].map(
    (k) => `${inner}${JSON.stringify(k)}: ${stringifyDtcg(node[k], inner)}`,
  );
  return `{\n${lines.join(",\n")}\n${indent}}`;
}

function buildDtcgExport() {
  const tierLabel =
    tierMode === "tier2" ? "Tier 2 · Semantic" : "Tier 1 · Primitive";
  const root = {
    $description: `Naming convention export (${tierLabel}) — values TBD`,
  };

  let nestRoot = root;
  if (namespaceEnabled && namespaceValue) {
    root[namespaceValue] = {};
    nestRoot = root[namespaceValue];
  }

  categories.forEach((c) => {
    const group = {};
    if (c.dtcgType && DTCG_TYPES.has(c.dtcgType)) {
      group.$type = c.dtcgType;
    }

    const paths = tokenSegmentPaths(c);
    if (!paths.length) {
      applyDtcgLeafPlaceholders(group);
    } else {
      paths.forEach((segs) => {
        dtcgEnsurePath(group, segs.map((s) => s.val));
        dtcgApplySegmentTypes(group, segs);
      });
    }

    nestRoot[c.name] = group;
  });

  return stringifyDtcg(root) + "\n";
}

/* ── Export ────────────────────────────────────────── */
const SPEC_FOOTER =
  "---\n\n*Generated with the Tier 1/2 Naming Builder — Design System Workshop*\n";

function buildExport() {
  return buildSpecBody() + SPEC_FOOTER;
}

function buildSpecBody() {
  const tierLabel =
    tierMode === "tier2" ? "Tier 2 · Semantic" : "Tier 1 · Primitive";
  let out = "";
  out += `# ${tierLabel} Naming Convention\n\n`;
  out += "## Axes\n\n";
  out += axes
    .map((a, i) => {
      let note = "";
      if (a.slot === "namespace") note = " (optional)";
      else if (a.slot === "category") note = " (required)";
      else if (a.slot === "scale") note = " (required — final axis)";
      else if (a.name === "scale" && tierMode === "tier2")
        note = " (optional)";
      return `${i + 1}. **${a.name}**${note}`;
    })
    .join("\n");
  out += "\n\n";
  out +=
    "## Formula\n\n```\n" +
    axes.map((a) => `[${a.name}]`).join("-") +
    "\n```\n\n";

  if (namespaceEnabled) {
    out += "## Namespace\n\n";
    out += namespaceValue
      ? `**${namespaceValue}** (global — applies to all tokens)\n\n`
      : "_Not set — enter a value in Step 1._\n\n";
  }

  if (!categories.length) {
    out += "_No categories defined yet._\n";
  } else {
    out += "## Categories\n\n";
    categories.forEach((c) => {
      out += `### ${c.name}\n\n`;
      out += `- **Token type**: ${c.dtcgType ? `\`${c.dtcgType}\`` : "_not set_"}\n`;
      out += exportAxisValues(c);
      out += "\n";
    });
  }

  return out;
}

function describeCondition(condition) {
  return Object.entries(condition)
    .map(([axId, vals]) => {
      const ax = axes.find((a) => a.id === axId);
      return `${ax ? ax.name : axId} = ${vals.join(" or ")}`;
    })
    .join(" and ");
}

function describeGenerator(generator) {
  const vals = genValues(generator);
  const typeLbl = SCALE_TYPES[generator.type]?.label || generator.type;
  return `(${typeLbl}): ${vals.length ? vals.join(", ") : "_none_"}`;
}

function exportAxisValues(category) {
  let out = "";
  axes.forEach((ax) => {
    if (!isConfigurableAxis(ax)) return;
    const entry = category.values[ax.id];
    if (!entry) return;
    if (entry.unused) {
      out += `- **${ax.name}** (Unused): _skipped_\n`;
      return;
    }
    out += `- **${ax.name}** ${describeGenerator(allGroup(entry).generator)}\n`;
    conditionalGroups(entry).forEach((g) => {
      const type = g.tokenType ? ` · token type \`${g.tokenType}\`` : "";
      out += `  - when ${describeCondition(g.condition)} ${describeGenerator(g.generator)}${type}\n`;
    });
  });
  return out;
}

/* ── Project files ────────────────────────────────── */
// Version 5 files hold both tiers and their tokens' values (see "The project"
// and "Values" below). Version 4 held both tiers without values. Versions 1 to
// 3 held one tier, and version 3 is still the shape a single tier is kept in.
const STATE_VERSION = 3;
const PROJECT_VERSION = 5;
const TWO_TIER_VERSIONS = new Set([4, PROJECT_VERSION]);

function serializeTier() {
  return {
    version: STATE_VERSION,
    tierMode,
    namespaceEnabled,
    namespaceValue,
    axes: JSON.parse(JSON.stringify(axes)),
    categories: JSON.parse(JSON.stringify(categories)),
    axisSeq,
    catSeq,
    groupSeq,
  };
}

// The highest n among ids shaped like prefix + n (e.g. "ax3", "g12"), or 0.
function maxSeq(ids, prefix) {
  const re = new RegExp("^" + prefix + "(\\d+)$");
  return ids.reduce((max, id) => {
    const m = re.exec(id);
    return m ? Math.max(max, +m[1]) : max;
  }, 0);
}

function allGroupIds() {
  return categories.flatMap((c) =>
    Object.values(c.values).flatMap((entry) => (entry.groups || []).map((g) => g.id)),
  );
}

function recomputeSeqCounters() {
  axisSeq = maxSeq(axes.map((a) => a.id), "ax");
  catSeq = maxSeq(categories.map((c) => c.id), "cat");
  groupSeq = maxSeq(allGroupIds(), "g");
}

function migrateState(data) {
  if (!data || typeof data !== "object") return data;
  const migrated = JSON.parse(JSON.stringify(data));
  if (migrated.version === 1) {
    migrated.version = 2;
    if (migrated.tierMode !== "tier1" && migrated.tierMode !== "tier2") {
      migrated.tierMode = "tier1";
    }
    if (Array.isArray(migrated.categories)) {
      migrated.categories.forEach((c) => {
        if (typeof c.dtcgType !== "string") c.dtcgType = "";
      });
    }
  }
  return migrated;
}

const isPlainObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// Checks one category's axis entries against a list of axes (in formula
// order). Axes the category doesn't mention are fine; loading fills them in.
function validateCategoryGroups(c, axisList) {
  const cat = c.name || "?";
  const values = c.values || {};
  if (!isPlainObject(values)) return `Category "${cat}" has invalid axis values.`;
  const configurable = axisList.filter(isConfigurableAxis);
  const firstAx = configurable[0];
  for (const [idx, ax] of configurable.entries()) {
    const entry = values[ax.id];
    if (entry == null) continue;
    const where = `axis "${ax.name}" in category "${cat}"`;
    if (!isPlainObject(entry) || !Array.isArray(entry.groups))
      return `The ${where} has no groups.`;
    const earlier = new Set(configurable.slice(0, idx).map((a) => a.id));
    let allCount = 0;
    for (const g of entry.groups) {
      if (!isPlainObject(g)) return `A group on the ${where} is invalid.`;
      if (g.condition != null && !isPlainObject(g.condition))
        return `A group on the ${where} has an invalid condition.`;
      const cond = g.condition || {};
      const condAxes = Object.keys(cond);
      if (!condAxes.length) allCount++;
      for (const axId of condAxes) {
        if (!earlier.has(axId)) {
          const named = axisList.find((a) => a.id === axId);
          return `A group on the ${where} has a condition on "${named ? named.name : axId}", which is not an earlier axis.`;
        }
        const vals = cond[axId];
        if (!Array.isArray(vals) || !vals.length || vals.some((v) => typeof v !== "string"))
          return `A group on the ${where} has a condition with no values.`;
      }
      if (!isPlainObject(g.generator) || !GENERATOR_TYPES.has(g.generator.type))
        return `A group on the ${where} has an unknown value generator.`;
      if (g.tokenType != null && g.tokenType !== "") {
        if (!DTCG_TYPES.has(g.tokenType))
          return `Unknown token type "${g.tokenType}" on the ${where}.`;
        if (!condAxes.includes(firstAx.id))
          return `A group on the ${where} sets a token type, but its condition doesn't include "${firstAx.name}", the axis right after category.`;
      }
    }
    if (allCount !== 1)
      return `The ${where} must have exactly one ALL group (found ${allCount}).`;
  }
  return null;
}

function validateState(data) {
  if (!data || typeof data !== "object") return "Invalid project data.";
  if (data.version !== 1 && data.version !== 2 && data.version !== STATE_VERSION)
    return `Incompatible file version — expected version 1 to ${PROJECT_VERSION}.`;
  if (data.tierMode != null && data.tierMode !== "tier1" && data.tierMode !== "tier2")
    return "Invalid tier mode.";
  if (!Array.isArray(data.axes) || data.axes.length < 1)
    return "Project is missing axis definitions.";
  if (!data.axes.some((a) => a.slot === "category"))
    return "Project must include a category axis.";
  const mode = data.tierMode === "tier2" ? "tier2" : "tier1";
  if (
    mode === "tier1" &&
    !data.axes.some((a) => a.slot === "scale" || a.name === "scale")
  )
    return "Project must include a scale axis.";
  if (
    data.namespaceEnabled &&
    !data.axes.some((a) => a.slot === "namespace")
  )
    return "Project has namespace enabled but no namespace axis.";
  if (!Array.isArray(data.categories))
    return "Project is missing categories.";
  for (const c of data.categories) {
    if (!isPlainObject(c)) return "Project has an invalid category.";
    if (
      c.dtcgType != null &&
      c.dtcgType !== "" &&
      !DTCG_TYPES.has(c.dtcgType)
    )
      return `Unknown token type "${c.dtcgType}" in category "${c.name || "?"}".`;
    if (data.version === STATE_VERSION) {
      const err = validateCategoryGroups(c, data.axes);
      if (err) return err;
    }
  }
  return null;
}

/* ── Loading ───────────────────────────────────────── */
// Migrates, validates and loads one tier and makes it the current tier. If
// that changes the current tier, the old one is parked. Data older than
// STATE_VERSION is converted to groups on the way in (see the legacy section
// below). Returns an error message, or null when the tier loaded; on error
// the previous state is kept.
function loadTierState(data) {
  const previous = serializeTier();
  const err = applyTierState(data);
  if (err) {
    applyTierState(previous);
    return err;
  }
  if (previous.tierMode !== tierMode) parkedTiers[previous.tierMode] = previous;
  return null;
}

function applyTierState(data) {
  const migrated = migrateState(data);
  const err = validateState(migrated);
  if (err) return err;
  tierMode = migrated.tierMode === "tier2" ? "tier2" : "tier1";
  namespaceEnabled = !!migrated.namespaceEnabled;
  namespaceValue = String(migrated.namespaceValue || "");
  axes = JSON.parse(JSON.stringify(migrated.axes));
  categories = JSON.parse(JSON.stringify(migrated.categories));
  categories.forEach((c) => {
    if (!isPlainObject(c.values)) c.values = {};
  });
  groupSeq = 0;
  let loadErr = null;
  if (migrated.version < STATE_VERSION) {
    loadErr = convertLegacyProject();
  } else {
    // Groups that normalising adds must not reuse an id from the file.
    groupSeq = maxSeq(allGroupIds(), "g");
    syncScaleAxisForTier();
  }
  loadErr =
    loadErr ||
    categories.map((c) => validateCategoryGroups(c, axes)).find(Boolean) ||
    null;
  if (loadErr) return loadErr;
  recomputeSeqCounters();
  if (typeof migrated.axisSeq === "number")
    axisSeq = Math.max(axisSeq, migrated.axisSeq);
  if (typeof migrated.catSeq === "number")
    catSeq = Math.max(catSeq, migrated.catSeq);
  if (typeof migrated.groupSeq === "number")
    groupSeq = Math.max(groupSeq, migrated.groupSeq);
  return null;
}

// Every token in the project, in export order: its tokens.json path (namespace
// and category first, omitted values left out), the token type it gets, which
// is the type of its latest typed segment, else the category's type. A token
// with a value on the axis named state also has that state, without brackets.
function allTokens() {
  const prefix = namespaceEnabled && namespaceValue ? [namespaceValue] : [];
  const stateAxis = axes.find(isStateAxis);
  return categories.flatMap((c) =>
    tokenSegmentPaths(c, true).map(({ segments, chosen }) => {
      const typed = segments.filter((s) => DTCG_TYPES.has(s.dtcgType));
      const type = typed.length ? typed[typed.length - 1].dtcgType : c.dtcgType;
      const state = stateAxis && chosen[stateAxis.id] !== undefined ? String(chosen[stateAxis.id]).trim() : "";
      return {
        path: [...prefix, c.name, ...segments.map((s) => s.val)],
        type: type || "",
        ...(state && { state: state.replace(/^\[(.*)\]$/, "$1") }),
      };
    }),
  );
}

// Every token name in the project, as written in the CSS export.
function allTokenNames() {
  return categories.flatMap((c) => allTokensForCategory(c));
}

/* ── Output panel ──────────────────────────────────── */
// What the output panel shows besides the export files: the token count, the
// collision warnings and the Tokens Preview tab.

function tokenCount() {
  return allTokenNames().length;
}

// Every colliding token name, as "category.name".
function tokenCollisions() {
  return categories.flatMap((c) => tokenPathCollisions(c).map((name) => `${c.name}.${name}`));
}

// A name written with dashes, as in a CSS custom property, matches too.
const matchesName = (name, q) => name.toLowerCase().includes(q) || name.toLowerCase().replaceAll(".", "-").includes(q);

// The Tokens Preview, one entry per category in export order. Each token is
// its name, with dots as the Design Tokens format writes it, and its parts
// (namespace and category first, omitted values left out), each part tagged
// with its axis id so the panel can color it.
// A query keeps only tokens whose name contains it, ignoring case and
// surrounding space; categories with no tokens left drop out. count is always
// the category's full token count.
function tokenPreview(query = "") {
  const q = String(query).trim().toLowerCase();
  const prefix = [];
  if (namespaceEnabled && namespaceValue) prefix.push({ axisId: "namespace", val: namespaceValue });
  return categories
    .map((c) => {
      const tokens = tokenSegmentPaths(c).map((segments) => {
        const parts = [
          ...prefix,
          { axisId: "category", val: c.name },
          ...segments.map((s) => ({ axisId: s.ax.id, val: s.val })),
        ];
        return { name: parts.map((p) => p.val).filter(Boolean).join("."), parts };
      });
      return {
        name: c.name,
        type: c.dtcgType || "",
        count: tokens.length,
        collisions: tokenPathCollisions(c),
        tokens: q ? tokens.filter((t) => matchesName(t.name, q)) : tokens,
      };
    })
    .filter((c) => !q || c.tokens.length);
}

// What Copy puts on the clipboard on the Tokens Preview tab: the shown token
// names, one per line.
function buildTokenList(query = "") {
  const names = tokenPreview(query).flatMap((c) => c.tokens.map((t) => t.name));
  return names.length ? names.join("\n") + "\n" : "";
}

/* ── Board edits ───────────────────────────────────── */
// The changes the builder's board makes to the project. Each one leaves the
// project valid; the board saves an undo snapshot before calling it.

function slugName(val) {
  return String(val || "").trim().toLowerCase().replace(/\s+/g, "-");
}

// An empty namespace means the project has none.
function setNamespace(val) {
  carryingDecisions(() => setNamespaceOnly(val));
}

function setNamespaceOnly(val) {
  namespaceValue = slugName(val);
  namespaceEnabled = !!namespaceValue;
  const has = axes.some((a) => a.slot === "namespace");
  if (namespaceEnabled && !has) {
    axes.unshift({ id: "namespace", name: "namespace", locked: true, slot: "namespace" });
  } else if (!namespaceEnabled && has) {
    axes = axes.filter((a) => a.slot !== "namespace");
  }
}

function isValidAxisName(name, exceptAxId) {
  return (
    !!name &&
    !RESERVED_AXIS_NAMES.has(name) &&
    !axes.some((a) => a.id !== exceptAxId && a.name === name)
  );
}

// Adds an axis to the formula (and so to every category), before scale in
// Tier 1 and last in Tier 2. Returns the new axis id, or null for a missing,
// reserved or duplicate name.
// A new axis named "state" starts with the default states in every
// category's ALL group; any other new axis starts empty.
function insertAxis(name) {
  const slug = slugName(name);
  if (!isValidAxisName(slug)) return null;
  const ax = { id: "ax" + ++axisSeq, name: slug, locked: false, slot: "middle" };
  const scaleIdx = scaleAxisIndex();
  axes.splice(scaleIdx < 0 ? axes.length : scaleIdx, 0, ax);
  categories.forEach((c) => {
    c.values[ax.id] = mkAxisEntry();
    if (isStateAxis(ax)) allGroup(c.values[ax.id]).generator = mkGenerator(DEFAULT_STATES);
  });
  return ax.id;
}

/* ── Default states ────────────────────────────────── */
// The interaction states a "state" axis starts with. "default" is a real
// value here: only bracketed values like [default] are left out of names.
const DEFAULT_STATES = ["default", "hover", "focus", "focus-visible", "active", "disabled", "visited"];

function isStateAxis(ax) {
  return !!ax && ax.name === "state";
}

// True when an axis named state has an ALL group that isn't exactly the
// default states as a literal list (a value was removed, renamed or added,
// or the group generates its values).
function canRestoreDefaultStates(catId, axId) {
  const entry = findEntry(catId, axId);
  if (!entry || !isStateAxis(axes.find((a) => a.id === axId))) return false;
  const gen = allGroup(entry).generator;
  return gen.type !== "custom" || JSON.stringify(gen.list) !== JSON.stringify(DEFAULT_STATES);
}

// Replaces the state axis's ALL list with the default states. Conditional
// groups are left alone.
function restoreDefaultStates(catId, axId) {
  if (!canRestoreDefaultStates(catId, axId)) return false;
  allGroup(findEntry(catId, axId)).generator = mkGenerator(DEFAULT_STATES);
  return true;
}

function renameAxis(axId, name) {
  const ax = axes.find((a) => a.id === axId);
  const slug = slugName(name);
  if (!ax || ax.slot !== "middle" || !isValidAxisName(slug, axId)) return false;
  ax.name = slug;
  return true;
}

// Swaps an axis with its neighbour (dir -1 earlier, +1 later). Category stays
// first and Tier 1's scale stays last. A condition may only name earlier axes,
// so conditions that would point forward are dropped.
// Moving an axis: index is where it ends up in the formula. Only middle axes
// move, and they stay after category, and before scale when Tier 1 keeps
// scale last.
function canMoveAxisTo(axId, index) {
  const i = axisIndexById(axId);
  if (i < 0 || axes[i].slot !== "middle" || index === i) return false;
  const scaleIdx = scaleAxisIndex();
  return index > categoryAxisIndex() && index < (scaleIdx >= 0 ? scaleIdx : axes.length);
}

function axesAfterMove(axId, index) {
  const order = axes.filter((a) => a.id !== axId);
  order.splice(index, 0, axes[axisIndexById(axId)]);
  return order;
}

// The categories where moving an axis would leave some group with a condition
// on an axis that no longer comes before it. That part of the condition is
// dropped, and a group left with no condition is removed.
function conditionsLostByMove(axId, index) {
  if (!canMoveAxisTo(axId, index)) return [];
  const position = new Map(axesAfterMove(axId, index).map((a, k) => [a.id, k]));
  return categories
    .filter((c) =>
      Object.entries(c.values).some(([onAxis, entry]) =>
        conditionalGroups(entry).some((g) =>
          Object.keys(g.condition).some((condAxis) => position.get(condAxis) > position.get(onAxis)),
        ),
      ),
    )
    .map((c) => c.name);
}

function moveAxisTo(axId, index) {
  return carryingDecisions(() => moveAxisToOnly(axId, index));
}

function moveAxisToOnly(axId, index) {
  if (!canMoveAxisTo(axId, index)) return false;
  axes = axesAfterMove(axId, index);
  categories.forEach(normalizeCategory);
  return true;
}

// One step earlier (dir -1) or later (dir 1).
function canMoveAxis(axId, dir) {
  return canMoveAxisTo(axId, axisIndexById(axId) + dir);
}

function moveAxis(axId, dir) {
  return moveAxisTo(axId, axisIndexById(axId) + dir);
}

// Names of the categories that hold at least one value on an axis, including
// categories where the axis is Unused (removing the axis loses those too).
function categoriesWithValuesOn(axId) {
  return categories
    .filter((c) => {
      const entry = c.values[axId];
      return entry && entry.groups.some((g) => genValues(g.generator).length);
    })
    .map((c) => c.name);
}

// Removes an axis from the whole project. Conditions on it go with it.
function removeAxis(axId) {
  const ax = axes.find((a) => a.id === axId);
  if (!ax || ax.slot !== "middle") return false;
  axes = axes.filter((a) => a !== ax);
  categories.forEach(normalizeCategory);
  return true;
}

/* Groups */
function findEntry(catId, axId) {
  const c = categories.find((x) => x.id === catId);
  const ax = axes.find((a) => a.id === axId);
  if (!c || !ax || !isConfigurableAxis(ax)) return null;
  return c.values[axId] || (c.values[axId] = mkAxisEntry());
}

function findGroup(catId, axId, groupId) {
  const entry = findEntry(catId, axId);
  return (entry && entry.groups.find((g) => g.id === groupId)) || null;
}

// The axes a group on axId may name in its condition: every earlier axis the
// category uses, with every value it can take (raw, so omitted values like
// "[base]" can be chosen). Values the given condition already names are kept,
// so they can be switched off after they were removed from the axis.
function conditionOptions(catId, axId, condition = {}) {
  const c = categories.find((x) => x.id === catId);
  const idx = axisIndexById(axId);
  if (!c || idx < 0) return [];
  return axes
    .slice(0, idx)
    .filter(isConfigurableAxis)
    .map((ax) => {
      const entry = c.values[ax.id];
      const values = entry && !entry.unused ? groupValues(entry.groups) : [];
      (condition[ax.id] || []).forEach((v) => values.includes(v) || values.push(v));
      return { axId: ax.id, name: ax.name, values };
    })
    .filter((o) => o.values.length);
}

// A condition in a few words, e.g. "brand · container/text", in axis order.
function conditionSummary(condition) {
  return Object.entries(condition)
    .sort(([a], [b]) => axisIndexById(a) - axisIndexById(b))
    .map(([, vals]) => vals.join("/"))
    .join(" · ");
}

function isValidCondition(axId, condition) {
  const idx = axisIndexById(axId);
  const entries = Object.entries(condition || {});
  return (
    entries.length > 0 &&
    entries.every(([condAx, vals]) => {
      const j = axisIndexById(condAx);
      return (
        j >= 0 && j < idx && isConfigurableAxis(axes[j]) &&
        Array.isArray(vals) && vals.length > 0
      );
    })
  );
}

// Adds a conditional group with no values yet. Returns its id, or null when the
// condition is empty or names an axis that isn't earlier.
function addGroup(catId, axId, condition) {
  const entry = findEntry(catId, axId);
  if (!entry || !isValidCondition(axId, condition)) return null;
  const cond = Object.fromEntries(
    Object.entries(condition).map(([k, vals]) => [k, [...new Set(vals)]]),
  );
  const group = mkGroup(cond, mkGenerator());
  entry.groups.push(group);
  return group.id;
}

function removeGroup(catId, axId, groupId) {
  const entry = findEntry(catId, axId);
  const group = findGroup(catId, axId, groupId);
  if (!group || isAllGroup(group)) return false;
  entry.groups = entry.groups.filter((g) => g !== group);
  return true;
}

// Switches one value of an earlier axis in or out of a group's condition.
// Refused (false) when it would leave the condition empty.
function toggleConditionValue(catId, axId, groupId, condAxId, value) {
  const group = findGroup(catId, axId, groupId);
  if (!group || isAllGroup(group)) return false;
  const next = { ...group.condition };
  const vals = next[condAxId] || [];
  next[condAxId] = vals.includes(value) ? vals.filter((v) => v !== value) : [...vals, value];
  if (!next[condAxId].length) delete next[condAxId];
  if (!isValidCondition(axId, next)) return false;
  group.condition = next;
  // A token type needs the axis right after category in the condition.
  const firstAx = typeAxis();
  if (group.tokenType && !(firstAx && firstAx.id in next)) delete group.tokenType;
  return true;
}

/* Values */
// Literal-list values. Adding to a group that generates its values (numeric,
// ordinal, t-shirt) first turns it into a literal list of those values.
function literalGenerator(group) {
  const gen = group.generator;
  if (gen.type !== "custom") {
    group.generator = mkGenerator(genValues(gen));
  }
  delete group.generator.listText;
  return group.generator;
}

function addGroupValue(catId, axId, groupId, value) {
  const group = findGroup(catId, axId, groupId);
  const val = String(value || "").trim();
  if (!group || !val) return false;
  const gen = literalGenerator(group);
  if (gen.list.includes(val)) return false;
  gen.list = [...gen.list, val];
  return true;
}

function renameGroupValue(catId, axId, groupId, index, value) {
  return carryingDecisions(() => renameGroupValueOnly(catId, axId, groupId, index, value));
}

function renameGroupValueOnly(catId, axId, groupId, index, value) {
  const group = findGroup(catId, axId, groupId);
  const val = String(value || "").trim();
  if (!group || !val) return false;
  const gen = literalGenerator(group);
  if (index < 0 || index >= gen.list.length) return false;
  if (gen.list.some((v, i) => v === val && i !== index)) return false;
  gen.list = gen.list.map((v, i) => (i === index ? val : v));
  return true;
}

function removeGroupValue(catId, axId, groupId, index) {
  const group = findGroup(catId, axId, groupId);
  if (!group) return false;
  const gen = literalGenerator(group);
  if (index < 0 || index >= gen.list.length) return false;
  gen.list = gen.list.filter((_, i) => i !== index);
  return true;
}

// Replaces a group's numeric, ordinal or t-shirt values with a literal list
// of the same values, which can then be edited one by one.
function convertToLiteralList(catId, axId, groupId) {
  const group = findGroup(catId, axId, groupId);
  if (!group || group.generator.type === "custom") return false;
  literalGenerator(group);
  return true;
}

// Switches how a group makes its values. The literal list and the range
// settings are kept, so switching back restores them.
function setGroupGenerator(catId, axId, groupId, type) {
  const group = findGroup(catId, axId, groupId);
  if (!group || !GENERATOR_TYPES.has(type)) return false;
  group.generator.type = type;
  if (!Array.isArray(group.generator.list)) group.generator.list = [];
  if (!group.generator.config) group.generator.config = {};
  delete group.generator.listText;
  return true;
}

// key is start, end or step (numeric, ordinal) or extra (t-shirt).
function setGeneratorConfig(catId, axId, groupId, key, value) {
  const group = findGroup(catId, axId, groupId);
  if (!group || !["start", "end", "step", "extra"].includes(key)) return false;
  group.generator.config = { ...(group.generator.config || {}), [key]: String(value) };
  return true;
}

// Whether a group may override its category's token type: its condition must
// include the axis right after category.
function canSetGroupTokenType(group) {
  const firstAx = typeAxis();
  return !!group && !isAllGroup(group) && !!firstAx && firstAx.id in group.condition;
}

// An empty type clears the override.
function setGroupTokenType(catId, axId, groupId, type) {
  const group = findGroup(catId, axId, groupId);
  if (!canSetGroupTokenType(group)) return false;
  if (!type) delete group.tokenType;
  else if (DTCG_TYPES.has(type)) group.tokenType = type;
  else return false;
  return true;
}

function setAxisUnused(catId, axId, unused) {
  const entry = findEntry(catId, axId);
  if (!entry) return false;
  if (unused) entry.unused = true;
  else delete entry.unused;
  return true;
}

/* Categories */
function isValidCategoryName(name, exceptId) {
  return !!name && !categories.some((c) => c.id !== exceptId && c.name === name);
}

// Returns the new category's id, or null for a missing or duplicate name.
function addCategory(name, dtcgType = "") {
  const slug = slugName(name);
  if (!isValidCategoryName(slug)) return null;
  const c = {
    id: "cat" + ++catSeq,
    name: slug,
    dtcgType: DTCG_TYPES.has(dtcgType) ? dtcgType : "",
    values: {},
  };
  initCategoryValues(c);
  categories.push(c);
  return c.id;
}

function renameCategory(catId, name) {
  return carryingDecisions(() => renameCategoryOnly(catId, name));
}

function renameCategoryOnly(catId, name) {
  const c = categories.find((x) => x.id === catId);
  const slug = slugName(name);
  if (!c || !isValidCategoryName(slug, catId)) return false;
  c.name = slug;
  return true;
}

// An empty type clears it.
function setCategoryType(catId, type) {
  const c = categories.find((x) => x.id === catId);
  if (!c || (type && !DTCG_TYPES.has(type))) return false;
  c.dtcgType = type || "";
  return true;
}

function removeCategory(catId) {
  const before = categories.length;
  categories = categories.filter((c) => c.id !== catId);
  return categories.length < before;
}

/* ── Legacy project files (version 1 and 2) ──────────────────────────────
 * Before groups, an axis value was either flat ({type, config, list}) or
 * branched ({mode: "branched", branches: [{id, value, dtcgType, values}]}),
 * where each branch held its own values for every later axis. A values map
 * could also hold _combinationConfig: generated rules (multi-select blocks
 * whose combinations were all made) and explicit combinations (exact paths).
 * Version 1 files could also store a category in "families" mode.
 *
 * These functions only run while loading such a file: they normalise and
 * validate it the way the old builder did, then convert it to groups.
 */
function convertLegacyProject() {
  categories.forEach(legacyNormalizeCategory);
  syncScaleAxisSlots();
  categories.forEach(legacyNormalizeCategory);
  for (const c of categories) {
    const err = legacyValidateValues(c.values, c.name, firstConfigurableAxisIndex(), []);
    if (err) return err;
  }
  categories.forEach((c) => {
    c.values = convertLegacyValues(c.values);
    delete c.mode;
    delete c.families;
    normalizeCategory(c);
  });
  return null;
}

function legacyIsBranched(av) {
  return !!av && av.mode === "branched";
}

function legacyShadowSubsequentAxes(values, branchedAxId) {
  axes.slice(axisIndexById(branchedAxId) + 1).filter(isConfigurableAxis).forEach((ax) => {
    values[ax.id] = { type: "unused", config: {}, list: [] };
  });
}

function legacyNormalizeValuesScope(values, startAxisIdx) {
  Object.keys(values).forEach((key) => {
    const idx = axisIndexById(key);
    if (idx >= 0 && isConfigurableAxis(axes[idx]) && idx < startAxisIdx) delete values[key];
  });
  for (let i = startAxisIdx; i < axes.length; i++) {
    const ax = axes[i];
    if (!isConfigurableAxis(ax)) continue;
    if (!values[ax.id]) values[ax.id] = mkGenerator();
    const av = values[ax.id];
    if (legacyIsBranched(av)) {
      legacyShadowSubsequentAxes(values, ax.id);
      av.branches.forEach((br) => {
        if (!br.values) br.values = {};
        legacyNormalizeValuesScope(br.values, i + 1);
      });
      break;
    }
  }
}

function legacyMigrateFamiliesMode(c) {
  if (c.mode !== "families" || !Array.isArray(c.families) || !c.families.length)
    return;
  let familyAx =
    axes.find((a) => a.slot === "middle" && a.name === "family") ||
    axes.find((a) => a.slot === "middle");
  if (!familyAx) {
    const insertAt = scaleAxisIndex();
    familyAx = {
      id: "ax" + (maxSeq(axes.map((a) => a.id), "ax") + 1),
      name: "family",
      locked: false,
      slot: "middle",
    };
    axes.splice(insertAt < 0 ? axes.length : insertAt, 0, familyAx);
  }
  c.values[familyAx.id] = {
    mode: "branched",
    branches: c.families.map((f) => ({
      value: f.name,
      values: { scale: f.scale || mkGenerator() },
    })),
  };
  legacyShadowSubsequentAxes(c.values, familyAx.id);
}

function legacyNormalizeCategory(c) {
  if (typeof c.dtcgType !== "string" || !DTCG_TYPES.has(c.dtcgType)) {
    c.dtcgType = "";
  }
  legacyMigrateFamiliesMode(c);
  delete c.mode;
  delete c.families;
  legacyNormalizeValuesScope(c.values, firstConfigurableAxisIndex());
}

// The axes a combination scope ranges over, with their values; null when the
// scope contains a branched axis (its combination rules were then ignored).
function legacyCombinationAxes(values, startAxisIdx) {
  const out = [];
  for (let i = startAxisIdx; i < axes.length; i++) {
    const ax = axes[i];
    if (!isConfigurableAxis(ax)) continue;
    const av = values[ax.id];
    if (!av || av.type === "unused") continue;
    if (legacyIsBranched(av)) return null;
    out.push({ ax, values: genValues(av).filter(Boolean) });
  }
  return out;
}

function legacyValidateValues(values, categoryName, startAxisIdx, branchPath) {
  const cfg = values._combinationConfig;
  if (cfg) {
    const defs = legacyCombinationAxes(values, startAxisIdx);
    if (!defs) return "Combination rules cannot contain a branched axis; configure rules inside that branch instead.";
    for (const [ruleIdx, rule] of (cfg.rules || []).entries()) {
      for (const { ax, values: options } of defs) {
        const selected = rule.selections && rule.selections[ax.id];
        if (!Array.isArray(selected) || !selected.length)
          return `Generated rule ${ruleIdx + 1} in category "${categoryName}" is missing values for axis "${ax.name}".`;
        if (selected.some((value) => !options.includes(value)))
          return `Generated rule ${ruleIdx + 1} in category "${categoryName}" contains a value not defined on axis "${ax.name}".`;
      }
    }
    for (const [additionIdx, addition] of (cfg.additions || []).entries()) {
      for (const { ax, values: options } of defs) {
        if (!options.includes(addition[ax.id]))
          return `Explicit combination ${additionIdx + 1} in category "${categoryName}" contains a value not defined on axis "${ax.name}".`;
      }
    }
  }
  for (let i = startAxisIdx; i < axes.length; i++) {
    const ax = axes[i];
    if (!isConfigurableAxis(ax)) continue;
    const av = values[ax.id];
    if (!legacyIsBranched(av)) continue;
    if (!Array.isArray(av.branches) || !av.branches.length)
      return `Branched axis "${ax.name}" in category "${categoryName}" has no branches.`;
    const names = new Set();
    for (const br of av.branches) {
      if (!br.value)
        return `A branch on "${ax.name}" in category "${categoryName}" is missing a value.`;
      if (names.has(br.value))
        return `Duplicate branch "${br.value}" on "${ax.name}" in category "${categoryName}".`;
      names.add(br.value);
      if (br.dtcgType != null && br.dtcgType !== "" && !DTCG_TYPES.has(br.dtcgType))
        return `Unknown token type "${br.dtcgType}" in category "${categoryName}" at subcategory path "${[...branchPath, br.value].join(" / ")}".`;
      const nested = legacyValidateValues(br.values || {}, categoryName, i + 1, [...branchPath, br.value]);
      if (nested) return nested;
    }
    break;
  }
  return null;
}

function legacyGenerator(av) {
  const gen = {
    type: GENERATOR_TYPES.has(av.type) ? av.type : "custom",
    config: { ...(av.config || {}) },
    list: Array.isArray(av.list) ? av.list.slice() : [],
  };
  if (av.listText != null) gen.listText = av.listText;
  return gen;
}

function conditionKey(condition) {
  return JSON.stringify(
    Object.keys(condition).sort().map((k) => [k, condition[k].slice().sort()]),
  );
}

// Converts one category's legacy values map to axis entries. Each branch and
// combination scope becomes conditional groups whose condition is the path of
// branch values (and, for combinations, the earlier values in the rule) that
// leads to it. The result makes exactly the same token names and types.
function convertLegacyValues(rootValues) {
  const out = {};
  axes.filter(isConfigurableAxis).forEach((ax) => (out[ax.id] = mkAxisEntry()));

  function emit(ax, condition, generator, unused) {
    const entry = out[ax.id];
    if (!Object.keys(condition).length) {
      if (unused) entry.unused = true;
      else allGroup(entry).generator = generator;
      return;
    }
    entry.groups.push(mkGroup(condition, unused ? mkGenerator() : generator));
  }

  const typedBranches = [];

  function convertScope(values, condition, startIdx) {
    const cfg = values._combinationConfig;
    const defs = cfg && legacyCombinationAxes(values, startIdx);
    if (defs) {
      convertCombinations(values, cfg, defs, condition, startIdx);
      return;
    }
    for (let i = startIdx; i < axes.length; i++) {
      const ax = axes[i];
      if (!isConfigurableAxis(ax)) continue;
      const av = values[ax.id];
      if (legacyIsBranched(av)) {
        emit(ax, condition, mkGenerator(av.branches.map((b) => b.value)));
        av.branches.forEach((br) => {
          const sub = { ...condition, [ax.id]: [br.value] };
          convertScope(br.values || {}, sub, i + 1);
          if (br.dtcgType) typedBranches.push({ condition: sub, fromIdx: i + 1, type: br.dtcgType });
        });
        return;
      }
      emit(ax, condition, av ? legacyGenerator(av) : mkGenerator(), !!av && av.type === "unused");
    }
  }

  // Every rule (and explicit combination) is a product of per-axis choices.
  // Axis j gets one group per distinct set of choices on the axes before it,
  // holding the union of the choices on axis j.
  function convertCombinations(values, cfg, defs, condition, startIdx) {
    const inDefs = new Set(defs.map((d) => d.ax.id));
    axes.slice(startIdx).forEach((ax) => {
      if (isConfigurableAxis(ax) && !inDefs.has(ax.id)) emit(ax, condition, mkGenerator(), true);
    });
    const rules = [
      ...(cfg.rules || []).map((r) => defs.map((d) => (r.selections && r.selections[d.ax.id]) || d.values)),
      ...(cfg.additions || []).map((a) => defs.map((d) => [a[d.ax.id]])),
    ];
    defs.forEach((d, j) => {
      const merged = new Map();
      rules.forEach((sel) => {
        const cond = { ...condition };
        for (let k = 0; k < j; k++) cond[defs[k].ax.id] = sel[k].slice();
        const key = conditionKey(cond);
        if (!merged.has(key)) merged.set(key, { cond, values: [] });
        const group = merged.get(key);
        sel[j].forEach((v) => {
          if (!group.values.includes(v)) group.values.push(v);
        });
      });
      if (!merged.size) emit(d.ax, condition, mkGenerator(), false);
      merged.forEach(({ cond, values: vals }) => emit(d.ax, cond, mkGenerator(vals), false));
    });
  }

  convertScope(rootValues, {}, firstConfigurableAxisIndex());

  // A branch's token type moves to the group on the next axis whose condition
  // ends with that branch. Groups may only set a type when their condition
  // includes the axis right after category, so for a branch deeper in the
  // formula the type goes on an extra group with no values whose condition
  // also lists every value that axis has today. It only ever matches where the
  // branch's own group does, so it changes no names, and the branch's values
  // don't depend on that list if the first axis is edited later.
  // Types that can't be expressed this way are dropped: a branch on the last
  // axis, or a deeper branch when the first axis is unused or has no values.
  const firstAx = typeAxis();
  typedBranches.forEach(({ condition, fromIdx, type }) => {
    const next = axes.slice(fromIdx).find(isConfigurableAxis);
    if (!next) return;
    const entry = out[next.id];
    const group = entry.groups.find(
      (g) => !isAllGroup(g) && conditionKey(g.condition) === conditionKey(condition),
    );
    if (!group) return;
    if (firstAx.id in condition) {
      group.tokenType = type;
      return;
    }
    const firstEntry = out[firstAx.id];
    const firstValues = firstEntry.unused ? [] : genValues(allGroup(firstEntry).generator);
    if (!firstValues.length) return;
    const typed = mkGroup({ [firstAx.id]: firstValues.slice(), ...condition }, mkGenerator());
    typed.tokenType = type;
    entry.groups.push(typed);
  });

  return out;
}

/* ── Presets ───────────────────────────────────────── */
// The examples in the settings window, in the order it lists them.
// The five original presets are written in the version 2 project format and
// converted to groups by loadTierState, like any old project file; newer
// presets are written with groups.
const PRESETS = [
  { key: "basic", tier: "tier1", label: "Basic (category + scale)" },
  { key: "full", tier: "tier1", label: "Category + family + scale" },
  { key: "families", tier: "tier1", label: "Grouped scales (border)" },
  { key: "semantic-color", tier: "tier2", label: "Semantic color" },
  { key: "typography-compound", tier: "tier2", label: "Typography compound" },
  { key: "multi-brand-semantic", tier: "tier2", label: "Multi-brand semantic (Mosaic-style)" },
];

function presetsForTier(mode) {
  return PRESETS.filter((p) => p.tier === mode);
}

const CATEGORY_AXIS = { id: "category", name: "category", locked: true, slot: "category" };
const NAMESPACE_AXIS = { id: "namespace", name: "namespace", locked: true, slot: "namespace" };
const SCALE_AXIS = { id: "scale", name: "scale", locked: true, slot: "scale" };
const v2List = (...list) => ({ type: "custom", config: {}, list });
const v2Range = (type, start, end, step) => ({ type, config: { start, end, step }, list: [] });
const V2_TSHIRT = { type: "tshirt", config: { extra: "0" }, list: [] };
const V2_UNUSED = { type: "unused", config: {}, list: [] };

// A version 3 axis entry: an ALL group of literal values plus conditional
// groups given as [condition, values].
function presetEntry(prefix, all, conditional = [], generator) {
  const groups = [
    { id: `${prefix}-all`, condition: {}, generator: generator || { type: "custom", config: {}, list: all } },
    ...conditional.map(([condition, list], i) => ({
      id: `${prefix}-${i + 1}`,
      condition,
      generator: { type: "custom", config: {}, list },
    })),
  ];
  return { groups };
}
const presetUnused = (prefix) => ({ unused: true, groups: [{ id: `${prefix}-all`, condition: {}, generator: { type: "custom", config: {}, list: [] } }] });

const PRESET_PROJECTS = {
  basic: {
    version: 2,
    axes: [CATEGORY_AXIS, SCALE_AXIS],
    categories: [
      { id: "cat1", name: "space", dtcgType: "dimension", values: { scale: v2Range("numeric", "4", "64", "4") } },
      { id: "cat2", name: "border-radius", dtcgType: "dimension", values: { scale: V2_TSHIRT } },
    ],
  },
  full: {
    version: 2,
    axes: [CATEGORY_AXIS, { id: "ax1", name: "family", locked: false, slot: "middle" }, SCALE_AXIS],
    categories: [
      {
        id: "cat1",
        name: "color",
        dtcgType: "color",
        values: { ax1: v2List("blue", "red", "green", "gray"), scale: v2Range("ordinal", "100", "900", "100") },
      },
      { id: "cat2", name: "space", dtcgType: "dimension", values: { ax1: V2_UNUSED, scale: v2Range("numeric", "4", "64", "4") } },
    ],
  },
  families: {
    version: 2,
    namespaceEnabled: true,
    namespaceValue: "ds",
    axes: [NAMESPACE_AXIS, CATEGORY_AXIS, { id: "ax1", name: "family", locked: false, slot: "middle" }, SCALE_AXIS],
    categories: [
      {
        id: "cat1",
        name: "border",
        dtcgType: "dimension",
        values: {
          ax1: {
            mode: "branched",
            branches: [
              { id: "br1", value: "radius", values: { scale: V2_TSHIRT } },
              { id: "br2", value: "width", values: { scale: v2Range("numeric", "1", "4", "1") } },
            ],
          },
          scale: V2_UNUSED,
        },
      },
    ],
  },
  "semantic-color": {
    version: 2,
    axes: [
      CATEGORY_AXIS,
      { id: "ax1", name: "role", locked: false, slot: "middle" },
      { id: "ax2", name: "emphasis", locked: false, slot: "middle" },
      SCALE_AXIS,
    ],
    categories: [
      {
        id: "cat1",
        name: "color",
        dtcgType: "color",
        values: {
          ax1: v2List("action", "text", "surface"),
          ax2: v2List("primary", "secondary", "subtle"),
          scale: V2_UNUSED,
        },
      },
    ],
  },
  "typography-compound": {
    version: 2,
    axes: [CATEGORY_AXIS, { id: "ax1", name: "hierarchy", locked: false, slot: "middle" }, SCALE_AXIS],
    categories: [
      {
        id: "cat1",
        name: "typography",
        dtcgType: "typography",
        values: { ax1: v2List("display", "heading", "body", "caption"), scale: V2_TSHIRT },
      },
    ],
  },
  // Mosaic (mds) is example content: a multi-brand semantic color system.
  // Variants depend on the family, feedback colors need fewer roles, and the
  // base prominence and default state add nothing to a name.
  "multi-brand-semantic": {
    version: STATE_VERSION,
    namespaceEnabled: true,
    namespaceValue: "mds",
    axes: [
      NAMESPACE_AXIS,
      CATEGORY_AXIS,
      { id: "family", name: "family", locked: false, slot: "middle" },
      { id: "variant", name: "variant", locked: false, slot: "middle" },
      { id: "role", name: "role", locked: false, slot: "middle" },
      { id: "prominence", name: "prominence", locked: false, slot: "middle" },
      { id: "scale", name: "scale", locked: false, slot: "middle" },
      { id: "state", name: "state", locked: false, slot: "middle" },
    ],
    categories: [
      {
        id: "cat1",
        name: "color",
        dtcgType: "color",
        values: {
          family: presetEntry("color-family", ["brand", "feedback", "neutral"]),
          variant: presetEntry("color-variant", [], [
            [{ family: ["brand"] }, ["primary", "secondary", "accent"]],
            [{ family: ["feedback"] }, ["critical", "caution", "positive", "info"]],
          ]),
          role: presetEntry("color-role", ["container", "on-container", "text", "icon", "border"], [
            [{ family: ["feedback"] }, ["container", "text", "icon"]],
          ]),
          prominence: presetEntry("color-prominence", ["[base]", "bold", "subtle"]),
          scale: presetUnused("color-scale"),
          state: presetEntry("color-state", ["[default]", "hover", "focus", "active", "disabled"]),
        },
      },
      {
        id: "cat2",
        name: "space",
        dtcgType: "dimension",
        values: {
          family: presetEntry("space-family", ["inset", "stack", "inline"]),
          variant: presetUnused("space-variant"),
          role: presetUnused("space-role"),
          prominence: presetUnused("space-prominence"),
          scale: presetEntry("space-scale", [], [], { type: "tshirt", config: { extra: "0" }, list: [] }),
          state: presetUnused("space-state"),
        },
      },
    ],
  },
};

// The tier a preset describes, ready for loadTierState, or null for an unknown
// key. Each preset states its own file version; the tier and an empty
// namespace are filled in. Each call returns a fresh copy.
function presetProject(key) {
  const preset = PRESETS.find((p) => p.key === key);
  if (!preset) return null;
  const p = JSON.parse(JSON.stringify(PRESET_PROJECTS[key]));
  return {
    tierMode: preset.tier,
    namespaceEnabled: false,
    namespaceValue: "",
    ...p,
  };
}

/* ── The project ───────────────────────────────────── */
// A project is a title and two tiers. Everything else (namespace, axes,
// categories) belongs to one tier and can differ between them.

function otherTier(mode) {
  return mode === "tier2" ? "tier1" : "tier2";
}

// What a tier starts as: one color category with no values, no namespace.
// Loading it fills in the rest.
function emptyTier(mode) {
  return {
    version: STATE_VERSION,
    tierMode: mode,
    namespaceEnabled: false,
    namespaceValue: "",
    axes: [CATEGORY_AXIS, SCALE_AXIS].map((a) => ({ ...a })),
    categories: [{ id: "cat1", name: "color", dtcgType: "color", values: {} }],
  };
}

function tierState(mode) {
  return mode === tierMode ? serializeTier() : parkedTiers[mode] || emptyTier(mode);
}

function switchTier(mode) {
  if (!TIERS.includes(mode) || mode === tierMode) return;
  loadTierState(tierState(mode));
}

// Runs fn with the given tier current, then switches back.
function withTier(mode, fn) {
  const back = tierMode;
  switchTier(mode);
  try {
    return fn();
  } finally {
    switchTier(back);
  }
}

// Empties the current tier. The other tier and the title stay.
function clearTier() {
  loadTierState(emptyTier(tierMode));
}

// Both tiers are loaded, not just parked, so that switching to one later adds
// nothing to it and an untouched project never looks edited.
function resetProject() {
  projectTitle = DEFAULT_PROJECT_TITLE;
  projectValues = { tier1: {}, tier2: {} };
  projectRecords = { tier1: {}, tier2: {} };
  projectStateMeanings = {};
  projectOwnSettings = {};
  projectUnattached = emptyUnattached();
  loadTierState(emptyTier("tier2"));
  loadTierState(emptyTier("tier1"));
  emptyProject = projectContent();
}

// Empties the whole project, and stays in the tier shown.
function clearProject() {
  const shown = tierMode;
  resetProject();
  switchTier(shown);
}

// The project as text, whichever tier is shown.
function projectContent() {
  const { tierMode: _shown, ...content } = serializeProject();
  return JSON.stringify(content);
}

// An empty project as text, which resetProject fills in.
let emptyProject = null;
const isProjectEmpty = () => projectContent() === emptyProject;

// The parked tier only changes when it is made current, so its count is kept
// until then.
const parkedCounts = new WeakMap();
function tierTokenCount(mode) {
  if (mode === tierMode) return tokenCount();
  const parked = parkedTiers[mode];
  if (parked && parkedCounts.has(parked)) return parkedCounts.get(parked);
  const count = withTier(mode, tokenCount);
  parkedCounts.set(parkedTiers[mode], count);
  return count;
}

// The project without its values.
function serializeNames() {
  const tiers = {};
  TIERS.forEach((mode) => {
    const { version, tierMode: _mode, ...tier } = tierState(mode);
    tiers[mode] = JSON.parse(JSON.stringify(tier));
  });
  return { version: PROJECT_VERSION, projectTitle, tierMode, tiers };
}

function serializeProject() {
  return { ...serializeNames(), ...serializeDecisions() };
}

// What a project holds besides its names: values, decision records, state
// meanings and, when there are any, the unattached list and settings.
function serializeDecisions() {
  const hasUnattached = TIERS.some((mode) => Object.values(projectUnattached[mode]).some((list) => list.length));
  return JSON.parse(
    JSON.stringify({
      values: projectValues,
      records: projectRecords,
      stateMeanings: projectStateMeanings,
      ...(hasUnattached && { unattached: projectUnattached }),
      ...(Object.keys(projectOwnSettings).length && { settings: projectOwnSettings }),
    }),
  );
}

// The one tier a project file from before version 4 holds, or null for a file
// that holds both.
function projectFileTier(data) {
  if (!isPlainObject(data) || TWO_TIER_VERSIONS.has(data.version)) return null;
  return data.tierMode === "tier2" ? "tier2" : "tier1";
}

// Loads a project file of any version. One that holds both tiers replaces the
// whole project, values included; a version 4 file has none. An older one
// replaces only the names of the tier it was made for, so the other tier and
// all values stay, and its title is used only if the project has none of its
// own. Returns an error message, or null when the file loaded; on error the
// previous project is kept.
function loadProject(data) {
  const holdsBoth = isPlainObject(data) && TWO_TIER_VERSIONS.has(data.version);
  const v5 = holdsBoth && data.version === PROJECT_VERSION;
  const values = v5 ? data.values : {};
  const records = (v5 && data.records) || {};
  const meanings = (v5 && data.stateMeanings) || {};
  const unattached = (v5 && data.unattached) || {};
  const settings = v5 && data.settings !== undefined ? data.settings : {};
  const err =
    (holdsBoth && (validateValues(values) || validateRecords(records, meanings) || validateUnattached(unattached) || validateSettings(settings))) ||
    loadNames(data);
  if (err) return err;
  if (holdsBoth) {
    projectValues = JSON.parse(JSON.stringify({ tier1: {}, tier2: {}, ...values }));
    projectRecords = JSON.parse(JSON.stringify({ tier1: {}, tier2: {}, ...records }));
    projectStateMeanings = JSON.parse(JSON.stringify(meanings));
    projectUnattached = readUnattached(unattached);
    projectOwnSettings = { ...settings };
  }
  return null;
}

// Loads a project file's names as loadProject does, and leaves values alone.
function loadNames(data) {
  if (!isPlainObject(data)) return "Invalid project data.";
  let title = String(data.projectTitle || "").trim();
  if (!TWO_TIER_VERSIONS.has(data.version)) {
    const err = loadTierState(data);
    if (err) return err;
    if (projectTitle !== DEFAULT_PROJECT_TITLE) title = projectTitle;
    else if (OLD_DEFAULT_TITLES.has(title)) title = "";
  } else {
    if (!TIERS.includes(data.tierMode)) return "Invalid tier mode.";
    if (!isPlainObject(data.tiers)) return "Project is missing its tiers.";
    const previous = serializeNames();
    const err = loadTiers(data);
    if (err) {
      loadTiers(previous);
      return err;
    }
  }
  projectTitle = title || DEFAULT_PROJECT_TITLE;
  return null;
}

// Loads both tiers of a project that holds both, its current tier last.
function loadTiers(project) {
  for (const mode of [otherTier(project.tierMode), project.tierMode]) {
    const tier = project.tiers[mode];
    if (!isPlainObject(tier)) return `Project is missing ${TIER_LABELS[mode]}.`;
    const err = loadTierState({ ...tier, version: STATE_VERSION, tierMode: mode });
    if (err) return `${TIER_LABELS[mode]}: ${err}`;
  }
  return null;
}

/* ── Naming history ────────────────────────────────── */
// A step of the naming builder's undo history holds the names to go back to.
// Values, decision records, state meanings and settings are left as they are now,
// so ones written since then stay, and are carried back through any rename, as an edit
// carries them forward. A step marked replaces, for a change that put in a
// whole tier, carries nothing, as its categories are unrelated ones. Only a
// step that replaced names outright (see replaceNames), or the whole project,
// also holds the values and the rest it changed, each as { from, to }. One for
// the project settings holds only those, and no names.
const DECISION_PARTS = ["values", "records", "stateMeanings", "unattached", "settings"];

// The step back to a project as it was before the change just made to it.
function undoStep(before) {
  const { values, records = {}, stateMeanings = {}, unattached = emptyUnattached(), settings = {}, ...names } = before;
  const now = { unattached: emptyUnattached(), settings: {}, ...serializeDecisions() };
  const was = { values, records: { tier1: {}, tier2: {}, ...records }, stateMeanings, unattached, settings };
  const step = { ...names, replaces: true };
  DECISION_PARTS.forEach((part) => {
    if (JSON.stringify(now[part]) !== JSON.stringify(was[part])) step[part] = { from: now[part], to: was[part] };
  });
  return step;
}

// Makes a change that puts other names in place of a tier's or the project's,
// such as clearTier. Returns what it left unattached, as noticingUnattached
// does, and the step back, or null when it changed nothing.
function replaceNames(change) {
  const before = serializeProject();
  const { left } = noticingUnattached(change);
  const changed = JSON.stringify(serializeProject()) !== JSON.stringify(before);
  return { left, step: changed ? undoStep(before) : null };
}

// Takes a step and returns the one that undoes it. A step shows the tier it
// changes, so the one back is marked with the same tier. One without names
// stays in the tier shown.
function applyStep(step) {
  const back = step.tiers ? applyNames(step) : {};
  DECISION_PARTS.forEach((part) => {
    if (!step[part]) return;
    const { from, to } = step[part];
    changeDecisions(part, from, to);
    back[part] = { from: to, to: from };
  });
  return back;
}

function applyNames(step) {
  const back = { ...serializeNames(), tierMode: step.tierMode, ...(step.replaces && { replaces: true }) };
  const before = step.replaces ? null : bothNameStates();
  loadNames(step);
  if (before) carryDecisions(before, bothNameStates());
  return back;
}

/* ── Values ────────────────────────────────────────── */
// Each tier's values by token name, its parts joined with dots (the way an
// alias names a token): { "opacity.half": { value: 0.5, type: "number" } }.
// Beside those, an entry can have a description, and extensions: what other
// tools keep in an imported token's $extensions. A
// value is wrapped in an object so modes can be added beside it. This file
// only carries values through saving, loading and renaming (see "Renamed and
// removed names", where the one thing it reads in a value is a token name in
// braces); token-values-model.js decides what they can be.

function validateValues(values = {}) {
  const ok =
    isPlainObject(values) &&
    TIERS.every((mode) => {
      const tier = values[mode] === undefined ? {} : values[mode];
      return (
        isPlainObject(tier) &&
        Object.values(tier).every(
          (entry) =>
            isPlainObject(entry) &&
            (entry.value !== undefined || typeof entry.description === "string" || isPlainObject(entry.extensions)),
        )
      );
    });
  return ok ? null : "Project has invalid token values.";
}

// Puts back the values, records, state meanings or settings a step replaced: every one
// that still has its "from" entry gets its "to" entry. One changed since keeps
// that.
function changeDecisions(part, from, to) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const change = (map, from, to) =>
    new Set([...Object.keys(from), ...Object.keys(to)]).forEach((key) => {
      if (!same(map[key], from[key])) return;
      if (to[key] !== undefined) map[key] = JSON.parse(JSON.stringify(to[key]));
      else delete map[key];
    });
  if (part === "stateMeanings") return change(projectStateMeanings, from, to);
  if (part === "settings") return change(projectOwnSettings, from, to);
  if (part === "unattached")
    return TIERS.forEach((mode) => {
      if (same(projectUnattached[mode], from[mode])) projectUnattached[mode] = JSON.parse(JSON.stringify(to[mode]));
    });
  const maps = part === "values" ? projectValues : projectRecords;
  TIERS.forEach((mode) => change(maps[mode], from[mode] || {}, to[mode] || {}));
}

// Whether an entry holds nothing the author wrote, only what other tools keep in
// the token's $extensions. On its own, that isn't an unattached value.
function isOnlyExtensions(entry) {
  return entry.value === undefined && !entry.description;
}

function currentTier() {
  return tierMode;
}

/* ── Decision records ──────────────────────────────── */
// Each tier's decision records by name prefix, its parts joined with dots:
// { "m.color.brand": { status: "stable", what: "…" } }. State meanings are
// the project's, by state: { hover: "The pointer is over the element." }. As
// with values, token-values-model.js decides what they hold, apart from the
// covered names this file adds (see "Noticing what a change leaves unattached").

function validateRecords(records, meanings) {
  const ok =
    isPlainObject(records) &&
    TIERS.every((mode) => {
      const tier = records[mode] === undefined ? {} : records[mode];
      return isPlainObject(tier) && Object.values(tier).every(isPlainObject);
    }) &&
    isPlainObject(meanings) &&
    Object.values(meanings).every((m) => typeof m === "string");
  return ok ? null : "Project has invalid decision records.";
}

// The current tier's records, as a copy.
function recordEntries() {
  return JSON.parse(JSON.stringify(projectRecords[tierMode]));
}

// Sets the current tier's record for a prefix; null removes it.
function setRecordEntry(prefix, record) {
  if (record) projectRecords[tierMode][prefix] = JSON.parse(JSON.stringify(record));
  else delete projectRecords[tierMode][prefix];
}

// The current tier's namespace, or "" when its names have none.
function currentNamespace() {
  return namespaceEnabled ? namespaceValue : "";
}

function stateMeaningEntries() {
  return { ...projectStateMeanings };
}

// Sets what a state means in this project; null removes it.
function setStateMeaningEntry(state, text) {
  if (typeof text === "string") projectStateMeanings[state] = text;
  else delete projectStateMeanings[state];
}

// The current tier's entry for a token name, or undefined.
function valueEntry(name) {
  return projectValues[tierMode][name];
}

// Sets the current tier's entry for a token name; null removes it.
function setValueEntry(name, entry) {
  if (entry) projectValues[tierMode][name] = entry;
  else delete projectValues[tierMode][name];
}

// The current tier's entries by token name, as a copy.
function valueEntries() {
  return JSON.parse(JSON.stringify(projectValues[tierMode]));
}

/* ── Project settings ──────────────────────────────── */
// What static values are worked out for: the reference viewport's width and
// height, and the base font size, which is how big a rem is, all in px. They
// never change the CSS. Only those that aren't the defaults are saved, by
// name, such as { viewportWidth: 390 }.
const DEFAULT_SETTINGS = { viewportWidth: 1440, viewportHeight: 900, baseFontSize: 16 };
const SETTING_WORDS = { viewportWidth: "width", viewportHeight: "height", baseFontSize: "font size" };

function validateSettings(settings) {
  const ok = isPlainObject(settings) && Object.values(settings).every((n) => Number.isFinite(n) && n > 0);
  return ok ? null : "Project has invalid settings.";
}

function projectSettings() {
  return { ...DEFAULT_SETTINGS, ...projectOwnSettings };
}

// Changes the settings given, as typed. Returns { step }, the step back for
// applyStep; {} when they were set already; or { errors } with a message for
// each one that is wrong, and then changes none.
function changeSettings(typed) {
  const was = projectOwnSettings;
  const now = { ...was };
  const errors = {};
  for (const [key, input] of Object.entries(typed)) {
    const text = String(input).trim().replace(/\s*px$/i, "");
    const size = /^[\d.e+-]+$/i.test(text) ? Number(text) : NaN;
    if (!(Number.isFinite(size) && size > 0)) errors[key] = `Enter a ${SETTING_WORDS[key]} above 0, in px.`;
    else if (size === DEFAULT_SETTINGS[key]) delete now[key];
    else now[key] = size;
  }
  if (Object.keys(errors).length) return { errors };
  if (Object.keys(DEFAULT_SETTINGS).every((key) => was[key] === now[key])) return {};
  projectOwnSettings = now;
  return { step: { settings: { from: { ...now }, to: { ...was } } } };
}

// The current tier's unattached list (see "Renamed and removed names"), as a
// copy: { values: [{ name, entry }], records: [{ prefix, record }] }.
function unattachedEntries() {
  return JSON.parse(JSON.stringify(projectUnattached[tierMode]));
}

function setUnattachedEntries(lists) {
  projectUnattached[tierMode] = JSON.parse(JSON.stringify(lists));
}

/* ── Renamed and removed names ─────────────────────── */
// Values and records are kept by name, so a value whose token name is gone
// stays where it was: it is unattached, and it is back on its token if the
// name comes back. A rename moves them instead, along with the aliases and
// calculations that name a renamed token.
//
// Names have no lasting ids, but categories, axes and groups do. A token is
// the same token after an edit when it has the same category and takes the
// same value on each axis, by axis id; a value renamed in place in a group's
// list counts as the same value. So a new namespace or category name, axes in
// a new order and a renamed group value are renames, and nothing else is.
//
// An entry that can't take its new name, because the name is taken, stays
// under its old one. A token whose name didn't change keeps its own entry, and
// of the renamed ones, the first in token order gets the name. When the old
// name is taken too, or it now belongs to a different token, the entry goes to
// the tier's unattached list, as { name, entry } for a value or { prefix,
// record, covered } for a record, where covered is the token names it covered.
// It comes back from there when a later rename or undo frees its name: a value
// when a token moves away from that name, a record once its prefix covers
// those same names again, so it never lands on tokens it wasn't written for.

// The current tier's tokens, as { name, path, id }, and each literal list by
// category, axis and group id, which is how a renamed value is found.
function nameState() {
  const prefix = namespaceEnabled && namespaceValue ? [namespaceValue] : [];
  const tokens = categories.flatMap((c) =>
    tokenSegmentPaths(c, true).map(({ segments, chosen }) => {
      const path = [...prefix, c.name, ...segments.map((s) => s.val)];
      return { name: path.join("."), path, catId: c.id, chosen };
    }),
  );
  const lists = new Map();
  categories.forEach((c) =>
    Object.entries(c.values).forEach(([axId, entry]) =>
      entry.groups.forEach((g) => {
        if (g.generator.type === "custom") lists.set(JSON.stringify([c.id, axId, g.id]), g.generator.list);
      }),
    ),
  );
  return { tokens, lists };
}

const bothNameStates = () => Object.fromEntries(TIERS.map((mode) => [mode, withTier(mode, nameState)]));

const tokenId = (catId, chosen) =>
  JSON.stringify([catId, Object.keys(chosen).sort().map((axId) => [axId, chosen[axId]])]);

// The group values renamed between two states, by category and axis:
// { "[catId,axId]": { old: new } }. A list that kept its length and changed at
// some places renamed the values there.
function renamedValues(before, after) {
  const renamed = {};
  before.lists.forEach((list, key) => {
    const now = after.lists.get(key);
    if (!now || now.length !== list.length) return;
    const where = JSON.stringify(JSON.parse(key).slice(0, 2));
    list.forEach((v, i) => {
      if (now[i] === v) return;
      renamed[where] = renamed[where] || {};
      if (!(v in renamed[where])) renamed[where][v] = now[i];
    });
  });
  return renamed;
}

// Where each token of before went in after, as a list in before's token order
// of { name, path, to }, where to is the token it became, or null when it is
// gone.
function tokenMoves(before, after) {
  const byId = new Map();
  after.tokens.forEach((t) => byId.has(tokenId(t.catId, t.chosen)) || byId.set(tokenId(t.catId, t.chosen), t));
  const renamed = renamedValues(before, after);
  return before.tokens.map((t) => {
    const chosen = { ...t.chosen };
    Object.keys(chosen).forEach((axId) => {
      const map = renamed[JSON.stringify([t.catId, axId])];
      if (map && Object.hasOwn(map, chosen[axId])) chosen[axId] = map[chosen[axId]];
    });
    const to = byId.get(tokenId(t.catId, t.chosen)) || byId.get(tokenId(t.catId, chosen)) || null;
    return { name: t.name, path: t.path, to };
  });
}

// What happens to each key of a tier's values or records: a Map of the keys
// that move to their new key, the keys that stay because their token kept its
// name, and those that must leave their key because it now names something
// else. Keys in none of them stay where they are.
function valueKeyMoves(moves, after) {
  const names = new Set(after.tokens.map((t) => t.name));
  const result = { move: new Map(), stay: new Set(), leave: new Set() };
  const byName = new Map();
  moves.forEach((m) => {
    if (!byName.has(m.name)) byName.set(m.name, []);
    byName.get(m.name).push(m);
  });
  byName.forEach((list, name) => {
    if (list.some((m) => m.to?.name === name)) result.stay.add(name);
    else if (list.some((m) => m.to)) result.move.set(name, list.find((m) => m.to).to.name);
    else if (names.has(name)) result.leave.add(name);
  });
  return result;
}

// The renames in keyMoves that took their new name: not those onto a name
// that stays, nor any but the first onto the same name.
function winningMoves({ move, stay }) {
  const taken = new Set(stay);
  return new Map([...move].filter(([, to]) => !taken.has(to) && taken.add(to)));
}

const prefixesOfPath = (path) => path.map((_, i) => path.slice(0, i + 1).join("."));

// As valueKeyMoves, for record prefixes. A record moves to the prefix whose
// tokens are exactly the ones its own tokens became. When no prefix has
// those, as after reordering axes it may not, the record has no equivalent.
function recordKeyMoves(prefixes, moves, after) {
  const result = { move: new Map(), stay: new Set(), leave: new Set() };
  const covered = (tokens, prefix) => new Set(coveredBy(tokens, prefix));
  const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
  prefixes.forEach((prefix) => {
    const mine = moves.filter((m) => prefixesOfPath(m.path).includes(prefix));
    const went = mine.filter((m) => m.to);
    if (!went.length) return; // its tokens were already gone, or all are now
    if (mine.every((m) => m.to?.name === m.name)) return result.stay.add(prefix);
    const targets = new Set(went.map((m) => m.to.name));
    const length = prefixesOfPath(mine[0].path).indexOf(prefix) + 1;
    const path = went[0].to.path;
    const found = [length, ...path.map((_, i) => i + 1)]
      .map((k) => path.slice(0, k).join("."))
      .find((p) => sameSet(covered(after.tokens, p), targets));
    if (found === prefix) result.stay.add(prefix);
    else if (found) result.move.set(prefix, found);
    else if (covered(after.tokens, prefix).size) result.leave.add(prefix);
  });
  return result;
}

// Puts a map's entries where keyMoves says, and returns the new map. Any that
// can't be placed are added to list, as items made by toItem(key, entry);
// any already on the list that canReturn says may have their key back go back.
function placeEntries(map, { move, stay, leave }, list, { toItem, keyOf, entryOf, canReturn }) {
  const out = {};
  const waiting = [];
  Object.keys(map).forEach((key) => stay.has(key) && (out[key] = map[key]));
  move.forEach((to, key) => {
    if (!Object.hasOwn(map, key)) return;
    if (Object.hasOwn(out, to)) waiting.push(key);
    else out[to] = map[key];
  });
  const old = list.splice(0);
  Object.keys(map).forEach((key) => {
    if (stay.has(key) || (move.has(key) && !waiting.includes(key))) return;
    if (leave.has(key) || Object.hasOwn(out, key)) list.push(toItem(key, map[key]));
    else out[key] = map[key];
  });
  old.forEach((item) => {
    if (!Object.hasOwn(out, keyOf(item)) && canReturn(item)) out[keyOf(item)] = entryOf(item);
    else list.push(item);
  });
  return out;
}

// The names of the tokens whose names start with prefix, part for part.
const coveredBy = (tokens, prefix) =>
  tokens
    .filter((t) => prefixesOfPath(t.path).includes(prefix))
    .map((t) => t.name)
    .sort();

// Rewrites every alias and calculation that names a renamed token. An alias
// always names a Tier 1 token. A calculation names one in its own tier or
// Tier 1, and Tier 1 when both have the name, as the values page reads it.
function renameReferences(renamed, tier1Names) {
  const swap = (text, tierOf) =>
    text.replace(/\{([^{}]*)\}/g, (whole, name) => {
      const to = renamed[tierOf(name)].get(name);
      return to === undefined ? whole : `{${to}}`;
    });
  const walk = (v, tier) => {
    if (typeof v === "string") {
      const isAlias = /^\{[^{}]*\}$/.test(v);
      return swap(v, (name) => (isAlias || tier === "tier1" || tier1Names.has(name) ? "tier1" : tier));
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, tier));
    if (isPlainObject(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, tier)]));
    return v;
  };
  TIERS.forEach((mode) => {
    Object.values(projectValues[mode]).forEach((entry) => {
      if (entry.value !== undefined) entry.value = walk(entry.value, mode);
    });
    projectUnattached[mode].values.forEach((item) => {
      if (item.entry.value !== undefined) item.entry.value = walk(item.entry.value, mode);
    });
  });
}

// Moves values and records from the names in before to those in after, both
// as bothNameStates gives them.
function carryDecisions(before, after) {
  const renamed = {};
  TIERS.forEach((mode) => {
    const moves = tokenMoves(before[mode], after[mode]);
    const valueKeys = valueKeyMoves(moves, after[mode]);
    renamed[mode] = winningMoves(valueKeys); // aliases to a token that lost a clash aren't moved onto the winner
    const unattached = projectUnattached[mode];
    projectValues[mode] = placeEntries(projectValues[mode], valueKeys, unattached.values, {
      toItem: (name, entry) => ({ name, entry }),
      keyOf: (item) => item.name,
      entryOf: (item) => item.entry,
      canReturn: (item) => valueKeys.move.has(item.name), // its name was freed by this move
    });
    const recordsBefore = Object.keys(projectRecords[mode]);
    const recordKeys = recordKeyMoves(recordsBefore, moves, after[mode]);
    const covered = (tokens, prefix) => JSON.stringify(coveredBy(tokens, prefix));
    projectRecords[mode] = placeEntries(projectRecords[mode], recordKeys, unattached.records, {
      toItem: (prefix, record) => ({
        prefix,
        record: withCovered(record, recordCovers(before[mode].tokens, prefix, recordsBefore)),
        covered: coveredBy(before[mode].tokens, prefix),
      }),
      keyOf: (item) => item.prefix,
      entryOf: (item) => item.record,
      canReturn: (item) => covered(after[mode].tokens, item.prefix) === JSON.stringify(item.covered || []),
    });
  });
  renameReferences(renamed, new Set(before.tier1.tokens.map((t) => t.name)));
}

// Runs a naming edit, carrying values and records through any renames in it.
function carryingDecisions(edit) {
  const before = bothNameStates();
  const result = edit();
  carryDecisions(before, bothNameStates());
  return result;
}

/* Noticing what a change leaves unattached */
// A record that loses its tokens keeps the names it covered, as covered, until
// they come back or it is reassigned: { status: "stable", covered: [names] }.
// They are the ones Covers counted, so not those a longer record covered. The
// covered beside a record on the unattached list has those too, as it decides
// when the record can go back.

// The names a record on prefix covers, in token order, where prefixes are those
// of all the tier's records.
function recordCovers(tokens, prefix, prefixes) {
  const longer = prefixes.filter((p) => p.startsWith(prefix + "."));
  const covers = (path) => path.includes(prefix) && !path.some((p) => longer.includes(p));
  return [...new Set(tokens.filter((t) => covers(prefixesOfPath(t.path))).map((t) => t.name))];
}

const withCovered = (record, covered) => (covered.length ? { ...record, covered } : record);

// Saves the names covered by each record that has lost all its tokens, and
// takes them off the ones that have tokens again. recordsBefore is each tier's
// records before the change. One the change itself replaced, as undoing an
// import does, isn't the record that covered them.
function noteCovered(before, after, recordsBefore) {
  TIERS.forEach((mode) => {
    const named = new Set(after[mode].tokens.flatMap((t) => prefixesOfPath(t.path)));
    const records = projectRecords[mode];
    Object.keys(records).forEach((prefix) => {
      if (named.has(prefix)) {
        const { covered, ...record } = records[prefix];
        if (covered) records[prefix] = record;
      } else if (JSON.stringify(records[prefix]) === JSON.stringify(recordsBefore[mode][prefix]))
        records[prefix] = withCovered(records[prefix], recordCovers(before[mode].tokens, prefix, Object.keys(recordsBefore[mode])));
    });
  });
}

// A tier's values and records by whether a token has their name, as lists of
// names, where state is its nameState.
function namesByUse(mode, state) {
  const names = new Set(state.tokens.map((t) => t.name));
  const prefixes = new Set(state.tokens.flatMap((t) => prefixesOfPath(t.path)));
  const split = (map, has, others) => {
    const keys = Object.keys(map);
    return { attached: keys.filter((k) => has.has(k)), unattached: [...keys.filter((k) => !has.has(k)), ...others] };
  };
  const { values, records } = projectUnattached[mode];
  return {
    values: split(
      Object.fromEntries(Object.entries(projectValues[mode]).filter(([, entry]) => !isOnlyExtensions(entry))),
      names,
      values.filter((v) => !isOnlyExtensions(v.entry)).map((v) => v.name),
    ),
    records: split(projectRecords[mode], prefixes, records.map((r) => r.prefix)),
  };
}

// Makes a change to the project's names, saves what any record that lost its
// tokens covered, and says what the change left unattached:
//   result  what change returned
//   left    { tier, values, records }, how many of each lost their name, or
//           null when none did. A naming change is to one tier; if both lost
//           any, this is the tier shown.
function noticingUnattached(change) {
  const inUse = (states) => Object.fromEntries(TIERS.map((mode) => [mode, namesByUse(mode, states[mode])]));
  const before = bothNameStates();
  const was = inUse(before);
  const recordsBefore = JSON.parse(JSON.stringify(projectRecords));
  const result = change();
  const after = bothNameStates();
  noteCovered(before, after, recordsBefore);
  const now = inUse(after);
  // The unattached list can hold a name more than once.
  const count = (names, name) => names.filter((n) => n === name).length;
  const lost = (mode, part) => {
    const [old, current] = [was[mode][part], now[mode][part].unattached];
    return old.attached.filter((name) => count(current, name) > count(old.unattached, name)).length;
  };
  const left = [tierMode, otherTier(tierMode)]
    .map((tier) => ({ tier, values: lost(tier, "values"), records: lost(tier, "records") }))
    .find((l) => l.values || l.records);
  return { result, left: left || null };
}

// What the naming builder says about left, from noticingUnattached. It ends
// where the link to the Unattached tab goes.
function unattachedMessage({ values, records }) {
  const counted = [
    [values, "value"],
    [records, "record"],
  ].filter(([n]) => n);
  const what = counted.map(([n, word]) => `${n} ${word}${n === 1 ? "" : "s"}`).join(" and ");
  const one = values + records === 1;
  return `${what} no longer ${one ? "has" : "have"} a name. Find ${one ? "it" : "them"} under`;
}

// The unattached list of each tier, as the project file keeps it:
// { tier1: { values: [{ name, entry }], records: [{ prefix, record, covered }] }, tier2 }.
function emptyUnattached() {
  return { tier1: { values: [], records: [] }, tier2: { values: [], records: [] } };
}

function validateUnattached(unattached) {
  const listOf = (list, key, item) =>
    list === undefined ||
    (Array.isArray(list) && list.every((x) => isPlainObject(x) && typeof x[key] === "string" && isPlainObject(x[item])));
  const ok =
    isPlainObject(unattached) &&
    TIERS.every((mode) => {
      const tier = unattached[mode] === undefined ? {} : unattached[mode];
      return isPlainObject(tier) && listOf(tier.values, "name", "entry") && listOf(tier.records, "prefix", "record");
    });
  return ok ? null : "Project has an invalid unattached list.";
}

function readUnattached(unattached) {
  const out = emptyUnattached();
  TIERS.forEach((mode) => {
    out[mode].values = JSON.parse(JSON.stringify(unattached[mode]?.values || []));
    out[mode].records = JSON.parse(JSON.stringify(unattached[mode]?.records || []));
  });
  return out;
}

/* ── Combined exports ──────────────────────────────── */
// One file with both tiers' tokens. A tier with no tokens is left out.

function tiersWithTokens() {
  return TIERS.filter((mode) => tierTokenCount(mode) > 0);
}

// Names that would clash in a combined export: collisions inside each tier,
// and names both tiers make.
function projectCollisions() {
  const inTiers = TIERS.flatMap((mode) =>
    withTier(mode, tokenCollisions).map((name) => `${name} (${TIER_LABELS[mode]})`),
  );
  const tier1 = new Set(withTier("tier1", allTokenNames));
  const shared = new Set(withTier("tier2", allTokenNames).filter((name) => tier1.has(name)));
  return [...inTiers, ...[...shared].map((name) => `${name} (in both tiers)`)];
}

function buildProjectCss() {
  return tiersWithTokens().map((mode) => withTier(mode, buildCssExport)).join("\n");
}

// Both tiers in one tree, so every token keeps its own name.
function buildProjectDtcg() {
  const trees = tiersWithTokens().map((mode) => JSON.parse(withTier(mode, buildDtcgExport)));
  if (!trees.length) return "{}\n";
  const root = trees.reduce(mergeDtcg);
  if (trees.length > 1)
    root.$description = "Naming convention export (Tier 1 · Primitive and Tier 2 · Semantic) — values TBD";
  return stringifyDtcg(root) + "\n";
}

// Merges group b into group a. Where the two set different types, the type
// moves down to their children so each tier's tokens keep their own. As within
// a tier, a token whose path starts another token's path becomes a group.
function mergeDtcg(a, b) {
  if (a.$type !== b.$type) {
    pushDtcgTypeDown(a);
    pushDtcgTypeDown(b);
  }
  Object.keys(b).forEach((key) => {
    if (key.startsWith("$")) return;
    a[key] = Object.prototype.hasOwnProperty.call(a, key) ? mergeDtcg(a[key], b[key]) : b[key];
  });
  if ("$value" in a && dtcgHasNonMetaKeys(a)) clearDtcgLeafPlaceholders(a);
  return a;
}

function pushDtcgTypeDown(node) {
  if (!node.$type) return;
  Object.keys(node).forEach((key) => {
    if (!key.startsWith("$") && !node[key].$type) node[key] = { $type: node.$type, ...node[key] };
  });
  delete node.$type;
}

function buildProjectSpec() {
  const bodies = tiersWithTokens().map((mode) =>
    withTier(mode, buildSpecBody).replace(/^#+ /gm, "#$&"),
  );
  return `# ${projectTitle}\n\n${bodies.join("\n")}${SPEC_FOOTER}`;
}

if (typeof module === "object" && module.exports) {
  module.exports = {
    loadTierState,
    serializeTier,
    PRESETS,
    presetsForTier,
    presetProject,
    clearTier,
    switchTier,
    withTier,
    tierTokenCount,
    resetProject,
    clearProject,
    isProjectEmpty,
    serializeProject,
    loadProject,
    serializeNames,
    loadNames,
    undoStep,
    applyStep,
    replaceNames,
    currentTier,
    isOnlyExtensions,
    namingPlaceholder,
    stringifyDtcg,
    valueEntry,
    setValueEntry,
    valueEntries,
    unattachedEntries,
    setUnattachedEntries,
    noticingUnattached,
    unattachedMessage,
    recordEntries,
    setRecordEntry,
    stateMeaningEntries,
    setStateMeaningEntry,
    projectSettings,
    changeSettings,
    currentNamespace,
    projectFileTier,
    projectCollisions,
    buildProjectCss,
    buildProjectDtcg,
    buildProjectSpec,
    allTokens,
    allTokenNames,
    buildCssExport,
    buildDtcgExport,
    buildExport,
    tokenCount,
    tokenCollisions,
    tokenPreview,
    buildTokenList,
    setNamespace,
    insertAxis,
    renameAxis,
    moveAxis,
    canMoveAxis,
    moveAxisTo,
    canMoveAxisTo,
    conditionsLostByMove,
    removeAxis,
    categoriesWithValuesOn,
    conditionOptions,
    conditionSummary,
    addGroup,
    removeGroup,
    toggleConditionValue,
    addGroupValue,
    renameGroupValue,
    removeGroupValue,
    setGroupGenerator,
    setGeneratorConfig,
    convertToLiteralList,
    DEFAULT_STATES,
    canRestoreDefaultStates,
    restoreDefaultStates,
    canSetGroupTokenType,
    setGroupTokenType,
    setAxisUnused,
    addCategory,
    renameCategory,
    setCategoryType,
    removeCategory,
  };
}
