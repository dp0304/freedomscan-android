import { describe, expect, it } from "vitest";
import { modeSpec, nextFlash, shouldSuggestRetake, topHint } from "../src/lib/camera.ts";
import { decodeJpeg, encodeJpeg, encodePngStored, jpegDimensions } from "../src/lib/codec/jpeg.ts";
import { loadRegionProfile, resolveRegionCode, storageOptions } from "../src/lib/region.ts";
import { localGenerateReminders, localNextFireDate, planNotifications } from "../src/lib/reminders.ts";
import { defaultSettings, parseSettings, shouldLock } from "../src/lib/settings.ts";
import { SessionStore, type SessionPage } from "../src/lib/session.ts";
import { shortcutTarget, TOOLS } from "../src/lib/tools.ts";

describe("jpeg codec (pure JS, Hermes-safe)", () => {
  it("round-trips and reads dimensions", () => {
    const data = new Uint8ClampedArray(32 * 24 * 4);
    for (let i = 0; i < data.length; i += 4) data.set([200, 100, 50, 255], i);
    const jpeg = encodeJpeg({ width: 32, height: 24, data }, 0.9);
    expect(jpegDimensions(jpeg)).toEqual({ width: 32, height: 24 });
    const back = decodeJpeg(jpeg);
    expect([back.width, back.height]).toEqual([32, 24]);
    expect(Math.abs((back.data[0] as number) - 200)).toBeLessThan(12);
    expect((globalThis as { Buffer?: unknown }).Buffer).toBeDefined(); // Node's own Buffer left alone
    const png = encodePngStored({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) });
    expect([...png.slice(1, 4)].map((c) => String.fromCharCode(c)).join("")).toBe("PNG");
  });
});

describe("region", () => {
  it("resolves EXPO_PUBLIC_REGION and lists storage per platform", () => {
    expect(resolveRegionCode(undefined)).toBe("intl-us");
    expect(resolveRegionCode("cn")).toBe("cn");
    expect(resolveRegionCode("bogus")).toBe("intl-us");
    const cn = loadRegionProfile("cn");
    expect(cn.legal.consentBeforeAnything).toBe(true);
    const android = storageOptions(loadRegionProfile("intl-us"), "android");
    expect(android.main.map((s) => s.kind)).not.toContain("icloud_drive");
    expect(storageOptions(loadRegionProfile("intl-us"), "ios").main.map((s) => s.kind)).toContain("icloud_drive");
  });
});

describe("camera helpers", () => {
  it("mode specs, hints and flash cycle", () => {
    expect(modeSpec("id_card").sides).toEqual(["front", "back"]);
    expect(modeSpec("receipt").defaultFilter).toBe("bw");
    expect(modeSpec("id_photo").guide).toBe("portrait");
    expect(topHint({ hints: ["too_dark", "blurry"] })?.key).toBe("m.camera.hint.blurry");
    expect(shouldSuggestRetake({ hints: ["blurry"] })).toBe(true);
    expect(nextFlash("auto")).not.toBe("auto");
  });
});

describe("reminders", () => {
  it("passport expiry → 9 and 6 months before, at 09:00", () => {
    const now = new Date(2026, 11, 21);
    const specs = localGenerateReminders({ type: "passport", fields: [{ key: "expiryDate", value: "2027-09-02", confidence: 1 }] }, now);
    expect(specs).toHaveLength(1);
    const fire = localNextFireDate(specs[0] as (typeof specs)[0], now);
    expect(fire?.getMonth()).toBe(2); // 2027-03-02 (6 months before; 9 months is already past)
    expect(fire?.getHours()).toBe(9);
    expect(localGenerateReminders({ type: "receipt", fields: [{ key: "returnBy", value: "2027-01-10", confidence: 1 }] }, now)[0]?.enabled).toBe(false);
    const plan = planNotifications(
      [
        { id: "x", documentId: "d", kind: "id_expiry", title: "ID", fieldKey: "expiryDate", dueDate: "2027-01-30", leadTimes: [{ days: 14 }], enabled: true, nextFireAt: null, notificationId: null },
        { id: "y", documentId: "d", kind: "return_by", title: "R", fieldKey: "returnBy", dueDate: "2027-01-30", leadTimes: [{ days: 1 }], enabled: false, nextFireAt: null, notificationId: null },
      ],
      now,
    );
    expect(plan.map((p) => p.reminderId)).toEqual(["x"]);
  });
});

describe("settings & app lock", () => {
  it("parses tolerantly and never skips CN consent", () => {
    expect(parseSettings("garbage", false)).toEqual(defaultSettings(false));
    const s = parseSettings({ theme: "dark", appLock: { enabled: true, timeoutSec: 60 }, locale: "xx" }, false);
    expect(s.theme).toBe("dark");
    expect(s.appLock).toEqual({ enabled: true, timeoutSec: 60 });
    expect(s.locale).toBe("system");
    const intl = defaultSettings(false);
    const cn = parseSettings({ ...intl, onboarding: { ...intl.onboarding, step: "done", consent: "not_required" } }, true);
    expect(cn.onboarding.step).toBe("consent");
  });

  it("locks after the timeout in the background", () => {
    const lock = { enabled: true, timeoutSec: 60 };
    expect(shouldLock(lock, { backgroundedAt: null, now: 0, unlocked: false })).toBe(true);
    expect(shouldLock(lock, { backgroundedAt: 0, now: 30_000, unlocked: true })).toBe(false);
    expect(shouldLock(lock, { backgroundedAt: 0, now: 61_000, unlocked: true })).toBe(true);
    expect(shouldLock({ enabled: false, timeoutSec: 0 }, { backgroundedAt: 0, now: 1e9, unlocked: false })).toBe(false);
  });
});

describe("capture session store & tools", () => {
  it("adds, moves and removes pages", () => {
    const store = new SessionStore();
    let calls = 0;
    store.subscribe(() => calls++);
    store.start({ id: "s", mode: "document", purpose: "library", source: "camera", startedAt: "now" });
    const p = (id: string) => ({ id, status: "ready" }) as SessionPage;
    store.addPage(p("a"));
    store.addPage(p("b"));
    store.addPage(p("c"));
    store.movePage("c", -5);
    expect(store.get()?.pages.map((x) => x.id)).toEqual(["c", "a", "b"]);
    store.removePage("a");
    expect(store.get()?.pages.map((x) => x.id)).toEqual(["c", "b"]);
    expect(calls).toBe(6);
  });

  it("every ready tool has a target and shortcuts map to tools or the camera", () => {
    expect(TOOLS.filter((t) => t.target.kind !== "soon").map((t) => t.id)).toEqual([
      "merge",
      "compressToSize",
      "imagesToPdf",
      "examClean",
      "bookScan",
      "idFrontBack",
      "idPhoto",
      "passport",
    ]);
    expect(shortcutTarget("scan_receipt", "document")).toEqual({ kind: "camera", mode: "receipt" });
    expect(shortcutTarget("scan", "exam_paper")).toEqual({ kind: "camera", mode: "exam_paper" });
  });
});
