/*
 * Zip files.
 *
 * Writes text files into one zip, without compressing them. They have no real
 * date, so the same files always give the same bytes. Names are UTF-8.
 *
 * Loaded as a classic script before the values page's own, which finds it as
 * the global writeZip. Node loads it as CommonJS, for tests/.
 */
(function () {
  const VERSION = 20; // 2.0, the first with folders
  const UTF8_NAMES = 0x0800;
  const FIRST_DATE = 0x0021; // 1 January 1980, the earliest a zip can have
  const MADE_ON_UNIX = 3 << 8; // so that the permissions below are read
  const READABLE_FILE = 0o100644 * 0x10000;

  const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let bit = 0; bit < 8; bit++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
    return (crc ^ 0xffffffff) >>> 0;
  }

  // Numbers as a zip has them, lowest byte first: each is [bytes, value].
  function record(fields) {
    const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
    let at = 0;
    for (const [size, value] of fields) {
      if (size === 2) view.setUint16(at, value, true);
      else view.setUint32(at, value, true);
      at += size;
    }
    return new Uint8Array(view.buffer);
  }

  function joined(parts) {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }

  // files are { path, text }, with / between folders. Returns the zip's bytes.
  function writeZip(files) {
    const encoder = new TextEncoder();
    const contents = [];
    const directory = [];
    let offset = 0;
    for (const { path, text } of files) {
      const name = encoder.encode(path);
      const data = encoder.encode(text);
      // What a file's own header and its entry in the directory both have.
      const shared = [
        [2, VERSION],
        [2, UTF8_NAMES],
        [2, 0], // not compressed
        [2, 0], // midnight
        [2, FIRST_DATE],
        [4, crc32(data)],
        [4, data.length], // compressed
        [4, data.length], // and not
        [2, name.length],
        [2, 0], // nothing extra
      ];
      const header = record([[4, 0x04034b50], ...shared]);
      contents.push(header, name, data);
      directory.push(
        record([
          [4, 0x02014b50],
          [2, MADE_ON_UNIX | VERSION],
          ...shared,
          [2, 0], // no comment
          [2, 0], // on the first disk
          [2, 0], // no internal attributes
          [4, READABLE_FILE],
          [4, offset],
        ]),
        name,
      );
      offset += header.length + name.length + data.length;
    }
    const entries = joined(directory);
    const end = record([
      [4, 0x06054b50],
      [2, 0], // this disk
      [2, 0], // the directory's disk
      [2, files.length],
      [2, files.length],
      [4, entries.length],
      [4, offset],
      [2, 0], // no comment
    ]);
    return joined([...contents, entries, end]);
  }

  if (typeof module === "object" && module.exports) module.exports = { writeZip };
  else globalThis.writeZip = writeZip;
})();
