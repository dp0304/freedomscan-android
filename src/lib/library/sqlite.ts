/**
 * SQLite LibraryRepository. On device the `SqlDb` is an expo-sqlite `SQLiteDatabase` (structurally
 * compatible); tests run the same code against Node's built-in `node:sqlite`.
 * The database file lives in `<library>/.freedomscan/index/` (§7.3) — a rebuildable cache.
 */
import type { DefaultFolderKey, DocumentMeta, LeadTime, ReminderKind, Sensitivity, SyncState } from "@freedomscan/schema";
import type {
  DocumentRecord,
  FileStatus,
  FolderRecord,
  LibraryRepository,
  ListQuery,
  ReminderRecord,
  SearchQuery,
  SmartFolderRecord,
} from "./types.ts";

export type SqlValue = string | number | null;

/** The subset of expo-sqlite's async API we use. */
export interface SqlDb {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: SqlValue[]): Promise<unknown>;
  getAllAsync<T>(sql: string, params: SqlValue[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params: SqlValue[]): Promise<T | null>;
}

export const SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  parent_id TEXT,
  name TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,
  sensitive INTEGER NOT NULL DEFAULT 0,
  system_key TEXT,
  shared INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  folder_id TEXT NOT NULL,
  folder_path TEXT NOT NULL,
  type TEXT NOT NULL,
  mode TEXT,
  document_date TEXT,
  captured_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  pages INTEGER NOT NULL,
  sensitivity TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  needs_review INTEGER NOT NULL DEFAULT 0,
  version_number INTEGER NOT NULL DEFAULT 1,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  file_status TEXT NOT NULL DEFAULT 'ready',
  sync_state TEXT NOT NULL DEFAULT 'local',
  trashed_at TEXT,
  meta TEXT NOT NULL,
  fields_json TEXT NOT NULL DEFAULT '[]',
  text TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS documents_folder ON documents(folder_path);
CREATE INDEX IF NOT EXISTS documents_sort ON documents(document_date, captured_at);
CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  document_id TEXT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  field_key TEXT,
  due_date TEXT NOT NULL,
  lead_times TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  next_fire_at TEXT,
  notification_id TEXT
);
CREATE INDEX IF NOT EXISTS reminders_due ON reminders(due_date);
CREATE TABLE IF NOT EXISTS smart_folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  query TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

interface FolderRow {
  id: string;
  parent_id: string | null;
  name: string;
  path: string;
  sensitive: number;
  system_key: string | null;
  shared: number;
  created_at: string;
}

interface DocumentRow {
  id: string;
  title: string;
  file_name: string;
  folder_id: string;
  folder_path: string;
  type: string;
  mode: string | null;
  document_date: string | null;
  captured_at: string;
  updated_at: string;
  pages: number;
  sensitivity: string;
  tags: string;
  needs_review: number;
  version_number: number;
  size_bytes: number;
  file_status: string;
  sync_state: string;
  trashed_at: string | null;
  meta: string;
  text: string;
}

interface ReminderRow {
  id: string;
  document_id: string | null;
  kind: string;
  title: string;
  field_key: string | null;
  due_date: string;
  lead_times: string;
  enabled: number;
  next_fire_at: string | null;
  notification_id: string | null;
}

const toFolder = (r: FolderRow): FolderRecord => ({
  id: r.id,
  parentId: r.parent_id,
  name: r.name,
  path: r.path,
  sensitive: r.sensitive === 1,
  systemKey: (r.system_key as DefaultFolderKey | null) ?? null,
  shared: r.shared === 1,
  createdAt: r.created_at,
});

const toDocument = (r: DocumentRow): DocumentRecord => ({
  id: r.id,
  title: r.title,
  fileName: r.file_name,
  folderId: r.folder_id,
  folderPath: r.folder_path,
  type: r.type as DocumentRecord["type"],
  mode: r.mode,
  documentDate: r.document_date,
  capturedAt: r.captured_at,
  updatedAt: r.updated_at,
  pages: r.pages,
  sensitivity: r.sensitivity as Sensitivity,
  tags: JSON.parse(r.tags) as string[],
  needsReview: r.needs_review === 1,
  versionNumber: r.version_number,
  sizeBytes: r.size_bytes,
  fileStatus: r.file_status as FileStatus,
  syncState: r.sync_state as SyncState,
  trashedAt: r.trashed_at,
  meta: JSON.parse(r.meta) as DocumentMeta,
  text: r.text,
});

const toReminder = (r: ReminderRow): ReminderRecord => ({
  id: r.id,
  documentId: r.document_id,
  kind: r.kind as ReminderKind,
  title: r.title,
  fieldKey: r.field_key,
  dueDate: r.due_date,
  leadTimes: JSON.parse(r.lead_times) as LeadTime[],
  enabled: r.enabled === 1,
  nextFireAt: r.next_fire_at,
  notificationId: r.notification_id,
});

/** Escape LIKE wildcards; used with `ESCAPE '\'`. */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

const ORDER: Record<NonNullable<ListQuery["sort"]>, string> = {
  document_date: "COALESCE(document_date, substr(captured_at, 1, 10)) DESC, captured_at DESC, id DESC",
  captured_at: "captured_at DESC, id DESC",
  title: "title COLLATE NOCASE ASC, id ASC",
};

export class SqliteLibraryRepository implements LibraryRepository {
  constructor(private readonly db: SqlDb) {}

  async init(): Promise<void> {
    await this.db.execAsync("PRAGMA journal_mode = WAL;");
    await this.db.execAsync(SCHEMA);
    await this.db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION};`);
  }

  // --- folders ---------------------------------------------------------------
  async listFolders(): Promise<FolderRecord[]> {
    return (await this.db.getAllAsync<FolderRow>("SELECT * FROM folders ORDER BY path", [])).map(toFolder);
  }
  async getFolder(id: string): Promise<FolderRecord | null> {
    const r = await this.db.getFirstAsync<FolderRow>("SELECT * FROM folders WHERE id = ?", [id]);
    return r ? toFolder(r) : null;
  }
  async findFolderByPath(path: string): Promise<FolderRecord | null> {
    const r = await this.db.getFirstAsync<FolderRow>("SELECT * FROM folders WHERE path = ?", [path]);
    return r ? toFolder(r) : null;
  }
  async findFolderByKey(key: DefaultFolderKey): Promise<FolderRecord | null> {
    const r = await this.db.getFirstAsync<FolderRow>("SELECT * FROM folders WHERE system_key = ? ORDER BY created_at LIMIT 1", [key]);
    return r ? toFolder(r) : null;
  }
  async insertFolder(f: FolderRecord): Promise<void> {
    await this.db.runAsync(
      "INSERT INTO folders (id, parent_id, name, path, sensitive, system_key, shared, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [f.id, f.parentId, f.name, f.path, f.sensitive ? 1 : 0, f.systemKey, f.shared ? 1 : 0, f.createdAt],
    );
  }

  // --- documents ---------------------------------------------------------------
  async upsertDocument(d: DocumentRecord): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO documents (id, title, file_name, folder_id, folder_path, type, mode, document_date, captured_at,
         updated_at, pages, sensitivity, tags, needs_review, version_number, size_bytes, file_status, sync_state,
         trashed_at, meta, fields_json, text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, file_name = excluded.file_name,
         folder_id = excluded.folder_id, folder_path = excluded.folder_path, type = excluded.type,
         mode = excluded.mode, document_date = excluded.document_date, captured_at = excluded.captured_at,
         updated_at = excluded.updated_at, pages = excluded.pages, sensitivity = excluded.sensitivity,
         tags = excluded.tags, needs_review = excluded.needs_review, version_number = excluded.version_number,
         size_bytes = excluded.size_bytes, file_status = excluded.file_status, sync_state = excluded.sync_state,
         trashed_at = excluded.trashed_at, meta = excluded.meta, fields_json = excluded.fields_json, text = excluded.text`,
      [
        d.id,
        d.title,
        d.fileName,
        d.folderId,
        d.folderPath,
        d.type,
        d.mode,
        d.documentDate,
        d.capturedAt,
        d.updatedAt,
        d.pages,
        d.sensitivity,
        JSON.stringify(d.tags),
        d.needsReview ? 1 : 0,
        d.versionNumber,
        d.sizeBytes,
        d.fileStatus,
        d.syncState,
        d.trashedAt,
        JSON.stringify(d.meta),
        JSON.stringify(d.meta.fields),
        d.text,
      ],
    );
  }
  async getDocument(id: string): Promise<DocumentRecord | null> {
    const r = await this.db.getFirstAsync<DocumentRow>("SELECT * FROM documents WHERE id = ?", [id]);
    return r ? toDocument(r) : null;
  }
  async listDocuments(q: ListQuery = {}): Promise<DocumentRecord[]> {
    const where: string[] = [q.trashed ? "trashed_at IS NOT NULL" : "trashed_at IS NULL"];
    const params: SqlValue[] = [];
    if (q.folderPath !== undefined) {
      if (q.includeSubfolders) {
        where.push("(folder_path = ? OR substr(folder_path, 1, length(?) + 1) = ? || '/')");
        params.push(q.folderPath, q.folderPath, q.folderPath);
      } else {
        where.push("folder_path = ?");
        params.push(q.folderPath);
      }
    }
    if (q.needsReview !== undefined) {
      where.push("needs_review = ?");
      params.push(q.needsReview ? 1 : 0);
    }
    if (q.type !== undefined) {
      where.push("type = ?");
      params.push(q.type);
    }
    if (q.tag !== undefined) {
      where.push("EXISTS (SELECT 1 FROM json_each(documents.tags) WHERE json_each.value = ?)");
      params.push(q.tag);
    }
    if (q.fileStatus !== undefined) {
      where.push("file_status = ?");
      params.push(q.fileStatus);
    }
    params.push(q.limit ?? -1);
    const rows = await this.db.getAllAsync<DocumentRow>(
      `SELECT * FROM documents WHERE ${where.join(" AND ")} ORDER BY ${ORDER[q.sort ?? "document_date"]} LIMIT ?`,
      params,
    );
    return rows.map(toDocument);
  }
  async searchDocuments(q: SearchQuery): Promise<DocumentRecord[]> {
    const where = ["trashed_at IS NULL"];
    const params: SqlValue[] = [];
    for (const raw of q.terms) {
      const term = raw.trim().toLowerCase();
      if (!term) continue;
      const p = likePattern(term);
      where.push(
        "(lower(title) LIKE ? ESCAPE '\\' OR lower(text) LIKE ? ESCAPE '\\' OR lower(tags) LIKE ? ESCAPE '\\' OR lower(fields_json) LIKE ? ESCAPE '\\')",
      );
      params.push(p, p, p, p);
    }
    if (q.types && q.types.length > 0) {
      where.push(`type IN (${q.types.map(() => "?").join(", ")})`);
      params.push(...q.types);
    }
    if (q.folderPrefix) {
      where.push("(folder_path = ? OR substr(folder_path, 1, length(?) + 1) = ? || '/')");
      params.push(q.folderPrefix, q.folderPrefix, q.folderPrefix);
    }
    params.push(q.limit ?? 50);
    const rows = await this.db.getAllAsync<DocumentRow>(
      `SELECT * FROM documents WHERE ${where.join(" AND ")} ORDER BY ${ORDER.document_date} LIMIT ?`,
      params,
    );
    return rows.map(toDocument);
  }
  async countDocuments(opts: { trashed?: boolean } = {}): Promise<number> {
    const r = await this.db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM documents WHERE ${opts.trashed ? "trashed_at IS NOT NULL" : "trashed_at IS NULL"}`,
      [],
    );
    return r?.n ?? 0;
  }
  async fileNamesInFolder(folderPath: string): Promise<string[]> {
    const rows = await this.db.getAllAsync<{ file_name: string }>("SELECT file_name FROM documents WHERE folder_path = ?", [folderPath]);
    return rows.map((r) => r.file_name);
  }
  async trashDocument(id: string, at: string): Promise<void> {
    await this.db.runAsync("UPDATE documents SET trashed_at = ? WHERE id = ?", [at, id]);
  }
  async restoreDocument(id: string): Promise<void> {
    await this.db.runAsync("UPDATE documents SET trashed_at = NULL WHERE id = ?", [id]);
  }
  async deleteDocument(id: string): Promise<void> {
    await this.db.runAsync("DELETE FROM reminders WHERE document_id = ?", [id]);
    await this.db.runAsync("DELETE FROM documents WHERE id = ?", [id]);
  }
  async listTags(): Promise<{ name: string; count: number }[]> {
    return this.db.getAllAsync<{ name: string; count: number }>(
      `SELECT json_each.value AS name, COUNT(*) AS count FROM documents, json_each(documents.tags)
       WHERE documents.trashed_at IS NULL GROUP BY json_each.value ORDER BY count DESC, name ASC`,
      [],
    );
  }

  // --- reminders -----------------------------------------------------------------
  async replaceReminders(documentId: string, reminders: ReminderRecord[]): Promise<void> {
    await this.db.runAsync("DELETE FROM reminders WHERE document_id = ?", [documentId]);
    for (const r of reminders) {
      await this.db.runAsync(
        `INSERT OR REPLACE INTO reminders (id, document_id, kind, title, field_key, due_date, lead_times, enabled,
           next_fire_at, notification_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          r.id,
          documentId,
          r.kind,
          r.title,
          r.fieldKey,
          r.dueDate,
          JSON.stringify(r.leadTimes),
          r.enabled ? 1 : 0,
          r.nextFireAt,
          r.notificationId,
        ],
      );
    }
  }
  async listReminders(opts: { fromDate?: string; toDate?: string; enabledOnly?: boolean } = {}): Promise<ReminderRecord[]> {
    const where = ["(d.trashed_at IS NULL)"];
    const params: SqlValue[] = [];
    if (opts.enabledOnly) where.push("r.enabled = 1");
    if (opts.fromDate) {
      where.push("r.due_date >= ?");
      params.push(opts.fromDate);
    }
    if (opts.toDate) {
      where.push("r.due_date <= ?");
      params.push(opts.toDate);
    }
    const rows = await this.db.getAllAsync<ReminderRow>(
      `SELECT r.* FROM reminders r LEFT JOIN documents d ON d.id = r.document_id
       WHERE ${where.join(" AND ")} ORDER BY r.due_date ASC, r.id ASC`,
      params,
    );
    return rows.map(toReminder);
  }
  async setReminderNotification(id: string, notificationId: string | null): Promise<void> {
    await this.db.runAsync("UPDATE reminders SET notification_id = ? WHERE id = ?", [notificationId, id]);
  }

  // --- smart folders -------------------------------------------------------------
  async listSmartFolders(): Promise<SmartFolderRecord[]> {
    const rows = await this.db.getAllAsync<{ id: string; name: string; query: string; created_at: string }>(
      "SELECT * FROM smart_folders ORDER BY name COLLATE NOCASE ASC, id ASC",
      [],
    );
    return rows.map((r) => ({ id: r.id, name: r.name, query: r.query, createdAt: r.created_at }));
  }
  async saveSmartFolder(s: SmartFolderRecord): Promise<void> {
    await this.db.runAsync("INSERT OR REPLACE INTO smart_folders (id, name, query, created_at) VALUES (?, ?, ?, ?)", [
      s.id,
      s.name,
      s.query,
      s.createdAt,
    ]);
  }
  async deleteSmartFolder(id: string): Promise<void> {
    await this.db.runAsync("DELETE FROM smart_folders WHERE id = ?", [id]);
  }
}
