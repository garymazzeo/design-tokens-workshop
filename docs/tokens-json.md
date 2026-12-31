# The exported tokens.json

The values page exports both tiers as one [Design Tokens 2025.10](https://www.designtokens.org/tr/2025.10/format/) file. This page describes what other tools need to know beyond the format itself, and what the values page reads back. [ADR 0002](adr/0002-calculations-are-css-with-a-static-value.md) says why calculations are stored this way. A recorded example is in [`docs/fixtures/values-page/tokens.json`](fixtures/values-page/tokens.json).

## What the file has

- Every token has its own `$type`. Colors have a `hex` fallback.
- `$description` is the token's own description, or the What answer of the decision record that covers it.
- `$deprecated` is the reason, or `true` when none was given.
- A token whose name is also the start of another's is written as [`$root`](https://www.designtokens.org/tr/2025.10/format/#root-tokens-in-groups). When both `blue` and `blue.500` are names, `blue` is at `blue.$root`, and aliases to it are `{blue.$root}`. This depends on the names alone, so filling in more values doesn't move a token.
- The project's version, if it has one, is in the file's own `$extensions`: see [below](#the-projects-version).
- Data other tools keep in `$extensions` comes back out as it was imported.

## The `design-tokens-workshop` extension

What the format has no place for goes in a token's `$extensions`, under `design-tokens-workshop`. A tool that ignores it still gets a correct value.

| Key | On | Holds |
| --- | --- | --- |
| `calculation` | A color | The CSS the color is calculated with, such as `oklch(from {blue.500} calc(l - 0.05) c h)`, or [mixed](#mixed-colors) with, such as `color-mix(in oklab, {blue.500} 20%, {gray.50})`. `$value` is the color it works out to. |
| `calculation` | A size, duration or number | The CSS math it is calculated with, such as `calc({space.base} * 2)`. `$value` is its [static value](#static-values-of-calculations). |
| `calculation` | A composite value | An object of the same CSS by path, for the parts that are calculated: `width`, `fontSize`, or `1.color` for the second item of a list. |
| `fontStyle`, `textTransform`, `textDecoration` | A typography token | The CSS keyword. |

Names in curly braces in the CSS are token names as the file writes them, `$root` included. To keep a calculation live in CSS, write it in place of `$value`, with each name in braces as a `var()`. The values page's own [CSS file](tokens-css.md) does this.

### The project's version

A project can have a version, which its author types in **Project settings**. The format has no field for it, so it is at the top of the file, under the same key:

```json
{
  "$description": "Acme tokens",
  "$extensions": {
    "design-tokens-workshop": { "version": "1.2.0-beta.1" }
  }
}
```

It covers the whole file, and shows which exported files belong together. It isn't the version of the Design Tokens format. It starts with a letter or number and has only letters, numbers, `.`, `-`, `+` and `_`, so it can be a semantic version but doesn't have to be. Without one, the file has no `$extensions` of its own. Importing a file doesn't change the project's version.

### Mixed colors

`color-mix()` has a space, `oklab`, `oklch` or `srgb`, and two colors with an optional percentage after either. At least one color is a token. The other can be a raw color in Tier 1: a CSS color name, a hex color or a CSS color such as `oklch(0.97 0.01 90)`. `$value` is what browsers work the same CSS out to, in OKLCH with a `hex` fallback:

- Percentages that make less than 100% in all give a see-through color, as in CSS.
- A mix that uses another mix starts from its color before it was rounded.
- In `oklch`, a gray token written as `oklch(0.97 0 0)` has a hue of 0, which counts in the mix as it does in CSS. Mixing in `oklab` avoids the tint that can give.

The project's settings don't affect a mix.

### Static values of calculations

A calculated size, duration or number uses `calc()`, `min()`, `max()`, `clamp()`, `round()` and `pow()` on other tokens, plain numbers, `px`, `rem`, `ms` and `s`, and the screen-size units `vw`, `vh`, `vmin` and `vmax` with their small, large and dynamic versions, such as `dvh`. `$value` holds its static value, the single fixed result, as the browser the file was exported from works it out:

- A size is in `rem` when every length used, through every token, is in `rem`. Otherwise, as when a screen-size unit is used, it is in `px`.
- A screen-size unit is worked out at the project's reference viewport, 1440 × 900px unless the project sets another. Its small, large and dynamic versions give the same result there. A `rem` is the project's base font size, 16px unless it sets another. Both are in **Project settings**, under the gear on either page. They aren't in the file, and changing them changes only static values, never `calculation`.
- A duration is in `ms`, unless every one used is in `s`.
- It is rounded to four decimals. A calculation that uses another one starts from the result before it was rounded. Firefox keeps about seven digits in all, so its last decimals can differ for a large number.

```json
"lg": {
  "$type": "dimension",
  "$value": { "value": 2.5, "unit": "rem" },
  "$extensions": {
    "design-tokens-workshop": { "calculation": "calc({space.base} * 3 + 1rem)" }
  }
}
```

## What is left out

These are listed when exporting, and don't stop it:

- tokens with no value, or with only part of a composite value
- `link`, `boolean` and `string` tokens, which aren't types in the format. They stay in the project and the project file.
- unattached values, which aren't tokens any more (these aren't listed)

These stop the export until they are fixed:

- an alias or calculation that leads to a missing token, to one with no value or left out of the file, or in a circle
- an alias or calculation that leads to a value its place doesn't accept, such as a negative border width, font size, line height, blur or transition duration, or a gradient position outside 0 to 1
- a calculation with no finite result, such as a division by 0
- a name that more than one token has
- a dot, a brace or a `$` at the start in one part of the name of a token with a value

## Importing

An import fills in the project's tokens that have the same name and type, and never makes names. Types and deprecations can come from a group. What the file leaves out stays as it is. A calculation is read from `calculation`, and its static value is worked out again with the settings of the project it is imported into, so `$value` isn't used. Anything not imported is listed with the reason, such as a different type, a broken alias, one that leads to a value its place doesn't accept, or `$ref` and `$extends`, which aren't read.

It also accepts hex colors and text such as `16px` in place of 2025.10's objects, and typography keywords inside `$value`. `link`, `boolean` and `string` tokens are read too.

When a token's value can't be read, its description and deprecation aren't imported either.

A deprecation is kept in a decision record. A token without its own gets a copy of the record that covers it, marked deprecated. A record also covers longer names, so a deprecation that would spread to other tokens isn't imported, and neither is `"$deprecated": false`. Both are listed.
