/**
 * App state: settings, region profile, i18n, the on-device library and theme.
 * CN edition: nothing is opened or requested before the consent step (§8.1 step 0).
 */
import type { RegionProfile } from "@freedomscan/regions";
import type { Locale, RegionCode, UseProfile } from "@freedomscan/schema";
import { getLocales } from "expo-localization";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppState as RNAppState, useColorScheme } from "react-native";
import { buildUseProfile } from "../lib/home.ts";
import { createAppI18n, negotiateAppLocale, type AppI18n } from "../lib/i18n/index.ts";
import { libraryPdfApi, purgeExpiredTrash, rebuildPendingPdfs, type DocumentDeps } from "../lib/library/documents.ts";
import { libraryRootName } from "../lib/library/files.ts";
import { ensureDefaultFolders, type FolderNamer } from "../lib/library/folders.ts";
import type { LibraryRepository } from "../lib/library/types.ts";
import { onboardingReducer, type OnboardingEvent, type OnboardingState } from "../lib/onboarding.ts";
import { availableLocales, loadRegionProfile, resolveRegionCode } from "../lib/region.ts";
import { planNotifications } from "../lib/reminders.ts";
import { sessionStore } from "../lib/session.ts";
import { defaultSettings, parseSettings, shouldLock, type AppSettings } from "../lib/settings.ts";
import { openLibrary, type Library } from "../native/library.ts";
import { syncController, type SyncStatus } from "../native/sync.ts";
import {
  authenticate,
  cancelAllNotifications,
  readSettingsJson,
  scheduleNotification,
  setupNotifications,
  writeSettingsJson,
} from "../native/platform.ts";
import { setCjkText } from "../ui/kit.tsx";
import { colorsFor, ThemeContext, type Scheme } from "../ui/theme.ts";

export interface AppContextValue {
  settings: AppSettings;
  update(fn: (s: AppSettings) => AppSettings): void;
  onboard(e: OnboardingEvent): void;
  i18n: AppI18n;
  t: AppI18n["t"];
  locale: Locale;
  region: RegionCode;
  profile: RegionProfile;
  library: Library | null;
  deps: DocumentDeps | null;
  namer: FolderNamer;
  useProfile: UseProfile;
  /** Increments after library changes; lists re-query on change. */
  version: number;
  refresh(): void;
  scheme: Scheme;
  locked: boolean;
  unlock(): Promise<void>;
  syncReminders(): Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const v = useContext(AppContext);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(syncController.subscribe, syncController.get);
}

export function useSession() {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
}

/** Library access is allowed once CN consent was answered (agree or basic mode). */
export function libraryAllowed(o: OnboardingState): boolean {
  return !o.requiresConsent || o.consent !== null;
}

const region = resolveRegionCode(process.env.EXPO_PUBLIC_REGION);
const profile = loadRegionProfile(region);

export function AppProvider({ children, splash }: { children: ReactNode; splash: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [library, setLibrary] = useState<Library | null>(null);
  const [version, setVersion] = useState(0);
  const [locked, setLocked] = useState(false);
  const backgroundedAt = useRef<number | null>(null);
  const systemScheme = useColorScheme();

  useEffect(() => {
    void (async () => {
      const loaded = parseSettings(await readSettingsJson(), profile.legal.consentBeforeAnything);
      setSettings(loaded);
      setLocked(loaded.appLock.enabled);
    })();
  }, []);

  const update = useCallback((fn: (s: AppSettings) => AppSettings) => {
    setSettings((prev) => {
      const next = fn(prev ?? defaultSettings(profile.legal.consentBeforeAnything));
      void writeSettingsJson(next).catch(() => undefined);
      return next;
    });
  }, []);

  const locale: Locale = useMemo(() => {
    const available = availableLocales(profile);
    if (settings && settings.locale !== "system" && available.includes(settings.locale)) return settings.locale;
    return negotiateAppLocale(
      getLocales().map((l) => l.languageTag),
      available,
    );
  }, [settings?.locale]);
  const i18n = useMemo(() => createAppI18n(locale), [locale]);
  useEffect(() => setCjkText(locale.startsWith("zh") || locale === "ja" || locale === "ko"), [locale]);
  const namer: FolderNamer = useMemo(() => ({ folder: (key) => i18n.folder(key) }), [i18n]);

  const allowed = settings ? libraryAllowed(settings.onboarding) : false;
  const rootName = settings?.libraryRootName ?? libraryRootName(locale, profile.brand);

  // Open the library once allowed; the root folder name is fixed on first open.
  useEffect(() => {
    if (!settings || !allowed || library) return;
    if (!settings.libraryRootName) update((s) => ({ ...s, libraryRootName: rootName }));
    void openLibrary(rootName, locale).then(setLibrary);
  }, [allowed, settings === null]);

  const deps: DocumentDeps | null = useMemo(
    () =>
      library
        ? { repo: library.repo, files: library.files, pdf: libraryPdfApi, writeSidecars: settings?.writeSidecars ?? false, reminderTitle: (_s, m) => m.title }
        : null,
    [library, settings?.writeSidecars],
  );

  // Default folders for the chosen uses (§7.3), created in the current UI language.
  const uses = settings?.onboarding.uses ?? [];
  const usesKey = uses.join(",");
  const pastUses = settings ? !["consent", "welcome", "uses"].includes(settings.onboarding.step) : false;
  useEffect(() => {
    if (!library || !pastUses) return;
    void ensureDefaultFolders(library.repo, library.files, uses, namer, { year: new Date().getFullYear() })
      .then(() => setVersion((v) => v + 1))
      .catch(() => undefined);
  }, [library, usesKey, pastUses]);

  // Maintenance: build PDFs that were waiting for the pdf library; empty old trash.
  useEffect(() => {
    if (!deps) return;
    void (async () => {
      try {
        const r = await rebuildPendingPdfs(deps);
        const purged = await purgeExpiredTrash(deps);
        if (r.rebuilt > 0 || purged > 0) setVersion((v) => v + 1);
      } catch {
        // keep going; diagnostics are in Settings
      }
    })();
  }, [deps]);

  const syncReminders = useCallback(async () => {
    if (!library || !settings?.notifications.granted) return;
    await syncNotificationSchedule(library.repo, i18n);
  }, [library, settings?.notifications.granted, i18n]);

  useEffect(() => {
    setupNotifications();
  }, []);

  // Cloud sync (§8.9): only when the user connected a target; the device stays the default.
  const syncTarget = settings?.sync ?? null;
  useEffect(() => {
    if (!library || !syncTarget) {
      syncController.configure(null);
      return;
    }
    syncController.configure({
      target: syncTarget,
      library,
      region,
      locale,
      onPassDone: (t) => {
        update((s) => (s.sync?.targetId === t.targetId ? { ...s, sync: { ...s.sync, lastSyncAt: t.lastSyncAt, adopted: true } } : s));
        setVersion((v) => v + 1);
      },
    });
  }, [library, syncTarget?.targetId, syncTarget?.adopted, locale]);
  useEffect(() => {
    if (!library || !syncTarget) return;
    void syncController.syncNow();
    const sub = RNAppState.addEventListener("change", (state) => {
      if (state === "active") void syncController.syncNow();
    });
    return () => sub.remove();
  }, [library, syncTarget?.targetId]);

  // App lock: lock again after the timeout in the background.
  useEffect(() => {
    const sub = RNAppState.addEventListener("change", (state) => {
      if (state === "background") backgroundedAt.current = Date.now();
      if (state === "active" && settings) {
        if (shouldLock(settings.appLock, { backgroundedAt: backgroundedAt.current, now: Date.now(), unlocked: !locked })) setLocked(true);
        backgroundedAt.current = null;
      }
    });
    return () => sub.remove();
  }, [settings?.appLock.enabled, settings?.appLock.timeoutSec, locked]);

  const unlock = useCallback(async () => {
    if (await authenticate(i18n.t("m.lock.prompt"), i18n.t("common.cancel"))) setLocked(false);
  }, [i18n]);

  const scheme: Scheme = settings?.theme === "light" || settings?.theme === "dark" ? settings.theme : systemScheme === "dark" ? "dark" : "light";
  const theme = useMemo(() => ({ scheme, c: colorsFor(scheme) }), [scheme]);
  const useProfile = useMemo(() => buildUseProfile(uses), [usesKey]);

  if (!settings) return <>{splash}</>;

  const value: AppContextValue = {
    settings,
    update,
    onboard: (e) => update((s) => ({ ...s, onboarding: onboardingReducer(s.onboarding, e) })),
    i18n,
    t: i18n.t,
    locale,
    region,
    profile,
    library,
    deps,
    namer,
    useProfile,
    version,
    refresh: () => setVersion((v) => v + 1),
    scheme,
    locked: locked && settings.appLock.enabled,
    unlock,
    syncReminders,
  };
  return (
    <ThemeContext.Provider value={theme}>
      <AppContext.Provider value={value}>{children}</AppContext.Provider>
    </ThemeContext.Provider>
  );
}

/** Re-plan all local notifications (iOS keeps at most 64; we schedule the next 60). */
export async function syncNotificationSchedule(repo: LibraryRepository, i18n: AppI18n): Promise<void> {
  const reminders = await repo.listReminders({ enabledOnly: true });
  const plan = planNotifications(reminders, new Date()).slice(0, 60);
  await cancelAllNotifications();
  for (const n of plan) {
    const r = reminders.find((x) => x.id === n.reminderId);
    if (!r) continue;
    const title = i18n.t("m.notify.title", { kind: i18n.t(`reminder.${r.kind}`), title: n.title });
    const body = i18n.t("m.notify.body", { date: i18n.date(n.dueDate), relative: i18n.relativeDays(n.dueDate) });
    const id = await scheduleNotification(title, body, n.fireAt);
    await repo.setReminderNotification(r.id, id);
  }
}
