/**
 * Library ↔ sync records.
 *
 * - Every library write goes through the repository; `trackLibraryChanges` wraps it and records the
 *   touched document ids in SQLite (`sync_dirty`), so a crash between "saved" and "synced" loses
 *   nothing.
 * - Before each sync pass, `pushLibraryChanges` turns dirty ids into `LocalDocRecord` updates
 *   (new file, new bytes, local move/rename, local trash).
 * - After each pass, `pullIntoLibrary` applies what the engine brought in (new documents, external
 *   edits, conflict copies, remote moves/renames/deletes) and mirrors each record's sync state.
 */
import type { DocumentMeta, SyncState } from "@freedomscan/schema";
import type { LocalDocRecord, LocalStore, SyncEvent } from "@freedomscan/sync";
import { basicMeta } from "../basic-meta.ts";
import { isoDateTimeLocal } from "../time.ts";
import { moveToTrash, pdfPathOf } from "../library/documents.ts";
import { baseName, joinPath, parentPath, systemPaths, type FileStore } from "../library/files.ts";
import { newId } from "../ids.ts";
import type { SqlDb } from "../library/sqlite.ts";
import type { DocumentRecord, FolderRecord, LibraryRepository } from "../library/types.ts";

// ---------------------------------------------------------------------------------------------
// Dirty queue (persisted)
// ---------------------------------------------------------------------------------------------

export interface DirtyQueue {
  mark(documentId: string): Promise<void>;
  list(): Promise<string[]>;
  clear(documentIds: readonly string[]): Promise<void>;
}

export async function sqlDirtyQueue(db: SqlDb): Promise<DirtyQueue> {
  await db.execAsync("CREATE TABLE IF NOT EXISTS sync_dirty (document_id TEXT PRIMARY KEY)");
  return {
    mark: async (id) => {
      await db.runAsync("INSERT OR IGNORE INTO sync_dirty (document_id) VALUES (?)", [id]);
    },
    list: async () => (await db.getAllAsync<{ document_id: string }>("SELECT document_id FROM sync_dirty", [])).map((r) => r.document_id),
    clear: async (ids) => {
      for (const id of ids) await db.runAsync("DELETE FROM sync_dirty WHERE document_id = ?", [id]);
    },
  };
}

export function memoryDirtyQueue(): DirtyQueue & { ids: Set<string> } {
  const ids = new Set<string>();
  return {
    ids,
    mark: async (id) => void ids.add(id),
    list: async () => [...ids],
    clear: async (list) => list.forEach((id) => ids.delete(id)),
  };
}

const TRACKED: Record<string, (args: unknown[]) => string | null> = {
  upsertDocument: (a) => (a[0] as DocumentRecord).id,
  trashDocument: (a) => a[0] as string,
  restoreDocument: (a) => a[0] as string,
};

/** Wrap a repository so every document write marks the id dirty (after the write succeeded). */
export function trackLibraryChanges(repo: LibraryRepository, dirty: DirtyQueue): LibraryRepository {
  return new Proxy(repo, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof value !== "function") return value;
      const idOf = typeof prop === "string" ? TRACKED[prop] : undefined;
      if (!idOf) return (value as (...a: unknown[]) => unknown).bind(target);
      return async (...args: unknown[]) => {
        const result = await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
        const id = idOf(args);
        if (id) await dirty.mark(id);
        return result;
      };
    },
  });
}

// ---------------------------------------------------------------------------------------------
// Library → records
// ---------------------------------------------------------------------------------------------

export interface BridgeDeps {
  store: LocalStore;
  /** The UNTRACKED repository (bridge writes must not re-mark documents dirty). */
  repo: LibraryRepository;
  files: FileStore;
  dirty: DirtyQueue;
  hash: (bytes: Uint8Array) => Promise<string>;
  now?: () => Date;
}

const toIso = (s: string) => (Number.isNaN(Date.parse(s)) ? new Date().toISOString() : new Date(s).toISOString());

/**
 * Queue local changes for upload. `adoptAll` (first sync with a new target) also records every
 * ready, untrashed document that has no record yet.
 */
export async function pushLibraryChanges(d: BridgeDeps, opts: { adoptAll?: boolean } = {}): Promise<number> {
  const now = (d.now ?? (() => new Date()))();
  const ids = new Set(await d.dirty.list());
  if (opts.adoptAll) for (const doc of await d.repo.listDocuments({ fileStatus: "ready" })) ids.add(doc.id);
  const processed: string[] = [];
  let changed = 0;
  for (const id of ids) {
    const doc = await d.repo.getDocument(id);
    if (!doc || doc.fileStatus !== "ready") {
      processed.push(id);
      continue;
    }
    const rec = await d.store.get(id);
    if (doc.trashedAt) {
      if (rec && !rec.trashedAt) {
        await d.store.put({ ...rec, trashedAt: toIso(doc.trashedAt), trashOrigin: "local", updatedAt: now.toISOString() });
        changed++;
      }
      processed.push(id);
      continue;
    }
    const path = pdfPathOf(doc);
    if (!(await d.files.exists(path))) {
      processed.push(id);
      continue;
    }
    const bytes = await d.files.read(path);
    const contentHash = await d.hash(bytes);
    if (!rec) {
      await d.store.put({
        documentId: id,
        path,
        contentHash,
        versionNumber: doc.versionNumber,
        syncState: "local",
        updatedAt: now.toISOString(),
        dirty: true,
      });
      changed++;
    } else {
      const next: LocalDocRecord = { ...rec };
      let touched = false;
      if (next.trashedAt) {
        delete next.trashedAt;
        delete next.trashOrigin;
        touched = true;
      }
      if (next.path !== path) {
        next.path = path;
        touched = true;
      }
      if (next.contentHash !== contentHash) {
        next.contentHash = contentHash;
        next.versionNumber = Math.max(next.versionNumber + 1, doc.versionNumber);
        next.dirty = true;
        if (next.syncState !== "conflict") next.syncState = "local";
        touched = true;
      }
      if (touched) {
        next.updatedAt = now.toISOString();
        await d.store.put(next);
        changed++;
      }
    }
    processed.push(id);
  }
  await d.dirty.clear(processed);
  return changed;
}

// ---------------------------------------------------------------------------------------------
// Records → library
// ---------------------------------------------------------------------------------------------

export interface PullDeps extends BridgeDeps {
  readMeta: (pdf: Uint8Array) => Promise<DocumentMeta | null>;
  region: DocumentMeta["region"];
  deviceName: string;
}

const CONTENT_EVENTS = new Set<SyncEvent["type"]>(["downloaded", "imported", "new_version", "conflict"]);

/** Find or create the folder records for a library-relative folder path (exact segments). */
export async function ensureFolderPath(repo: LibraryRepository, files: FileStore, path: string, now: Date): Promise<FolderRecord | null> {
  if (!path) return null;
  let parent: FolderRecord | null = null;
  let acc = "";
  for (const seg of path.split("/").filter(Boolean)) {
    acc = joinPath(acc, seg);
    const existing: FolderRecord | null = await repo.findFolderByPath(acc);
    if (existing) {
      parent = existing;
      continue;
    }
    const rec: FolderRecord = {
      id: newId(now),
      parentId: parent?.id ?? null,
      name: seg,
      path: acc,
      sensitive: parent?.sensitive ?? false,
      systemKey: null,
      shared: parent?.shared ?? false,
      createdAt: isoDateTimeLocal(now),
    };
    await files.mkdirp(acc);
    await repo.insertFolder(rec);
    parent = rec;
  }
  return parent;
}

const stem = (fileName: string) => fileName.replace(/\.pdf$/i, "");

async function recordFromPdf(d: PullDeps, rec: LocalDocRecord, pdf: Uint8Array, prev: DocumentRecord | null, now: Date): Promise<DocumentRecord> {
  const embedded = await d.readMeta(pdf).catch(() => null);
  const fileName = baseName(rec.path);
  const folderPath = parentPath(rec.path);
  const folder = await ensureFolderPath(d.repo, d.files, folderPath, now);
  const meta: DocumentMeta =
    embedded ??
    prev?.meta ??
    basicMeta({ title: stem(fileName), type: "other", region: d.region, source: "import", device: d.deviceName, pages: 0, now });
  const fixed: DocumentMeta = { ...meta, id: rec.documentId };
  return {
    id: rec.documentId,
    // A conflict copy carries the original's embedded title; its file name tells them apart.
    title: rec.conflictOf ? stem(fileName) : (embedded?.title ?? prev?.title ?? stem(fileName)),
    fileName,
    folderId: folder?.id ?? "",
    folderPath,
    type: fixed.type,
    mode: prev?.mode ?? null,
    documentDate: fixed.documentDate ?? null,
    capturedAt: fixed.capturedAt,
    updatedAt: isoDateTimeLocal(now),
    pages: fixed.pages,
    sensitivity: fixed.sensitivity,
    tags: fixed.tags,
    needsReview: prev?.needsReview ?? false,
    versionNumber: rec.versionNumber,
    sizeBytes: pdf.length,
    fileStatus: "ready",
    syncState: rec.syncState,
    trashedAt: null,
    meta: fixed,
    text: prev?.text ?? "",
  };
}

/** Apply the engine's results to the library index. Returns the ids that changed. */
export async function pullIntoLibrary(d: PullDeps, events: readonly SyncEvent[]): Promise<string[]> {
  const now = (d.now ?? (() => new Date()))();
  const dirty = new Set(await d.dirty.list());
  const contentChanged = new Set(events.filter((e) => CONTENT_EVENTS.has(e.type) && e.documentId).map((e) => e.documentId as string));
  const changed: string[] = [];
  for (const rec of await d.store.all()) {
    const id = rec.documentId;
    if (dirty.has(id)) continue; // a local change is waiting; the next pass reconciles it
    const doc = await d.repo.getDocument(id);
    if (!doc) {
      if (rec.trashedAt) continue;
      const pdf = await d.store.readFile(id);
      if (!pdf) continue;
      await d.repo.upsertDocument(await recordFromPdf(d, rec, pdf, null, now));
      changed.push(id);
      continue;
    }
    if (rec.trashedAt) {
      if (!doc.trashedAt && rec.trashOrigin === "remote") {
        await moveToTrash(id, { repo: d.repo, files: d.files, now: () => now });
        changed.push(id);
      }
      continue;
    }
    if (doc.trashedAt) continue;
    const moved = pdfPathOf(doc) !== rec.path && (await d.files.exists(rec.path));
    if (contentChanged.has(id) || moved) {
      const pdf = await d.store.readFile(id);
      if (pdf) {
        const next = await recordFromPdf(d, rec, pdf, doc, now);
        // A rename in the drive renames the document when its title followed the file name.
        if (moved && doc.title === stem(doc.fileName)) next.title = stem(next.fileName);
        await d.repo.upsertDocument(next);
        changed.push(id);
        continue;
      }
    }
    if (doc.syncState !== rec.syncState) {
      await d.repo.upsertDocument({ ...doc, syncState: rec.syncState });
      changed.push(id);
    }
  }
  return changed;
}

/** Count records per sync state (trash excluded). */
export function summarizeStates(records: readonly LocalDocRecord[]): Record<SyncState, number> {
  const out: Record<SyncState, number> = { local: 0, syncing: 0, synced: 0, offline: 0, conflict: 0, failed: 0 };
  for (const r of records) if (!r.trashedAt) out[r.syncState]++;
  return out;
}

/** Where the library keeps a trashed document's file (for `SqlSyncStore.locate`). */
export async function libraryFileOf(repo: LibraryRepository, files: FileStore, documentId: string): Promise<string | null> {
  const doc = await repo.getDocument(documentId);
  if (!doc) return null;
  const live = pdfPathOf(doc);
  if (await files.exists(live)) return live;
  const trashed = joinPath(systemPaths.trash, doc.id, doc.fileName);
  return (await files.exists(trashed)) ? trashed : null;
}
