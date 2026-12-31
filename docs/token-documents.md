# Token documents

A token document is a decision record written out as Markdown for one token, to keep beside code or build a documentation site from. This page is for people who use the files: which tokens share one, and what is in it.

To save one, open a token on the values page and choose **Save as Markdown** at the end of its decision record. The file has the token as it is now, with no dates, so saving it again without a change gives the same file.

## Which tokens share a document

- A token has a document when a saved decision record covers it.
- Tokens that differ only by state share one, if the same record covers them. In Tier 1, so do tokens that differ only by scale. Tier 2 sizes and variants have their own.
- A state or step with a record of its own has a document of its own.
- A record that covers many tokens is written in full in each one's document.

The title is the token name without the state or scale that the document's tokens differ by. If a document with a more specific record already has that title, which can happen when the state isn't last in a name, it is the full name of the first token instead. The file is named after it, such as `tp.color.action.primary.fill.md`. A character that some file systems don't allow, such as `/` or `:`, is a dash in the file name.

## The details at the top

The file starts with YAML:

```yaml
---
title: "tp.color.text.link"
tier: 2
type: color
status: deprecated
version: "1.0.0"
tokens: 1
reason: "Use tp.color.action.quiet.label instead."
---
```

| Key | Holds |
| --- | --- |
| `title` | The document's title |
| `tier` | `1` or `2` |
| `type` | The token type. More than one have commas between them. Left out when the tokens have none |
| `status` | `stable`, `experimental` or `deprecated` |
| `version` | The [project's version](tokens-json.md#the-projects-version), always as text. Left out when it has none |
| `tokens` | How many tokens are in the document |
| `reason` | Why it is deprecated. Left out when it isn't, or when no reason is written |

They are defined in one place, `DOCUMENT_DETAILS` in `tools/token-values-model.js`.

## The rest of the file

1. The title and the status. A deprecated one has its reason next, before the answers.
2. **What**, **Why**, **Who** and **Where**. A What, Why or reason nobody has written says *Not written yet*.
3. **When** has the situation once, then each state with its meaning.
4. **How** has the author's own answer, if there is one, and a table with a row for each token:
   - **Value** is as written: an alias, a calculation or a raw value. A composite value has a line for each part, and a list, such as two shadows, a line for each item. Text with spaces or line breaks that would be lost is in quotes, with `\n` for a line break.
   - **Works out to** is that with every alias and calculation followed to a raw value, at the project's [reference viewport and base font size](tokens-json.md#static-values-of-calculations). What stops it is said there.
   - **Used by** is how many tokens in either tier point to a Tier 1 token or are calculated from it.
   - **Description** is there when a token has its own. Tokens described only by the record's What have none here.
5. **Systems checks** are a task list. The open ones start with **Not ticked**.

What the author wrote reads as it was typed. Markdown and HTML in it are escaped, so it can't add a heading, end the table or change the details. The table and the task list are [GitHub Flavored Markdown](https://github.github.com/gfm/), and the lines in a cell are `<br />`.
