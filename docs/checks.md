# Checks

GitHub runs these four on every pull request and every push to `main` ([`checks.yml`](../.github/workflows/checks.yml)). They don't block merging, and the site is published whether they pass or not.

To run them locally, use Node 24 from the root of the repo. There is nothing to install.

| Check | Command |
| --- | --- |
| Tests | `node --test tests/*.test.mjs` |
| Naming parity | `node scripts/check-naming-parity.mjs` |
| Cache numbers | `node scripts/check-cache-numbers.mjs` |
| Linter | `sh scripts/lint.sh` |

## Cache numbers

Pages load their shared scripts and styles with a number, such as `project-pages.js?v=19`, so that a browser doesn't use an old copy with a newer page. When a shared file changes, raise its number by one on every page that loads it. Once per branch is enough.

The check compares your files, committed or not, with where your branch left `origin/main`, so run `git fetch` first. To compare with something else, add a branch or commit to the command.

## Linter

ESLint looks for likely mistakes only, such as names that don't exist, unused code and conditions that are always true. It has no style rules. [`eslint.config.mjs`](../eslint.config.mjs) holds its rules, and [`lint.sh`](../scripts/lint.sh) the versions it uses. The first run downloads them, so it needs a connection.

The scripts on a page use each other's names. The config works those out from the page's `<script>` tags, so a new script or page in `tools/` needs no setup.
