---
status: accepted
---

# Calculations are written in CSS and stored beside a static value

Token authors want values that stay live in CSS, such as `oklch(from {m.color.blue.base} calc(l + 0.1) c h)`. DTCG has no arithmetic, and its curly-brace aliases stand for whole values only. A calculation is therefore stored twice: `$value` holds the worked-out static value in valid DTCG form, and a project-specific key in `$extensions`, `design-tokens-workshop`, holds the CSS the author wrote, with its aliases intact. CSS output uses the calculation; everything else uses `$value`.

This replaces the derivation contract in `docs/specs/terrazzo-derived-outputs.md`, which allowed only multiplying or dividing a dimension, recorded as structured `{ from, operation, factor }` data. That contract cannot express a change to one channel of a color, which is the main use we have for calculations.

## Consequences

- The file stays valid DTCG, and a tool that ignores the extension still gets a correct value, though not a live one.
- The static value goes out of date when a token it depends on changes, so it has to be worked out again whenever that happens.
- Figma only ever receives the static value.
- CSS that depends on screen size, such as `clamp(1rem, 2vw, 1.5rem)`, has no single result. Its static value is worked out at the project's reference viewport, a width and a height.
- Units that depend on the element using the token, such as `em`, `%` and `ch`, have no static value at any screen size, so a calculation can't use them.
- A calculation is free text, so its syntax, aliases and circular references have to be checked while it is being written.
- A Terrazzo build needs a `transform` function in its CSS plugin options to write out the calculation in place of `$value`.

## Considered options

- **Keep the structured multiply/divide contract.** Rejected: easier to validate, but each new kind of calculation would need its own operation, and color changes would need many.
- **Put the CSS directly in `$value`.** Rejected: the file would no longer be valid DTCG, and other tools would fail on it.
