/**
 * App i18n: @freedomscan/i18n (shared catalog, 10 locales) + the app's own `m.*` catalog.
 * Lookup: `m.*` → app catalog; other keys → shared library, then the local fallback copy of the
 * shared terms, then a humanized key. Locales other than en / zh-Hant / zh-Hans use English for
 * app strings.
 */
import {
  createTranslator,
  formatBytes,
  formatDate,
  formatMoney,
  formatNumber,
  formatRelativeDays,
  localeName,
  negotiateLocale,
  type Translator,
} from "@freedomscan/i18n";
import type { CaptureMode, DefaultFolderKey, DocumentType, Locale, Shortcut, StorageKind, UseCase } from "@freedomscan/schema";
import { withFallback } from "../safe.ts";
import { daysBetween, parseIsoDate } from "../time.ts";
import { APP_CATALOG, type AppKey } from "./app-catalog.ts";
import {
  formatMessage,
  localFormatBytes,
  localFormatDate,
  localFormatMoney,
  localFormatMonth,
  localFormatNumber,
  type Params,
} from "./format.ts";
import { SHARED_FALLBACK, type Row } from "./shared-fallback.ts";

export type { AppKey, Params };

export const UI_LOCALES: readonly Locale[] = ["en", "zh-Hant", "zh-Hans", "ja", "ko", "es", "pt", "fr", "de", "it"];

const ENDONYMS: Record<Locale, string> = {
  en: "English",
  "zh-Hant": "繁體中文",
  "zh-Hans": "简体中文",
  ja: "日本語",
  ko: "한국어",
  es: "Español",
  pt: "Português",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
};

const COLUMN: Partial<Record<Locale, 0 | 1 | 2>> = { en: 0, "zh-Hant": 1, "zh-Hans": 2 };
const rowText = (row: Row, locale: Locale): string => row[COLUMN[locale] ?? 0];

function humanize(key: string): string {
  const last = key.split(".").pop() ?? key;
  const words = last.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function isAppKey(key: string): key is AppKey {
  return Object.hasOwn(APP_CATALOG, key);
}

export interface AppI18n {
  readonly locale: Locale;
  /** True when the shared catalog of @freedomscan/i18n is in use (false = local fallback). */
  readonly usingSharedCatalog: boolean;
  t(key: AppKey | (string & {}), params?: Params): string;
  has(key: string): boolean;
  docType(type: DocumentType): string;
  field(key: string, type?: DocumentType): string;
  folder(key: DefaultFolderKey, year?: number): string;
  mode(mode: CaptureMode): string;
  use(use: UseCase): string;
  shortcut(s: Shortcut): string;
  storage(kind: StorageKind): string;
  date(d: string | Date, style?: "short" | "medium" | "long"): string;
  month(d: string | Date): string;
  money(amount: number, currency: string): string;
  bytes(n: number): string;
  number(n: number, opts?: Intl.NumberFormatOptions): string;
  /** "in 25 days" / "還有 25 天" / "3 days ago". */
  relativeDays(target: string | Date, now?: Date): string;
  localeName(locale: Locale): string;
}

export function createAppI18n(locale: Locale): AppI18n {
  const lib: Translator | null = withFallback("i18n.createTranslator", () => createTranslator(locale), () => null);

  const sharedText = (key: string, params?: Params): string | null => {
    if (lib) {
      const v = withFallback("i18n.t", () => (lib.has(key) ? lib.t(key, params) : null), () => null);
      if (v !== null) return v;
    }
    const row = SHARED_FALLBACK[key];
    return row ? formatMessage(rowText(row, locale), params, locale) : null;
  };

  const t = (key: string, params?: Params): string => {
    if (isAppKey(key)) return formatMessage(rowText(APP_CATALOG[key], locale), params, locale);
    return sharedText(key, params) ?? humanize(key);
  };

  const has = (key: string): boolean =>
    isAppKey(key) || Object.hasOwn(SHARED_FALLBACK, key) || (lib ? withFallback("i18n.has", () => lib.has(key), () => false) : false);

  const toDate = (d: string | Date): Date => (d instanceof Date ? d : (parseIsoDate(d) ?? new Date(d)));

  return {
    locale,
    usingSharedCatalog: lib !== null,
    t,
    has,
    docType: (type) => t(`docType.${type}`),
    field: (key, type) => (type && has(`field.${type}.${key}`) ? t(`field.${type}.${key}`) : t(`field.${key}`)),
    folder: (key, year) => (key === "tax_year" ? String(year ?? new Date().getFullYear()) : t(`folder.${key}`, { year: year ?? "" })),
    mode: (mode) => t(`mode.${mode}`),
    use: (use) => t(`use.${use}`),
    shortcut: (s) => t(`shortcut.${s}`),
    storage: (kind) => t(`storage.${kind}`),
    date: (d, style = "medium") =>
      withFallback("i18n.formatDate", () => formatDate(d, locale, { style }), () => localFormatDate(d, locale, style)),
    month: (d) => localFormatMonth(d, locale),
    money: (amount, currency) =>
      withFallback("i18n.formatMoney", () => formatMoney(amount, currency, locale), () => localFormatMoney(amount, currency, locale)),
    bytes: (n) => withFallback("i18n.formatBytes", () => formatBytes(n, locale), () => localFormatBytes(n, locale)),
    number: (n, opts) =>
      withFallback("i18n.formatNumber", () => formatNumber(n, locale, opts), () => localFormatNumber(n, locale, opts)),
    relativeDays: (target, now = new Date()) =>
      withFallback(
        "i18n.formatRelativeDays",
        () => formatRelativeDays(target, locale, now),
        () => {
          const days = daysBetween(now, toDate(target));
          return days >= 0 ? t("m.common.inDays", { count: days }) : t("m.common.daysAgo", { count: -days });
        },
      ),
    localeName: (l) => withFallback("i18n.localeName", () => localeName(l), () => ENDONYMS[l]),
  };
}

/** Device locale tags (expo-localization) → best UI locale. zh-TW / zh-HK / zh-Hant → zh-Hant. */
export function localNegotiateLocale(requested: readonly string[], available: readonly Locale[] = UI_LOCALES): Locale {
  for (const raw of requested) {
    const tag = raw.replace(/_/g, "-");
    const lower = tag.toLowerCase();
    if (lower.startsWith("zh")) {
      const hant = /-hant\b/.test(lower) || /-(tw|hk|mo)\b/.test(lower);
      const want: Locale = hant ? "zh-Hant" : "zh-Hans";
      if (available.includes(want)) return want;
      const other: Locale = hant ? "zh-Hans" : "zh-Hant";
      if (available.includes(other)) return other;
      continue;
    }
    const lang = lower.split("-")[0] as Locale;
    if (available.includes(lang)) return lang;
  }
  return available[0] ?? "en";
}

export function negotiateAppLocale(requested: readonly string[], available: readonly Locale[] = UI_LOCALES): Locale {
  return withFallback(
    "i18n.negotiateLocale",
    () => {
      const l = negotiateLocale(requested, available);
      return available.includes(l) ? l : localNegotiateLocale(requested, available);
    },
    () => localNegotiateLocale(requested, available),
  );
}
