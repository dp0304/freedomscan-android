import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Quad, RgbaImage } from "@freedomscan/imaging";

vi.mock("@freedomscan/imaging", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@freedomscan/imaging")>();
  return {
    ...actual,
    detectDocument: vi.fn(),
    assessQuality: vi.fn(),
    warpPerspective: vi.fn(),
    applyFilter: vi.fn(),
    resize: vi.fn(),
    rotate: vi.fn(),
    removeShadows: vi.fn(),
    enhanceWhiteboard: vi.fn(),
    fadeRuledLines: vi.fn(),
  };
});

const imaging = await import("@freedomscan/imaging");
const { analyzePage, renderPage, downscale } = await import("../src/lib/pipeline/capture.ts");

const img = (w: number, h: number, v = 128): RgbaImage => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(v) });
const notImplemented = (name: string) => () => {
  throw new Error(`@freedomscan/imaging: ${name} is not implemented yet`);
};

beforeEach(() => vi.resetAllMocks());

describe("capture pipeline", () => {
  it("uses the detected quad and quality report from @freedomscan/imaging", () => {
    const quad: Quad = [{ x: 10, y: 10 }, { x: 90, y: 12 }, { x: 88, y: 110 }, { x: 12, y: 108 }];
    vi.mocked(imaging.detectDocument).mockReturnValue({ quad, confidence: 0.9 });
    vi.mocked(imaging.assessQuality).mockReturnValue({ brightness: 120, sharpness: 300, glareRatio: 0, hints: [], suggestFlashOff: false });
    const a = analyzePage(img(100, 120), "receipt");
    expect(a.detected).toBe(true);
    expect(a.quad).toEqual(quad);
    expect(a.confidence).toBe(0.9);
  });

  it("falls back to the whole frame when detection is missing or nonsense", () => {
    vi.mocked(imaging.detectDocument).mockImplementation(notImplemented("detectDocument"));
    vi.mocked(imaging.assessQuality).mockImplementation(notImplemented("assessQuality"));
    const a = analyzePage(img(100, 120), "document");
    expect(a.detected).toBe(false);
    expect(a.quad).toEqual([{ x: 0, y: 0 }, { x: 99, y: 0 }, { x: 99, y: 119 }, { x: 0, y: 119 }]);
    expect(a.quality).toBeNull();

    // A self-intersecting quad is rejected.
    vi.mocked(imaging.detectDocument).mockReturnValue({ quad: [{ x: 0, y: 0 }, { x: 100, y: 120 }, { x: 100, y: 0 }, { x: 0, y: 120 }], confidence: 0.8 });
    expect(analyzePage(img(100, 120), "document").detected).toBe(false);
  });

  it("render: warp → filter (library), or local crop + filter when the library is missing", () => {
    const warped = img(50, 60, 10);
    const filtered = img(50, 60, 20);
    vi.mocked(imaging.warpPerspective).mockReturnValue(warped);
    vi.mocked(imaging.applyFilter).mockReturnValue(filtered);
    const quad: Quad = [{ x: 10, y: 10 }, { x: 60, y: 10 }, { x: 60, y: 70 }, { x: 10, y: 70 }];
    expect(renderPage(img(100, 120), { quad, filter: "bw", mode: "document", rotation: 0 })).toBe(filtered);
    expect(imaging.applyFilter).toHaveBeenCalledWith(warped, "bw");

    vi.mocked(imaging.warpPerspective).mockImplementation(notImplemented("warpPerspective"));
    vi.mocked(imaging.applyFilter).mockImplementation(notImplemented("applyFilter"));
    vi.mocked(imaging.rotate).mockImplementation(notImplemented("rotate"));
    const out = renderPage(img(100, 120), { quad, filter: "grayscale", mode: "document", rotation: 90 });
    expect([out.width, out.height]).toEqual([60, 50]); // cropped 50×60, rotated
  });

  it("downscale falls back to bilinear resize", () => {
    vi.mocked(imaging.resize).mockImplementation(notImplemented("resize"));
    const out = downscale(img(400, 200), 100);
    expect([out.width, out.height]).toEqual([100, 50]);
  });
});
