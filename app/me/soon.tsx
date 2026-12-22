import { Stack, useLocalSearchParams } from "expo-router";
import { useApp } from "../../src/state/app.tsx";
import { EmptyState, Screen } from "../../src/ui/kit.tsx";

export default function MeComingSoon() {
  const { title, body } = useLocalSearchParams<{ title?: string; body?: string }>();
  const { t } = useApp();
  const heading = title ? t(title) : t("m.common.comingSoon");
  return (
    <Screen>
      <Stack.Screen options={{ title: heading }} />
      <EmptyState icon="sparkle" title={`${heading} · ${t("m.common.comingSoon")}`} body={body ? t(body) : undefined} />
    </Screen>
  );
}
