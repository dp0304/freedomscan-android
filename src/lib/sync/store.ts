/**
 * `LocalStore` for @freedomscan/sync over the app's SQLite index (expo-sqlite on device,
 * node:sqlite in tests) and the library files.
 *
 * - Records are stored LOSSLESSLY as a JSON column (the engine's bookkeeping fields —
 *   remotePath, remoteHash, baseHash, pendingOp, trashOrigin, … — are what make retries crash-safe).
 * - File bytes live where the library keeps them: `<root>/<record.path>`. The engine writes the
 *   bytes of a NEW document before it `put`s the record, so unknown ids are staged in
 *   `.freedomscan/tmp/incoming/<id>.pdf` and moved into place by `put`.
 * - When `put` changes `path` (the drive renamed or moved the document) the local file follows.
 * - One store per storage target: records and the cursor are keyed by target id.
 */
import { SYSTEM_SUBDIRS } from "@freedomscan/schema";
import type { LocalDocRecord, LocalStore } from "@freedomscan/sync";
import type { SqlDb } from "../library/sqlite.ts";
import { parentPath, type FileStore } from "../library/files.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sync_records (
  target TEXT NOT NULL,
  document_id TEXT NOT NULL,
  json TEXT NOT NULL,
  PRIMARY KEY (target, document_id)
);
CREATE TABLE IF NOT EXISTS sync_cursors (
  target TEXT PRIMARY KEY,
  cursor TEXT
);`;

export const SYNC_STAGING_DIR = `${SYSTEM_SUBDIRS.tmp}/incoming`;
export const stagedPath = (documentId: string) => `${SYNC_STAGING_DIR}/${documentId}.pdf`;

export async function initSyncTables(db: SqlDb): Promise<void> {
  await db.execAsync(SCHEMA);
}

export class SqlSyncStore implements LocalStore {
  constructor(
    private readonly db: SqlDb,
    private readonly files: FileStore,
    readonly target: string,
    /** Where the library keeps a document's file when the record's path is not on disk (trash). */
    private readonly locate: (documentId: string) => Promise<string | null> = async () => null,
  ) {}

  async init(): Promise<this> {
    await initSyncTables(this.db);
    return this;
  }

  async all(): Promise<LocalDocRecord[]> {
    const rows = await this.db.getAllAsync<{ json: string }>("SELECT json FROM sync_records WHERE target = ?", [this.target]);
    return rows.map((r) => JSON.parse(r.json) as LocalDocRecord);
  }

  async get(documentId: string): Promise<LocalDocRecord | null> {
    const row = await this.db.getFirstAsync<{ json: string }>("SELECT json FROM sync_records WHERE target = ? AND document_id = ?", [
      this.target,
      documentId,
    ]);
    return row ? (JSON.parse(row.json) as LocalDocRecord) : null;
  }

  async put(rec: LocalDocRecord): Promise<void> {
    const prev = await this.get(rec.documentId);
    if (!rec.trashedAt) {
      const staged = stagedPath(rec.documentId);
      if (await this.files.exists(staged)) {
        await this.moveInto(staged, rec.path);
      } else if (prev && prev.path !== rec.path && (await this.files.exists(prev.path))) {
        await this.moveInto(prev.path, rec.path);
      }
    }
    // JSON drops `undefined` fields exactly like the reference MemoryLocalStore (cloneRecord).
    await this.db.runAsync("INSERT OR REPLACE INTO sync_records (target, document_id, json) VALUES (?, ?, ?)", [
      this.target,
      rec.documentId,
      JSON.stringify(rec),
    ]);
  }

  async delete(documentId: string): Promise<void> {
    const rec = await this.get(documentId);
    if (rec) await this.files.remove(rec.path).catch(() => undefined);
    await this.files.remove(stagedPath(documentId)).catch(() => undefined);
    await this.db.runAsync("DELETE FROM sync_records WHERE target = ? AND document_id = ?", [this.target, documentId]);
  }

  async readFile(documentId: string): Promise<Uint8Array | null> {
    const rec = await this.get(documentId);
    const candidates = [rec?.path, stagedPath(documentId), await this.locate(documentId)];
    for (const p of candidates) {
      if (p && (await this.files.exists(p))) return this.files.read(p);
    }
    return null;
  }

  async writeFile(documentId: string, bytes: Uint8Array): Promise<void> {
    const rec = await this.get(documentId);
    const path = rec && !rec.trashedAt ? rec.path : stagedPath(documentId);
    await this.files.mkdirp(parentPath(path));
    await this.files.write(path, bytes);
  }

  async getCursor(): Promise<string | null> {
    const row = await this.db.getFirstAsync<{ cursor: string | null }>("SELECT cursor FROM sync_cursors WHERE target = ?", [this.target]);
    return row?.cursor ?? null;
  }

  async setCursor(cursor: string | null): Promise<void> {
    await this.db.runAsync("INSERT OR REPLACE INTO sync_cursors (target, cursor) VALUES (?, ?)", [this.target, cursor]);
  }

  /** Forget everything synced with this target (the user disconnected it). Files stay. */
  async clear(): Promise<void> {
    await this.db.runAsync("DELETE FROM sync_records WHERE target = ?", [this.target]);
    await this.db.runAsync("DELETE FROM sync_cursors WHERE target = ?", [this.target]);
  }

  private async moveInto(from: string, to: string): Promise<void> {
    // Never clobber another local file: the bytes stay where they are (readFile still finds staged bytes).
    if (from === to || (await this.files.exists(to))) return;
    await this.files.mkdirp(parentPath(to));
    await this.files.move(from, to);
  }
}
