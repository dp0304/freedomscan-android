/** Home settings (§3.1): uses drive the shortcuts, home sections and the default camera mode. */
import type { UseCase } from "@freedomscan/schema";
import { Stack } from "expo-router";
import { useApp } from "../../src/state/app.tsx";
import { Chip, ChipRow, Screen, Section, ToggleRow, Txt } from "../../src/ui/kit.tsx";

const USES: UseCase[] = ["study", "work", "household", "applications"];

export default function HomeSettings() {
  const { t, i18n, settings, update, useProfile } = useApp();
  const uses = settings.onboarding.uses;
  const toggle = (u: UseCase, on: boolean) =>
    update((s) => {
      const cur = s.onboarding.uses.filter((x) => x !== u);
      return { ...s, onboarding: { ...s.onboarding, uses: on ? [...cur, u] : cur, usesSkipped: false } };
    });
  return (
    <Screen>
      <Stack.Screen options={{ title: t("nav.homeSettings") }} />
      <Section title={t("m.homeSettings.uses")}>
        {USES.map((u) => (
          <ToggleRow key={u} title={i18n.use(u)} desc={t(`use.${u}.desc`)} value={uses.includes(u)} onChange={(v) => toggle(u, v)} />
        ))}
      </Section>
      <Section title={t("m.homeSettings.shortcuts")}>
        <ChipRow>
          {useProfile.shortcuts.map((s) => (
            <Chip key={s} label={i18n.shortcut(s)} selected />
          ))}
        </ChipRow>
      </Section>
      <Section title={t("m.homeSettings.camera")}>
        <Txt>{i18n.mode(useProfile.cameraDefaultMode)}</Txt>
      </Section>
    </Screen>
  );
}
