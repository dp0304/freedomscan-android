import { DocumentMeta } from "@freedomscan/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@freedomscan/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@freedomscan/core")>();
  return { ...actual, processCapture: vi.fn(), sanitizeFileName: vi.fn(), maskValue: vi.fn(), newId: vi.fn() };
});

const core = await import("@freedomscan/core");
const doc = await import("../src/lib/pipeline/document.ts");
const { SampleOcrEngine } = await import("../src/lib/pipeline/ocr.ts");

const labels = {
  docType: (t: string) => ({ receipt: "Receipt", passport: "Passport", other: "Document" })[t] ?? t,
  field: (k: string) => k,
  date: (d: string) => d,
  money: (a: number, c: string) => `${a.toFixed(2)} ${c}`,
};
const notImplemented = (name: string) => () => {
  throw new Error(`@freedomscan/core: ${name} is not implemented yet`);
};

const input = async (mode: "receipt" | "passport" | "document") => ({
  pages: [await new SampleOcrEngine().recognize({ page: 1, mode, width: 1000, height: 1400 })],
  mode,
  locale: "en" as const,
  region: "intl-us" as const,
  device: "test",
  now: new Date(2026, 2, 14, 10),
  id: "01JTESTDOC0000000000000009",
  labels,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(core.sanitizeFileName).mockImplementation(notImplemented("sanitizeFileName"));
  vi.mocked(core.maskValue).mockImplementation(notImplemented("maskValue"));
});

describe("document analysis", () => {
  it("uses core.processCapture when available", async () => {
    const i = await input("receipt");
    const fallback = doc.fallbackAnalysis({ ...i, id: i.id });
    vi.mocked(core.processCapture).mockReturnValue({
      meta: { ...fallback.meta, title: "2026-03-14 Receipt Costco 83.20" },
      classification: { type: "receipt", confidence: 0.97, alternatives: [], signals: ["keyword:receipt"] },
      fileName: "2026-03-14 Receipt Costco 83.20",
      folderKey: "finance_receipts",
      needsReview: false,
    });
    const d = doc.analyzeDocument(i);
    expect(d.analyzedWith).toBe("core");
    expect(d.fileName).toBe("2026-03-14 Receipt Costco 83.20");
    expect(doc.draftNeedsReview(d)).toBe(false);
  });

  it("falls back to a schema-valid draft named from the mode while core is missing", async () => {
    vi.mocked(core.processCapture).mockImplementation(notImplemented("processCapture"));
    const d = doc.analyzeDocument(await input("passport"));
    expect(d.analyzedWith).toBe("fallback");
    expect(() => DocumentMeta.parse(d.meta)).not.toThrow();
    expect(d.meta.type).toBe("passport");
    expect(d.meta.sensitivity).toBe("sensitive");
    expect(d.folderKey).toBe("ids");
    expect(d.fileName).toBe("2026-03-14 Passport");

    const other = doc.analyzeDocument(await input("document"));
    expect(other.meta.type).toBe("other");
    expect(doc.draftNeedsReview(other)).toBe(true);
    expect(other.folderKey).toBe("inbox");
  });

  it("review edits: type change re-derives the folder; edited fields count as confirmed", async () => {
    vi.mocked(core.processCapture).mockImplementation(notImplemented("processCapture"));
    let d = doc.analyzeDocument(await input("document"));
    d = doc.setDocumentType(d, "receipt");
    expect(d.folderKey).toBe("finance_receipts");
    d = doc.editField(d, "total", 12.5);
    expect(d.meta.fields.find((f) => f.key === "total")?.confirmed).toBe(true);
    d = doc.setFolderOverride(d, "Work");
    d = doc.setDocumentType(d, "passport");
    expect(d.folderOverride).toBe("Work");
    expect(doc.localSanitize('a/b:c*?"<>| d.')).toBe("a b c d");
    expect(doc.localMask("A1234567")).toBe("•••• 4567");
  });
});
