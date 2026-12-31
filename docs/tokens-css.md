# The exported CSS file

The values page exports both tiers as one CSS file of custom properties. This page is for developers who use it: how each value is written, and how to override one. [ADR 0004](adr/0004-css-properties-come-only-from-named-tokens.md) says why the file is built this way. A recorded example is in [`docs/fixtures/values-page/tokens.css`](fixtures/values-page/tokens.css).

## What the file has

- Every token with a value is one custom property, declared once, at `:root`. Every property is a token someone named, apart from the [extra ones for typography](#typography).
- The comment at the top has the project's title and, if the project has one, its version, as `Version 1.2.0-beta.1` on a line of its own. The version is typed in **Project settings**, and [`tokens.json`](tokens-json.md#the-projects-version) has the same one.
- The parts of a name are joined with dashes: `color.blue.600` is `--color-blue-600`. A character CSS doesn't allow in a name has a backslash before it, both where it is declared and where it is used: `size.1/2` is `--size-1\/2`.
- An alias is `var(--token)`. It points to the token it names, even when that is an alias too.
- A token with a composite value, one made of several parts such as a border's, is one property. Its parts don't get properties of their own. Each part that is an alias is a `var()` of the token it names.
- A calculation stays a calculation, with a `var()` for each token it uses: a color's base and opacity token, the tokens in a [mixed color](#mixed-colors), or any token in a [calculated size, duration or number](#calculated-sizes-durations-and-numbers).
- There is a heading for each tier and category, and a comment on each deprecated token with its reason. Descriptions are only in [`tokens.json`](tokens-json.md).

## How values are written

| Token type | In the file |
| --- | --- |
| `color` | In its own color space, such as `oklch(0.58 0.22 264)` or `color(srgb 0.2 0.4 1)`, with no hex fallback |
| `dimension`, `duration`, `number` | As entered: `1.5rem`, `150ms`, `1.4`. A calculated one is its CSS: `calc(var(--space-base) * 2)` |
| `fontFamily` | Names with commas between them. One is in quotes only where CSS needs it: `"Source Sans 3", Arial, sans-serif` |
| `fontWeight` | A number. A weight entered as a name has it in a comment: `600; /* semi-bold */` |
| `cubicBezier` | `cubic-bezier(0, 0, 0.2, 1)` |
| `strokeStyle` | The CSS keyword. CSS has no custom dash patterns, so one is written as `dashed`, in a border too, and listed when exporting |
| `link` | `url("logo.svg")` |
| `string` | In quotes |
| `boolean` | `true` or `false` |
| `typography` | The `font` shorthand: style, weight, size, line height and family. A weight entered as a name is its number |
| `border` | Width, style and color: `var(--size-hairline) solid var(--gray-300)` |
| `transition` | Duration, easing and delay: `150ms var(--ease-out) 0ms` |
| `shadow` | `inset` if it is one, then the offsets, blur, spread and color. Several have commas between them, and the first is drawn on top |
| `gradient` | Its color stops. A position is a percentage, and one from a token or a calculation is multiplied by 100%: `calc(var(--stop-middle) * 100%)` |

## Mixed colors

A color mixed from two others is `color-mix()`, as a whole token and as a border's, a shadow's or a color stop's color:

```css
:root {
  --surface-tint: color-mix(in oklab, var(--blue-500) 20%, var(--gray-50));
  --edge-card: var(--size-hairline) solid color-mix(in oklab, var(--surface-tint), var(--gray-300));
}
```

- It needs Chrome 111, Safari 16.2 or Firefox 113, or later.
- In `oklch`, a gray written with a hue, such as `oklch(0.97 0 0)`, pulls the result toward that hue. `oklab` doesn't.
- Chrome ignores the hue of a very pale or grayish color that isn't written in `oklch`, such as `#f8fafc`, when mixing in `oklch`. Its result can then have a different hue from the static value and from other browsers. Use `oklab` for tinted neutrals.

## Calculated sizes, durations and numbers

These are written as the CSS the author typed, with its spacing tidied, as whole tokens and as parts of composite ones:

```css
:root {
  --space-base: 0.5rem;
  --space-lg: calc(var(--space-base) * 3 + 1rem);
  --inset-card: clamp(var(--size-sm), var(--space-lg) / 2, var(--size-md));
  --headline-page: normal var(--weight-strong) calc(var(--size-md) * pow(var(--ratio-major), 3))/calc(var(--leading-normal) * 0.8) var(--font-body);
}
```

- The functions are `calc()`, `min()`, `max()`, `clamp()`, `round()` and `pow()`. The last two need Chrome 125, Safari 15.4 or Firefox 118, or later.
- Screen-size units, such as `2vw` or `90dvh`, stay as they are and follow the reader's screen. The small, large and dynamic versions need Chrome 108, Safari 15.4 or Firefox 101, or later. The project's reference viewport and base font size change nothing in this file.
- The static value, the single fixed result, isn't in the file. [`tokens.json`](tokens-json.md#static-values-of-calculations) has it.
- A result is worked out in the browser each time, so an override can lead to one that a property doesn't accept, such as a negative font size. The export only checks the project's own values.

## Using composite tokens

Each works through one `var()`:

```css
.card {
  border: var(--border-default);
  box-shadow: var(--shadow-raised);
  background: linear-gradient(to right, var(--gradient-brand));
  transition: var(--transition-quick);
}
```

- **Transition:** the token doesn't say which property changes, so this one covers all of them. To name one, write it first: `transition: opacity var(--transition-quick)`.
- **Gradient:** the token has only the color stops, so the kind of gradient and its direction are yours to choose. `radial-gradient(var(--gradient-brand))` works too.
- **Shadow:** `inset` can come from a boolean token, but it is written as the word or left out, as CSS can't use `true` there. Overriding that token's property doesn't change the shadow.

### Typography

CSS's `font` has no place for letter spacing, `text-transform` or `text-decoration`. Each of those that a typography token sets has a property of its own, right after the token's, under a comment that names it. The export dialog lists them.

```css
/* tokens.css, exported */
:root {
  --type-heading: normal 600 var(--size-xl)/1.2 var(--font-body);
  /* Parts of type.heading that font can't hold */
  --type-heading-letter-spacing: -0.5px;
  --type-heading-text-transform: uppercase;
}

/* in a component */
.heading {
  font: var(--type-heading);
  letter-spacing: var(--type-heading-letter-spacing);
  text-transform: var(--type-heading-text-transform);
}
```

Letter spacing is always there, as every typography token needs one. The other two are there only when the token sets them.

A token that is an alias to a whole typography token has the same extra properties, each an alias to the matching one: `--title-page-letter-spacing: var(--type-heading-letter-spacing)`.

To override a typography token, override its extra properties as well. Changing `--type-heading` alone leaves its letter spacing as it was.

## Overriding a token

Write the new value in a CSS file of your own, and load it after this one. Both files' selectors count the same, so the one that comes later wins.

At `:root`, or with `data-theme` on `<html>`, a change updates everything that uses the property, apart from [a shadow's `inset`](#using-composite-tokens). Here a dark theme changes the button color, and the hover color follows:

```css
/* tokens.css, exported */
:root {
  --color-button: var(--blue-600);
  --color-button-hover: oklch(from var(--color-button) calc(l - 0.1) c h);
}

/* dark.css, written by a developer and loaded second */
[data-theme="dark"] { --color-button: var(--blue-300); }
```

```html
<html data-theme="dark">
```

On one section of a page, the same change isn't enough. The browser has already worked out `--color-button-hover` at `:root`, and the section inherits the result. Tokens that use the changed one, as aliases or in calculations, keep their old result there unless they are declared again:

```css
.promo {
  --color-button: var(--blue-300);
  --color-button-hover: oklch(from var(--color-button) calc(l - 0.1) c h);
}
```

## What is left out

These are listed when exporting, and don't stop it:

- tokens with no value, or with only part of a composite value

Unattached values are left out too, and aren't listed.

These stop the export until they are fixed:

- an alias or calculation that leads to a missing token, to one with no value, or in a circle
- an alias or calculation that leads to a value its place doesn't accept, such as a negative border width, font size, line height, blur or transition duration, or a gradient position outside 0 to 1
- a calculation with no finite result, such as a division by 0
- a name that more than one token has, or two names that would be the same custom property, such as `a.b-c` and `a-b.c`
- an extra typography property with the same name as a token in the file, from either tier
- a dot, a brace or a `$` at the start in one part of the name of a token with a value, as for `tokens.json`

A broken alias inside a composite token stops the export even when that token is unfinished and would be left out.
