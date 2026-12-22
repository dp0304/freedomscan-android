/**
 * ID photo helpers (§8.7, App. E). Specs come from @freedomscan/regions; a few common ones are
 * kept here as a fallback (marked unverified). Face detection needs a native detector
 * (TODO(native): Apple Vision / ML Kit face detection); until then the face is assumed to be
 * inside the on-screen portrait outline.
 */
import {
  type BackgroundColor,
  checkIdPhoto,
  cropIdPhoto,
  estimateForegroundMask,
  type FaceBox,
  type IdPhotoCheck,
  planIdPhotoCrop,
  replaceBackground,
  type RgbaImage,
} from "@freedomscan/imaging";
import { listIdPhotoSpecs } from "@freedomscan/regions";
import type { Edition, IdPhotoSpec } from "@freedomscan/schema";
import { withFallback } from "./safe.ts";

const unverified = { url: null, checkedAt: null, note: "fallback copy in the mobile app; verify against the official source" };

/** Used only when @freedomscan/regions throws (it owns the verified specs, App. E). */
export const FALLBACK_ID_PHOTO_SPECS: IdPhotoSpec[] = [
  { id: "us-passport", country: "US", purpose: "passport", name: "US passport 2×2 in", widthMm: 51, heightMm: 51, pixels: { width: 600, height: 600 }, headHeightMm: { min: 25, max: 35 }, eyeLineFromBottomMm: { min: 28, max: 35 }, backgrounds: ["white", "off_white"], glassesAllowed: false, source: unverified },
  { id: "schengen-visa", country: "EU", purpose: "visa", name: "Schengen visa 35×45 mm", widthMm: 35, heightMm: 45, headHeightMm: { min: 32, max: 36 }, backgrounds: ["light_gray", "light", "white"], glassesAllowed: true, source: unverified },
  { id: "cn-passport", country: "CN", purpose: "passport", name: "中国护照 33×48 mm", widthMm: 33, heightMm: 48, pixels: { width: 390, height: 567 }, headHeightMm: { min: 28, max: 33 }, backgrounds: ["white"], glassesAllowed: true, source: unverified },
];

export function idPhotoSpecs(opts: { country?: string; edition?: Edition } = {}): IdPhotoSpec[] {
  const list = withFallback(
    "regions.listIdPhotoSpecs",
    () => listIdPhotoSpecs(opts.edition ? { edition: opts.edition } : undefined),
    () => FALLBACK_ID_PHOTO_SPECS,
  );
  const country = opts.country?.toUpperCase();
  if (!country) return list;
  // The device's country first, then the rest in the registry's order.
  return [...list.filter((s) => s.country === country), ...list.filter((s) => s.country !== country)];
}

/** Face box implied by the camera's portrait outline (head ≈ 40% of the frame height, centered). */
export function guideFaceBox(width: number, height: number): FaceBox {
  const h = height * 0.42;
  const w = Math.min(width * 0.5, h * 0.78);
  return { box: { x: (width - w) / 2, y: height * 0.17, width: w, height: h }, confidence: 0.5 };
}

export const CHECK_LABEL_KEYS: Record<string, string> = {
  head_height: "idPhoto.check.headHeight",
  eye_position: "idPhoto.check.eyeLine",
  background_uniform: "idPhoto.check.background",
  shadow: "idPhoto.check.shadow",
  glasses: "idPhoto.check.glasses",
  centered: "idPhoto.check.centered",
  resolution: "m.tools.idPhoto.resolution",
};

/** Map a face box from source pixels into the cropped photo's pixels. */
export function faceInCrop(face: FaceBox, src: { x: number; y: number; width: number }, outWidth: number): FaceBox {
  const s = outWidth / src.width;
  const b = face.box;
  return { ...face, box: { x: (b.x - src.x) * s, y: (b.y - src.y) * s, width: b.width * s, height: b.height * s } };
}

/** Crop to the spec, replace the background, run the checks (all at output resolution). */
export function makeIdPhoto(img: RgbaImage, spec: IdPhotoSpec, bg: BackgroundColor): { photo: RgbaImage; checks: IdPhotoCheck[] } {
  const dpi = spec.dpi ?? 300;
  const face = guideFaceBox(img.width, img.height);
  const plan = planIdPhotoCrop(img.width, img.height, face, spec, { dpi });
  const cropped = cropIdPhoto(img, face, spec, { dpi });
  const f = faceInCrop(face, plan.source, plan.width);
  const mask = estimateForegroundMask(cropped, f);
  const photo = replaceBackground(cropped, mask, bg);
  return { photo, checks: checkIdPhoto(photo, f, mask, spec, { sourceScale: plan.scale, dpi }) };
}
