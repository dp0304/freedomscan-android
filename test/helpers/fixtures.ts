import { DOCUMENT_SCHEMA_VERSION, type DocumentMeta } from "@freedomscan/schema";
import type { DocumentRecord } from "../../src/lib/library/types.ts";

export function meta(over: Partial<DocumentMeta> = {}): DocumentMeta {
  return {
    schema: DOCUMENT_SCHEMA_VERSION,
    id: "01JTESTDOC0000000000000001",
    region: "intl-us",
    title: "2026-03-14 Receipt Costco 83.20",
    type: "receipt",
    capturedAt: "2026-03-14T10:00:00-07:00",
    source: { kind: "camera", mode: "receipt" },
    folder: "Finance/Receipts/2026",
    tags: [],
    sensitivity: "normal",
    pages: 1,
    fields: [
      { key: "vendor", value: "Costco", confidence: 0.95 },
      { key: "total", value: 83.2, currency: "USD", confidence: 0.92 },
    ],
    reminders: [],
    version: { number: 1, author: { kind: "device", device: "test" }, createdAt: "2026-03-14T10:00:00-07:00" },
    ...over,
  } as DocumentMeta;
}

export function record(over: Partial<DocumentRecord> & { id: string }): DocumentRecord {
  const m = meta({ id: over.id, title: over.title ?? "Doc", type: over.type ?? "receipt" });
  return {
    title: m.title,
    fileName: `${over.title ?? "Doc"}.pdf`,
    folderId: "f-inbox",
    folderPath: "Inbox",
    type: m.type,
    mode: "document",
    documentDate: null,
    capturedAt: "2026-03-14T10:00:00-07:00",
    updatedAt: "2026-03-14T10:00:00-07:00",
    pages: 1,
    sensitivity: "normal",
    tags: [],
    needsReview: false,
    versionNumber: 1,
    sizeBytes: 100,
    fileStatus: "ready",
    syncState: "local",
    trashedAt: null,
    meta: m,
    text: "",
    ...over,
  };
}
