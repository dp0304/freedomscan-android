/**
 * Cloud sync on device (§8.9): one SyncEngine for the storage target the user connected.
 * Runs on app foreground, after each saved capture, and from "Sync now". The device stays the
 * default storage: nothing runs unless `settings.sync` names a target.
 * Credentials live in the keychain / keystore (expo-secure-store), never in the settings file.
 */
import { readDocumentId, readDocumentMeta } from "@freedomscan/pdf";
import type { Locale, RegionCode, SyncState } from "@freedomscan/schema";
import { createProvider, defaultContentHash, isSyncError, SyncEngine, type StorageProvider, type SyncEvent, type SyncReport } from "@freedomscan/sync";
import * as SecureStore from "expo-secure-store";
import type { SyncSettings } from "../lib/settings.ts";
import { libraryFileOf, pullIntoLibrary, pushLibraryChanges, summarizeStates, type PullDeps } from "../lib/sync/bridge.ts";
import { SqlSyncStore } from "../lib/sync/store.ts";
import { pdfOnly, type Credentials } from "../lib/sync/targets.ts";
import type { Library } from "./library.ts";
import { deviceName } from "./platform.ts";

const credKey = (targetId: string) => `freedomscan.sync.${targetId}`;

export async function saveCredentials(targetId: string, c: Credentials): Promise<void> {
  await SecureStore.setItemAsync(credKey(targetId), JSON.stringify(c));
}
async function loadCredentials(targetId: string): Promise<Credentials | null> {
  const raw = await SecureStore.getItemAsync(credKey(targetId));
  return raw ? (JSON.parse(raw) as Credentials) : null;
}
export async function deleteCredentials(targetId: string): Promise<void> {
  await SecureStore.deleteItemAsync(credKey(targetId)).catch(() => undefined);
}

export function buildProvider(target: Pick<SyncSettings, "kind" | "rootPath">, credentials: Credentials): StorageProvider {
  return createProvider({ kind: target.kind, rootPath: target.rootPath }, credentials);
}

/** Check credentials before saving them: list the library folder (a missing folder is fine). */
export async function testConnection(provider: StorageProvider, rootPath: string): Promise<void> {
  try {
    await provider.list(rootPath);
  } catch (e) {
    if (!isSyncError(e, "not_found")) throw e;
  }
}

export interface SyncStatus {
  /** "off": no cloud target (device only). */
  state: SyncState | "off";
  running: boolean;
  lastSyncAt: string | null;
  lastReport: SyncReport | null;
  error: string | null;
  counts: Record<SyncState, number>;
  /** documentId → state, for list badges. */
  states: Record<string, SyncState>;
}

const OFF: SyncStatus = {
  state: "off",
  running: false,
  lastSyncAt: null,
  lastReport: null,
  error: null,
  counts: { local: 0, syncing: 0, synced: 0, offline: 0, conflict: 0, failed: 0 },
  states: {},
};

interface Context {
  target: SyncSettings;
  library: Library;
  region: RegionCode;
  locale: Locale;
  onPassDone: (target: SyncSettings, report: SyncReport) => void;
}

class SyncController {
  private status: SyncStatus = OFF;
  private listeners = new Set<() => void>();
  private ctx: Context | null = null;
  private engine: SyncEngine | null = null;
  private store: SqlSyncStore | null = null;
  private running: Promise<SyncReport | null> | null = null;
  private again = false;

  get = (): SyncStatus => this.status;
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private set(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch };
    for (const l of this.listeners) l();
  }

  /** Called by AppProvider whenever the target or the library changes. */
  configure(ctx: Context | null): void {
    const same = ctx && this.ctx && ctx.target.targetId === this.ctx.target.targetId && ctx.library === this.ctx.library;
    this.ctx = ctx;
    if (same) return;
    this.engine = null;
    this.store = null;
    if (!ctx || !ctx.library.sql) {
      this.set({ ...OFF });
      return;
    }
    this.set({ ...OFF, state: "local", lastSyncAt: ctx.target.lastSyncAt });
    void this.refreshStates();
  }

  get active(): boolean {
    return Boolean(this.ctx?.library.sql);
  }

  private async ensureEngine(): Promise<{ engine: SyncEngine; store: SqlSyncStore; ctx: Context } | null> {
    const ctx = this.ctx;
    if (!ctx || !ctx.library.sql) return null;
    if (this.engine && this.store) return { engine: this.engine, store: this.store, ctx };
    const credentials = await loadCredentials(ctx.target.targetId);
    if (!credentials) throw new Error("missing credentials");
    const { library } = ctx;
    const store = await new SqlSyncStore(library.sql as NonNullable<Library["sql"]>, library.files, ctx.target.targetId, (id) =>
      libraryFileOf(library.rawRepo, library.files, id),
    ).init();
    const engine = new SyncEngine({
      provider: buildProvider(ctx.target, credentials),
      local: store,
      root: ctx.target.rootPath,
      deviceName,
      locale: ctx.locale,
      readDocumentId,
      // The bridge hashes local changes with the same function, so both sides agree.
      hash: defaultContentHash,
      importFilter: pdfOnly,
    });
    this.engine = engine;
    this.store = store;
    return { engine, store, ctx };
  }

  private pullDeps(store: SqlSyncStore, ctx: Context): PullDeps {
    return {
      store,
      repo: ctx.library.rawRepo,
      files: ctx.library.files,
      dirty: ctx.library.dirty,
      hash: defaultContentHash,
      readMeta: (pdf) => readDocumentMeta(pdf),
      region: ctx.region,
      deviceName,
    };
  }

  /** Serialized: a request during a pass runs once more right after it. */
  syncNow(): Promise<SyncReport | null> {
    if (!this.active) return Promise.resolve(null);
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.pass().finally(() => {
      this.running = null;
      if (this.again) {
        this.again = false;
        void this.syncNow();
      }
    });
    return this.running;
  }

  private async pass(): Promise<SyncReport | null> {
    this.set({ running: true, state: "syncing", error: null });
    try {
      const ready = await this.ensureEngine();
      if (!ready) return null;
      const { engine, store, ctx } = ready;
      const deps = this.pullDeps(store, ctx);
      await pushLibraryChanges(deps, { adoptAll: !ctx.target.adopted });
      const events: SyncEvent[] = [];
      const off = engine.on((e) => events.push(e));
      let report: SyncReport;
      try {
        report = await engine.syncOnce();
      } finally {
        off();
      }
      await pullIntoLibrary(deps, events);
      const at = new Date().toISOString();
      this.set({ lastReport: report, lastSyncAt: at, state: report.state, error: report.errors[0] ?? null });
      ctx.target = { ...ctx.target, lastSyncAt: at, adopted: true };
      ctx.onPassDone(ctx.target, report);
      await this.refreshStates();
      return report;
    } catch (e) {
      this.set({ state: "failed", error: e instanceof Error ? e.message : String(e) });
      return null;
    } finally {
      this.set({ running: false });
    }
  }

  async refreshStates(): Promise<void> {
    const ready = await this.ensureEngine().catch(() => null);
    if (!ready) return;
    const records = await ready.store.all();
    const states: Record<string, SyncState> = {};
    for (const r of records) if (!r.trashedAt) states[r.documentId] = r.syncState;
    this.set({ counts: summarizeStates(records), states });
  }

  /** Conflict screen: the user kept both, or removed one copy (§8.9.3, §14.3). */
  async resolveConflict(documentId: string): Promise<void> {
    const ready = await this.ensureEngine();
    if (!ready) return;
    await ready.engine.resolveConflict(documentId);
    await this.refreshStates();
  }

  /** The two documents of a conflict (§8.9.3): the original and the copy saved from the drive. */
  async conflictPair(documentId: string): Promise<{ original: string; copy: string } | null> {
    const ready = await this.ensureEngine().catch(() => null);
    if (!ready) return null;
    const recs = await ready.store.all();
    const self = recs.find((r) => r.documentId === documentId);
    if (self?.conflictOf) return { original: self.conflictOf, copy: self.documentId };
    const copy = recs.find((r) => r.conflictOf === documentId && !r.trashedAt);
    return copy ? { original: documentId, copy: copy.documentId } : null;
  }

  /** Disconnect: forget records and cursor for this target; files stay on the device. */
  async disconnect(target: SyncSettings): Promise<void> {
    const lib = this.ctx?.library;
    if (lib?.sql) await new SqlSyncStore(lib.sql, lib.files, target.targetId).init().then((s) => s.clear());
    await deleteCredentials(target.targetId);
    this.configure(null);
  }
}

export const syncController = new SyncController();
