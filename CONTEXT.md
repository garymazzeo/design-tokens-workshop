# Design Tokens Workshop

A workshop and toolkit for naming design tokens systematically. These terms describe how token names are put together in the Token Naming Builder.

## Language

### Token names

**Token name**:
A name made by joining one value from each active axis, in axis order, with dots (e.g. `m.color.brand.primary`). Only a CSS custom property joins them with dashes.
_Avoid_: token path (the path is the token name written as a DTCG group nesting)

**Formula**:
The ordered list of axes that every token name in a tier follows, e.g. `{namespace}.{category}.{family}.{variant}.{role}.{state}`.
_Avoid_: pattern, template

**Namespace**:
An optional prefix that comes first in every token name of a tier (e.g. `mds`). The two tiers can use different ones.

**Category**:
The top-level kind of token (color, spacing, typography…). Each category has its own token type, and that type can differ from the category's name (spacing → `dimension`).
_Avoid_: group, type

**Axis**:
One position in the formula, such as family, variant, role or state. Axes are shared by a whole tier: adding, removing or reordering an axis changes every category in that tier.
_Avoid_: dimension, segment, column

**Axis value**:
One of the values an axis can take inside a category (e.g. `hover` on the state axis). Each category sets its own values for each axis.

**Unused axis**:
An axis that a category opts out of, so that category's token names leave the axis out. The axis still exists for every other category.
_Avoid_: bypassed, disabled

**Group**:
A set of values for one axis within a category, plus a **Condition**. Every axis has an "ALL" group with no condition. When one or more conditional groups match a token name so far, their values combine and replace ALL; when none match, ALL applies.
_Avoid_: branch, branch group, rule, combination

**Condition**:
The values on earlier axes that a group applies to (e.g. `family = feedback`, or `family = brand` and `role = container`).

**Value generator**:
How a group produces its values: a literal list, a numeric range, an ordinal sequence, or t-shirt sizes.

**Omitted value**:
An axis value written in brackets (e.g. `[base]`, `[default]`) that produces a token but adds nothing to its name.

**Name prefix**:
The leading part of one or more token names, ending at an axis boundary (e.g. `mds.color.brand.primary.container`). A whole token name is its own longest name prefix.
_Avoid_: group (a set of axis values), family (an axis)

### Values and decisions

**Value**:
What a token name stands for: a raw value, an alias or a calculation. Each token has at most one.

**Raw value**:
A value written out in full, such as a color or a dimension, rather than taken from another token. Tier 1 tokens can have any raw value; Tier 2 tokens can have only a **Keyword**, apart from the exceptions listed under **Tier 2**.
_Avoid_: hard-coded value, static value

**Keyword**:
A raw value chosen from a fixed list, such as `italic`, `uppercase`, `solid` or `true`. It is not something a design system tunes or rebrands, so it needs no Tier 1 token.
_Avoid_: enum, option

**Alias**:
A value that points to another token of the same token type.
_Avoid_: reference, link

**Calculation**:
A value worked out from one or more aliases, written in CSS (e.g. `oklch(from {m.color.blue.base} calc(l + 0.1) c h)`).
A color made from two others with `color-mix()` is one too, called a mix.
_Avoid_: formula (the ordered list of axes), derivation, expression

**Static value**:
The single fixed result of a calculation, for places that can't work it out themselves, such as Figma.
_Avoid_: compiled value, fallback

**Hex fallback**:
The six-digit hex color the format keeps beside a color written in another color space, for tools that can't read that space. It is worked out from the color, never typed.
_Avoid_: static value (the result of a calculation)

**Opacity token**:
A `number` token from 0 to 1 that a calculated color uses for its opacity. Colors are normally fully opaque, so a see-through color is usually a calculation that takes its opacity from one of these.
_Avoid_: alpha token, transparency

**Reference viewport**:
The one screen size, a width and a height, that a project uses to get a static value from a calculation that depends on screen size.
_Avoid_: breakpoint

**Base font size**:
How many `px` a project counts as one `rem` when it gets a static value. It is 16 unless the project sets another.
_Avoid_: root font size (what a reader's browser uses)

**Project version**:
The version number an author gives a project's tokens, such as `0.1.0`. It is written into the files the values page exports, to show which files belong together.
_Avoid_: file version (the version of the project file's format)

**Project settings**:
The **Reference viewport**, **Base font size** and **Project version**, set once for both tiers. The first two change static values, never the calculations in the CSS.

**Composite value**:
A value made of several named sub-values, each with its own token type. Typography, for example, has a font family, size, weight, line height and letter spacing.

**Shadow layer**:
One shadow in a shadow token that has several. Each has its own color, offsets, blur and spread, and the first is drawn on top. A single shadow isn't a list of one.
_Avoid_: layer on its own where it could mean one of the handbook's six

**Unattached value**:
A value, with any decision record, whose token name no longer exists in the project. It is kept until someone reassigns or deletes it.
_Avoid_: orphan

**Decision record**:
The answers to the six questions (who, what, where, when, why, how) for a name prefix. It covers every token name that starts with that prefix, unless a longer prefix has its own record. Each record has a status: stable, experimental or deprecated.
_Avoid_: worksheet (the form used to write one)

**Token document**:
A page written out from a decision record for one token, for people to read outside the builder. Tokens that differ only by state share one, and so do Tier 1 tokens that differ only by scale, unless they have different records. It shows the token as it is now, not the history of its decisions.
_Avoid_: decision record (the saved answers, which can cover many tokens)

**State meaning**:
What a state such as hover or active means, written once for the whole project. It is the part of a token's When answer that comes from its state.

**Situation**:
The part of a decision record's When answer written once for every token the record covers (e.g. "On the primary brand surface."). It comes before each token's state meaning.
_Avoid_: condition (a naming group's condition)

### Tiers

**Project**:
A title and two tiers, Tier 1 and Tier 2, kept and saved together with their tokens' values, decision records and **Project settings**. Each tier has its own namespace, formula and categories. Only the title and the settings are shared, though a Tier 2 token's value can point to a Tier 1 token.
_Avoid_: calling one tier's names a project

**Tier 1 (primitive)**:
Naming for raw values; scale is a required axis.

**Tier 2 (semantic)**:
Naming for values by purpose; scale is an ordinary, optional axis. A Tier 2 token's value is an alias to a Tier 1 token, a calculation on tokens from either tier, or a keyword. It never holds any other raw value, apart from the stop positions inside a gradient and the opacity of a calculated color. Its calculations can include plain numbers and screen-size units, but not other sizes, durations or colors written out.

## Relationships

- A **Project** has one **Tier 1** and one **Tier 2**
- A **Tier** has one **Formula**, an optional **Namespace**, and one or more **Categories**
- A **Formula** is an ordered list of **Axes**, shared by every **Category**
- A **Category** gives each **Axis** one or more **Groups**, or marks it as an **Unused axis**
- A **Group** belongs to one **Axis** in one **Category**, and has one **Condition** and one **Value generator**
- A **Group's Condition** names only **Axes** that come earlier in the **Formula**
- A **Token name** has at most one **Value** and is covered by at most one **Decision record**, the one with the longest matching **Name prefix**

## Example dialogue

> **Dev:** "If I add a `density` axis while I'm on the spacing category, does color get it too?"
> **Domain expert:** "Yes — axes belong to the formula, not the category. Color just marks `density` as an unused axis."

> **Dev:** "Feedback colors only need container, text and icon roles. Brand needs all five."
> **Domain expert:** "Put all five in the role axis's ALL group, and add a group with the condition `family = feedback` holding just the three. For feedback that group replaces ALL."
