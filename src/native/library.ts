/** Opens the on-device library: files under Documents/<root>, SQLite index (expo-sqlite). */
import type { Locale } from "@freedomscan/schema";
import { openDatabaseAsync } from "expo-sqlite";
import { initLibraryLayout, type FileStore } from "../lib/library/files.ts";
import { MemoryLibraryRepository } from "../lib/library/memory.ts";
import { SqliteLibraryRepository, type SqlDb } from "../lib/library/sqlite.ts";
import type { LibraryRepository } from "../lib/library/types.ts";
import { memoryDirtyQueue, sqlDirtyQueue, trackLibraryChanges, type DirtyQueue } from "../lib/sync/bridge.ts";
import { ExpoFileStore } from "./files.ts";

export interface Library {
  /** Tracks document writes for sync (`sync_dirty`); use this one everywhere in the app. */
  repo: LibraryRepository;
  /** Untracked repository, for the sync bridge's own writes. */
  rawRepo: LibraryRepository;
  files: FileStore;
  rootName: string;
  /** False when SQLite could not be opened and an in-memory index is used (sync is then off). */
  persistentIndex: boolean;
  sql: SqlDb | null;
  dirty: DirtyQueue;
}

export async function openLibrary(rootName: string, locale: Locale): Promise<Library> {
  const files = new ExpoFileStore(rootName);
  await initLibraryLayout(files, locale);
  try {
    const db = await openDatabaseAsync("freedomscan-library.db");
    const sql: SqlDb = {
      execAsync: (s) => db.execAsync(s),
      runAsync: (s, p) => db.runAsync(s, p),
      getAllAsync: <T,>(s: string, p: (string | number | null)[]) => db.getAllAsync<T>(s, p),
      getFirstAsync: <T,>(s: string, p: (string | number | null)[]) => db.getFirstAsync<T>(s, p),
    };
    const rawRepo = new SqliteLibraryRepository(sql);
    await rawRepo.init();
    const dirty = await sqlDirtyQueue(sql);
    return { repo: trackLibraryChanges(rawRepo, dirty), rawRepo, files, rootName, persistentIndex: true, sql, dirty };
  } catch {
    const rawRepo = new MemoryLibraryRepository();
    await rawRepo.init();
    const dirty = memoryDirtyQueue();
    return { repo: trackLibraryChanges(rawRepo, dirty), rawRepo, files, rootName, persistentIndex: false, sql: null, dirty };
  }
}
