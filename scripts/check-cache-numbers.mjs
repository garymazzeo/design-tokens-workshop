#!/usr/bin/env node
// Checks the ?v= numbers that pages load scripts and styles with, such as
// project-pages.js?v=19. A browser keeps its copy of a file until the number
// changes, so a file that changed needs a higher one, and the same one on every
// page that loads it.
//
// It compares the files as they are now, committed or not, with those where the
// branch left origin/main, or left another branch or commit if one is given.
//
// Usage: node scripts/check-cache-numbers.mjs [branch or commit]

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: Infinity }).trimEnd();
const gitList = (command, ...args) => git(command, "-z", ...args).split("\0").filter(Boolean);

function branchPoint(ref) {
  try {
    return execFileSync("git", ["merge-base", ref, "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    console.error(`✗ can't compare with ${ref}: git doesn't have it, or it shares no history with this branch`);
    process.exit(1);
  }
}

process.chdir(git("rev-parse", "--show-toplevel"));
const against = process.argv[2] ?? "origin/main";
const base = branchPoint(against);

const now = {
  files: gitList("ls-files", "--cached", "--others", "--exclude-standard").filter((file) => existsSync(file)),
  read: (file) => readFileSync(file),
};
const before = {
  files: gitList("ls-tree", "-r", "--name-only", base),
  read: (file) => execFileSync("git", ["show", `${base}:${file}`], { maxBuffer: Infinity }),
};

// Each file that pages load with a number, as { file: { page: number } }.
function numbersIn({ files, read }) {
  const numbers = {};
  for (const page of files.filter((file) => file.endsWith(".html"))) {
    for (const [, path, number] of read(page).toString().matchAll(/\b(?:src|href)="([^":?#]+)\?v=(\d+)"/g)) {
      const file = posix.join(posix.dirname(page), path);
      (numbers[file] ??= {})[page] = Number(number);
    }
  }
  return numbers;
}

const isChanged = (file) =>
  before.files.includes(file) && now.files.includes(file) && !before.read(file).equals(now.read(file));

const numbersBefore = numbersIn(before);
const problems = [];
for (const [file, numbers] of Object.entries(numbersIn(now))) {
  // The number it can't have any more, or -1 when it can have any.
  const old = isChanged(file) ? Math.max(-1, ...Object.values(numbersBefore[file] ?? {})) : -1;
  const right = Math.max(old + 1, ...Object.values(numbers));
  const pages = Object.keys(numbers).filter((page) => numbers[page] !== right);
  if (!pages.length) continue;
  const why = pages.some((page) => numbers[page] <= old) ? "changed, but its number didn't go up" : "is loaded with different numbers";
  problems.push(`${file} ${why}. Use ?v=${right} in ${pages.join(", ")}`);
}

problems.forEach((problem) => console.error(`✗ ${problem}`));
if (problems.length) process.exit(1);
console.log("✓ every changed file has a new number, the same on every page");
