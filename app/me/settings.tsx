/** Settings: language, appearance, capture, app lock, notifications, privacy, diagnostics. */
import type { Locale } from "@freedomscan/schema";
import { router, Stack } from "expo-router";
import { useEffect, useState } from "react";
import { Linking } from "react-native";
import { grantConsent, initialOnboarding, withdrawConsent } from "../../src/lib/onboarding.ts";
import { availableLocales } from "../../src/lib/region.ts";
import { libraryFailures, missingLibraryFeatures } from "../../src/lib/safe.ts";
import { APP_LOCK_TIMEOUTS, type AfterCapture, type ThemePref } from "../../src/lib/settings.ts";
import { isoDateTimeLocal } from "../../src/lib/time.ts";
import { appVersion, authenticate, canUseAppLock, cancelAllNotifications, openSystemSettings, requestNotifications } from "../../src/native/platform.ts";
import { useApp } from "../../src/state/app.tsx";
import { Banner, Button, Chip, ChipRow, Screen, Section, ToggleRow, Txt } from "../../src/ui/kit.tsx";

export default function Settings() {
  const { t, i18n, settings, update, profile, syncReminders } = useApp();
  const [lockAvailable, setLockAvailable] = useState(false);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    void canUseAppLock().then(setLockAvailable);
  }, []);
  const o = settings.onboarding;
  const missing = missingLibraryFeatures();
  const failures = Object.keys(libraryFailures());

  const setLock = async (on: boolean) => {
    if (on && !(await authenticate(t("m.settings.appLock"), t("common.cancel")))) return;
    update((s) => ({ ...s, appLock: { ...s.appLock, enabled: on } }));
  };

  const setNotifications = async (on: boolean) => {
    if (!on) {
      await cancelAllNotifications();
      update((s) => ({ ...s, notifications: { asked: true, granted: false } }));
      return;
    }
    const granted = await requestNotifications();
    setDenied(!granted);
    update((s) => ({ ...s, notifications: { asked: true, granted } }));
    if (granted) await syncReminders();
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t("nav.settings") }} />
      <Section title={t("m.settings.language")}>
        <ChipRow>
          <Chip label={t("m.common.system")} selected={settings.locale === "system"} onPress={() => update((s) => ({ ...s, locale: "system" }))} />
          {availableLocales(profile).map((l: Locale) => (
            <Chip key={l} label={i18n.localeName(l)} selected={settings.locale === l} onPress={() => update((s) => ({ ...s, locale: l }))} />
          ))}
        </ChipRow>
      </Section>
      <Section title={t("m.settings.theme")}>
        <ChipRow>
          {(["system", "light", "dark"] as ThemePref[]).map((v) => (
            <Chip key={v} label={v === "system" ? t("m.common.system") : t(`m.settings.theme.${v}`)} selected={settings.theme === v} onPress={() => update((s) => ({ ...s, theme: v }))} />
          ))}
        </ChipRow>
      </Section>
      <Section title={t("m.settings.afterCapture")}>
        <ChipRow>
          {(["review", "save"] as AfterCapture[]).map((v) => (
            <Chip key={v} label={t(`m.settings.afterCapture.${v}`)} selected={settings.afterCapture === v} onPress={() => update((s) => ({ ...s, afterCapture: v }))} />
          ))}
        </ChipRow>
      </Section>
      <Section title={t("m.settings.appLock")}>
        <ToggleRow
          title={t("m.settings.appLock")}
          desc={lockAvailable ? t("m.settings.appLock.desc") : t("m.settings.appLock.unavailable")}
          value={settings.appLock.enabled}
          disabled={!lockAvailable}
          onChange={(v) => void setLock(v)}
        />
        {settings.appLock.enabled ? (
          <ChipRow>
            {APP_LOCK_TIMEOUTS.map((sec) => (
              <Chip
                key={sec}
                label={sec === 0 ? t("m.settings.appLock.immediately") : t("m.settings.appLock.minutes", { count: sec / 60 })}
                selected={settings.appLock.timeoutSec === sec}
                onPress={() => update((s) => ({ ...s, appLock: { ...s.appLock, timeoutSec: sec } }))}
              />
            ))}
          </ChipRow>
        ) : null}
      </Section>
      <Section>
        {o.basicMode ? null : (
          <ToggleRow title={t("m.settings.notifications")} desc={t("m.settings.notifications.desc")} value={settings.notifications.granted} onChange={(v) => void setNotifications(v)} />
        )}
        {denied ? <Banner kind="warning" text={t("m.settings.notifications.denied")} action={{ label: t("m.common.openSettings"), onPress: openSystemSettings }} /> : null}
        <ToggleRow title={t("m.settings.sampleOcr")} desc={t("m.settings.sampleOcr.desc")} value={settings.sampleOcr} onChange={(v) => update((s) => ({ ...s, sampleOcr: v }))} />
      </Section>
      <Section title={t("m.settings.privacy")}>
        {o.requiresConsent && o.consent === "agreed" ? (
          <>
            <Txt v="secondary">{t("m.settings.consent.agreed", { date: o.consentAt ? i18n.date(o.consentAt) : "" })}</Txt>
            <Button title={t("m.settings.consent.withdraw")} kind="secondary" onPress={() => update((s) => ({ ...s, onboarding: withdrawConsent(s.onboarding, isoDateTimeLocal(new Date())) }))} />
          </>
        ) : null}
        {o.requiresConsent && o.consent !== "agreed" ? (
          <Button title={t("m.settings.consent.agreeNow")} onPress={() => update((s) => ({ ...s, onboarding: grantConsent(s.onboarding, isoDateTimeLocal(new Date())) }))} />
        ) : null}
        <Button title={t("common.learnMore")} kind="text" onPress={() => void Linking.openURL(profile.legal.privacyPolicyUrl)} />
      </Section>
      <Section title={t("m.settings.diagnostics")}>
        {missing.length || failures.length ? (
          <Banner kind="warning" text={t("m.settings.diagnostics.missing", { list: [...missing, ...failures].join(", ") })} />
        ) : (
          <Txt v="secondary">{t("m.settings.diagnostics.allGood")}</Txt>
        )}
        <Txt v="footnote">{t("m.me.version", { version: appVersion })}</Txt>
      </Section>
      <Button
        title={t("m.settings.resetOnboarding")}
        kind="text"
        onPress={() => {
          update((s) => ({ ...s, onboarding: initialOnboarding({ requiresConsent: s.onboarding.requiresConsent }) }));
          router.replace("/onboarding");
        }}
      />
    </Screen>
  );
}
