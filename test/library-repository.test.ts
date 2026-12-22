import { describe, expect, it } from "vitest";
import { MemoryLibraryRepository } from "../src/lib/library/memory.ts";
import { SqliteLibraryRepository, likePattern } from "../src/lib/library/sqlite.ts";
import type { LibraryRepository, ReminderRecord } from "../src/lib/library/types.ts";
import { meta, record } from "./helpers/fixtures.ts";
import { openNodeSqlite } from "./helpers/node-sqlite.ts";

const impls: [string, () => Promise<LibraryRepository>][] = [
  ["memory", async () => new MemoryLibraryRepository()],
  [
    "sqlite",
    async () => {
      const repo = new SqliteLibraryRepository(openNodeSqlite());
      await repo.init();
      return repo;
    },
  ],
];

const folder = (id: string, path: string, parentId: string | null = null) => ({
  id,
  parentId,
  name: path.split("/").pop() as string,
  path,
  sensitive: false,
  systemKey: null,
  shared: false,
  createdAt: "2026-01-01T00:00:00Z",
});

describe.each(impls)("LibraryRepository contract (%s)", (_name, make) => {
  it("stores folders and rejects duplicate paths", async () => {
    const repo = await make();
    await repo.insertFolder({ ...folder("f1", "Finance"), systemKey: "finance" });
    await repo.insertFolder(folder("f2", "Finance/Receipts", "f1"));
    expect((await repo.findFolderByPath("Finance/Receipts"))?.id).toBe("f2");
    expect((await repo.findFolderByKey("finance"))?.id).toBe("f1");
    await expect(repo.insertFolder(folder("f3", "Finance"))).rejects.toThrow();
    expect((await repo.listFolders()).map((f) => f.path)).toEqual(["Finance", "Finance/Receipts"]);
  });

  it("lists by folder (with subfolders), sorts, filters and round-trips records", async () => {
    const repo = await make();
    await repo.upsertDocument(record({ id: "a", title: "b receipt", folderPath: "Finance/Receipts", documentDate: "2026-03-14", tags: ["tax"] }));
    await repo.upsertDocument(record({ id: "b", title: "A bill", folderPath: "Finance", documentDate: "2026-05-01", needsReview: true }));
    await repo.upsertDocument(record({ id: "c", title: "c other", folderPath: "Financial", documentDate: null, fileStatus: "pending_pdf" }));

    const doc = await repo.getDocument("a");
    expect(doc?.meta.fields[0]?.key).toBe("vendor");
    expect(doc?.tags).toEqual(["tax"]);

    const inFinance = await repo.listDocuments({ folderPath: "Finance", includeSubfolders: true });
    expect(inFinance.map((d) => d.id)).toEqual(["b", "a"]); // document date desc; "Financial" excluded
    expect((await repo.listDocuments({ folderPath: "Finance" })).map((d) => d.id)).toEqual(["b"]);
    expect((await repo.listDocuments({ sort: "title" })).map((d) => d.id)).toEqual(["b", "a", "c"]);
    expect((await repo.listDocuments({ needsReview: true })).map((d) => d.id)).toEqual(["b"]);
    expect((await repo.listDocuments({ tag: "tax" })).map((d) => d.id)).toEqual(["a"]);
    expect((await repo.listDocuments({ fileStatus: "pending_pdf" })).map((d) => d.id)).toEqual(["c"]);
    expect(await repo.fileNamesInFolder("Finance")).toEqual(["A bill.pdf"]);
    expect(await repo.listTags()).toEqual([{ name: "tax", count: 1 }]);
  });

  it("searches title, text, tags and fields; LIKE wildcards are literal", async () => {
    const repo = await make();
    await repo.upsertDocument(record({ id: "a", title: "Costco receipt", text: "TOTAL 83.20" }));
    await repo.upsertDocument(record({ id: "b", title: "100% done", type: "other", meta: meta({ id: "b", type: "other", fields: [] }) }));
    expect((await repo.searchDocuments({ terms: ["costco"] })).map((d) => d.id)).toEqual(["a"]);
    expect((await repo.searchDocuments({ terms: ["83.20", "receipt"] })).map((d) => d.id)).toEqual(["a"]);
    expect((await repo.searchDocuments({ terms: ["100%"] })).map((d) => d.id)).toEqual(["b"]);
    expect((await repo.searchDocuments({ terms: ["%"], types: ["receipt"] })).map((d) => d.id)).toEqual([]);
    expect(likePattern("50%_off")).toBe("%50\\%\\_off%");
  });

  it("trash hides documents and their reminders; restore brings them back", async () => {
    const repo = await make();
    await repo.upsertDocument(record({ id: "a", title: "Passport" }));
    const r: ReminderRecord = {
      id: "a:passport_expiry:expiryDate",
      documentId: "a",
      kind: "passport_expiry",
      title: "Passport",
      fieldKey: "expiryDate",
      dueDate: "2027-09-02",
      leadTimes: [{ months: 9 }, { months: 6 }],
      enabled: true,
      nextFireAt: null,
      notificationId: null,
    };
    await repo.replaceReminders("a", [r]);
    await repo.setReminderNotification(r.id, "n1");
    expect((await repo.listReminders())[0]?.notificationId).toBe("n1");
    await repo.trashDocument("a", "2026-12-21T10:00:00Z");
    expect(await repo.listDocuments()).toEqual([]);
    expect((await repo.listDocuments({ trashed: true })).map((d) => d.id)).toEqual(["a"]);
    expect(await repo.listReminders()).toEqual([]);
    expect(await repo.countDocuments()).toBe(0);
    await repo.restoreDocument("a");
    expect((await repo.listReminders()).map((x) => x.id)).toEqual([r.id]);
    await repo.deleteDocument("a");
    expect(await repo.getDocument("a")).toBeNull();
  });
});
