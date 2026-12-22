import type { RgbaImage } from "@freedomscan/imaging";
import { describe, expect, it } from "vitest";
import { idPhotoSpecs, makeIdPhoto } from "../src/lib/idphoto.ts";
import { fromMinorUnits } from "../src/lib/i18n/format.ts";
import { collectLibraryFiles } from "../src/lib/library/export.ts";
import { MemoryFileStore } from "../src/lib/library/files.ts";
import { grantConsent, initialOnboarding, withdrawConsent } from "../src/lib/onboarding.ts";

const bytes = (n: number) => new Uint8Array(n).fill(7);

describe("export everything", () => {
  it("collects user files, skips the system folder, and stops at maxBytes", async () => {
    const files = new MemoryFileStore();
    await files.write(".freedomscan/thumbnails/a/thumb.jpg", bytes(10));
    await files.write("Work/2026/a.pdf", bytes(100));
    await files.write("Inbox/b.pdf", bytes(50));
    await files.write("c.pdf", bytes(30));
    const all = await collectLibraryFiles(files);
    expect(all.entries.map((e) => e.path)).toEqual(["Inbox/b.pdf", "Work/2026/a.pdf", "c.pdf"]);
    expect(all.truncated).toBe(false);
    const capped = await collectLibraryFiles(files, { maxBytes: 90 });
    expect(capped.truncated).toBe(true);
    expect(capped.entries.reduce((n, e) => n + e.bytes.byteLength, 0)).toBeLessThanOrEqual(90);
  });
});

describe("consent from settings (CN)", () => {
  it("withdraw enters basic mode; agree leaves it; no-op where consent is not required", () => {
    const cn = { ...initialOnboarding({ requiresConsent: true }), consent: "agreed" as const };
    const w = withdrawConsent(cn, "2026-12-21T10:00:00");
    expect(w).toMatchObject({ consent: "declined", basicMode: true });
    expect(grantConsent(w, "2026-12-22T10:00:00")).toMatchObject({ consent: "agreed", basicMode: false, consentAt: "2026-12-22T10:00:00" });
    const intl = initialOnboarding({ requiresConsent: false });
    expect(withdrawConsent(intl, "x")).toBe(intl);
  });
});

describe("plan prices", () => {
  it("converts minor units", () => {
    expect(fromMinorUnits(2999, "USD")).toBe(29.99);
    expect(fromMinorUnits(1500, "JPY")).toBe(1500);
  });
});

describe("ID photo specs (real @freedomscan/regions)", () => {
  it("puts the device's country first and respects the edition", () => {
    expect(idPhotoSpecs({ country: "tw" })[0]?.country).toBe("TW");
    expect(idPhotoSpecs({ edition: "cn" }).some((s) => s.country === "TW")).toBe(false);
    expect(idPhotoSpecs().length).toBeGreaterThan(10);
  });
});

describe("ID photo pipeline (real @freedomscan/imaging)", () => {
  it("crops to the spec's aspect ratio and returns checks", () => {
    const w = 600;
    const h = 800;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const inHead = ((x - w / 2) / 130) ** 2 + ((y - h * 0.36) / 170) ** 2 < 1;
        const inBody = y > h * 0.6 && Math.abs(x - w / 2) < 220;
        const v = inHead ? 150 : inBody ? 60 : 200;
        data[i] = v;
        data[i + 1] = inHead ? 110 : v;
        data[i + 2] = inHead ? 90 : v;
        data[i + 3] = 255;
      }
    }
    const img: RgbaImage = { width: w, height: h, data };
    const spec = idPhotoSpecs().find((s) => s.id === "schengen-visa") ?? idPhotoSpecs()[0]!;
    const { photo, checks } = makeIdPhoto(img, spec, spec.backgrounds[0]!);
    expect(photo.width / photo.height).toBeCloseTo(spec.widthMm / spec.heightMm, 1);
    expect(checks.length).toBeGreaterThan(0);
    for (const c of checks) expect(["pass", "warn", "unknown"]).toContain(c.status);
  });
});
