/**
 * Steps 4–9 of §8.3 (classify → extract → name → folder → reminders → document.json) via
 * @freedomscan/core `processCapture`, plus the review-screen model (§13.5): name, folder, fields
 * with confidence (high = apply, medium = yellow "please confirm", low = ask).
 */
import {
  CONFIDENCE,
  confidenceLevel,
  DOCUMENT_FIELDS,
  DOCUMENT_SCHEMA_VERSION,
  MODE_DEFAULT_TYPE,
  SENSITIVE_DOCUMENT_TYPES,
  TYPE_DEFAULT_FOLDER,
  type CaptureMode,
  type ConfidenceLevel,
  type DefaultFolderKey,
  type DocumentMeta,
  type DocumentType,
  type Field,
  type FieldValue,
  type Locale,
  type RegionCode,
} from "@freedomscan/schema";
import { maskValue, processCapture, sanitizeFileName, type OcrPage } from "@freedomscan/core";
import { newId } from "../ids.ts";
import { withFallback } from "../safe.ts";
import { isoDate, isoDateTimeLocal } from "../time.ts";

export interface Labels {
  docType(type: DocumentType): string;
  field(key: string): string;
  date(iso: string): string;
  money(amount: number, currency: string): string;
}

export interface ReviewDraft {
  meta: DocumentMeta;
  /** File name without extension (App. B). */
  fileName: string;
  folderKey: DefaultFolderKey | null;
  /** Set when the user picked a folder by hand (wins over type defaults). */
  folderOverride: string | null;
  typeConfirmed: boolean;
  /** "core" when @freedomscan/core did the work, "fallback" while it is not implemented. */
  analyzedWith: "core" | "fallback";
}

export interface AnalyzeInput {
  pages: OcrPage[];
  mode: CaptureMode;
  locale: Locale;
  region: RegionCode;
  device: string;
  now: Date;
  id?: string;
  labels: Labels;
}

export function analyzeDocument(input: AnalyzeInput): ReviewDraft {
  const id = input.id ?? newId(input.now);
  return withFallback(
    "core.processCapture",
    () => {
      const p = processCapture({
        pages: input.pages,
        mode: input.mode,
        locale: input.locale,
        region: input.region,
        device: input.device,
        now: input.now,
        id,
      });
      return {
        meta: p.meta,
        fileName: p.fileName,
        folderKey: p.folderKey,
        folderOverride: null,
        typeConfirmed: false,
        analyzedWith: "core" as const,
      };
    },
    () => fallbackAnalysis({ ...input, id }),
  );
}

/** Minimal, schema-valid result when core is not available: type from the capture mode, no fields. */
export function fallbackAnalysis(input: AnalyzeInput & { id: string }): ReviewDraft {
  const modeType = MODE_DEFAULT_TYPE[input.mode];
  const type: DocumentType = modeType ?? "other";
  const capturedAt = isoDateTimeLocal(input.now);
  const title = `${isoDate(input.now)} ${input.labels.docType(type)}`;
  const meta: DocumentMeta = {
    schema: DOCUMENT_SCHEMA_VERSION,
    id: input.id,
    region: input.region,
    title,
    type,
    language: input.locale,
    documentDate: null,
    capturedAt,
    source: { kind: "camera", mode: input.mode, device: input.device },
    folder: "",
    tags: [],
    sensitivity: SENSITIVE_DOCUMENT_TYPES.has(type) ? "sensitive" : "normal",
    pages: input.pages.length,
    fields: [],
    reminders: [],
    version: { number: 1, author: { kind: "device", device: input.device }, createdAt: capturedAt },
    // The mode tells us the type when it maps to one; "document" mode is a guess.
    typeConfidence: modeType ? 0.9 : 0.3,
  };
  return {
    meta,
    fileName: safeFileName(title),
    folderKey: TYPE_DEFAULT_FOLDER[type] ?? "inbox",
    folderOverride: null,
    typeConfirmed: false,
    analyzedWith: "fallback",
  };
}

export function safeFileName(name: string): string {
  return withFallback("core.sanitizeFileName", () => sanitizeFileName(name), () => localSanitize(name));
}

/** Local sanitizer: strip characters illegal on Windows/macOS/Android/drives, collapse spaces, cap 120. */
export function localSanitize(name: string, max = 120): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "")
    .trim();
  const capped = [...cleaned].slice(0, max).join("").trim();
  return capped.length > 0 ? capped : "Untitled";
}

// ---------------------------------------------------------------------------
// Review model
// ---------------------------------------------------------------------------

export interface FieldRow {
  key: string;
  label: string;
  /** Display string (masked when sensitive and not revealed). */
  display: string;
  value: FieldValue;
  level: ConfidenceLevel;
  /** Medium/low confidence and not yet confirmed → yellow "please confirm" (§12.6 field row). */
  needsConfirm: boolean;
  sensitive: boolean;
  page?: number;
}

export function mask(value: string): string {
  return withFallback("core.maskValue", () => maskValue(value), () => localMask(value));
}

export function localMask(value: string, visible = 4): string {
  const v = value.replace(/\s+/g, "");
  if (v.length <= visible) return "•".repeat(Math.max(v.length, 1));
  return `•••• ${v.slice(-visible)}`;
}

export function formatFieldValue(field: Field, kind: string | undefined, labels: Labels): string {
  const v = field.value;
  if (v === null) return "—";
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "boolean") return v ? "✓" : "✕";
  if (kind === "money" && typeof v === "number") return field.currency ? labels.money(v, field.currency) : v.toFixed(2);
  if (kind === "date" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return labels.date(v);
  return String(v);
}

export function fieldRows(meta: DocumentMeta, labels: Labels, opts: { reveal?: boolean } = {}): FieldRow[] {
  const defs = DOCUMENT_FIELDS[meta.type] ?? [];
  const order = new Map(defs.map((d, i) => [d.key, i]));
  return [...meta.fields]
    .sort((a, b) => (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99))
    .map((f) => {
      const def = defs.find((d) => d.key === f.key);
      const sensitive = Boolean(def?.sensitive);
      const display = formatFieldValue(f, def?.kind, labels);
      const level = f.confirmed ? "high" : confidenceLevel(f.confidence);
      const row: FieldRow = {
        key: f.key,
        label: labels.field(f.key),
        display: sensitive && !opts.reveal && f.value !== null ? mask(display) : display,
        value: f.value,
        level,
        needsConfirm: !f.confirmed && (level !== "high" || f.needsReview === true),
        sensitive,
      };
      if (f.page !== undefined) row.page = f.page;
      return row;
    });
}

export function typeLevel(draft: ReviewDraft): ConfidenceLevel {
  if (draft.typeConfirmed) return "high";
  return confidenceLevel(draft.meta.typeConfidence ?? 0);
}

/** Anything still marked "please confirm" → the document shows up in Home › To review (§8.3). */
export function draftNeedsReview(draft: ReviewDraft): boolean {
  if (typeLevel(draft) !== "high") return true;
  return draft.meta.fields.some((f) => !f.confirmed && (f.confidence < CONFIDENCE.high || f.needsReview === true));
}

export function renameDraft(draft: ReviewDraft, name: string): ReviewDraft {
  const fileName = safeFileName(name);
  return { ...draft, fileName, meta: { ...draft.meta, title: fileName } };
}

export function confirmField(draft: ReviewDraft, key: string): ReviewDraft {
  return {
    ...draft,
    meta: {
      ...draft.meta,
      fields: draft.meta.fields.map((f) => (f.key === key ? { ...f, confirmed: true, needsReview: false } : f)),
    },
  };
}

export function editField(draft: ReviewDraft, key: string, value: FieldValue): ReviewDraft {
  const exists = draft.meta.fields.some((f) => f.key === key);
  const fields: Field[] = exists
    ? draft.meta.fields.map((f) => (f.key === key ? { ...f, value, confidence: 1, confirmed: true, needsReview: false } : f))
    : [...draft.meta.fields, { key, value, confidence: 1, confirmed: true }];
  return { ...draft, meta: { ...draft.meta, fields } };
}

export function confirmType(draft: ReviewDraft): ReviewDraft {
  return { ...draft, typeConfirmed: true, meta: { ...draft.meta, typeConfidence: 1 } };
}

/** Changing the type re-derives the default folder (unless picked by hand) and sensitivity. */
export function setDocumentType(draft: ReviewDraft, type: DocumentType): ReviewDraft {
  const sensitivity = SENSITIVE_DOCUMENT_TYPES.has(type) ? "sensitive" : draft.meta.sensitivity;
  return {
    ...draft,
    typeConfirmed: true,
    folderKey: draft.folderOverride ? draft.folderKey : (TYPE_DEFAULT_FOLDER[type] ?? "inbox"),
    meta: { ...draft.meta, type, typeConfidence: 1, sensitivity },
  };
}

export function setFolderOverride(draft: ReviewDraft, folderPath: string | null): ReviewDraft {
  return { ...draft, folderOverride: folderPath };
}

/** Plain text of all pages, for the local search index. */
export function ocrPlainText(pages: OcrPage[]): string {
  return pages
    .map((p) => p.text)
    .filter(Boolean)
    .join("\n\f\n");
}
