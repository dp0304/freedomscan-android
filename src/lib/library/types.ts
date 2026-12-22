/**
 * Local library model (§7.1, §8.8, §8.9.2). Files are the truth: one PDF per document in
 * human-readable folders; this index (SQLite on device, in-memory in tests) is a cache that can be
 * rebuilt from the PDFs' embedded document.json.
 */
import type {
  DefaultFolderKey,
  DocumentMeta,
  DocumentType,
  LeadTime,
  ReminderKind,
  Sensitivity,
  SyncState,
} from "@freedomscan/schema";

export interface FolderRecord {
  id: string;
  parentId: string | null;
  /** Display + on-disk name (localized at creation, §7.3). */
  name: string;
  /** Path from the library root, "/" separated, e.g. "Finance/Receipts". */
  path: string;
  sensitive: boolean;
  systemKey: DefaultFolderKey | null;
  shared: boolean;
  createdAt: string;
}

/** `pending_pdf`: saved as page images + document.json while @freedomscan/pdf is unavailable. */
export type FileStatus = "ready" | "pending_pdf";

export interface DocumentRecord {
  id: string;
  title: string;
  /** File name inside the folder, with extension, e.g. "2026-03-14 Receipt Costco 83.20.pdf". */
  fileName: string;
  folderId: string;
  folderPath: string;
  type: DocumentType;
  mode: string | null;
  documentDate: string | null;
  capturedAt: string;
  updatedAt: string;
  pages: number;
  sensitivity: Sensitivity;
  tags: string[];
  needsReview: boolean;
  versionNumber: number;
  sizeBytes: number;
  fileStatus: FileStatus;
  syncState: SyncState;
  trashedAt: string | null;
  meta: DocumentMeta;
  /** OCR text of all pages (local full-text search). */
  text: string;
}

export interface ReminderRecord {
  id: string;
  documentId: string | null;
  kind: ReminderKind;
  title: string;
  fieldKey: string | null;
  dueDate: string;
  leadTimes: LeadTime[];
  enabled: boolean;
  /** Next notification time, or null when every lead time has passed / disabled. */
  nextFireAt: string | null;
  /** expo-notifications identifier of the scheduled local notification. */
  notificationId: string | null;
}

export interface SmartFolderRecord {
  id: string;
  name: string;
  query: string;
  createdAt: string;
}

export type SortKey = "document_date" | "captured_at" | "title";

export interface ListQuery {
  folderPath?: string;
  includeSubfolders?: boolean;
  needsReview?: boolean;
  type?: DocumentType;
  tag?: string;
  fileStatus?: FileStatus;
  /** Default false: trashed documents only show in Trash. */
  trashed?: boolean;
  sort?: SortKey;
  limit?: number;
}

export interface SearchQuery {
  /** Free-text terms; all must match (title, text, tags, field values). */
  terms: string[];
  types?: DocumentType[];
  folderPrefix?: string;
  limit?: number;
}

export interface LibraryRepository {
  init(): Promise<void>;

  listFolders(): Promise<FolderRecord[]>;
  getFolder(id: string): Promise<FolderRecord | null>;
  findFolderByPath(path: string): Promise<FolderRecord | null>;
  findFolderByKey(key: DefaultFolderKey): Promise<FolderRecord | null>;
  insertFolder(folder: FolderRecord): Promise<void>;

  upsertDocument(doc: DocumentRecord): Promise<void>;
  getDocument(id: string): Promise<DocumentRecord | null>;
  listDocuments(query?: ListQuery): Promise<DocumentRecord[]>;
  searchDocuments(query: SearchQuery): Promise<DocumentRecord[]>;
  countDocuments(opts?: { trashed?: boolean }): Promise<number>;
  /** File names already used in a folder (including trashed docs, whose files still exist). */
  fileNamesInFolder(folderPath: string): Promise<string[]>;
  trashDocument(id: string, at: string): Promise<void>;
  restoreDocument(id: string): Promise<void>;
  deleteDocument(id: string): Promise<void>;
  listTags(): Promise<{ name: string; count: number }[]>;

  replaceReminders(documentId: string, reminders: ReminderRecord[]): Promise<void>;
  listReminders(opts?: { fromDate?: string; toDate?: string; enabledOnly?: boolean }): Promise<ReminderRecord[]>;
  setReminderNotification(id: string, notificationId: string | null): Promise<void>;

  listSmartFolders(): Promise<SmartFolderRecord[]>;
  saveSmartFolder(folder: SmartFolderRecord): Promise<void>;
  deleteSmartFolder(id: string): Promise<void>;
}

/** Sort key used by both implementations: document date (fallback: capture day), newest first. */
export function documentSortDate(d: Pick<DocumentRecord, "documentDate" | "capturedAt">): string {
  return d.documentDate ?? d.capturedAt.slice(0, 10);
}

export function isInFolder(docFolderPath: string, folderPath: string, includeSubfolders: boolean): boolean {
  if (docFolderPath === folderPath) return true;
  return includeSubfolders && docFolderPath.startsWith(`${folderPath}/`);
}
