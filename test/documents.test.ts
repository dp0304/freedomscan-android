import { describe, expect, it } from "vitest";
import type { DocumentMeta } from "@freedomscan/schema";
import { encodeJpeg } from "../src/lib/codec/jpeg.ts";
import {
  moveDocument,
  moveToTrash,
  renameDocument,
  purgeExpiredTrash,
  rebuildPendingPdfs,
  restoreFromTrash,
  saveDocument,
  saveNewVersion,
  updateDocumentMeta,
  type DocumentDeps,
  type PageImage,
  type PdfApi,
} from "../src/lib/library/documents.ts";
import { MemoryFileStore, pagePreviewPath, pendingMetaPath, thumbPath } from "../src/lib/library/files.ts";
import { resolveTargetFolder, type FolderNamer } from "../src/lib/library/folders.ts";
import { MemoryLibraryRepository } from "../src/lib/library/memory.ts";
import { meta } from "./helpers/fixtures.ts";

const namer: FolderNamer = { folder: (k) => ({ finance: "Finance", finance_receipts: "Receipts", inbox: "Inbox", ids: "IDs" })[k as string] ?? k };

function page(): PageImage {
  const data = new Uint8ClampedArray(16 * 20 * 4).fill(200);
  return { jpeg: encodeJpeg({ width: 16, height: 20, data }, 0.8), width: 16, height: 20, dpi: 150 };
}

const fakePdf: PdfApi = {
  async imagesToPdf(pages) {
    return new TextEncoder().encode(`%PDF-fake pages=${pages.length}`);
  },
  async embedDocumentMeta(pdf, m: DocumentMeta) {
    return new Uint8Array([...pdf, ...new TextEncoder().encode(` meta=${m.id}`)]);
  },
};
const missingPdf: PdfApi = {
  imagesToPdf: () => Promise.reject(new Error("@freedomscan/pdf: imagesToPdf is not implemented yet")),
  embedDocumentMeta: () => Promise.reject(new Error("@freedomscan/pdf: embedDocumentMeta is not implemented yet")),
};

async function setup(pdf: PdfApi) {
  const repo = new MemoryLibraryRepository();
  const files = new MemoryFileStore();
  const deps: DocumentDeps = { repo, files, pdf, now: () => new Date(2026, 2, 14, 12) };
  const folder = await resolveTargetFolder(repo, files, { folderOverride: null, folderKey: "finance_receipts", type: "receipt", documentDate: "2026-03-14" }, namer, { year: 2026 });
  return { repo, files, deps, folder };
}

describe("saving documents", () => {
  it("writes <folder>/<name>.pdf with embedded meta, page images and index rows", async () => {
    const { repo, files, deps, folder } = await setup(fakePdf);
    expect(folder.path).toBe("Finance/Receipts/2026");
    const res = await saveDocument(
      { meta: meta(), fileName: "2026-03-14 Receipt Costco 83.20", folder, pages: [page(), page()], text: "COSTCO", needsReview: false, mode: "receipt" },
      deps,
    );
    expect(res.pending).toBe(false);
    expect(res.pdfPath).toBe("Finance/Receipts/2026/2026-03-14 Receipt Costco 83.20.pdf");
    const pdf = new TextDecoder().decode(await files.read(res.pdfPath as string));
    expect(pdf).toContain("pages=2");
    expect(pdf).toContain(`meta=${res.record.id}`);
    expect(await files.exists(pagePreviewPath(res.record.id, 2))).toBe(true);
    expect(await files.exists(thumbPath(res.record.id))).toBe(true);
    expect((await repo.getDocument(res.record.id))?.meta.folder).toBe("Finance/Receipts/2026");

    // Same name again → unique file name, never overwrite.
    const again = await saveDocument(
      { meta: meta({ id: "01JTESTDOC0000000000000002" }), fileName: "2026-03-14 Receipt Costco 83.20", folder, pages: [page()], text: "", needsReview: true, mode: "receipt" },
      deps,
    );
    expect(again.record.fileName).not.toBe(res.record.fileName);
    expect(again.record.fileName.endsWith(".pdf")).toBe(true);
  });

  it("creates reminders from date fields (passport: 9 and 6 months before)", async () => {
    const { deps, folder } = await setup(fakePdf);
    const res = await saveDocument(
      {
        meta: meta({ type: "passport", fields: [{ key: "expiryDate", value: "2027-09-02", confidence: 0.99 }] }),
        fileName: "Passport",
        folder,
        pages: [page()],
        text: "",
        needsReview: false,
        mode: "passport",
      },
      deps,
    );
    expect(res.reminders).toHaveLength(1);
    expect(res.reminders[0]?.kind).toBe("passport_expiry");
    expect(res.reminders[0]?.nextFireAt?.startsWith("2026-12-02")).toBe(true);
  });

  it("falls back to images + document.json while the pdf library is missing, then rebuilds", async () => {
    const { repo, files, deps, folder } = await setup(missingPdf);
    const res = await saveDocument({ meta: meta(), fileName: "Receipt", folder, pages: [page()], text: "", needsReview: false, mode: "receipt" }, deps);
    expect(res.pending).toBe(true);
    expect(res.record.fileStatus).toBe("pending_pdf");
    expect(await files.exists(pendingMetaPath(res.record.id))).toBe(true);
    expect(await rebuildPendingPdfs(deps)).toEqual({ rebuilt: 0, stillPending: 1 });

    const result = await rebuildPendingPdfs({ ...deps, pdf: fakePdf });
    expect(result).toEqual({ rebuilt: 1, stillPending: 0 });
    expect((await repo.getDocument(res.record.id))?.fileStatus).toBe("ready");
    expect(await files.exists("Finance/Receipts/2026/Receipt.pdf")).toBe(true);
    expect(await files.exists(pendingMetaPath(res.record.id))).toBe(false);
  });

  it("keeps originals: new versions, trash for 30 days, restore", async () => {
    const { repo, files, deps, folder } = await setup(fakePdf);
    const res = await saveDocument({ meta: meta(), fileName: "Exam", folder, pages: [page()], text: "", needsReview: false, mode: "exam_paper" }, deps);
    const v2 = await saveNewVersion(res.record.id, [page()], { author: { kind: "device", device: "test" }, label: "blank" }, deps);
    expect(v2.versionNumber).toBe(2);
    expect(v2.meta.version.label).toBe("blank");
    expect(await files.exists(`.freedomscan/versions/${res.record.id}/1.pdf`)).toBe(true);

    const renamed = await updateDocumentMeta(res.record.id, { title: "Math exam", needsReview: false }, deps);
    expect(renamed.title).toBe("Math exam");
    const r2 = await renameDocument(res.record.id, "Math exam", "2026-03-14 Math exam", deps);
    expect(await files.exists("Finance/Receipts/2026/2026-03-14 Math exam.pdf")).toBe(true);
    const inbox = await resolveTargetFolder(repo, files, { folderOverride: null, folderKey: "inbox", type: "other", documentDate: null }, namer, { year: 2026 });
    const moved = await moveDocument(r2.id, inbox, deps);
    expect(moved.meta.folder).toBe("Inbox");
    expect(await files.exists("Inbox/2026-03-14 Math exam.pdf")).toBe(true);
    await moveDocument(r2.id, (await repo.findFolderByPath("Finance/Receipts/2026"))!, deps);
    await renameDocument(r2.id, "Exam", "Exam", deps);

    await moveToTrash(res.record.id, deps);
    expect(await files.exists("Finance/Receipts/2026/Exam.pdf")).toBe(false);
    expect(await repo.listDocuments()).toEqual([]);
    const restored = await restoreFromTrash(res.record.id, deps);
    expect(restored?.trashedAt).toBeNull();
    expect(await files.exists("Finance/Receipts/2026/Exam.pdf")).toBe(true);

    await moveToTrash(res.record.id, deps);
    expect(await purgeExpiredTrash({ ...deps, now: () => new Date(2026, 3, 1) })).toBe(0);
    expect(await purgeExpiredTrash({ ...deps, now: () => new Date(2026, 5, 1) })).toBe(1);
    expect(await repo.getDocument(res.record.id)).toBeNull();
  });
});
