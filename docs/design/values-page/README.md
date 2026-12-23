# Values page design references

Pictures of what the values page should look like and how it should behave. They are references, not code to copy into the tools.

If these disagree with the [spec](https://github.com/garymazzeo/design-tokens-workshop/issues/10), its tickets, `CONTEXT.md` or the ADRs, those win.

| File | Use it for |
| --- | --- |
| [styled-values-page.html](styled-values-page.html) | **The agreed look and behavior.** Match it: the header, the category tabs and filter that stay in view, rows and badges, the open token, the editors, color entry, color calculations, and the decision record beside the list. It loads the shared styles from `tools/project-pages.css`, so open it from inside the repository. |
| [apply-to-selected.html](apply-to-selected.html) | **The agreed behavior** for ticking several tokens and setting one field on all of them, with the number of tokens on the button. Style it like the styled preview. |
| [list-and-decision-record.html](list-and-decision-record.html) | An earlier, plain version of the list and record. Where it differs from the styled preview, the styled preview wins. |
| [original-mockup.html](original-mockup.html) | The decision record's question wording and hints, and the look the styled preview is based on. Much of it has changed. It needs an internet connection to load its styles. |

## What changed from the original mockup

- **Rows:** compact rows under one level of name prefix headers replace a full card for every token. Each row shows only the last part of its name.
- **Names are written with dots,** as in the Design Tokens format: `m.color.brand.primary`. Dashes are only for CSS custom properties.
- **Labels are plain words:** "Value", "Description", "Font family". The token type shows on the header as `$type: color`.
- **Colors are OKLCH by default.** The hex fallback is worked out automatically. Color space and opacity are under "Color options".
- **Colors can be calculated** from another color token by changing its lightness, chroma or hue.
- **One record per name prefix,** inherited by the tokens under it, instead of one per token.
- **Who, Where, When and How are filled in** and can be changed. Only What and Why are written by hand.
- **Who and Where are choices,** not free text.
- **"Used by" replaces Covers.** A record starts with one token. "Used by" then offers wider sets of tokens, such as "The 4 tokens in base", and a shared record says how many tokens use it. The preview still shows Covers.
- **When shows its two parts:** a situation written once for every token a record covers, and the project's meaning for the token's state.
- **Tier comes from the Project.** There is no Primitive, Semantic or Component choice.
- **"Next without a value" replaces "Commit Token & Next".** Everything saves automatically.
- **Tier 2 holds aliases, calculations and keywords,** not raw colors such as the `#ffffff` in the mockup.
- **The header has Names → Values steps.** There is no "DTCG Output" step or preset menu.
- **Plain CSS,** with no Tailwind or web fonts.
- **Mosaic is only example content.** The page carries the Design Tokens Workshop's own name.

## What the previews leave out

- They use made-up values, and don't save anything. Import, Export and Undo do nothing.
- Only a few token types are shown. Borders, gradients and the other types follow the same patterns.
- The styled preview offers two color spaces. The real page offers all of the format's color spaces.
- Checkboxes for selecting rows aren't shown. Their ticket describes them.
- A calculated color's opacity and **Edit as CSS** aren't shown. Opacity is under Color options, as for a raw color, and the CSS opens in a dialog.
- Rows show a calculation's token names in full. The real page shortens them to their last two parts, such as `{blue.900}  {opacity.scrim}`, or to the last part inside a composite value, as for aliases there.
- A shadow with several layers isn't shown. Its list looks like a gradient's color stops, with **Move up** and **Move down** beside **Remove**, and its row shows the first layer and "+ 1 more".
