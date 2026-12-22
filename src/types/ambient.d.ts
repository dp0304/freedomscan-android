// @freedomscan/pdf imports pdf.js's worker entry for its side effect; pdf.js ships no typings for
// it. The pdf package declares this in its own (not imported) src/types/modules.d.ts, so the app
// program needs the same shorthand declaration.
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs";
