/**
 * Stand-in for `pdfjs-dist` in the native (Hermes) bundle.
 *
 * @freedomscan/pdf loads pdf.js lazily (text extraction from foreign PDFs). pdf.js contains
 * `await import(<url>)` expressions that Hermes cannot compile, so metro.config.js resolves every
 * `pdfjs-dist/*` request to this module. Calling into it fails with a normal, catchable error;
 * it never throws at module evaluation (that would be reported as a fatal error by Metro's require).
 * TODO(native): render/extract foreign PDFs with PDFKit (iOS) / PdfRenderer (Android).
 */
"use strict";

function unavailable() {
  var err = new Error("pdf.js is not available in the mobile app");
  err.name = "PdfjsUnavailableError";
  throw err;
}

module.exports = {
  __freedomscanStub: true,
  GlobalWorkerOptions: { workerSrc: "", workerPort: null },
  version: "stub",
  getDocument: unavailable,
};
