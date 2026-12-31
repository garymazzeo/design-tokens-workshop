// Reads a zip whose files aren't compressed, for the tests, as [{ path, text }].
// It follows the format from the end, as other tools do, and checks each file's
// CRC with Node's own.

import assert from "node:assert/strict";
import { crc32 } from "node:zlib";

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at) => view.getUint16(at, true);
  const u32 = (at) => view.getUint32(at, true);
  const textAt = (at, length) => utf8.decode(bytes.subarray(at, at + length));
  const end = bytes.length - 22;
  assert.equal(u32(end), 0x06054b50, "it ends with the end record");
  const files = [];
  let at = u32(end + 16);
  assert.equal(at + u32(end + 12), end, "the directory is just before the end record");
  for (let i = 0; i < u16(end + 10); i++) {
    assert.equal(u32(at), 0x02014b50);
    assert.ok(u16(at + 8) & 0x0800, "the name is marked as UTF-8");
    assert.equal(u16(at + 10), 0, "it isn't compressed");
    const size = u32(at + 24);
    const nameLength = u16(at + 28);
    const path = textAt(at + 46, nameLength);
    const local = u32(at + 42);
    assert.equal(u32(local), 0x04034b50);
    // The version, flags, method, time, CRC, sizes and name length are in both.
    assert.deepEqual(bytes.subarray(local + 4, local + 28), bytes.subarray(at + 6, at + 30));
    assert.equal(textAt(local + 30, nameLength), path);
    const start = local + 30 + nameLength + u16(local + 28);
    const data = bytes.subarray(start, start + size);
    assert.equal(crc32(data), u32(at + 16), `${path} has the right CRC`);
    files.push({ path, text: utf8.decode(data) });
    at += 46 + nameLength + u16(at + 30) + u16(at + 32);
  }
  assert.equal(at, end);
  return files;
}
