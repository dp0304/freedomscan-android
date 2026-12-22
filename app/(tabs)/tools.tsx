/** Tools tab (§13.6). On-device tools open; the rest say "coming soon". */
import { View } from "react-native";
import { isReady, toolsByGroup } from "../../src/lib/tools.ts";
import { useApp } from "../../src/state/app.tsx";
import { Badge, Row, Screen, Section } from "../../src/ui/kit.tsx";
import { openTarget } from "../../src/ui/navigate.ts";

export default function Tools() {
  const { t } = useApp();
  return (
    <Screen>
      {toolsByGroup().map(({ group, tools }) => (
        <Section key={group} title={t(`tool.group.${group}`)}>
          <View>
            {tools.map((tool) => (
              <Row
                key={tool.id}
                title={t(tool.labelKey)}
                right={<Badge label={isReady(tool) ? t("m.tools.onDevice") : t("m.common.comingSoon")} tone={isReady(tool) ? "success" : "neutral"} />}
                onPress={() => openTarget(tool.target, tool.labelKey)}
                chevron
              />
            ))}
          </View>
        </Section>
      ))}
    </Screen>
  );
}
