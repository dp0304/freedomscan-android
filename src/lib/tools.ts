/**
 * Tools tab catalog (§13.6) and home shortcut targets (§7.4). Tools that run on the device are
 * `ready`; the rest are honest "coming soon" entries.
 */
import type { CaptureMode, Shortcut } from "@freedomscan/schema";

export type ToolGroup = "pdf" | "recognize" | "study" | "ids" | "send";
export type ToolId =
  | "merge"
  | "split"
  | "compressToSize"
  | "pdfToWord"
  | "pdfToExcel"
  | "pdfToPpt"
  | "imagesToPdf"
  | "encrypt"
  | "watermark"
  | "sign"
  | "fillForm"
  | "redact"
  | "extractText"
  | "tableToExcel"
  | "handwriting"
  | "photoTranslate"
  | "translateDocument"
  | "examClean"
  | "mistakeBook"
  | "bookScan"
  | "handouts"
  | "idFrontBack"
  | "idPhoto"
  | "passport"
  | "packets"
  | "inboxLinks"
  | "shareLinks";

export type ToolTarget =
  | { kind: "route"; path: string }
  | { kind: "camera"; mode: CaptureMode }
  | { kind: "soon" };

export interface ToolEntry {
  id: ToolId;
  group: ToolGroup;
  /** Shared catalog key (tool.*). */
  labelKey: string;
  target: ToolTarget;
}

const r = (path: string): ToolTarget => ({ kind: "route", path });
const cam = (mode: CaptureMode): ToolTarget => ({ kind: "camera", mode });
const soon: ToolTarget = { kind: "soon" };

export const TOOL_GROUPS: ToolGroup[] = ["pdf", "recognize", "study", "ids", "send"];

export const TOOLS: ToolEntry[] = [
  { id: "merge", group: "pdf", labelKey: "tool.merge", target: r("/tools/merge") },
  { id: "split", group: "pdf", labelKey: "tool.split", target: soon },
  { id: "compressToSize", group: "pdf", labelKey: "tool.compressToSize", target: r("/tools/compress") },
  { id: "pdfToWord", group: "pdf", labelKey: "tool.pdfToWord", target: soon },
  { id: "pdfToExcel", group: "pdf", labelKey: "tool.pdfToExcel", target: soon },
  { id: "pdfToPpt", group: "pdf", labelKey: "tool.pdfToPpt", target: soon },
  { id: "imagesToPdf", group: "pdf", labelKey: "tool.imagesToPdf", target: r("/tools/images-to-pdf") },
  { id: "encrypt", group: "pdf", labelKey: "tool.encrypt", target: soon },
  { id: "watermark", group: "pdf", labelKey: "tool.watermark", target: soon },
  { id: "sign", group: "pdf", labelKey: "tool.sign", target: soon },
  { id: "fillForm", group: "pdf", labelKey: "tool.fillForm", target: soon },
  { id: "redact", group: "pdf", labelKey: "tool.redact", target: soon },
  { id: "extractText", group: "recognize", labelKey: "tool.extractText", target: soon },
  { id: "tableToExcel", group: "recognize", labelKey: "tool.tableToExcel", target: soon },
  { id: "handwriting", group: "recognize", labelKey: "tool.handwriting", target: soon },
  { id: "photoTranslate", group: "recognize", labelKey: "tool.photoTranslate", target: soon },
  { id: "translateDocument", group: "recognize", labelKey: "tool.translateDocument", target: soon },
  { id: "examClean", group: "study", labelKey: "tool.examClean", target: r("/tools/exam-clean") },
  { id: "mistakeBook", group: "study", labelKey: "tool.mistakeBook", target: soon },
  { id: "bookScan", group: "study", labelKey: "tool.bookScan", target: cam("book") },
  { id: "handouts", group: "study", labelKey: "tool.handouts", target: soon },
  { id: "idFrontBack", group: "ids", labelKey: "tool.idFrontBack", target: r("/tools/id-card") },
  { id: "idPhoto", group: "ids", labelKey: "tool.idPhoto", target: r("/tools/id-photo") },
  { id: "passport", group: "ids", labelKey: "tool.passport", target: cam("passport") },
  { id: "packets", group: "send", labelKey: "tool.packets", target: soon },
  { id: "inboxLinks", group: "send", labelKey: "tool.inboxLinks", target: soon },
  { id: "shareLinks", group: "send", labelKey: "tool.shareLinks", target: soon },
];

export function toolsByGroup(): { group: ToolGroup; tools: ToolEntry[] }[] {
  return TOOL_GROUPS.map((group) => ({ group, tools: TOOLS.filter((t) => t.group === group) }));
}

export function isReady(tool: Pick<ToolEntry, "target">): boolean {
  return tool.target.kind !== "soon";
}

/** What a home shortcut opens. */
export function shortcutTarget(s: Shortcut, defaultMode: CaptureMode): ToolTarget {
  switch (s) {
    case "scan":
      return cam(defaultMode);
    case "scan_receipt":
      return cam("receipt");
    case "scan_bill":
      return cam("bill");
    case "scan_id":
      return cam("id_card");
    case "book_scan":
      return cam("book");
    case "exam_clean":
      return r("/tools/exam-clean");
    case "id_front_back":
      return r("/tools/id-card");
    case "id_photo":
      return r("/tools/id-photo");
    case "compress_to_size":
      return r("/tools/compress");
    case "expiring":
      return r("/smart/expiring");
    default:
      return soon;
  }
}

/** Shared catalog key used as the label of a "coming soon" tool screen. */
export function toolLabelKeyForShortcut(s: Shortcut): string {
  return `shortcut.${s}`;
}
