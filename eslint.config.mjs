// What the linter checks: likely mistakes only, never style. Run it with
// scripts/lint.sh, which downloads ESLint and the packages used here.
//
// The scripts a page loads share their top-level names with each other and with
// the page's own script, but ESLint looks at one file at a time. So the
// <script> tags are read here to work out which names each file gets from the
// others, and which of its own the others use.

import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

// The packages are beside ESLint itself, not in this repo.
const require = createRequire(process.argv[1]);
const js = require("@eslint/js");
const globals = require("globals");
const html = require("eslint-plugin-html");

const root = import.meta.dirname;
const read = (file) => readFileSync(join(root, file), "utf8");
const toolPages = readdirSync(join(root, "tools")).filter((file) => file.endsWith(".html"));
const pages = ["index.html", ...toolPages.map((file) => `tools/${file}`)];

// Each page with the scripts it loads, which are all beside it in tools/.
const LOADED = /<script\b[^>]*\ssrc="([\w-]+\.js)(?:\?[^"]*)?"/g;
const loadedTogether = pages.map((page) => [page, ...[...read(page).matchAll(LOADED)].map(([, file]) => `tools/${file}`)]);

// The names a file declares at the top level, which in a page is as far in as
// its script's first line, and those it puts on globalThis.
function namesFrom(file) {
  const text = read(file);
  const scripts = file.endsWith(".html") ? [...text.matchAll(/<script>([^]*?)<\/script>/g)].map(([, script]) => script) : [text];
  return scripts.flatMap((script) => {
    const margin = script.match(/^ *(?=\S)/m)?.[0] ?? "";
    const declared = new RegExp(`^${margin}(?:(?:async )?function|const|let|var|class) (\\w+)`, "gm");
    return [...script.matchAll(declared), ...script.matchAll(/\bglobalThis\.(\w+) = /g)].map(([, name]) => name);
  });
}

// Attributes such as onclick="undo()", in a page or in HTML that a script writes.
const handlers = (file) => [...read(file).matchAll(/\bon[a-z]+="[^"]*"/g)].join("\n");

const markUsed = {
  create: ({ options: [names], sourceCode }) => ({
    Program: (program) => names.forEach((name) => sourceCode.markVariableAsUsed(name, program)),
  }),
  meta: { schema: [{ type: "array", items: { type: "string" } }] },
};

function sharing(file) {
  const others = new Set(loadedTogether.filter((files) => files.includes(file)).flat());
  others.delete(file);
  const names = [...others].flatMap(namesFrom);
  const words = new Set([...[...others].map(read), handlers(file)].join("\n").match(/\w+/g));
  return {
    files: [file],
    languageOptions: {
      sourceType: "script",
      globals: { ...globals.browser, ...Object.fromEntries(names.map((name) => [name, "writable"])) },
    },
    plugins: { shared: { rules: { "mark-used": markUsed } } },
    rules: { "shared/mark-used": ["error", namesFrom(file).filter((name) => words.has(name))] },
  };
}

export default [
  { ignores: ["docs/"] },
  js.configs.recommended,
  {
    rules: {
      // Unused parameters and caught errors are harmless, and so is a name
      // taken out of an object only to leave it out of the rest.
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none", ignoreRestSiblings: true }],
      "no-empty": ["error", { allowEmptyCatch: true }],
      // These report regular expressions that are right as they are.
      "no-control-regex": "off",
      "no-misleading-character-class": "off",
      "no-regex-spaces": "off",
    },
  },
  { files: ["**/*.html"], plugins: { html } },
  ...[...new Set(loadedTogether.flat())].map(sharing),
  { files: ["tools/*.js"], languageOptions: { globals: { module: "readonly", require: "readonly" } } },
  { files: ["**/*.mjs"], languageOptions: { globals: globals.node } },
];
