/**
 * Camera/photo → page pipeline on device: downscaled decode (expo-image-manipulator + pure-JS
 * JPEG) → detection/quality (@freedomscan/imaging) → warp + filter → JPEG files in the cache.
 * TODO(native): VisionKit (VNDocumentCameraViewController) / ML Kit Document Scanner for live
 * edge detection and auto-capture; move pixel work off the JS thread.
 */
import type { RgbaImage } from "@freedomscan/imaging";
import type { CaptureMode } from "@freedomscan/schema";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { modeSpec, shouldSuggestRetake, topHint } from "../lib/camera.ts";
import { decodeJpeg, encodeJpeg } from "../lib/codec/jpeg.ts";
import { shortId } from "../lib/ids.ts";
import type { PageImage } from "../lib/library/documents.ts";
import { analyzePage, CAPTURE_MAX_SIDE, downscale, dpiFor, makeThumbnail, renderPage } from "../lib/pipeline/capture.ts";
import { textLayerWords } from "../lib/pipeline/ocr.ts";
import type { OcrPage } from "@freedomscan/core";
import type { SessionPage } from "../lib/session.ts";
import { readUri, writeCacheFile } from "./files.ts";

const sources = new Map<string, RgbaImage>();

export interface PhotoInput {
  uri: string;
  width: number;
  height: number;
}

/** Decode a photo at most `maxSide` px on its long side. */
export async function loadImage(input: PhotoInput, maxSide = CAPTURE_MAX_SIDE): Promise<{ uri: string; image: RgbaImage }> {
  const ctx = ImageManipulator.manipulate(input.uri);
  const long = Math.max(input.width, input.height);
  if (long > maxSide) {
    // Only constrain one side so EXIF-rotated photos never get distorted.
    ctx.resize(input.width >= input.height ? { width: maxSide } : { height: maxSide });
  }
  const ref = await ctx.renderAsync();
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.92 });
  const image = downscale(decodeJpeg(await readUri(saved.uri), { maxMegapixels: 12 }), maxSide);
  return { uri: saved.uri, image };
}

export async function writeJpeg(img: RgbaImage, name: string, quality = 0.85): Promise<string> {
  return writeCacheFile(encodeJpeg(img, quality), "pages", `${name}-${Date.now()}.jpg`);
}

async function sourceOf(page: SessionPage): Promise<RgbaImage> {
  const cached = sources.get(page.id);
  if (cached) return cached;
  const img = decodeJpeg(await readUri(page.sourceUri));
  sources.set(page.id, img);
  return img;
}

export async function renderSessionPage(page: SessionPage, mode: CaptureMode): Promise<SessionPage> {
  const src = await sourceOf(page);
  const out = renderPage(src, { quad: page.quad, filter: page.filter, mode, rotation: page.rotation });
  const outputUri = await writeJpeg(out, page.id);
  const thumbUri = await writeJpeg(makeThumbnail(out), `${page.id}-t`, 0.7);
  return { ...page, outputUri, outputWidth: out.width, outputHeight: out.height, thumbUri, status: "ready" };
}

export async function capturePage(input: PhotoInput, mode: CaptureMode): Promise<SessionPage> {
  const id = shortId();
  const { uri, image } = await loadImage(input);
  sources.set(id, image);
  const analysis = analyzePage(image, mode);
  const page: SessionPage = {
    id,
    sourceUri: uri,
    sourceWidth: image.width,
    sourceHeight: image.height,
    quad: analysis.quad,
    detected: analysis.detected,
    filter: modeSpec(mode).defaultFilter,
    rotation: 0,
    outputUri: null,
    outputWidth: 0,
    outputHeight: 0,
    thumbUri: null,
    hint: topHint(analysis.quality),
    suggestRetake: shouldSuggestRetake(analysis.quality),
    status: "processing",
  };
  return renderSessionPage(page, mode);
}

export async function sourceImageOf(page: SessionPage): Promise<RgbaImage> {
  return sourceOf(page);
}

export async function renderedImageOf(page: SessionPage): Promise<RgbaImage> {
  if (!page.outputUri) throw new Error("page is not rendered");
  return decodeJpeg(await readUri(page.outputUri));
}

export function forgetPage(id: string): void {
  sources.delete(id);
}
export function forgetAllPages(): void {
  sources.clear();
}

/** Rendered pages → inputs for the PDF (with OCR text layer words). */
export async function pageImagesFor(pages: SessionPage[], mode: CaptureMode, ocr: OcrPage[]): Promise<PageImage[]> {
  const out: PageImage[] = [];
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i] as SessionPage;
    if (!p.outputUri) continue;
    const rotated = p.rotation === 90 || p.rotation === 270;
    out.push({
      jpeg: await readUri(p.outputUri),
      width: p.outputWidth,
      height: p.outputHeight,
      dpi: dpiFor(mode, p.outputWidth, rotated),
      words: ocr[i] ? textLayerWords(ocr[i] as OcrPage) : [],
      thumbJpeg: p.thumbUri ? await readUri(p.thumbUri) : undefined,
    });
  }
  return out;
}
