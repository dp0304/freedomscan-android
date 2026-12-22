/**
 * Camera modes (§8.2.1, §8.2.2, §12.6, §13.4). Pure data + helpers; the screen lives in app/camera.tsx.
 */
import { MODES_SAVE_TO_PHOTOS_BY_DEFAULT, type CaptureMode } from "@freedomscan/schema";
import type { CaptureHint, FilterMode, QualityReport } from "@freedomscan/imaging";

/** Mode dial order: the six most used first (§13.4 "Document · ID · ID photo · Exam · Receipt · Book · More"). */
export const MODE_DIAL_ORDER: CaptureMode[] = [
  "document",
  "id_card",
  "id_photo",
  "exam_paper",
  "receipt",
  "book",
  "passport",
  "invoice",
  "bill",
  "business_card",
  "mistake",
  "whiteboard",
  "handwritten_notes",
  "form",
  "contract",
  "warranty",
  "insurance_card",
  "tax_form",
  "certificate",
  "medical_record",
  "old_photo",
  "kids_art",
];

/** Modes shown before "More" on the dial. */
export const PRIMARY_DIAL_MODES = MODE_DIAL_ORDER.slice(0, 6);

export type FrameGuide = "document" | "card" | "portrait" | "receipt" | "book" | "region";

export interface ModeSpec {
  mode: CaptureMode;
  /** Multi-page capture with a thumbnail strip (§8.2.1). */
  multiPage: boolean;
  /** Two-sided items: prompt "turn it over" after the first side (§8.2.2 ID / business / insurance card). */
  sides: readonly ("front" | "back")[] | null;
  defaultFilter: FilterMode;
  facing: "back" | "front";
  guide: FrameGuide;
  /** §8.9.6: old photos, kids' art and ID photos save a copy to Photos by default. */
  saveToPhotosByDefault: boolean;
  /** Extra cleanup step after warping (§8.2.2 "processing" column). */
  cleanup: "none" | "whiteboard" | "ruled_lines" | "shadows";
  /** Business cards don't go into the library (they become contacts, §8.2.2) — TODO native contacts. */
  entersLibrary: boolean;
}

const COLOR_MODES: ReadonlySet<CaptureMode> = new Set<CaptureMode>([
  "id_card",
  "passport",
  "id_photo",
  "insurance_card",
  "certificate",
  "old_photo",
  "kids_art",
  "whiteboard",
  "business_card",
]);

const SINGLE_PAGE: ReadonlySet<CaptureMode> = new Set<CaptureMode>([
  "id_photo",
  "receipt",
  "mistake",
  "whiteboard",
  "certificate",
  "kids_art",
]);

export function modeSpec(mode: CaptureMode): ModeSpec {
  const twoSided = mode === "id_card" || mode === "business_card" || mode === "insurance_card";
  const guide: FrameGuide =
    mode === "id_photo"
      ? "portrait"
      : twoSided || mode === "passport"
        ? "card"
        : mode === "receipt"
          ? "receipt"
          : mode === "book"
            ? "book"
            : mode === "mistake"
              ? "region"
              : "document";
  return {
    mode,
    multiPage: !SINGLE_PAGE.has(mode) && !twoSided,
    sides: twoSided ? (["front", "back"] as const) : null,
    defaultFilter: mode === "receipt" ? "bw" : COLOR_MODES.has(mode) ? "color" : "auto",
    facing: "back",
    guide,
    saveToPhotosByDefault: MODES_SAVE_TO_PHOTOS_BY_DEFAULT.has(mode),
    cleanup:
      mode === "whiteboard"
        ? "whiteboard"
        : mode === "handwritten_notes"
          ? "ruled_lines"
          : mode === "kids_art"
            ? "shadows"
            : "none",
    entersLibrary: mode !== "business_card",
  };
}

/** Target page aspect (width / height) used when no corners are detected, by frame guide. */
export function guideAspect(guide: FrameGuide): number {
  switch (guide) {
    case "card":
      return 85.6 / 53.98;
    case "portrait":
      return 35 / 45;
    case "receipt":
      return 1 / 2.6;
    case "book":
      return 4 / 3;
    case "region":
      return 4 / 3;
    case "document":
      return 210 / 297;
  }
}

export type HintSeverity = "info" | "warning";

export interface CameraHint {
  /** App catalog key (camera.hint.*). */
  key:
    | "m.camera.hint.too_dark"
    | "m.camera.hint.glare"
    | "m.camera.hint.blurry"
    | "m.camera.hint.finger"
    | "m.camera.hint.out_left"
    | "m.camera.hint.out_right"
    | "m.camera.hint.out_top"
    | "m.camera.hint.out_bottom"
    | "m.camera.hint.no_document";
  severity: HintSeverity;
}

const HINT_KEYS: Record<CaptureHint, CameraHint["key"]> = {
  too_dark: "m.camera.hint.too_dark",
  glare: "m.camera.hint.glare",
  blurry: "m.camera.hint.blurry",
  finger: "m.camera.hint.finger",
  out_of_frame_left: "m.camera.hint.out_left",
  out_of_frame_right: "m.camera.hint.out_right",
  out_of_frame_top: "m.camera.hint.out_top",
  out_of_frame_bottom: "m.camera.hint.out_bottom",
  no_document: "m.camera.hint.no_document",
};

/** Priority: framing problems first, then blur, glare, light. */
const HINT_PRIORITY: CaptureHint[] = [
  "out_of_frame_left",
  "out_of_frame_right",
  "out_of_frame_top",
  "out_of_frame_bottom",
  "blurry",
  "glare",
  "finger",
  "too_dark",
  "no_document",
];

/** The single most useful hint for the pill (§12.6: one pill, plain words, §12.10 tone). */
export function topHint(report: Pick<QualityReport, "hints"> | null | undefined): CameraHint | null {
  if (!report || report.hints.length === 0) return null;
  const first = HINT_PRIORITY.find((h) => report.hints.includes(h));
  if (!first) return null;
  return { key: HINT_KEYS[first], severity: first === "no_document" ? "info" : "warning" };
}

/** Hints that mean "you may want to retake this page" in review (§12.10 "This one is a bit blurry…"). */
export function shouldSuggestRetake(report: Pick<QualityReport, "hints"> | null | undefined): boolean {
  if (!report) return false;
  return report.hints.some((h) => h === "blurry" || h === "glare" || h === "too_dark" || h === "finger");
}

export type FlashSetting = "auto" | "on" | "off";

export function nextFlash(f: FlashSetting): FlashSetting {
  return f === "auto" ? "on" : f === "on" ? "off" : "auto";
}
