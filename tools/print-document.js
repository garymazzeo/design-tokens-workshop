/*
 * Printing a document of its own.
 *
 * Opens the browser's print window for some HTML, which can save it as a PDF.
 * It is in a frame that is never seen, so nothing from the page is printed and
 * nothing on the page changes.
 *
 * Loaded as a classic script before the values page's own, which finds it as
 * the global printDocument.
 */
(function () {
  // Black on white, whatever the page's theme. Nothing depends on a background,
  // as browsers leave those out. The HTML is written by AS_HTML and
  // what uses it in token-values-model.js.
  const STYLE = `
    @page { margin: 18mm 16mm; }
    :root { color-scheme: only light; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #fff;
      color: #000;
      font: 10pt/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
      overflow-wrap: anywhere;
    }
    .page + .page { break-before: page; }
    h1, h2, h3, h4, h5 { line-height: 1.25; break-after: avoid; break-inside: avoid; }
    /* Firefox has no break-after: avoid. Room inside the heading for what
       follows, taken back by the margin, keeps a few lines with it. */
    h2::after, h5::after { content: ""; display: block; height: 72pt; margin-bottom: -72pt; }
    /* A document's title is an h1 in its own PDF and an h4 in the one with them
       all, where its questions are h5 in place of h2. */
    h1, h4 { font-size: 18pt; }
    h2, h5 { font-size: 12pt; margin: 14pt 0 4pt; }
    h2[id] { font-size: 14pt; margin: 0 0 4pt; }
    h3 { font-size: 12pt; margin-bottom: 14pt; }
    p { orphans: 3; widows: 3; }
    p + p, p + ul, p + table { margin-top: 6pt; }
    .details { margin: 4pt 0 12pt; break-after: avoid; }
    ul { padding-left: 14pt; }
    li { margin-bottom: 2pt; }
    .checks, .contents { list-style: none; padding: 0; }
    .checks { break-inside: avoid; }
    .checks li { padding-left: 14pt; text-indent: -14pt; }
    .contents a { color: inherit; }
    .depth-0 { font-weight: 700; margin-top: 10pt; }
    .depth-0, .depth-1 { break-after: avoid; }
    .depth-1 { padding-left: 14pt; margin-top: 4pt; }
    .depth-2 { padding-left: 28pt; }
    code { font: 8.5pt/1.5 ui-monospace, Menlo, Consolas, monospace; }
    table { width: 100%; border-collapse: collapse; font-size: 9pt; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    /* So that one long name or value leaves room for the other columns. */
    th:first-child { width: 27%; }
    th:nth-child(2) { width: 30%; }
    th { text-align: left; white-space: nowrap; border-bottom: 1pt solid #000; }
    td { vertical-align: top; border-bottom: 0.5pt solid #999; }
    th, td { padding: 4pt 8pt 4pt 0; }
    th:last-child, td:last-child { padding-right: 0; }
    /* Safari splits table rows between pages, but not blocks. Only it has this
       font. The others would lose the header they repeat on each page. */
    @supports (font: -apple-system-body) {
      table, thead, tbody { display: block; }
      tr { display: flex; }
      th, td { flex: 1 1 0; min-width: 0; }
      th:first-child, td:first-child { flex-grow: 1.4; }
      th:nth-child(2), td:nth-child(2) { flex-grow: 1.5; }
    }
    .keep { white-space: nowrap; }
    .swatch { width: 9pt; height: 9pt; vertical-align: -1pt; border: 0.5pt solid #666; }
  `;

  const TITLE_BACK_AFTER = 1000; // ms

  let frame = null;
  let pageTitle = null; // while it is replaced
  let titleTimer = null;

  // title is the file name the print window suggests, where it does. Some
  // browsers take it from the page, so that has it for as long as the window is
  // open: print() waits for it, or in a browser where it doesn't, the title has
  // been read by the time it is put back. The frame stays until the next time,
  // as it may still be needed then.
  function printDocument(title, html) {
    frame?.remove();
    frame = document.createElement("iframe");
    frame.style.cssText = "position: fixed; width: 0; height: 0; border: 0; visibility: hidden";
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    document.body.append(frame);
    // Written into the frame, not loaded, so its links are to its own page.
    const doc = frame.contentDocument;
    doc.open();
    doc.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title></title><style>${STYLE}</style></head><body>${html}</body></html>`);
    doc.close();
    doc.title = title;
    clearTimeout(titleTimer);
    pageTitle ??= document.title;
    document.title = title;
    try {
      frame.contentWindow.print();
    } finally {
      titleTimer = setTimeout(() => {
        document.title = pageTitle;
        pageTitle = null;
      }, TITLE_BACK_AFTER);
    }
  }

  globalThis.printDocument = printDocument;
})();
