import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_CATALOG } from "../src/lib/i18n/app-catalog.ts";
import { formatMessage, messageArgs, pluralCategory } from "../src/lib/i18n/format.ts";
import { createAppI18n, localNegotiateLocale } from "../src/lib/i18n/index.ts";
import { SHARED_FALLBACK } from "../src/lib/i18n/shared-fallback.ts";

describe("ICU-lite formatting", () => {
  it("interpolates, pluralizes and selects", () => {
    expect(formatMessage("Hi {name}", { name: "Anna" }, "en")).toBe("Hi Anna");
    const msg = "{count, plural, =0 {none} one {# page} other {# pages}}";
    expect(formatMessage(msg, { count: 0 }, "en")).toBe("none");
    expect(formatMessage(msg, { count: 1 }, "en")).toBe("1 page");
    expect(formatMessage(msg, { count: 3 }, "en")).toBe("3 pages");
    expect(formatMessage("{count, plural, one {# day} other {# days}}", { count: 1 }, "zh-Hant")).toBe("1 days");
    expect(formatMessage("{k, select, a {A {n}} other {O}}", { k: "a", n: 2 }, "en")).toBe("A 2");
    expect(pluralCategory(0, "fr")).toBe("one");
  });
});

describe("app i18n", () => {
  it("app strings exist in en, zh-Hant and zh-Hans with the same placeholders", () => {
    const placeholders = (s: string) => messageArgs(s).join(",");
    for (const [key, row] of Object.entries({ ...APP_CATALOG, ...SHARED_FALLBACK })) {
      expect(row.every((s) => s.length > 0), key).toBe(true);
      expect(placeholders(row[1]), key).toBe(placeholders(row[0]));
      expect(placeholders(row[2]), key).toBe(placeholders(row[0]));
    }
  });

  it("translates with fallbacks (zh-Hant, then en for other locales)", () => {
    const zh = createAppI18n("zh-Hant");
    expect(zh.t("m.review.discard.confirm")).toBe("放棄");
    expect(zh.t("status.willSaveTo", { path: "這台設備 › 自由掃描 › 財務" })).toContain("財務");
    expect(zh.folder("finance_receipts")).toBe("收據");
    expect(zh.folder("tax_year", 2026)).toBe("2026");
    expect(createAppI18n("de").t("m.lock.unlock")).toBe("Unlock");
    expect(createAppI18n("en").t("no.such.key_here")).toBe("Key here");
    expect(createAppI18n("en").relativeDays("2026-12-31", new Date(2026, 11, 21))).toMatch(/10/);
  });

  it("negotiates device locales", () => {
    expect(localNegotiateLocale(["zh-TW"])).toBe("zh-Hant");
    expect(localNegotiateLocale(["zh-Hant-HK"])).toBe("zh-Hant");
    expect(localNegotiateLocale(["zh-CN"])).toBe("zh-Hans");
    expect(localNegotiateLocale(["sv-SE", "de-DE"])).toBe("de");
    expect(localNegotiateLocale(["sv-SE"])).toBe("en");
    expect(localNegotiateLocale(["en-US"], ["zh-Hans", "en"])).toBe("en");
  });

  it("every literal t(\"…\") key used by the app exists", () => {
    const root = join(__dirname, "..");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(name)) files.push(p);
      }
    };
    walk(join(root, "app"));
    walk(join(root, "src"));
    const missing: string[] = [];
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(/\bt\(\s*"([a-zA-Z][\w.]*)"/g)) {
        const key = m[1] as string;
        if (!(key in APP_CATALOG) && !(key in SHARED_FALLBACK)) missing.push(`${key} (${f.slice(root.length + 1)})`);
      }
    }
    expect(missing).toEqual([]);
  });
});
