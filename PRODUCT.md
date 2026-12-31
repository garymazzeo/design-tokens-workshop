# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are working design-system teams (designers and developers) who use the workshop's tools as production utilities for generating real token conventions and outputs — not as passive reading material. In the course of their work they need a systematic, reproducible way to name, structure, and build design tokens that survive contact with real codebases and tools like Figma.

## Product Purpose

The Design Tokens Workshop teaches a systems-thinking approach to design-token naming across six layers, and pairs that methodology with interactive, standalone web tools that turn the method into usable artifacts: naming conventions, DTCG/Terrazzo-shaped JSON, names-only CSS, completed token values, and a CSS file of them. Success means a team can take a coherent token recipe from this site into their own production project and it holds up — consistent names, validated values, and outputs that other tooling can consume.

## Positioning

A single, method-driven toolkit that couples an explicit six-layer naming methodology with production utilities that emit standards-shaped output (DTCG/Terrazzo JSON, aliases preserved, and CSS custom properties that keep their live relationships) from the same source model. Next, the values page will write concrete Figma Variables from the same project. The mechanism a generic tool cannot truthfully copy is the coupling of a disciplined, cross-team naming process with output that stays valid and interoperable.

## Operating Context

- Public, MIT-licensed, static web project hosted on GitHub, authored and maintained by Gary Mazzeo.
- Delivered as plain static HTML/CSS/JS — no framework, no build step, no server dependency. Each tool is an HTML document under `tools/`; a tool may load a sibling plain `.js` file with `<script src>` (e.g. `token-naming-model.js`, which Node scripts can also load), as long as it still opens straight from disk.
- The workshop is used in two registers: as a self-serve curriculum (landing page, online handbook, printable PDF) and, for the confirmed primary user, as a production toolkit (the interactive tools).
- `docs/specs/terrazzo-derived-outputs.md` is an earlier build specification, kept for history. ADRs 0002 and 0003 in `docs/adr/` replace it.

## Capabilities and Constraints

- Six-layer naming methodology for design tokens, documented in the handbook and reflected in the interactive tools.
- Interactive tools: token naming builder (axis / group model, Tier 1 and Tier 2 in one project, DTCG-shaped JSON + names-only CSS export), token value builder (values, aliases, and calculated colors, sizes, durations and numbers for the naming builder's names, shared through one saved project; decision records; `tokens.json` import and export, described in `docs/tokens-json.md`; CSS export, described in `docs/tokens-css.md`; token documents in Markdown or PDF, one at a time or all at once, described in `docs/token-documents.md`), token naming worksheet (six-question decision record), three-tier token chain builder (primitive → semantic → component), component anatomy mapper, and a design-system naming reference card.
- The `tokens.json` files the values page exports are (and remain) valid DTCG 2025.10, including aliases. The Terrazzo-only types link, boolean and string stay in the project and are left out of the file.
- Confirmed durable constraint: the project stays plain static HTML/CSS/JS with no framework or build step. The tools are standalone, framework-free documents.
- The CSS file the values page exports has one custom property for each token with a value, at `:root`, with aliases and calculations kept live (ADR 0004). A composite token (typography, border, shadow, gradient or transition) is one property too. Only typography has more: one each for letter spacing, text transform and text decoration, which CSS's `font` can't hold.
- Confirmed core direction: the values page turns one project into `tokens.json` and CSS custom properties, and later into concrete, Figma-compatible Variables, with its own plain JavaScript and no build project (ADR 0003). A calculation is written in CSS and stored in `$extensions` beside a static `$value` (ADR 0002).
- Undecided / deferred: Figma API upload, additional platforms and resolver/theme/mode UI are not yet in scope.

## Brand Commitments

- Product name: "Design Tokens Workshop."
- Flagship curriculum title: "Systems Thinking and Token Naming."
- MIT License; copyright Gary Mazzeo; repository `garymazzeo/design-tokens-workshop`.
- The visual identity is incumbent (see the incumbent implementation) and is not altered by init; no new visual commitments were made.

## Evidence on Hand

- Landing page: `index.html` (hero, six-layer narrative, tools directory, handbook links).
- Tools: `tools/token-naming-builder.html`, `tools/token-value-builder.html`, `tools/token-naming-worksheet.html`, `tools/three-tier-chain-builder.html`, `tools/component-anatomy-mapper.html`, `tools/design_system_naming_reference_card.html`.
- Handbook: `handbook/Systems Thinking and Token Naming.md` and `.pdf`.
- Decisions: `docs/adr/`. The exported files' formats: `docs/tokens-json.md`, `docs/tokens-css.md` and `docs/token-documents.md`.
- No testimonials, case studies, pricing, or deployment claims exist; these must not be fabricated.

## Product Principles

1. One source of truth: the same DTCG token source must feed every projection (naming convention, CSS, Figma), so platforms never diverge by hand.
2. Keep it standards-shaped: output stays valid DTCG/Terrazzo and preserves aliases; don't break the source to satisfy a single consumer.
3. Method over taste: naming decisions come from the explicit six-layer system, not ad-hoc judgment, so the method stays teachable and auditable.
4. Production-utility-first: for the confirmed primary user the tools must yield artifacts a real design-system team can take into a codebase, not just demonstrate ideas.
5. Stay lean and portable: honor the no-framework, static, no-build constraint so the workshop keeps working anywhere without a build or deploy chain.

## Accessibility & Inclusion

No product-specific accessibility standard was confirmed during init. The incumbent implementation already honors `prefers-reduced-motion` and ships a full dark theme via `prefers-color-scheme`; these stand as incumbent constraints, not new commitments.
