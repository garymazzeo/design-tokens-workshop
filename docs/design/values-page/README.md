# Values page design references

Pictures of what the values page should look like and how it should behave. They are references, not code to copy into the tools.

If these disagree with the [spec](https://github.com/garymazzeo/design-tokens-workshop/issues/10), its tickets, `CONTEXT.md` or the ADRs, those win. For colors, type, buttons and spacing, follow the pages already in `tools/`.

| File | Use it for |
| --- | --- |
| [list-and-decision-record.html](list-and-decision-record.html) | **The agreed behavior:** compact rows under one level of name prefix headers, with only the rest of the name on each row, one row open at a time, and a line joining it to its decision record. "You write" and "Filled in" show which answers come from the author. |
| [apply-to-selected.html](apply-to-selected.html) | **The agreed behavior:** ticking several tokens and setting one field on all of them, with the number of tokens on the button. |
| [original-mockup.html](original-mockup.html) | The decision record's layout, question wording and hints. This was the starting point, and much of it has changed. It needs an internet connection to load its styles. |

## What changed from the original mockup

- **Rows:** compact rows replace a full card for every token. Headers are never nested inside other headers.
- **One record per name prefix,** inherited by the tokens under it, instead of one per token.
- **Who, Where, When and How are filled in** and can be overridden. Only What and Why are written by hand.
- **Tier comes from the Project.** There is no Primitive, Semantic or Component choice.
- **"Next unfilled" replaces "Commit Token & Next".** Everything saves automatically.
- **Tier 2 holds aliases and keywords,** not raw colors such as the `#ffffff` in the mockup.
- **The header has Names → Values steps.** There is no "DTCG Output" step or preset menu.
- **Plain CSS,** with no Tailwind or web fonts.
- **Mosaic is only example content.** The page carries the Design Tokens Workshop's own name.

## What the previews leave out

- They use example tokens, and don't save anything.
- The list preview shows a calculation, which is stage 2.
- The parts of a header's prefix can be clicked to show everything under that part. [The list ticket](https://github.com/garymazzeo/design-tokens-workshop/issues/19) describes this.
- The decision record's status, systems checks and override controls aren't shown. The decision record ticket describes them.
- Choosing sub-values, mixed types and clearing values aren't shown in the apply preview. The ticket for editing many tokens describes them.
