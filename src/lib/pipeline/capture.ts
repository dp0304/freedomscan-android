/**
 * Step 1 of the processing pipeline (§8.3 "image"): edge detection → adjustable corners →
 * perspective warp → mode cleanup → filter. Runs on a downscaled RGBA image decoded on device.
 * Every @freedomscan/imaging call has a fallback so the flow works while the library lands.
 *
 * TODO(native): live edge detection + 0.5 s auto-capture needs frame access (a frame-processor
 * camera or the system scanners: VisionKit VNDocumentCameraViewController on iOS, ML Kit
 * Document Scanner on Android). expo-camera exposes no frames, so detection runs after capture.
 */
import {
  applyFilter,
  assessQuality,
  detectDocument,
  enhanceWhiteboard,
  fadeRuledLines,
  removeShadows,
  resize,
  rotate,
  warpPerspective,
  type FilterMode,
  type QualityReport,
  type Quad,
  type RgbaImage,
} from "@freedomscan/imaging";
import type { CaptureMode } from "@freedomscan/schema";
import { modeSpec } from "../camera.ts";
import {
  clampQuad,
  cropRect,
  fitWithin,
  fullFrameQuad,
  isConvexQuad,
  isFullFrame,
  quadBounds,
  resizeBilinear,
  rotateRight,
  simpleFilter,
} from "../image-ops.ts";
import { withFallback } from "../safe.ts";

/** Long side of the decoded working image. Bigger = sharper pages, slower pure-JS processing. */
export const CAPTURE_MAX_SIDE = 1600;
/** Long side of list thumbnails (§12.6 list rows 40×52, grid cards). */
export const THUMB_MAX_SIDE = 320;

export type Rotation = 0 | 90 | 180 | 270;

export interface PageAnalysis {
  /** Corners in source pixel coordinates (full frame when nothing was detected). */
  quad: Quad;
  detected: boolean;
  /** 0..1 detection confidence (0 when not detected). */
  confidence: number;
  quality: QualityReport | null;
}

export function analyzePage(img: RgbaImage, mode: CaptureMode): PageAnalysis {
  const spec = modeSpec(mode);
  if (spec.guide === "portrait") {
    // ID photos are portraits, not paper: no corner detection.
    const quality = withFallback("imaging.assessQuality", () => assessQuality(img, null), () => null);
    return { quad: fullFrameQuad(img.width, img.height), detected: false, confidence: 0, quality };
  }
  const detection = withFallback("imaging.detectDocument", () => detectDocument(img), () => null);
  const valid = detection && isConvexQuad(detection.quad) ? detection : null;
  const quad = valid ? clampQuad(valid.quad, img.width, img.height) : fullFrameQuad(img.width, img.height);
  const quality = withFallback("imaging.assessQuality", () => assessQuality(img, valid?.quad ?? null), () => null);
  return { quad, detected: Boolean(valid), confidence: valid?.confidence ?? 0, quality };
}

export function warpPage(img: RgbaImage, quad: Quad): RgbaImage {
  if (isFullFrame(quad, img.width, img.height)) return img;
  return withFallback(
    "imaging.warpPerspective",
    () => warpPerspective(img, quad),
    () => cropRect(img, quadBounds(quad)),
  );
}

function cleanup(img: RgbaImage, kind: ReturnType<typeof modeSpec>["cleanup"]): RgbaImage {
  switch (kind) {
    case "whiteboard":
      return withFallback("imaging.enhanceWhiteboard", () => enhanceWhiteboard(img), () => img);
    case "ruled_lines":
      return withFallback("imaging.fadeRuledLines", () => fadeRuledLines(img), () => img);
    case "shadows":
      return withFallback("imaging.removeShadows", () => removeShadows(img), () => img);
    case "none":
      return img;
  }
}

export function filterPage(img: RgbaImage, filter: FilterMode): RgbaImage {
  return withFallback("imaging.applyFilter", () => applyFilter(img, filter), () => simpleFilter(img, filter));
}

export function rotatePage(img: RgbaImage, rotation: Rotation): RgbaImage {
  if (rotation === 0) return img;
  return withFallback("imaging.rotate", () => rotate(img, rotation), () => rotateRight(img, rotation));
}

export interface RenderOptions {
  quad: Quad;
  filter: FilterMode;
  mode: CaptureMode;
  rotation?: Rotation;
}

/** Corners → flat page → cleanup → filter → rotation. */
export function renderPage(src: RgbaImage, opts: RenderOptions): RgbaImage {
  const spec = modeSpec(opts.mode);
  const flat = spec.guide === "portrait" ? src : warpPage(src, opts.quad);
  const cleaned = cleanup(flat, spec.cleanup);
  const filtered = filterPage(cleaned, opts.filter);
  return rotatePage(filtered, opts.rotation ?? 0);
}

export function downscale(img: RgbaImage, maxSide: number): RgbaImage {
  if (Math.max(img.width, img.height) <= maxSide) return img;
  const size = fitWithin(img.width, img.height, maxSide);
  return withFallback(
    "imaging.resize",
    () => resize(img, size.width, size.height),
    () => resizeBilinear(img, size.width, size.height),
  );
}

export function makeThumbnail(img: RgbaImage): RgbaImage {
  return downscale(img, THUMB_MAX_SIDE);
}

export function nextRotation(r: Rotation): Rotation {
  return ((r + 90) % 360) as Rotation;
}

/**
 * Physical width for PDF page sizing (`PageSpec.image.dpi`): a scanned A4 page should come out
 * A4-sized, an ID card 85.6 mm wide, a receipt ~80 mm wide.
 */
export function physicalWidthInches(mode: CaptureMode): number {
  switch (modeSpec(mode).guide) {
    case "card":
      return 85.6 / 25.4;
    case "receipt":
      return 80 / 25.4;
    case "portrait":
      return 35 / 25.4;
    default:
      return 210 / 25.4;
  }
}

export function dpiFor(mode: CaptureMode, widthPx: number, rotated = false): number {
  // A rotated landscape page keeps the long side as width; scale to A4's long side then.
  const inches = rotated ? 297 / 25.4 : physicalWidthInches(mode);
  return Math.max(36, Math.round(widthPx / inches));
}
