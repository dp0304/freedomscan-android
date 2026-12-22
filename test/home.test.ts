import { USE_CASE_CAMERA_MODE } from "@freedomscan/schema";
import { describe, expect, it } from "vitest";
import { buildHomeModel, buildUseProfile, homeSectionOrder, initialCameraMode } from "../src/lib/home.ts";

describe("use profile (§7.4)", () => {
  it("no uses → generic shortcuts and Document mode", () => {
    const p = buildUseProfile([]);
    expect(p.shortcuts).toEqual(["scan", "id_front_back", "extract_text", "compress_to_size"]);
    expect(p.cameraDefaultMode).toBe("document");
  });

  it("first selected use decides the camera mode; 4 shortcuts, the rest under More", () => {
    const p = buildUseProfile(["study", "household"]);
    expect(p.cameraDefaultMode).toBe(USE_CASE_CAMERA_MODE.study);
    expect(p.shortcuts).toHaveLength(4);
    expect(new Set([...p.shortcuts, ...p.moreShortcuts]).size).toBe(p.shortcuts.length + p.moreShortcuts.length);
  });

  it("a requested camera mode wins when valid", () => {
    const p = buildUseProfile(["work"]);
    expect(initialCameraMode(p, "receipt")).toBe("receipt");
    expect(initialCameraMode(p, "nonsense")).toBe(p.cameraDefaultMode);
  });
});

describe("home sections", () => {
  it("study + household → review, handouts, expiring, to-review, family, recent last", () => {
    expect(homeSectionOrder(["study", "household"])).toEqual([
      "review_today",
      "recent_handouts",
      "expiring",
      "to_review",
      "family_recent",
      "recent",
    ]);
  });

  it("drops empty sections but keeps Recent; expiring lists items within 90 days", () => {
    const today = new Date(2026, 11, 21);
    const sections = buildHomeModel({
      uses: ["household"],
      today,
      recent: [],
      toReview: [],
      mistakesDueToday: 0,
      activePackets: [],
      familyRecent: [],
      reminders: [
        { id: "r1", documentId: "a", title: "Passport", dueDate: "2027-03-01", documentType: "passport" },
        { id: "r2", documentId: "b", title: "Car insurance", dueDate: "2027-01-15" },
        { id: "r3", documentId: "c", title: "Far away", dueDate: "2029-01-01" },
      ],
    });
    const ids = sections.map((s) => s.id);
    expect(ids).toEqual(["expiring", "recent"]);
    const expiring = sections[0];
    expect(expiring?.id === "expiring" && expiring.items.map((i) => i.documentId)).toEqual(["b", "a"]);
  });
});
