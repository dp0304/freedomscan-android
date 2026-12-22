import { MODE_DIAL_ORDER } from "../../src/lib/camera.ts";
import { Tabs } from "expo-router/js-tabs";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useApp } from "../../src/state/app.tsx";
import { Icon, type IconName } from "../../src/ui/icons.tsx";
import { Chip, ChipRow, Sheet } from "../../src/ui/kit.tsx";
import { openCamera } from "../../src/ui/navigate.ts";
import { layout, useTheme } from "../../src/ui/theme.ts";

export default function TabsLayout() {
  const { t, useProfile, i18n } = useApp();
  const { c } = useTheme();
  const [menu, setMenu] = useState(false);
  const icon = (name: IconName) => ({ focused }: { focused: boolean }) => <Icon name={name} size={24} color={focused ? c.primary : c.textSecondary} />;
  return (
    <>
      <Tabs
        screenOptions={{
          tabBarActiveTintColor: c.primary,
          tabBarInactiveTintColor: c.textSecondary,
          tabBarStyle: { backgroundColor: c.bg, borderTopColor: c.border },
          headerStyle: { backgroundColor: c.bg },
          headerTitleStyle: { color: c.text },
        }}
      >
        <Tabs.Screen name="index" options={{ title: t("nav.home"), tabBarIcon: icon("home") }} />
        <Tabs.Screen name="documents" options={{ title: t("nav.documents"), tabBarIcon: icon("documents") }} />
        <Tabs.Screen
          name="scan"
          options={{
            title: t("nav.scan"),
            tabBarButton: () => (
              <View style={{ flex: 1, alignItems: "center" }}>
                {/* Center scan button: 64 pt, floating; long-press opens the mode menu (§12.6). */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("nav.scan")}
                  accessibilityHint={t("m.scan.longPressHint")}
                  onPress={() => openCamera(useProfile.cameraDefaultMode)}
                  onLongPress={() => setMenu(true)}
                  style={({ pressed }) => ({
                    width: layout.scanButton,
                    height: layout.scanButton,
                    borderRadius: layout.scanButton / 2,
                    backgroundColor: pressed ? c.primaryPressed : c.primary,
                    alignItems: "center",
                    justifyContent: "center",
                    marginTop: -20,
                    shadowColor: "#000",
                    shadowOpacity: 0.15,
                    shadowRadius: 8,
                    shadowOffset: { width: 0, height: 2 },
                    elevation: 4,
                  })}
                >
                  <Icon name="scan" size={layout.icon.scanButton} color={c.onPrimary} />
                </Pressable>
              </View>
            ),
          }}
        />
        <Tabs.Screen name="tools" options={{ title: t("nav.tools"), tabBarIcon: icon("tools") }} />
        <Tabs.Screen name="me" options={{ title: t("nav.me"), tabBarIcon: icon("me") }} />
      </Tabs>
      <Sheet visible={menu} onClose={() => setMenu(false)} title={t("m.scan.chooseMode")}>
        <ChipRow>
          {MODE_DIAL_ORDER.map((m) => (
            <Chip
              key={m}
              label={i18n.mode(m)}
              selected={m === useProfile.cameraDefaultMode}
              onPress={() => {
                setMenu(false);
                openCamera(m);
              }}
            />
          ))}
        </ChipRow>
      </Sheet>
    </>
  );
}
