// Tests for the zip writer, read back with the unzip that comes with the
// system and by following the format's own records.
//
// Usage: node --test tests/*.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readZip } from "./read-zip.mjs";

const { writeZip } = createRequire(import.meta.url)("../tools/zip-file.js");

const FILES = [
  { path: "tier-1/tp.space.md", text: "# tp.space\n" },
  { path: "tier-2/tp.space.md", text: "Not the same file: é, 色, 🎨\n" },
  { path: "tier-2/größe.色.🎨.md", text: "" },
];

test("every file is in the zip, in order, with its name and text as they were", () => {
  assert.deepEqual(readZip(writeZip(FILES)), FILES);
});

test("the same files give the same bytes, whenever they are written", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2020-01-01") });
  const first = writeZip(FILES);
  t.mock.timers.setTime(new Date("2030-06-15").getTime());
  assert.deepEqual(writeZip(FILES), first);
});

test("a zip with no files is still a zip", () => {
  assert.deepEqual(readZip(writeZip([])), []);
});

test("unzip opens it", { skip: spawnSync("unzip", ["-v"]).error && "unzip isn't on this computer" }, () => {
  const folder = mkdtempSync(join(tmpdir(), "zip-file-"));
  try {
    const zip = join(folder, "all.zip");
    writeFileSync(zip, writeZip(FILES));
    execFileSync("unzip", ["-tq", zip]);
    execFileSync("unzip", ["-q", zip, "-d", folder]);
    for (const { path, text } of FILES) assert.equal(readFileSync(join(folder, path), "utf8"), text);
  } finally {
    rmSync(folder, { recursive: true });
  }
});
