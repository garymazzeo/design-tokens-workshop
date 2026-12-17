---
status: accepted
---

# The values page writes its own CSS and Figma files

The values page turns a project into `tokens.json`, a CSS file and a Figma import file with its own plain JavaScript. It does not bundle or call Terrazzo, and there is no separate build project. The workshop is meant to show what plain web technologies can do and to stay free of build tooling, and the work left for a library is small: aliases become `var()`, calculations are already CSS, and the browser itself works out static values. The Figma file would have been custom code either way, because Terrazzo imports from Figma but does not export to it.

This replaces the build project described in `docs/specs/terrazzo-derived-outputs.md`.

## Consequences

- We own the CSS for every token type, including typography, shadows, borders and gradients, and need tests for each.
- `tokens.json` stays valid DTCG, so a team that uses Terrazzo or another tool can still feed the file into its own build. To keep calculations live there, they need the `transform` function described in ADR 0002.

## Considered options

- **Commit a prebuilt Terrazzo file to the repo.** Rejected: it adds validation and well-tested CSS output, but brings in a large dependency to keep updated for a job we can do in little code.
- **A separate Node build project.** Rejected: it needs the tooling and pipeline this project set out to avoid.
