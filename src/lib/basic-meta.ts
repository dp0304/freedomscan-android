/** document.json for documents made by tools (merge, images → PDF, ID card, ID photo). */
import {
  DOCUMENT_SCHEMA_VERSION,
  DocumentMeta as DocumentMetaSchema,
  SENSITIVE_DOCUMENT_TYPES,
  type DocumentMeta,
  type DocumentType,
  type RegionCode,
  type SourceKind,
} from "@freedomscan/schema";
import { newId } from "./ids.ts";
import { isoDate, isoDateTimeLocal } from "./time.ts";

export function basicMeta(input: {
  title: string;
  type: DocumentType;
  region: RegionCode;
  source: SourceKind;
  device: string;
  pages: number;
  now?: Date;
  sensitive?: boolean;
}): DocumentMeta {
  const now = input.now ?? new Date();
  const stamp = isoDateTimeLocal(now);
  return DocumentMetaSchema.parse({
    schema: DOCUMENT_SCHEMA_VERSION,
    id: newId(now),
    region: input.region,
    title: input.title,
    type: input.type,
    capturedAt: stamp,
    documentDate: isoDate(now),
    source: { kind: input.source, device: input.device },
    folder: "",
    tags: [],
    sensitivity: input.sensitive || SENSITIVE_DOCUMENT_TYPES.has(input.type) ? "sensitive" : "normal",
    pages: input.pages,
    fields: [],
    reminders: [],
    version: { number: 1, author: { kind: "device", device: input.device }, createdAt: stamp },
  });
}
