/**
 * Persisted app settings (JSON in `.freedomscan/settings/app.json` on device). Parsing is
 * tolerant: unknown or broken values fall back to defaults so an old file never blocks start-up.
 */
import { LOCALES, StorageKind, UseCase, type Locale } from "@freedomscan/schema";
import { initialOnboarding, type OnboardingState, type OnboardingStep } from "./onboarding.ts";

export type ThemePref = "system" | "light" | "dark";
export type AfterCapture = "review" | "save";

export interface AppSettings {
  version: 1;
  onboarding: OnboardingState;
  locale: "system" | Locale;
  theme: ThemePref;
  afterCapture: AfterCapture;
  appLock: { enabled: boolean; timeoutSec: number };
  writeSidecars: boolean;
  /** Fill fields from sample text while no on-device OCR engine is connected (demo). */
  sampleOcr: boolean;
  notifications: { asked: boolean; granted: boolean };
  firstDocumentSavedAt: string | null;
  /** Fixed when the library is first created, so changing the UI language never moves it. */
  libraryRootName: string | null;
  /** Cloud sync target (null = this device only, the default). Credentials live in the keychain. */
  sync: SyncSettings | null;
}

export interface SyncSettings {
  targetId: string;
  kind: StorageKind;
  /** Library folder inside the provider, e.g. "/Freedomscan". */
  rootPath: string;
  accountLabel: string;
  connectedAt: string;
  lastSyncAt: string | null;
  /** Existing documents were queued for the first upload. */
  adopted: boolean;
}

export const APP_LOCK_TIMEOUTS = [0, 60, 300] as const;

export function defaultSettings(requiresConsent: boolean): AppSettings {
  return {
    version: 1,
    onboarding: initialOnboarding({ requiresConsent }),
    locale: "system",
    theme: "system",
    afterCapture: "review",
    appLock: { enabled: false, timeoutSec: 0 },
    writeSidecars: false,
    sampleOcr: false,
    notifications: { asked: false, granted: false },
    firstDocumentSavedAt: null,
    libraryRootName: null,
    sync: null,
  };
}

const STEPS: OnboardingStep[] = ["consent", "welcome", "uses", "storage", "camera", "firstScan", "done"];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

function parseOnboarding(raw: unknown, fallback: OnboardingState): OnboardingState {
  if (!isObj(raw)) return fallback;
  const step = STEPS.includes(raw.step as OnboardingStep) ? (raw.step as OnboardingStep) : fallback.step;
  const consent = raw.consent;
  const storage = StorageKind.safeParse(raw.storage);
  const camera = raw.camera === "granted" || raw.camera === "denied" ? raw.camera : "unknown";
  return {
    ...fallback,
    step,
    history: Array.isArray(raw.history) ? (raw.history.filter((s) => STEPS.includes(s as OnboardingStep)) as OnboardingStep[]) : [],
    requiresConsent: bool(raw.requiresConsent, fallback.requiresConsent),
    consent:
      consent === "agreed" || consent === "declined" || consent === "not_required" ? consent : fallback.consent,
    consentAt: str(raw.consentAt),
    basicMode: bool(raw.basicMode, false),
    uses: Array.isArray(raw.uses) ? raw.uses.filter((u): u is UseCase => UseCase.safeParse(u).success) : [],
    usesSkipped: bool(raw.usesSkipped, false),
    storage: storage.success ? storage.data : null,
    storageChosenLater: bool(raw.storageChosenLater, false),
    camera,
    firstDocumentSaved: bool(raw.firstDocumentSaved, false),
  };
}

export function parseSettings(raw: unknown, requiresConsent: boolean): AppSettings {
  const d = defaultSettings(requiresConsent);
  if (!isObj(raw)) return d;
  const locale = raw.locale === "system" || LOCALES.includes(raw.locale as Locale) ? (raw.locale as AppSettings["locale"]) : d.locale;
  const theme = raw.theme === "light" || raw.theme === "dark" || raw.theme === "system" ? raw.theme : d.theme;
  const lock = isObj(raw.appLock) ? raw.appLock : {};
  const timeout = Number(lock.timeoutSec);
  const notif = isObj(raw.notifications) ? raw.notifications : {};
  const onboarding = parseOnboarding(raw.onboarding, d.onboarding);
  // A CN build must never skip consent because of a settings file from another edition.
  if (requiresConsent && onboarding.consent === "not_required") {
    return { ...d, locale, theme };
  }
  return {
    version: 1,
    onboarding,
    locale,
    theme,
    afterCapture: raw.afterCapture === "save" ? "save" : "review",
    appLock: {
      enabled: bool(lock.enabled, false),
      timeoutSec: (APP_LOCK_TIMEOUTS as readonly number[]).includes(timeout) ? timeout : 0,
    },
    writeSidecars: bool(raw.writeSidecars, false),
    sampleOcr: bool(raw.sampleOcr, false),
    notifications: { asked: bool(notif.asked, false), granted: bool(notif.granted, false) },
    firstDocumentSavedAt: str(raw.firstDocumentSavedAt),
    libraryRootName: str(raw.libraryRootName),
    sync: parseSync(raw.sync),
  };
}

function parseSync(raw: unknown): SyncSettings | null {
  if (!isObj(raw)) return null;
  const kind = StorageKind.safeParse(raw.kind);
  const targetId = str(raw.targetId);
  const rootPath = str(raw.rootPath);
  if (!kind.success || kind.data === "device" || !targetId || !rootPath) return null;
  return {
    targetId,
    kind: kind.data,
    rootPath,
    accountLabel: str(raw.accountLabel) ?? "",
    connectedAt: str(raw.connectedAt) ?? new Date(0).toISOString(),
    lastSyncAt: str(raw.lastSyncAt),
    adopted: bool(raw.adopted, false),
  };
}

/** App lock (§9): lock again when the app was in the background longer than the timeout. */
export function shouldLock(
  lock: AppSettings["appLock"],
  state: { backgroundedAt: number | null; now: number; unlocked: boolean },
): boolean {
  if (!lock.enabled) return false;
  if (!state.unlocked) return true;
  if (state.backgroundedAt === null) return false;
  return state.now - state.backgroundedAt >= lock.timeoutSec * 1000;
}
