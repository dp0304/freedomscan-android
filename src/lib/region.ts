/**
 * Region / edition (§4). The build-time env `EXPO_PUBLIC_REGION` (intl-us default, intl-eu, cn)
 * selects the region profile from @freedomscan/regions. Everything edition-specific in the app
 * (consent-first onboarding, storage options, login methods, prices, locales) reads this profile.
 *
 * `fallbackRegionProfile` mirrors the design doc tables (§4.1, §8.1, §10) and is used only while
 * @freedomscan/regions is not implemented yet.
 */
import { editionOf, RegionCode, type Locale, type StorageKind } from "@freedomscan/schema";
import { getRegionProfile, type RegionProfile, type StorageProviderInfo } from "@freedomscan/regions";
import { withFallback } from "./safe.ts";

export type { RegionProfile, StorageProviderInfo };

export const DEFAULT_REGION: RegionCode = "intl-us";

/** `EXPO_PUBLIC_REGION` → RegionCode. Unknown / empty → intl-us. Accepts "us", "eu", "intl" shorthands. */
export function resolveRegionCode(raw: string | null | undefined): RegionCode {
  const v = (raw ?? "").trim().toLowerCase();
  const aliases: Record<string, RegionCode> = { us: "intl-us", intl: "intl-us", eu: "intl-eu", china: "cn", "zh-cn": "cn" };
  const candidate = aliases[v] ?? v;
  const parsed = RegionCode.safeParse(candidate);
  return parsed.success ? parsed.data : DEFAULT_REGION;
}

export function loadRegionProfile(code: RegionCode): RegionProfile {
  return withFallback(
    "regions.getRegionProfile",
    () => getRegionProfile(code),
    () => fallbackRegionProfile(code),
  );
}

export type DevicePlatform = "ios" | "android" | "web";

export interface StorageOptionGroups {
  main: StorageProviderInfo[];
  advanced: StorageProviderInfo[];
}

/**
 * Storage cards for onboarding (§8.1, §13.2) and Me › Storage (§13.10), in profile order.
 * Apple-only providers (iCloud) are hidden on Android. Nothing is preselected (decision #3).
 */
export function storageOptions(profile: RegionProfile, platform: DevicePlatform): StorageOptionGroups {
  const visible = profile.storage.filter((s) => !(s.appleOnly && platform !== "ios"));
  return { main: visible.filter((s) => !s.advanced), advanced: visible.filter((s) => s.advanced) };
}

/** Storage that works without an account (§8.20): intl = device + own drives; cn = device only. */
export function storageNeedsAccount(profile: RegionProfile, kind: StorageKind): boolean {
  return !profile.accountOptionalStorage.includes(kind);
}

/** Locales offered in the language picker for this edition (cn: zh-Hans + en, §4.1). */
export function availableLocales(profile: RegionProfile): Locale[] {
  return profile.locales.length > 0 ? profile.locales : ["en"];
}

// ---------------------------------------------------------------------------
// Fallback profile (design doc §4.1, §8.1 storage tables, §10 prices)
// ---------------------------------------------------------------------------

const INTL_LOCALES: Locale[] = ["en", "zh-Hans", "zh-Hant", "ja", "ko", "es", "pt", "fr", "de", "it"];

const intlStorage: StorageProviderInfo[] = [
  { kind: "device", name: "This device", visibilityKey: "storage.visibility.only_you", web: "no", remoteAi: "no", auth: "none" },
  {
    kind: "freedomscan_cloud",
    name: "Freedomscan Cloud",
    visibilityKey: "storage.visibility.you_and_us_encrypted",
    web: "yes",
    remoteAi: "yes",
    auth: "account",
  },
  {
    kind: "google_drive",
    name: "Google Drive",
    visibilityKey: "storage.visibility.you_and_google",
    web: "yes",
    remoteAi: "needs_remote_access",
    auth: "oauth",
    notes: "drive.file scope only (§8.9.4)",
  },
  {
    kind: "icloud_drive",
    name: "iCloud Drive",
    visibilityKey: "storage.visibility.you_and_apple",
    web: "no",
    remoteAi: "no",
    appleOnly: true,
    auth: "none",
  },
  {
    kind: "dropbox",
    name: "Dropbox",
    visibilityKey: "storage.visibility.you_and_dropbox",
    web: "yes",
    remoteAi: "needs_remote_access",
    auth: "oauth",
  },
  {
    kind: "onedrive",
    name: "OneDrive",
    visibilityKey: "storage.visibility.you_and_microsoft",
    web: "yes",
    remoteAi: "needs_remote_access",
    auth: "oauth",
  },
  {
    kind: "webdav",
    name: "NAS / WebDAV",
    visibilityKey: "storage.visibility.only_you",
    web: "self_host_only",
    remoteAi: "self_host_only",
    advanced: true,
    auth: "credentials",
  },
  {
    kind: "s3",
    name: "S3-compatible",
    visibilityKey: "storage.visibility.only_you",
    web: "self_host_only",
    remoteAi: "self_host_only",
    advanced: true,
    auth: "credentials",
  },
  {
    kind: "self_hosted",
    name: "Self-hosted server",
    visibilityKey: "storage.visibility.only_you",
    web: "yes",
    remoteAi: "yes",
    advanced: true,
    auth: "account",
  },
];

const cnStorage: StorageProviderInfo[] = [
  { kind: "device", name: "本机", visibilityKey: "storage.visibility.only_you", web: "no", remoteAi: "no", auth: "none" },
  {
    kind: "freedomscan_cloud",
    name: "自由扫描云",
    visibilityKey: "storage.visibility.you_and_us_encrypted",
    web: "yes",
    remoteAi: "yes",
    auth: "account",
  },
  {
    kind: "baidu_netdisk",
    name: "百度网盘",
    visibilityKey: "storage.visibility.you_and_baidu",
    web: "needs_remote_access",
    remoteAi: "needs_remote_access",
    auth: "oauth",
  },
  {
    kind: "aliyun_drive",
    name: "阿里云盘",
    visibilityKey: "storage.visibility.you_and_alibaba",
    web: "needs_remote_access",
    remoteAi: "needs_remote_access",
    auth: "oauth",
  },
  {
    kind: "jianguoyun",
    name: "坚果云",
    visibilityKey: "storage.visibility.you_and_nutstore",
    web: "needs_remote_access",
    remoteAi: "needs_remote_access",
    auth: "credentials",
  },
  {
    kind: "icloud_drive",
    name: "iCloud",
    visibilityKey: "storage.visibility.you_and_apple_gcbd",
    web: "no",
    remoteAi: "no",
    appleOnly: true,
    auth: "none",
  },
  {
    kind: "webdav",
    name: "NAS / WebDAV",
    visibilityKey: "storage.visibility.only_you",
    web: "self_host_only",
    remoteAi: "self_host_only",
    advanced: true,
    auth: "credentials",
  },
  {
    kind: "self_hosted",
    name: "自建服务器",
    visibilityKey: "storage.visibility.only_you",
    web: "yes",
    remoteAi: "yes",
    advanced: true,
    auth: "account",
  },
];

export function fallbackRegionProfile(code: RegionCode): RegionProfile {
  const edition = editionOf(code);
  const brand = { latin: "Freedomscan", zhHant: "自由掃描", zhHans: "自由扫描" };
  if (edition === "cn") {
    return {
      code,
      edition,
      brand,
      locales: ["zh-Hans", "en"],
      defaultLocale: "zh-Hans",
      loginMethods: ["phone_sms", "wechat", "apple"],
      accountOptionalStorage: ["device"],
      paymentMethods: ["app_store", "wechat_pay", "alipay", "huawei"],
      storage: cnStorage,
      ai: { providers: [], defaultOrder: [], onDevice: "check_at_launch" },
      plans: [
        { plan: "free", currency: "CNY", monthly: 0, yearly: 0 },
        { plan: "plus", currency: "CNY", monthly: 1000, yearly: 8800 },
        { plan: "family", currency: "CNY", monthly: null, yearly: 16800 },
      ],
      aiTopUp: { pages: 500, price: 2500, currency: "CNY" },
      share: { extractionCodeByDefault: true, contentModeration: true, defaultExpiryDays: 7, reportAbuse: true },
      inbox: { verification: "phone", contentModeration: true },
      legal: {
        consentBeforeAnything: true,
        separateSensitiveConsent: true,
        autoRenewNoticeDays: 5,
        minAgeWithoutGuardian: 14,
        privacyPolicyUrl: "https://freedomscan.cn/privacy",
        termsUrl: "https://freedomscan.cn/terms",
      },
      domains: {
        app: "https://app.freedomscan.cn",
        tools: "https://freedomscan.cn",
        share: "https://s.freedomscan.cn",
        api: "https://api.freedomscan.cn",
      },
      dataResidency: "cn",
    };
  }
  const eu = code === "intl-eu";
  return {
    code,
    edition,
    brand,
    locales: INTL_LOCALES,
    defaultLocale: "en",
    loginMethods: ["apple", "google", "email_link", "passkey"],
    accountOptionalStorage: ["device", "google_drive", "icloud_drive", "dropbox", "onedrive", "webdav", "s3"],
    paymentMethods: ["app_store", "google_play", "card"],
    storage: intlStorage,
    ai: { providers: [], defaultOrder: [], onDevice: true },
    plans: [
      { plan: "free", currency: eu ? "EUR" : "USD", monthly: 0, yearly: 0 },
      { plan: "plus", currency: eu ? "EUR" : "USD", monthly: 299, yearly: 2499 },
      { plan: "family", currency: eu ? "EUR" : "USD", monthly: null, yearly: 4999 },
    ],
    aiTopUp: { pages: 500, price: 399, currency: eu ? "EUR" : "USD" },
    share: { extractionCodeByDefault: false, contentModeration: false, defaultExpiryDays: 7, reportAbuse: true },
    inbox: { verification: "email", contentModeration: false },
    legal: {
      consentBeforeAnything: false,
      separateSensitiveConsent: false,
      autoRenewNoticeDays: null,
      minAgeWithoutGuardian: "local_digital_consent_age",
      privacyPolicyUrl: "https://freedomscan.app/privacy",
      termsUrl: "https://freedomscan.app/terms",
    },
    domains: {
      app: "https://app.freedomscan.app",
      tools: "https://freedomscan.app",
      share: "https://s.freedomscan.app",
      api: eu ? "https://eu.api.freedomscan.app" : "https://api.freedomscan.app",
    },
    dataResidency: eu ? "eu" : "us",
  };
}
