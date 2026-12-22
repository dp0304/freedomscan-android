/** Helpers shared by the on-device tool screens: page previews as rasters, cache JPEGs, paper default. */
import type { RgbaImage } from "@freedomscan/imaging";
import type { Rasterizer } from "@freedomscan/pdf";
import type { PaperSize } from "@freedomscan/schema";
import { getLocales } from "expo-localization";
import { decodeJpeg, encodeJpeg } from "../lib/codec/jpeg.ts";
import { resizeBilinear } from "../lib/image-ops.ts";
import { pagePreviewPath } from "../lib/library/files.ts";
import type { FileStore } from "../lib/library/files.ts";
import type { DocumentRecord } from "../lib/library/types.ts";
import { shortId } from "../lib/ids.ts";
import { FeatureUnavailableError, withFallback } from "../lib/safe.ts";
import { getCountryDefaults } from "@freedomscan/regions";
import { writeCacheFile } from "./files.ts";

/** The device's country (ISO 3166-1 alpha-2), from the system region setting. */
export function deviceCountry(): string | undefined {
  return getLocales()[0]?.regionCode?.toUpperCase() ?? undefined;
}

/** Paper size from @freedomscan/regions country defaults; A4 if regions is unavailable. */
export function defaultPaper(): PaperSize {
  return withFallback("regions.getCountryDefaults", () => getCountryDefaults(deviceCountry() ?? "").paper, () => "A4" as PaperSize);
}

/** Pixels per inch of a stored page preview (falls back to 150 when the page size is unknown). */
export function previewDpi(doc: DocumentRecord, pageIndex: number, widthPx: number): number {
  const info = doc.meta.pageInfo?.[pageIndex];
  return info?.widthPt ? widthPx / (info.widthPt / 72) : 150;
}

export async function readPagePreview(files: FileStore, doc: DocumentRecord, pageIndex: number): Promise<RgbaImage> {
  const path = pagePreviewPath(doc.id, pageIndex + 1);
  // Foreign PDFs have no stored page images; rendering them needs a native PDF rasterizer.
  if (!(await files.exists(path))) throw new FeatureUnavailableError(NATIVE_RASTERIZER);
  return decodeJpeg(await files.read(path));
}

/** Not yet on mobile: PDFKit (iOS) / PdfRenderer (Android) rasterizer for arbitrary PDFs. */
export const NATIVE_RASTERIZER = "pdf.rasterizer (native)";

/**
 * pdf.js is not bundled on native, so tools that need page rasters (compression of non-image pages)
 * render from the page previews the library already stores (Freedomscan documents only).
 * TODO(native): PDFKit / PdfRenderer rasterizer for foreign PDFs.
 */
export function previewRasterizer(files: FileStore, doc: DocumentRecord): Rasterizer {
  return {
    pageCount: async () => doc.pages,
    renderPage: async (_pdf, pageIndex, { dpi }) => {
      const img = await readPagePreview(files, doc, pageIndex);
      const s = Math.min(1, dpi / previewDpi(doc, pageIndex, img.width));
      const out = s < 1 ? resizeBilinear(img, Math.max(1, Math.round(img.width * s)), Math.max(1, Math.round(img.height * s))) : img;
      return { width: out.width, height: out.height, data: out.data };
    },
  };
}

/** Encode to a JPEG in the app cache (for sharing / printing); returns its URI. */
export async function cacheJpeg(img: RgbaImage, name: string, quality = 0.9): Promise<{ uri: string; jpeg: Uint8Array }> {
  const jpeg = encodeJpeg(img, quality);
  const uri = await writeCacheFile(jpeg, "tools", shortId(), `${name}.jpg`);
  return { uri, jpeg };
}
