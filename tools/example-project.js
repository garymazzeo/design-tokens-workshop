/*
 * The example project: Tidepool, a small made-up design system with names,
 * values and decision records in both tiers. The settings window opens it, and
 * so does the link shown in an empty project.
 *
 * It is written as a project file, so opening it is the same as opening one.
 * People will copy from it, so its records should be worth copying, and
 * tests/example-project.test.mjs checks that it has one of everything. One
 * record, for tp.transition, has no Why on purpose, to show how that looks.
 *
 * Loaded as a classic script before token-naming-model.js, as
 * globalThis.exampleProject. Node loads it as CommonJS, for tests/.
 */
(() => {
  /* ── Names ─────────────────────────────────────────── */
  const range = (type, start, end, step) => ({ type, config: { start, end, step }, list: [] });
  const values = (list) => (Array.isArray(list) ? { type: "custom", config: {}, list } : list);

  // One axis in a category: the values it has for ALL, then its groups with a
  // condition, each as [condition, values, token type].
  const axis = (id, all, conditional = []) => ({
    groups: [
      { id: `${id}-all`, condition: {}, generator: values(all) },
      ...conditional.map(([condition, list, tokenType], i) => ({
        id: `${id}-${i + 1}`,
        condition,
        generator: values(list),
        ...(tokenType && { tokenType }),
      })),
    ],
  });
  const unused = (id) => ({ unused: true, ...axis(id, []) });

  const fixed = (id) => ({ id, name: id, locked: true, slot: id });
  const middle = (id) => ({ id, name: id, locked: false, slot: "middle" });

  const tier1Names = {
    namespaceEnabled: true,
    namespaceValue: "tp",
    axes: [fixed("namespace"), fixed("category"), middle("family"), fixed("scale")],
    categories: [
      {
        id: "cat1",
        name: "color",
        dtcgType: "color",
        values: {
          family: axis("color-family", ["teal", "gray", "red"]),
          scale: axis("color-scale", range("ordinal", "100", "900", "200"), [
            [{ family: ["gray"] }, ["0", "100", "300", "500", "700", "900"]],
            [{ family: ["red"] }, ["100", "500", "700"]],
          ]),
        },
      },
      {
        id: "cat2",
        name: "space",
        dtcgType: "dimension",
        values: { family: unused("space-family"), scale: axis("space-scale", range("numeric", "1", "6", "1")) },
      },
      {
        id: "cat3",
        name: "border",
        dtcgType: "dimension",
        values: {
          family: axis("border-family", ["radius", "width"]),
          scale: axis("border-scale", [], [
            [{ family: ["radius"] }, ["sm", "md", "full"]],
            [{ family: ["width"] }, ["thin", "thick"]],
          ]),
        },
      },
      {
        id: "cat4",
        name: "font",
        dtcgType: "dimension",
        values: {
          family: axis("font-family", ["typeface", "size", "weight", "leading", "tracking"]),
          scale: axis("font-scale", [], [
            [{ family: ["typeface"] }, ["sans"], "fontFamily"],
            [{ family: ["size"] }, ["sm", "md", "lg", "xl"]],
            [{ family: ["weight"] }, ["regular", "semibold"], "fontWeight"],
            [{ family: ["leading"] }, ["tight", "normal"], "number"],
            [{ family: ["tracking"] }, ["tight", "normal"]],
          ]),
        },
      },
      {
        id: "cat5",
        name: "motion",
        dtcgType: "duration",
        values: {
          family: axis("motion-family", ["duration", "easing"]),
          scale: axis("motion-scale", [], [
            [{ family: ["duration"] }, ["none", "fast", "slow"]],
            [{ family: ["easing"] }, ["standard"], "cubicBezier"],
          ]),
        },
      },
      {
        id: "cat6",
        name: "opacity",
        dtcgType: "number",
        values: { family: unused("opacity-family"), scale: axis("opacity-scale", ["soft", "strong"]) },
      },
      {
        id: "cat7",
        name: "shadow",
        dtcgType: "shadow",
        values: { family: unused("shadow-family"), scale: axis("shadow-scale", ["sm", "lg"]) },
      },
    ],
  };

  const TIER2_AXES = ["family", "variant", "role", "scale", "state"];
  // A Tier 2 category uses only some of the axes. The rest are marked unused.
  const tier2Category = (id, name, dtcgType, used) => ({
    id,
    name,
    dtcgType,
    values: Object.fromEntries(TIER2_AXES.map((ax) => [ax, used[ax] || unused(`${name}-${ax}`)])),
  });

  const tier2Names = {
    namespaceEnabled: true,
    namespaceValue: "tp",
    axes: [fixed("namespace"), fixed("category"), ...TIER2_AXES.map(middle)],
    categories: [
      tier2Category("cat1", "color", "color", {
        family: axis("color-family", ["action", "feedback", "surface", "text", "line"]),
        variant: axis("color-variant", [], [
          [{ family: ["action"] }, ["primary", "quiet"]],
          [{ family: ["feedback"] }, ["critical", "info"]],
          [{ family: ["surface"] }, ["page", "card", "scrim"]],
          [{ family: ["text"] }, ["body", "muted", "link"]],
          [{ family: ["line"] }, ["divider"]],
        ]),
        role: axis("color-role", [], [[{ family: ["action", "feedback"] }, ["fill", "label"]]]),
        state: axis("color-state", [], [
          [{ family: ["action"], variant: ["primary"], role: ["fill"] }, ["[default]", "hover", "disabled"]],
          [{ family: ["action"], variant: ["quiet"], role: ["fill"] }, ["[default]", "hover"]],
          [{ family: ["action"], role: ["label"] }, ["[default]", "disabled"]],
        ]),
      }),
      tier2Category("cat2", "space", "dimension", {
        family: axis("space-family", ["inset", "stack"]),
        scale: axis("space-scale", ["sm", "md", "lg"], [[{ family: ["stack"] }, ["sm", "lg"]]]),
      }),
      tier2Category("cat3", "type", "typography", {
        family: axis("type-family", ["heading", "body"]),
        scale: axis("type-scale", ["md", "sm"], [[{ family: ["heading"] }, ["lg", "md"]]]),
      }),
      tier2Category("cat4", "elevation", "shadow", { family: axis("elevation-family", ["raised", "overlay"]) }),
      tier2Category("cat5", "shape", "dimension", { family: axis("shape-family", ["control", "card"]) }),
      tier2Category("cat6", "outline", "border", { family: axis("outline-family", ["field", "focus"]) }),
      tier2Category("cat7", "transition", "transition", { family: axis("transition-family", ["control"]) }),
    ],
  };

  /* ── Values ────────────────────────────────────────── */
  const token = (type) => (value, description) => ({ value, type, ...(description && { description }) });
  const color = token("color");
  const size = token("dimension");
  const number = token("number");
  const weight = token("fontWeight");
  const duration = token("duration");
  const oklch = (l, c, h, hex) => ({ colorSpace: "oklch", components: [l, c, h], hex });
  const px = (value) => ({ value, unit: "px" });
  const rem = (value) => ({ value, unit: "rem" });
  const ms = (value) => ({ value, unit: "ms" });
  const shadowLayer = (offsetY, blur) => ({
    color: "oklch(from {tp.color.gray.900} l c h / {tp.opacity.soft})",
    offsetX: px(0),
    offsetY,
    blur,
    spread: px(0),
  });

  const tier1Values = {
    "tp.color.teal.100": color("color-mix(in oklab, {tp.color.teal.500} 12%, {tp.color.gray.0})"),
    "tp.color.teal.300": color("oklch(from {tp.color.teal.500} calc(l + 0.22) calc(c * 0.7) h)"),
    "tp.color.teal.500": color(oklch(0.52, 0.08, 205, "#1e767f"), "The brand teal. The other teals are worked out from it."),
    "tp.color.teal.700": color("oklch(from {tp.color.teal.500} calc(l - 0.12) calc(c * 0.8) h)"),
    "tp.color.teal.900": color("oklch(from {tp.color.teal.500} calc(l - 0.24) calc(c * 0.6) h)"),
    "tp.color.gray.0": color(oklch(1, 0, 0, "#ffffff"), "White. It is a step of gray, so surfaces and labels can point to it like any other."),
    "tp.color.gray.100": color(oklch(0.97, 0.005, 205, "#f1f6f7")),
    "tp.color.gray.300": color(oklch(0.88, 0.01, 205, "#d0d9da")),
    "tp.color.gray.500": color(oklch(0.6, 0.015, 205, "#768384")),
    "tp.color.gray.700": color(oklch(0.45, 0.02, 205, "#49595b")),
    "tp.color.gray.900": color(oklch(0.24, 0.02, 205, "#142224")),
    "tp.color.red.100": color("color-mix(in oklab, {tp.color.red.500} 10%, {tp.color.gray.0})"),
    "tp.color.red.500": color(oklch(0.55, 0.19, 27, "#c9302d")),
    "tp.color.red.700": color("oklch(from {tp.color.red.500} calc(l - 0.12) calc(c * 0.8) h)"),

    "tp.space.1": size(rem(0.25), "The base step. Every other space step is a multiple of it."),
    "tp.space.2": size("calc({tp.space.1} * 2)"),
    "tp.space.3": size("calc({tp.space.1} * 3)"),
    "tp.space.4": size("calc({tp.space.1} * 4)"),
    "tp.space.5": size("calc({tp.space.1} * 5)"),
    "tp.space.6": size("calc({tp.space.1} * 6)"),

    "tp.border.radius.sm": size(px(6)),
    "tp.border.radius.md": size("calc({tp.border.radius.sm} * 2)"),
    "tp.border.radius.full": size(px(999), "Larger than any control is tall, so the ends are always round."),
    "tp.border.width.thin": size(px(1)),
    "tp.border.width.thick": size("calc({tp.border.width.thin} * 2)"),

    "tp.font.typeface.sans": token("fontFamily")(["Inter", "system-ui", "sans-serif"]),
    "tp.font.size.sm": size(rem(0.875)),
    "tp.font.size.md": size(rem(1), "The reader’s own default text size."),
    "tp.font.size.lg": size(rem(1.5)),
    "tp.font.size.xl": size(
      "clamp({tp.font.size.lg}, 1rem + 2vw, 3rem)",
      "Grows with the screen, from the large size on a phone up to 3rem.",
    ),
    "tp.font.weight.regular": weight(400),
    "tp.font.weight.semibold": weight(600),
    "tp.font.leading.tight": number(1.2),
    "tp.font.leading.normal": number(1.5),
    "tp.font.tracking.tight": size(rem(-0.02)),
    "tp.font.tracking.normal": size(rem(0)),

    "tp.motion.duration.none": duration(ms(0), "For a delay that isn’t wanted, since a transition always has one."),
    "tp.motion.duration.fast": duration(ms(120)),
    "tp.motion.duration.slow": duration("calc({tp.motion.duration.fast} * 2)"),
    "tp.motion.easing.standard": token("cubicBezier")([0.2, 0, 0, 1]),

    "tp.opacity.soft": number(0.16, "For shadows, which should be felt more than seen."),
    "tp.opacity.strong": number(0.6, "For covering a page that can’t be used for now."),

    "tp.shadow.sm": token("shadow")(shadowLayer(px(1), px(3))),
    "tp.shadow.lg": token("shadow")(
      [shadowLayer(px(2), px(4)), shadowLayer("{tp.space.3}", "{tp.space.6}")],
      "Two shadows: a tight one that marks the edge, over a wide one that gives the height.",
    ),
  };

  const textStyle = (sizeStep, weightStep, leading, tracking) => ({
    fontFamily: "{tp.font.typeface.sans}",
    fontSize: `{tp.font.size.${sizeStep}}`,
    fontWeight: `{tp.font.weight.${weightStep}}`,
    letterSpacing: `{tp.font.tracking.${tracking}}`,
    lineHeight: `{tp.font.leading.${leading}}`,
  });
  const line = (colorName, width) => ({ color: `{tp.color.${colorName}}`, width: `{tp.border.width.${width}}`, style: "solid" });

  const tier2Values = {
    "tp.color.action.primary.fill": color("{tp.color.teal.500}"),
    "tp.color.action.primary.fill.hover": color(
      "oklch(from {tp.color.action.primary.fill} calc(l - 0.06) c h)",
      "The resting fill made a little darker, so it follows if the brand color changes.",
    ),
    "tp.color.action.primary.fill.disabled": color("{tp.color.gray.300}"),
    "tp.color.action.primary.label": color("{tp.color.gray.0}"),
    "tp.color.action.primary.label.disabled": color("{tp.color.gray.500}"),
    "tp.color.action.quiet.fill": color("{tp.color.gray.0}"),
    "tp.color.action.quiet.fill.hover": color("{tp.color.teal.100}"),
    "tp.color.action.quiet.label": color("{tp.color.teal.700}"),
    "tp.color.action.quiet.label.disabled": color("{tp.color.gray.500}"),
    "tp.color.feedback.critical.fill": color("{tp.color.red.100}"),
    "tp.color.feedback.critical.label": color("{tp.color.red.700}"),
    "tp.color.feedback.info.fill": color("{tp.color.teal.100}"),
    "tp.color.feedback.info.label": color("{tp.color.teal.900}"),
    "tp.color.surface.page": color("{tp.color.gray.100}"),
    "tp.color.surface.card": color("{tp.color.gray.0}"),
    "tp.color.surface.scrim": color(
      "oklch(from {tp.color.gray.900} l c h / {tp.opacity.strong})",
      "Covers the page behind a dialog, so it is clear that only the dialog can be used.",
    ),
    "tp.color.text.body": color("{tp.color.gray.900}"),
    "tp.color.text.muted": color("{tp.color.gray.700}", "Text that supports the main text, such as a hint or a date."),
    "tp.color.text.link": color("{tp.color.teal.700}"),
    "tp.color.line.divider": color("{tp.color.gray.300}"),

    "tp.space.inset.sm": size("{tp.space.2}"),
    "tp.space.inset.md": size("{tp.space.4}"),
    "tp.space.inset.lg": size("{tp.space.6}"),
    "tp.space.stack.sm": size("{tp.space.2}"),
    "tp.space.stack.lg": size("{tp.space.5}"),

    "tp.type.heading.lg": token("typography")(textStyle("xl", "semibold", "tight", "tight"), "The page title, once per page."),
    "tp.type.heading.md": token("typography")(textStyle("lg", "semibold", "tight", "tight"), "The title of a section, card or dialog."),
    "tp.type.body.md": token("typography")(textStyle("md", "regular", "normal", "normal"), "Text people read, and the labels of controls."),
    "tp.type.body.sm": token("typography")(textStyle("sm", "regular", "normal", "normal"), "Hints, dates and captions. Not for whole paragraphs."),

    "tp.elevation.raised": token("shadow")("{tp.shadow.sm}", "Something resting on the page, such as a card that can be moved."),
    "tp.elevation.overlay": token("shadow")("{tp.shadow.lg}", "Something over the page for a while, such as a menu or dialog."),

    "tp.shape.control": size("{tp.border.radius.full}", "Buttons, inputs and tags."),
    "tp.shape.card": size("{tp.border.radius.md}", "Cards, dialogs and menus."),

    "tp.outline.field": token("border")(line("gray.500", "thin")),
    "tp.outline.focus": token("border")(line("teal.500", "thick")),

    "tp.transition.control": token("transition")({
      duration: "{tp.motion.duration.fast}",
      delay: "{tp.motion.duration.none}",
      timingFunction: "{tp.motion.easing.standard}",
    }),
  };

  /* ── Decision records ──────────────────────────────── */
  const ALL_CHECKS = [true, true, true, true];
  const stable = (record) => ({ status: "stable", ...record, checks: ALL_CHECKS });

  const tier1Records = {
    "tp.color.teal": stable({
      what: "The brand hue, from a pale tint to a near-black. Not for use in a component: choose a Tier 2 color, which says what it is for.",
      why: "One base color, 500, with the other steps worked out from it, so a rebrand changes one value. We tried picking each step by eye, and they drifted apart in hue within two releases. 500 is dark enough for white text to reach 4.5:1 on it.",
    }),
    "tp.color.gray": stable({
      what: "The neutrals, with a trace of the brand hue. Not for use in a component: choose a surface, text or line color.",
      why: "Each step is chosen by eye instead of calculated, because text and lines depend on exact contrast: 700 and darker pass 4.5:1 on white, and 500 passes 3:1. A pure gray looked dirty beside the teal.",
    }),
    "tp.color.red": stable({
      what: "The hue for things that have gone wrong or can’t be undone. Not for decoration, sale prices or the brand.",
      why: "It has three steps because feedback needs only three. We add a step when a Tier 2 color needs it, not to match the length of the other scales.",
    }),
    "tp.space": stable({
      what: "The steps that every gap and padding comes from.",
      why: "The number counts steps, not pixels, so tp.space.4 is still the right name if the base changes. Names such as space.16 would have been wrong the first time we adjusted density. The base is in rem, so space grows with the reader’s text size.",
      answers: { how: "To make the whole system tighter or looser, change tp.space.1. The other steps are multiples of it and follow." },
    }),
    "tp.border.radius": stable({
      what: "How round a corner can be.",
      why: "Three steps look different from each other at a glance. We had five, and nobody could say when to use the ones in between.",
    }),
    "tp.border.width": stable({
      what: "How thick a line can be.",
      why: "They are named thin and thick, not 1 and 2, so the names hold if a line has to change. They stay in px because a hairline shouldn’t grow with text.",
    }),
    "tp.font": stable({
      what: "The parts that text styles are built from. Not for setting text directly: use a whole style from tp.type.",
      why: "The parts are kept apart so that two styles can share one, such as a line height, and change together. Weight names are ours, since a new typeface may not have a 600.",
    }),
    "tp.font.size": stable({
      what: "The sizes that text styles choose from. Not for setting text directly: use a whole style from tp.type.",
      why: "All in rem, so they follow the text size a reader has set. Only the largest changes with the screen: a big title has to shrink on a phone, while text for reading shouldn’t. We decided against breakpoints, which make the title jump in size.",
    }),
    "tp.motion": stable({
      what: "How long a change takes, and how it speeds up and slows down.",
      why: "Two speeds are enough to tell a small change from a large one. Slow is twice fast, so making the interface feel quicker is one edit.",
    }),
    "tp.opacity": stable({
      what: "How see-through a color is, for the few colors that let something show behind them. Not for making text or disabled controls paler.",
      why: "Contrast can’t be promised for see-through text, because it depends on what is behind it. Disabled controls have solid colors of their own instead.",
    }),
    "tp.shadow": stable({
      what: "The shadows that elevation chooses from.",
      why: "Made from the darkest gray, not black, so a shadow looks like part of the page. The opacity is a token of its own, so every shadow can be made lighter at once.",
    }),
  };

  const tier2Records = {
    "tp.color.action.primary": stable({
      what: "The most important action on a page, such as Save or Book a visit. Not for links, or for a second action beside it: use tp.color.action.quiet.",
      why: "It is the only place with solid brand color, so the next step is easy to find. We named it for its rank and not its color, as brand.teal would be wrong after a rebrand. White on the fill passes 4.5:1 at rest and on hover.",
      situation: "Once in a view. If two actions look equally important, one of them should be quiet.",
      answers: { where: { scope: "component", detail: "Buttons" } },
    }),
    "tp.color.action.quiet": stable({
      what: "An action that matters less than the primary one, such as Cancel, and links in text.",
      why: "People missed the primary button when both were solid. An outlined button was the alternative, but a row of them looked like a row of inputs. It is called quiet and not secondary, because a page can have several and none of them is second.",
      situation: "Beside a primary action, or on its own where the action is optional.",
    }),
    "tp.color.feedback": stable({
      what: "A message about what has happened: critical when something failed or will be lost, info when it is good to know. Not for decoration or for marking a category.",
      why: "Each meaning has a fill and a label that are always used together, so the contrast between them is checked once, here. We left out success, because a page that has moved on already says that it worked.",
      situation: "Beside an icon or a word that says the same, as color alone can’t be the message.",
    }),
    "tp.color.surface": stable({
      what: "What everything else sits on: the page, a card on it, or the scrim behind a dialog.",
      why: "They are named for the layer and not the shade, so a dark theme can turn the order around. Names such as light and lighter would then be wrong.",
    }),
    "tp.color.text": stable({
      what: "Text on a page or card. Not for text on a button or message, which has a label color of its own.",
      why: "Two strengths are enough: main text and text that supports it. Both pass 4.5:1 on the page and on a card. A third, paler gray was asked for and didn’t pass.",
    }),
    "tp.color.text.link": {
      status: "deprecated",
      what: "A link inside a line of text.",
      why: "It was made before quiet actions, and the two have always had the same color. Keeping both meant that a change to one was forgotten in the other.",
      reason: "Use tp.color.action.quiet.label instead. It is the same color, and it goes with the quiet button’s other states.",
      checks: ALL_CHECKS,
    },
    "tp.color.line": stable({
      what: "A thin line that separates things of the same kind, such as rows in a list. Not for the edge of an input: use tp.outline.field.",
      why: "It is pale on purpose, since it only supports the spacing. That makes it too faint for an edge people need to see in order to use a control, so inputs have their own.",
    }),
    "tp.space.inset": stable({
      what: "The padding inside a box, the same on every side.",
      why: "Padding and gaps are named apart because they change for different reasons: padding with the size of a component, gaps with the density of a page.",
      situation: "Small for controls, medium for cards, large for dialogs.",
    }),
    "tp.space.stack": stable({
      what: "The gap between things stacked on top of each other. Not for padding: use tp.space.inset.",
      why: "There are only two, so the gap says something: small means these belong together, and large means a new topic starts. With a medium one, people picked it every time.",
    }),
    "tp.type": stable({
      what: "A whole text style, with its typeface, size, weight, line height and letter spacing.",
      why: "The parts are one token because they are chosen together: large text needs tighter lines and spacing than small text does. The styles are named for the job and not the HTML tag, as an h2 in a card shouldn’t look like an h2 on a page.",
    }),
    "tp.elevation": stable({
      what: "How far something is above the page. Not for making a flat card stand out: use tp.color.surface or a divider.",
      why: "Two heights match the two things that happen: resting on the page, or covering it for a while. A shadow that means nothing makes the ones that do harder to read.",
    }),
    "tp.shape": stable({
      what: "How round the corners of something are.",
      why: "Controls are fully round and containers aren’t, so people can tell what can be pressed before reading it.",
    }),
    "tp.outline.field": stable({
      what: "The edge of something people fill in. Not for cards or dividers: use tp.color.line.",
      why: "It has to be seen to find the input, so it passes 3:1 against the page and a card. The divider color doesn’t.",
      answers: { where: { scope: "component", detail: "Text inputs and selects" } },
    }),
    "tp.outline.focus": stable({
      what: "The ring around whatever has the keyboard’s focus. Never remove it, and never use it to mean selected.",
      why: "One ring everywhere is easier to follow than one for each component. It is twice as thick as an input’s edge, so the change is clear without relying on color. Leave a small gap inside it, or it can’t be seen on a primary button, which is the same color.",
      situation: "Whenever the browser matches :focus-visible.",
    }),
    "tp.transition": {
      status: "experimental",
      what: "How a control changes from one state to another, such as on hover.",
      checks: [true, false, false, false],
    },
  };

  const exampleProject = {
    version: 5,
    projectTitle: "Tidepool",
    tierMode: "tier1",
    tiers: { tier1: tier1Names, tier2: tier2Names },
    values: { tier1: tier1Values, tier2: tier2Values },
    records: { tier1: tier1Records, tier2: tier2Records },
    stateMeanings: { disabled: "The control can’t be used yet. Text beside it says what has to happen first." },
    settings: { projectVersion: "1.0.0" },
  };

  if (typeof module === "object" && module.exports) module.exports = exampleProject;
  else globalThis.exampleProject = exampleProject;
})();
