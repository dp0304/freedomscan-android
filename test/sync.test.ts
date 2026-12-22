import { readDocumentId, readDocumentMeta } from "@freedomscan/pdf";
import { MemoryProvider, SyncEngine, type LocalDocRecord, type SyncEvent } from "@freedomscan/sync";
import { describe, expect, it } from "vitest";
import { encodeJpeg } from "../src/lib/codec/jpeg.ts";
import { renameDocument, saveDocument, type DocumentDeps, type PageImage } from "../src/lib/library/documents.ts";
import { MemoryFileStore } from "../src/lib/library/files.ts";
import { ensureFolder, type FolderNamer } from "../src/lib/library/folders.ts";
import { SqliteLibraryRepository } from "../src/lib/library/sqlite.ts";
import { memoryDirtyQueue, pullIntoLibrary, pushLibraryChanges, trackLibraryChanges } from "../src/lib/sync/bridge.ts";
import { SqlSyncStore, stagedPath } from "../src/lib/sync/store.ts";
import { accountLabel, normalizeCredentials, pdfOnly, withServerUrl } from "../src/lib/sync/targets.ts";
import { meta } from "./helpers/fixtures.ts";
import { openNodeSqlite } from "./helpers/node-sqlite.ts";

const namer: FolderNamer = { folder: (k) => ({ finance: "Finance", finance_receipts: "Receipts", inbox: "Inbox" })[k as string] ?? k };
const sha = async (b: Uint8Array) => {
  let h = 2166136261;
  for (const x of b) h = Math.imul(h ^ x, 16777619) >>> 0;
  return `fnv:${h.toString(16)}:${b.length}`;
};

function page(shade = 200): PageImage {
  const data = new Uint8ClampedArray(16 * 20 * 4).fill(shade);
  return { jpeg: encodeJpeg({ width: 16, height: 20, data }, 0.8), width: 16, height: 20, dpi: 150 };
}

async function device(name: string, provider: MemoryProvider) {
  const db = openNodeSqlite();
  const raw = new SqliteLibraryRepository(db);
  await raw.init();
  const files = new MemoryFileStore();
  const dirty = memoryDirtyQueue();
  const repo = trackLibraryChanges(raw, dirty);
  const store = await new SqlSyncStore(db, files, "target-1").init();
  const deps: DocumentDeps = { repo, files, now: () => new Date(2026, 11, 21, 9) };
  const engine = new SyncEngine({ provider, local: store, root: "/Freedomscan", deviceName: name, readDocumentId, hash: sha, importFilter: pdfOnly });
  const bridge = { store, repo: raw, files, dirty, hash: sha, readMeta: readDocumentMeta, region: "intl-us" as const, deviceName: name };
  const sync = async () => {
    await pushLibraryChanges(bridge, { adoptAll: true });
    const events: SyncEvent[] = [];
    const off = engine.on((e) => events.push(e));
    const report = await engine.syncOnce();
    off();
    await pullIntoLibrary(bridge, events);
    return report;
  };
  return { raw, repo, files, store, deps, dirty, sync, db };
}

describe("SqlSyncStore", () => {
  it("round-trips every LocalDocRecord field and keeps cursors per target", async () => {
    const db = openNodeSqlite();
    const files = new MemoryFileStore();
    const a = await new SqlSyncStore(db, files, "a").init();
    const b = await new SqlSyncStore(db, files, "b").init();
    const rec: LocalDocRecord = {
      documentId: "D1",
      path: "Work/x.pdf",
      remoteId: "r1",
      etag: '"e1"',
      contentHash: "h1",
      versionNumber: 3,
      syncState: "conflict",
      updatedAt: "2026-12-21T01:02:03.000Z",
      trashedAt: "2026-12-20T00:00:00.000Z",
      dirty: true,
      remotePath: "Work/old.pdf",
      remoteHash: "md5:abc",
      baseHash: "h0",
      syncedVersion: 2,
      size: 1234,
      trashOrigin: "remote",
      remoteTrashed: true,
      remoteTrashPath: "/Freedomscan/.freedomscan/trash/2026-12-20/x.pdf",
      conflictOf: "D0",
      pendingOp: { op: "upload", startedAt: "2026-12-21T01:00:00.000Z", hash: "h1", tempPath: ".freedomscan/tmp/u1" },
      lastError: "offline",
    };
    await a.put(rec);
    expect(await a.get("D1")).toEqual(rec);
    expect(await b.get("D1")).toBeNull();
    await a.setCursor("c-a");
    expect(await a.getCursor()).toBe("c-a");
    expect(await b.getCursor()).toBeNull();
  });

  it("stages bytes of new documents, moves them into place on put, and follows path changes", async () => {
    const db = openNodeSqlite();
    const files = new MemoryFileStore();
    const s = await new SqlSyncStore(db, files, "t").init();
    await s.writeFile("N1", new Uint8Array([1, 2, 3]));
    expect(await files.exists(stagedPath("N1"))).toBe(true);
    const rec: LocalDocRecord = { documentId: "N1", path: "Inbox/n.pdf", contentHash: "h", versionNumber: 1, syncState: "synced", updatedAt: "x", dirty: false };
    await s.put(rec);
    expect(await files.exists("Inbox/n.pdf")).toBe(true);
    expect(await files.exists(stagedPath("N1"))).toBe(false);
    await s.put({ ...rec, path: "Home/renamed.pdf" });
    expect([...(await s.readFile("N1"))!]).toEqual([1, 2, 3]);
    expect(await files.exists("Home/renamed.pdf")).toBe(true);
    await s.delete("N1");
    expect(await files.exists("Home/renamed.pdf")).toBe(false);
  });
});

describe("sync between two devices (MemoryProvider + SyncEngine + SQLite store)", () => {
  it("uploads, downloads into the other library, follows a rename, and keeps both on conflict", async () => {
    const provider = new MemoryProvider({ stableIds: false });
    const a = await device("iPhone", provider);
    const b = await device("Pixel", provider);

    const folder = await ensureFolder(a.repo, a.files, "inbox", namer, { year: 2026 });
    const saved = await saveDocument(
      { meta: meta({ id: "01JSYNCDOC0000000000000001", title: "Lease", folder: "Inbox" }), fileName: "Lease", folder, pages: [page()], text: "", needsReview: false, mode: null },
      a.deps,
    );
    expect(a.dirty.ids.has(saved.record.id)).toBe(true);

    const ra = await a.sync();
    expect(ra.uploaded).toBe(1);
    expect((await a.raw.getDocument(saved.record.id))?.syncState).toBe("synced");

    const rb = await b.sync();
    expect(rb.downloaded).toBe(1);
    const onB = await b.raw.getDocument(saved.record.id);
    expect(onB?.title).toBe("Lease");
    expect(onB?.folderPath).toBe("Inbox");
    expect(await b.files.exists("Inbox/Lease.pdf")).toBe(true);

    // Rename on B → A follows (file and index).
    await renameDocument(saved.record.id, "Lease 2026", "Lease 2026", b.deps);
    await b.sync();
    await a.sync();
    const renamedOnA = await a.raw.getDocument(saved.record.id);
    expect(renamedOnA?.fileName).toBe("Lease 2026.pdf");
    expect(await a.files.exists("Inbox/Lease 2026.pdf")).toBe(true);

    // Both edit → the second device to sync keeps both (conflict copy in its library).
    for (const [dev, shade] of [[a, 10], [b, 90]] as const) {
      const doc = (await dev.raw.getDocument(saved.record.id))!;
      const bytes = await dev.files.read(`Inbox/${doc.fileName}`);
      await dev.files.write(`Inbox/${doc.fileName}`, new Uint8Array([...bytes, shade]));
      await dev.repo.upsertDocument({ ...doc, updatedAt: `2026-12-21T10:00:0${shade % 9}` });
    }
    await a.sync();
    const rc = await b.sync();
    expect(rc.conflicts).toBe(1);
    const all = await b.raw.listDocuments();
    expect(all.length).toBe(2);
    expect(all.some((d) => d.syncState === "conflict")).toBe(true);
  });
});

describe("sync targets", () => {
  it("validates credentials and derives labels", () => {
    expect(normalizeCredentials("jianguoyun", { username: " me@example.com ", password: "" }).missing).toEqual(["password"]);
    const s3 = normalizeCredentials("s3", { endpoint: "https://x.r2.cloudflarestorage.com", bucket: "b", accessKeyId: "k", secretAccessKey: "s" });
    expect(s3.missing).toEqual([]);
    expect(s3.credentials.forcePathStyle).toBe("true");
    expect(accountLabel("webdav", { url: "https://nas.local:5006/dav", username: "dp" })).toBe("dp · nas.local:5006");
    expect(withServerUrl("freedomscan_cloud", { accessToken: "t" }, "api.example.com").baseUrl).toBe("https://api.example.com");
    expect(pdfOnly({ name: "a.PDF" })).toBe(true);
    expect(pdfOnly({ name: "a.jpg" })).toBe(false);
  });
});
