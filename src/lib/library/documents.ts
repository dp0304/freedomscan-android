/**
 * Writing documents into the library (§8.3 step 10, §8.8.3, §8.9.2):
 * pages → PDF with text layer (pdf.imagesToPdf) → embedded document.json (pdf.embedDocumentMeta)
 * → `<root>/<folder>/<name>.pdf`, plus page images in `.freedomscan/thumbnails/` for the viewer.
 *
 * Originals are immutable: edits create a new version (the previous PDF moves to
 * `.freedomscan/versions/<id>/<n>.pdf`); deleting moves the file to `.freedomscan/trash/` for 30 days.
 * While @freedomscan/pdf is not available the document is saved as page images + document.json
 * (`fileStatus: "pending_pdf"`) and `rebuildPendingPdfs` builds the PDF once it lands.
 */
import {
  DocumentMeta as DocumentMetaSchema,
  TRASH_RETENTION_DAYS,
  type CaptureMode,
  type DocumentMeta,
  type ReminderSpec,
  type VersionAuthor,
  type VersionInfo,
} from "@freedomscan/schema";
import { toSidecarMarkdown, uniqueFileName } from "@freedomscan/core";
import { embedDocumentMeta, imagesToPdf, type PageSpec, type PdfBytes, type TextLayerWord } from "@freedomscan/pdf";
import { jpegDimensions } from "../codec/jpeg.ts";
import { remindersFor, toReminderRecords } from "../reminders.ts";
import { FeatureUnavailableError, requireLib, withFallback } from "../safe.ts";
import { daysBetween, isoDateTimeLocal } from "../time.ts";
import {
  joinPath,
  localUniqueFileName,
  pagePreviewPath,
  pendingMetaPath,
  systemPaths,
  thumbPath,
  versionFilePath,
  type FileStore,
} from "./files.ts";
import type { DocumentRecord, FolderRecord, LibraryRepository, ReminderRecord } from "./types.ts";

export interface PageImage {
  jpeg: Uint8Array;
  width: number;
  height: number;
  /** For physical page size; default 150. */
  dpi?: number;
  words?: TextLayerWord[];
  /** Small JPEG for lists; the first page's is used as the document thumbnail. */
  thumbJpeg?: Uint8Array;
}

export interface PdfApi {
  imagesToPdf(pages: PageSpec[], opts?: { title?: string; author?: string; language?: string }): Promise<PdfBytes>;
  embedDocumentMeta(pdf: PdfBytes, meta: DocumentMeta): Promise<PdfBytes>;
}

export const libraryPdfApi: PdfApi = { imagesToPdf, embedDocumentMeta };

export interface DocumentDeps {
  repo: LibraryRepository;
  files: FileStore;
  pdf?: PdfApi;
  now?: () => Date;
  reminderTitle?: (spec: ReminderSpec, meta: DocumentMeta) => string;
  writeSidecars?: boolean;
}

export interface SaveInput {
  meta: DocumentMeta;
  /** Without extension. */
  fileName: string;
  folder: FolderRecord;
  pages: PageImage[];
  /** OCR text, for local search. */
  text: string;
  needsReview: boolean;
  mode: CaptureMode | null;
  tags?: string[];
}

export interface SaveResult {
  record: DocumentRecord;
  /** Relative PDF path, or null while the PDF is pending. */
  pdfPath: string | null;
  pending: boolean;
  reminders: ReminderRecord[];
}

export const pdfPathOf = (d: Pick<DocumentRecord, "folderPath" | "fileName">) => joinPath(d.folderPath, d.fileName);
const versionHistoryPath = (docId: string) => `${systemPaths.versions}/${docId}/versions.json`;

function pageSpecs(pages: PageImage[]): PageSpec[] {
  return pages.map((p) => ({
    image: { bytes: p.jpeg, mimeType: "image/jpeg", width: p.width, height: p.height, dpi: p.dpi ?? 150 },
    ...(p.words && p.words.length > 0 ? { words: p.words } : {}),
    size: "fit",
  }));
}

/** Build the PDF + embed document.json. Throws FeatureUnavailableError while the pdf library is missing. */
export async function buildPdf(pages: PageImage[], meta: DocumentMeta, pdf: PdfApi = libraryPdfApi): Promise<PdfBytes> {
  const bytes = await requireLib("pdf.imagesToPdf", () =>
    pdf.imagesToPdf(pageSpecs(pages), { title: meta.title, ...(meta.language ? { language: meta.language } : {}) }),
  );
  return requireLib("pdf.embedDocumentMeta", () => pdf.embedDocumentMeta(bytes, meta));
}

async function takenNames(deps: DocumentDeps, folderPath: string): Promise<string[]> {
  const indexed = await deps.repo.fileNamesInFolder(folderPath);
  const onDisk = (await deps.files.list(folderPath).catch(() => [])).filter((e) => !e.isDirectory).map((e) => e.name);
  return [...indexed, ...onDisk];
}

export function uniqueName(name: string, taken: string[]): string {
  return withFallback("core.uniqueFileName", () => uniqueFileName(name, taken), () => localUniqueFileName(name, taken));
}

async function writeSidecars(deps: DocumentDeps, pdfPath: string, meta: DocumentMeta, text: string): Promise<void> {
  const stem = pdfPath.replace(/\.pdf$/i, "");
  await deps.files.write(`${stem}.json`, `${JSON.stringify(meta, null, 2)}\n`);
  const md = withFallback(
    "core.toSidecarMarkdown",
    () => toSidecarMarkdown(meta, text ? [{ page: 1, text }] : []),
    () => null,
  );
  if (md) await deps.files.write(`${stem}.md`, md);
}

function defaultReminderTitle(spec: ReminderSpec, meta: DocumentMeta): string {
  return meta.title;
}

export async function saveDocument(input: SaveInput, deps: DocumentDeps): Promise<SaveResult> {
  if (input.pages.length === 0) throw new Error("a document needs at least one page");
  const now = deps.now?.() ?? new Date();
  const stamp = isoDateTimeLocal(now);

  const draftMeta: DocumentMeta = {
    ...input.meta,
    folder: input.folder.path,
    pages: input.pages.length,
    pageInfo: input.pages.map((p, i) => ({
      index: i + 1,
      widthPt: Math.round((p.width / (p.dpi ?? 150)) * 72 * 100) / 100,
      heightPt: Math.round((p.height / (p.dpi ?? 150)) * 72 * 100) / 100,
    })),
    tags: input.tags ?? input.meta.tags,
    sensitivity: input.folder.sensitive ? "sensitive" : input.meta.sensitivity,
    version: { ...input.meta.version, createdAt: stamp },
  };
  draftMeta.reminders = remindersFor(draftMeta, now);
  const meta = DocumentMetaSchema.parse(draftMeta);

  const fileName = uniqueName(`${input.fileName}.pdf`, await takenNames(deps, input.folder.path));
  const pdfPath = joinPath(input.folder.path, fileName);

  for (let i = 0; i < input.pages.length; i++) {
    await deps.files.write(pagePreviewPath(meta.id, i + 1), (input.pages[i] as PageImage).jpeg);
  }
  const first = input.pages[0] as PageImage;
  await deps.files.write(thumbPath(meta.id), first.thumbJpeg ?? first.jpeg);

  let pending = false;
  let sizeBytes = 0;
  try {
    const pdf = await buildPdf(input.pages, meta, deps.pdf);
    await deps.files.write(pdfPath, pdf);
    sizeBytes = pdf.length;
    if (deps.writeSidecars) await writeSidecars(deps, pdfPath, meta, input.text);
  } catch (err) {
    if (!(err instanceof FeatureUnavailableError)) throw err;
    pending = true;
    await deps.files.write(pendingMetaPath(meta.id), JSON.stringify(meta));
    sizeBytes = input.pages.reduce((n, p) => n + p.jpeg.length, 0);
  }

  const record: DocumentRecord = {
    id: meta.id,
    title: meta.title,
    fileName,
    folderId: input.folder.id,
    folderPath: input.folder.path,
    type: meta.type,
    mode: input.mode,
    documentDate: meta.documentDate ?? null,
    capturedAt: meta.capturedAt,
    updatedAt: stamp,
    pages: meta.pages,
    sensitivity: meta.sensitivity,
    tags: meta.tags,
    needsReview: input.needsReview,
    versionNumber: meta.version.number,
    sizeBytes,
    fileStatus: pending ? "pending_pdf" : "ready",
    syncState: "local",
    trashedAt: null,
    meta,
    text: input.text,
  };
  await deps.repo.upsertDocument(record);
  await deps.files.write(versionHistoryPath(meta.id), JSON.stringify([meta.version]));

  const titleFor = deps.reminderTitle ?? defaultReminderTitle;
  const reminders = toReminderRecords(meta, { now, title: (s) => titleFor(s, meta) });
  await deps.repo.replaceReminders(meta.id, reminders);

  return { record, pdfPath: pending ? null : pdfPath, pending, reminders };
}

async function readPreviewPages(files: FileStore, doc: DocumentRecord): Promise<PageImage[]> {
  const pages: PageImage[] = [];
  for (let i = 1; i <= doc.pages; i++) {
    const jpeg = await files.read(pagePreviewPath(doc.id, i));
    const dims = jpegDimensions(jpeg) ?? { width: 1000, height: 1414 };
    const info = doc.meta.pageInfo?.[i - 1];
    const dpi = info?.widthPt ? Math.round(dims.width / (info.widthPt / 72)) : 150;
    pages.push({ jpeg, width: dims.width, height: dims.height, dpi });
  }
  return pages;
}

/** Build PDFs for documents saved while @freedomscan/pdf was unavailable. */
export async function rebuildPendingPdfs(deps: DocumentDeps): Promise<{ rebuilt: number; stillPending: number }> {
  const pendingDocs = await deps.repo.listDocuments({ fileStatus: "pending_pdf" });
  let rebuilt = 0;
  for (const doc of pendingDocs) {
    try {
      const pages = await readPreviewPages(deps.files, doc);
      const pdf = await buildPdf(pages, doc.meta, deps.pdf);
      const path = pdfPathOf(doc);
      await deps.files.write(path, pdf);
      if (deps.writeSidecars) await writeSidecars(deps, path, doc.meta, doc.text);
      await deps.files.remove(`${systemPaths.pending}/${doc.id}`);
      await deps.repo.upsertDocument({ ...doc, fileStatus: "ready", sizeBytes: pdf.length });
      rebuilt++;
    } catch (err) {
      if (err instanceof FeatureUnavailableError) break;
      throw err;
    }
  }
  return { rebuilt, stillPending: pendingDocs.length - rebuilt };
}

export async function readVersionHistory(files: FileStore, docId: string): Promise<VersionInfo[]> {
  try {
    return JSON.parse(await files.readText(versionHistoryPath(docId))) as VersionInfo[];
  } catch {
    return [];
  }
}

/**
 * New immutable version (§8.8.3, §8.6 exam "original"/"blank"): the current PDF and page images
 * move to `.freedomscan/versions/<id>/<n>…`, the new pages become the document.
 */
export async function saveNewVersion(
  docId: string,
  pages: PageImage[],
  info: { author: VersionAuthor; reason?: string; label?: string },
  deps: DocumentDeps,
): Promise<DocumentRecord> {
  const doc = await deps.repo.getDocument(docId);
  if (!doc) throw new Error(`document not found: ${docId}`);
  const now = deps.now?.() ?? new Date();
  const n = doc.versionNumber;
  const path = pdfPathOf(doc);
  if (doc.fileStatus === "ready" && (await deps.files.exists(path))) {
    await deps.files.copy(path, versionFilePath(docId, n));
  }
  for (let i = 1; i <= doc.pages; i++) {
    const p = pagePreviewPath(docId, i);
    if (await deps.files.exists(p)) await deps.files.copy(p, `${systemPaths.versions}/${docId}/${n}/p${i}.jpg`);
  }
  // Drop stale page images beyond the new page count.
  for (let i = pages.length + 1; i <= doc.pages; i++) await deps.files.remove(pagePreviewPath(docId, i));

  const version: VersionInfo = {
    number: n + 1,
    author: info.author,
    createdAt: isoDateTimeLocal(now),
    parentNumber: n,
    ...(info.reason ? { reason: info.reason } : {}),
    ...(info.label ? { label: info.label } : {}),
  };
  const meta = DocumentMetaSchema.parse({ ...doc.meta, pages: pages.length, version });
  for (let i = 0; i < pages.length; i++) await deps.files.write(pagePreviewPath(docId, i + 1), (pages[i] as PageImage).jpeg);
  const first = pages[0] as PageImage;
  await deps.files.write(thumbPath(docId), first.thumbJpeg ?? first.jpeg);

  let fileStatus: DocumentRecord["fileStatus"] = "ready";
  let sizeBytes = 0;
  try {
    const pdf = await buildPdf(pages, meta, deps.pdf);
    await deps.files.write(path, pdf);
    sizeBytes = pdf.length;
  } catch (err) {
    if (!(err instanceof FeatureUnavailableError)) throw err;
    fileStatus = "pending_pdf";
    await deps.files.write(pendingMetaPath(docId), JSON.stringify(meta));
    sizeBytes = pages.reduce((s, p) => s + p.jpeg.length, 0);
  }
  const history = await readVersionHistory(deps.files, docId);
  await deps.files.write(versionHistoryPath(docId), JSON.stringify([...history, version]));
  const updated: DocumentRecord = {
    ...doc,
    meta,
    pages: pages.length,
    versionNumber: version.number,
    updatedAt: version.createdAt,
    fileStatus,
    sizeBytes,
  };
  await deps.repo.upsertDocument(updated);
  return updated;
}

/** Page images of an older version (falls back to the current pages). */
export async function versionPagePaths(files: FileStore, doc: DocumentRecord, versionNumber: number): Promise<string[]> {
  if (versionNumber === doc.versionNumber) {
    return Array.from({ length: doc.pages }, (_, i) => pagePreviewPath(doc.id, i + 1));
  }
  const out: string[] = [];
  for (let i = 1; ; i++) {
    const p = `${systemPaths.versions}/${doc.id}/${versionNumber}/p${i}.jpg`;
    if (!(await files.exists(p))) break;
    out.push(p);
  }
  return out;
}

const trashFilePath = (doc: Pick<DocumentRecord, "id" | "fileName">) => `${systemPaths.trash}/${doc.id}/${doc.fileName}`;

/** Delete = move to `.freedomscan/trash/` for 30 days (§8.8.5). */
export async function moveToTrash(docId: string, deps: DocumentDeps): Promise<void> {
  const doc = await deps.repo.getDocument(docId);
  if (!doc || doc.trashedAt) return;
  const path = pdfPathOf(doc);
  if (await deps.files.exists(path)) await deps.files.move(path, trashFilePath(doc));
  await deps.repo.trashDocument(docId, isoDateTimeLocal(deps.now?.() ?? new Date()));
}

export async function restoreFromTrash(docId: string, deps: DocumentDeps): Promise<DocumentRecord | null> {
  const doc = await deps.repo.getDocument(docId);
  if (!doc || !doc.trashedAt) return doc;
  const others = (await deps.repo.fileNamesInFolder(doc.folderPath)).filter((n) => n !== doc.fileName);
  const onDisk = (await deps.files.list(doc.folderPath).catch(() => [])).map((e) => e.name);
  const fileName = uniqueName(doc.fileName, [...others, ...onDisk]);
  const from = trashFilePath(doc);
  if (await deps.files.exists(from)) await deps.files.move(from, joinPath(doc.folderPath, fileName));
  await deps.repo.restoreDocument(docId);
  const restored = { ...doc, fileName, trashedAt: null };
  if (fileName !== doc.fileName) await deps.repo.upsertDocument(restored);
  return restored;
}

/** Remove trash older than 30 days (files, page images, versions, index rows). */
export async function purgeExpiredTrash(deps: DocumentDeps): Promise<number> {
  const now = deps.now?.() ?? new Date();
  const trashed = await deps.repo.listDocuments({ trashed: true });
  let purged = 0;
  for (const doc of trashed) {
    if (!doc.trashedAt) continue;
    if (daysBetween(new Date(doc.trashedAt), now) < TRASH_RETENTION_DAYS) continue;
    await deps.files.remove(`${systemPaths.trash}/${doc.id}`);
    await deps.files.remove(`${systemPaths.thumbnails}/${doc.id}`);
    await deps.files.remove(`${systemPaths.versions}/${doc.id}`);
    await deps.files.remove(`${systemPaths.pending}/${doc.id}`);
    await deps.repo.deleteDocument(doc.id);
    purged++;
  }
  return purged;
}

export function daysLeftInTrash(trashedAt: string, now: Date): number {
  return Math.max(0, TRASH_RETENTION_DAYS - daysBetween(new Date(trashedAt), now));
}

/** Change type/fields/name later (document page): a metadata-only edit. */
export async function updateDocumentMeta(
  docId: string,
  patch: Partial<Pick<DocumentMeta, "title" | "type" | "fields" | "tags">> & { needsReview?: boolean },
  deps: DocumentDeps,
): Promise<DocumentRecord> {
  const doc = await deps.repo.getDocument(docId);
  if (!doc) throw new Error(`document not found: ${docId}`);
  const now = deps.now?.() ?? new Date();
  const { needsReview, ...metaPatch } = patch;
  const meta = DocumentMetaSchema.parse({ ...doc.meta, ...metaPatch });
  meta.reminders = remindersFor(meta, now);
  const updated: DocumentRecord = {
    ...doc,
    meta,
    title: meta.title,
    type: meta.type,
    tags: meta.tags,
    needsReview: needsReview ?? doc.needsReview,
    updatedAt: isoDateTimeLocal(now),
  };
  await deps.repo.upsertDocument(updated);
  const titleFor = deps.reminderTitle ?? defaultReminderTitle;
  await deps.repo.replaceReminders(docId, toReminderRecords(meta, { now, title: (s) => titleFor(s, meta) }));
  if (doc.fileStatus === "ready") {
    // Re-embed the edited document.json; the page content is unchanged, so no new version is needed.
    try {
      const path = pdfPathOf(doc);
      const pdf = await requireLib("pdf.embedDocumentMeta", async () =>
        (deps.pdf ?? libraryPdfApi).embedDocumentMeta(await deps.files.read(path), meta),
      );
      await deps.files.write(path, pdf);
    } catch (err) {
      if (!(err instanceof FeatureUnavailableError)) throw err;
    }
  }
  return updated;
}

/** Move a document to another folder (file + index + document.json `folder`). */
export async function moveDocument(docId: string, folder: FolderRecord, deps: DocumentDeps): Promise<DocumentRecord> {
  const doc = await deps.repo.getDocument(docId);
  if (!doc) throw new Error(`document not found: ${docId}`);
  if (doc.folderPath === folder.path) return doc;
  const fileName = uniqueName(doc.fileName, await takenNames(deps, folder.path));
  const from = pdfPathOf(doc);
  if (doc.fileStatus === "ready" && (await deps.files.exists(from))) await deps.files.move(from, joinPath(folder.path, fileName));
  const sensitivity = folder.sensitive ? "sensitive" : doc.meta.sensitivity;
  const meta = DocumentMetaSchema.parse({ ...doc.meta, folder: folder.path, sensitivity });
  const updated: DocumentRecord = { ...doc, folderId: folder.id, folderPath: folder.path, fileName, meta, sensitivity };
  await deps.repo.upsertDocument(updated);
  return updated;
}

/** Rename: title in document.json and the PDF file name (kept unique in its folder). */
export async function renameDocument(docId: string, title: string, fileStem: string, deps: DocumentDeps): Promise<DocumentRecord> {
  const updated = await updateDocumentMeta(docId, { title }, deps);
  const desired = `${fileStem}.pdf`;
  if (desired === updated.fileName) return updated;
  const others = (await takenNames(deps, updated.folderPath)).filter((n) => n !== updated.fileName);
  const fileName = uniqueName(desired, others);
  const from = pdfPathOf(updated);
  if (updated.fileStatus === "ready" && (await deps.files.exists(from))) await deps.files.move(from, joinPath(updated.folderPath, fileName));
  const renamed = { ...updated, fileName };
  await deps.repo.upsertDocument(renamed);
  return renamed;
}
