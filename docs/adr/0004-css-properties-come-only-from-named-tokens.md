---
status: accepted
---

# CSS properties come only from named tokens, all at `:root`

The CSS file has one custom property for each token someone named, and all of them are declared once, at `:root`. A composite value is one property, such as `--border-default: var(--size-hairline) solid var(--color-gray-300)`, and its aliases point straight to the tokens the author chose. Making a token is a deliberate act with a decision record behind it, so a property nobody named would leave people asking where it came from. Teams will build on these property names, which makes them hard to change later.

Typography is the one exception. Its property holds CSS's `font` shorthand, which has no place for letter spacing, `text-transform` or `text-decoration`. Each of those that is set gets a property of its own, such as `--type-body-letter-spacing`, with a comment naming the token it belongs to.

## Consequences

- A component can use a whole border, shadow or typography token through one `var()`. For typography, it adds the parts `font` can't hold.
- Someone who needs only one part of a composite value, such as a border's width, uses the token that part points to.
- A shadow's `inset` is the one alias that isn't kept live. CSS has it as a word or not at all, so one that points to a boolean token is written as what that token leads to.
- The extra typography properties are listed when exporting, and one with the same name as another token blocks the export.
- Overriding a property at `:root` updates everything that uses it. Overriding it on one section of a page doesn't update other tokens calculated from it, because the browser has already worked those out at `:root`. They have to be declared again on that section.
- When the project supports themes, each can be its own file that repeats what it needs to. The main file doesn't have to change.

## Considered options

- **A property for each part of a composite value.** Rejected: it adds many names nobody chose, and leaves the token itself without a property unless both forms are written.
- **Declare Tier 2 at `[data-theme]` as well as `:root`.** Rejected for now: it keeps calculations right inside a themed section, but writes a selector for themes the project doesn't have yet.
