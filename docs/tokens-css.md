# The exported CSS file

The values page exports both tiers as one CSS file of custom properties. This page is for developers who use it: how each value is written, and how to override one. [ADR 0004](adr/0004-css-properties-come-only-from-named-tokens.md) says why the file is built this way. A recorded example is in [`docs/fixtures/values-page/tokens.css`](fixtures/values-page/tokens.css).

## What the file has

- Every token with a value is one custom property, declared once, at `:root`. Every property is a token someone named.
- The parts of a name are joined with dashes: `color.blue.600` is `--color-blue-600`. A character CSS doesn't allow in a name has a backslash before it, both where it is declared and where it is used: `size.1/2` is `--size-1\/2`.
- An alias is `var(--token)`. It points to the token it names, even when that is an alias too.
- A calculated color stays a calculation, with a `var()` for the color it starts from and for its opacity token.
- There is a heading for each tier and category, and a comment on each deprecated token with its reason. Descriptions are only in [`tokens.json`](tokens-json.md).

## How values are written

| Token type | In the file |
| --- | --- |
| `color` | In its own color space, such as `oklch(0.58 0.22 264)` or `color(srgb 0.2 0.4 1)`, with no hex fallback |
| `dimension`, `duration`, `number` | As entered: `1.5rem`, `150ms`, `1.4` |
| `fontFamily` | Names with commas between them. One is in quotes only where CSS needs it: `"Source Sans 3", Arial, sans-serif` |
| `fontWeight` | A number. A weight entered as a name has it in a comment: `600; /* semi-bold */` |
| `cubicBezier` | `cubic-bezier(0, 0, 0.2, 1)` |
| `strokeStyle` | The CSS keyword. CSS has no custom dash patterns, so one is written as `dashed`, and listed when exporting |
| `link` | `url("logo.svg")` |
| `string` | In quotes |
| `boolean` | `true` or `false` |

## Overriding a token

Write the new value in a CSS file of your own, and load it after this one. Both files' selectors count the same, so the one that comes later wins.

At `:root`, or with `data-theme` on `<html>`, a change updates everything that uses the property. Here a dark theme changes the button color, and the hover color follows:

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
- `typography`, `border`, `shadow`, `gradient` and `transition` tokens, which the file doesn't have yet

Unattached values are left out too, and aren't listed.

These stop the export until they are fixed:

- an alias or calculation that leads to a missing token, to one with no value, or in a circle
- a name that more than one token has, or two names that would be the same custom property, such as `a.b-c` and `a-b.c`
- a dot, a brace or a `$` at the start in one part of the name of a token with a value, as for `tokens.json`

A broken alias inside a composite token stops the export even though that token is left out.
