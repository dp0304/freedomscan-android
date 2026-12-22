import { Stack, useLocalSearchParams } from "expo-router";
import { useApp } from "../../src/state/app.tsx";
import { EmptyState, Screen } from "../../src/ui/kit.tsx";

export default function ComingSoon() {
  const { label } = useLocalSearchParams<{ label?: string }>();
  const { t } = useApp();
  const title = label ? t(label) : t("m.common.comingSoon");
  return (
    <Screen>
      <Stack.Screen options={{ title }} />
      <EmptyState icon="sparkle" title={`${title} · ${t("m.common.comingSoon")}`} body={t("m.tools.soonBody")} />
    </Screen>
  );
}
