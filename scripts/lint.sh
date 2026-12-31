#!/bin/sh
# Runs the linter, set up in eslint.config.mjs, on the pages, the scripts and
# the tests. npx downloads these versions the first time and keeps them outside
# the repo.
#
# Usage: sh scripts/lint.sh

cd "$(dirname "$0")/.." || exit 1
exec npx --yes \
  --package=eslint@10.17.0 \
  --package=@eslint/js@10.0.1 \
  --package=globals@17.15.1 \
  --package=eslint-plugin-html@8.2.1 \
  eslint .
