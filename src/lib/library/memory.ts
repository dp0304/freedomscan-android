import type { DefaultFolderKey } from "@freedomscan/schema";
import {
  documentSortDate,
  isInFolder,
  type DocumentRecord,
  type FolderRecord,
  type LibraryRepository,
  type ListQuery,
  type ReminderRecord,
  type SearchQuery,
  type SmartFolderRecord,
} from "./types.ts";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Code-unit order (= SQLite BINARY collation for BMP text). */
export function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** SQLite NOCASE: ASCII letters folded, everything else binary. */
export function cmpNoCase(a: string, b: string): number {
  const fold = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
  return cmp(fold(a), fold(b));
}

/** In-memory LibraryRepository (unit tests, previews). Same semantics as the SQLite one. */
export class MemoryLibraryRepository implements LibraryRepository {
  private folders = new Map<string, FolderRecord>();
  private docs = new Map<string, DocumentRecord>();
  private reminders = new Map<string, ReminderRecord>();
  private smart = new Map<string, SmartFolderRecord>();

  async init(): Promise<void> {}

  async listFolders(): Promise<FolderRecord[]> {
    return [...this.folders.values()].map(clone).sort((a, b) => cmp(a.path, b.path));
  }
  async getFolder(id: string): Promise<FolderRecord | null> {
    const f = this.folders.get(id);
    return f ? clone(f) : null;
  }
  async findFolderByPath(path: string): Promise<FolderRecord | null> {
    const f = [...this.folders.values()].find((x) => x.path === path);
    return f ? clone(f) : null;
  }
  async findFolderByKey(key: DefaultFolderKey): Promise<FolderRecord | null> {
    const f = [...this.folders.values()].find((x) => x.systemKey === key);
    return f ? clone(f) : null;
  }
  async insertFolder(folder: FolderRecord): Promise<void> {
    if ([...this.folders.values()].some((f) => f.path === folder.path && f.id !== folder.id)) {
      throw new Error(`folder path already exists: ${folder.path}`);
    }
    this.folders.set(folder.id, clone(folder));
  }

  async upsertDocument(doc: DocumentRecord): Promise<void> {
    this.docs.set(doc.id, clone(doc));
  }
  async getDocument(id: string): Promise<DocumentRecord | null> {
    const d = this.docs.get(id);
    return d ? clone(d) : null;
  }
  async listDocuments(q: ListQuery = {}): Promise<DocumentRecord[]> {
    const trashed = q.trashed ?? false;
    const rows = [...this.docs.values()].filter((d) => {
      if (trashed ? d.trashedAt === null : d.trashedAt !== null) return false;
      if (q.folderPath !== undefined && !isInFolder(d.folderPath, q.folderPath, q.includeSubfolders ?? false)) return false;
      if (q.needsReview !== undefined && d.needsReview !== q.needsReview) return false;
      if (q.type !== undefined && d.type !== q.type) return false;
      if (q.tag !== undefined && !d.tags.includes(q.tag)) return false;
      if (q.fileStatus !== undefined && d.fileStatus !== q.fileStatus) return false;
      return true;
    });
    return sortDocs(rows, q.sort ?? "document_date").slice(0, q.limit ?? Number.MAX_SAFE_INTEGER).map(clone);
  }
  async searchDocuments(q: SearchQuery): Promise<DocumentRecord[]> {
    const terms = q.terms.map((t) => t.trim().toLowerCase()).filter(Boolean);
    const rows = [...this.docs.values()].filter((d) => {
      if (d.trashedAt !== null) return false;
      if (q.types && q.types.length > 0 && !q.types.includes(d.type)) return false;
      if (q.folderPrefix && !isInFolder(d.folderPath, q.folderPrefix, true)) return false;
      const hay = `${d.title}\n${d.text}\n${d.tags.join(" ")}\n${JSON.stringify(d.meta.fields)}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
    return sortDocs(rows, "document_date").slice(0, q.limit ?? 50).map(clone);
  }
  async countDocuments(opts: { trashed?: boolean } = {}): Promise<number> {
    const trashed = opts.trashed ?? false;
    return [...this.docs.values()].filter((d) => (trashed ? d.trashedAt !== null : d.trashedAt === null)).length;
  }
  async fileNamesInFolder(folderPath: string): Promise<string[]> {
    return [...this.docs.values()].filter((d) => d.folderPath === folderPath).map((d) => d.fileName);
  }
  async trashDocument(id: string, at: string): Promise<void> {
    const d = this.docs.get(id);
    if (d) d.trashedAt = at;
  }
  async restoreDocument(id: string): Promise<void> {
    const d = this.docs.get(id);
    if (d) d.trashedAt = null;
  }
  async deleteDocument(id: string): Promise<void> {
    this.docs.delete(id);
    for (const [rid, r] of this.reminders) if (r.documentId === id) this.reminders.delete(rid);
  }
  async listTags(): Promise<{ name: string; count: number }[]> {
    const counts = new Map<string, number>();
    for (const d of this.docs.values()) {
      if (d.trashedAt !== null) continue;
      for (const t of d.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || cmp(a.name, b.name));
  }

  async replaceReminders(documentId: string, reminders: ReminderRecord[]): Promise<void> {
    for (const [rid, r] of this.reminders) if (r.documentId === documentId) this.reminders.delete(rid);
    for (const r of reminders) this.reminders.set(r.id, clone({ ...r, documentId }));
  }
  async listReminders(opts: { fromDate?: string; toDate?: string; enabledOnly?: boolean } = {}): Promise<ReminderRecord[]> {
    const trashedDocs = new Set([...this.docs.values()].filter((d) => d.trashedAt !== null).map((d) => d.id));
    return [...this.reminders.values()]
      .filter((r) => !(r.documentId && trashedDocs.has(r.documentId)))
      .filter((r) => (opts.enabledOnly ? r.enabled : true))
      .filter((r) => (opts.fromDate ? r.dueDate >= opts.fromDate : true))
      .filter((r) => (opts.toDate ? r.dueDate <= opts.toDate : true))
      .sort((a, b) => cmp(a.dueDate, b.dueDate) || cmp(a.id, b.id))
      .map(clone);
  }
  async setReminderNotification(id: string, notificationId: string | null): Promise<void> {
    const r = this.reminders.get(id);
    if (r) r.notificationId = notificationId;
  }

  async listSmartFolders(): Promise<SmartFolderRecord[]> {
    return [...this.smart.values()].map(clone).sort((a, b) => cmpNoCase(a.name, b.name) || cmp(a.id, b.id));
  }
  async saveSmartFolder(folder: SmartFolderRecord): Promise<void> {
    this.smart.set(folder.id, clone(folder));
  }
  async deleteSmartFolder(id: string): Promise<void> {
    this.smart.delete(id);
  }
}

function sortDocs(rows: DocumentRecord[], sort: NonNullable<ListQuery["sort"]>): DocumentRecord[] {
  const copy = [...rows];
  if (sort === "title") return copy.sort((a, b) => cmpNoCase(a.title, b.title) || cmp(a.id, b.id));
  if (sort === "captured_at") return copy.sort((a, b) => cmp(b.capturedAt, a.capturedAt) || cmp(b.id, a.id));
  return copy.sort(
    (a, b) => cmp(documentSortDate(b), documentSortDate(a)) || cmp(b.capturedAt, a.capturedAt) || cmp(b.id, a.id),
  );
}
