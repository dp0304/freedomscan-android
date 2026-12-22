import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, View } from "react-native";
import { AppProvider, useApp } from "../src/state/app.tsx";
import { Icon } from "../src/ui/icons.tsx";
import { Button, Txt } from "../src/ui/kit.tsx";
import { useTheme } from "../src/ui/theme.ts";
import { ToastHost } from "../src/ui/toast.tsx";

export default function RootLayout() {
  return (
    <AppProvider
      splash={
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator />
        </View>
      }
    >
      <Root />
    </AppProvider>
  );
}

function Root() {
  const { t, scheme, locked } = useApp();
  const { c } = useTheme();
  return (
    <>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerTintColor: c.primary,
          headerStyle: { backgroundColor: c.bg },
          headerTitleStyle: { color: c.text },
          contentStyle: { backgroundColor: c.bg },
          headerBackTitle: t("common.back"),
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="camera" options={{ headerShown: false, presentation: "fullScreenModal", animation: "fade" }} />
      </Stack>
      <ToastHost />
      {locked ? <LockOverlay /> : null}
    </>
  );
}

function LockOverlay() {
  const { t, unlock } = useApp();
  const { c } = useTheme();
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.bg, alignItems: "center", justifyContent: "center", gap: 16, padding: 32 }}>
      <Icon name="lock" size={48} color={c.textSecondary} />
      <Txt v="title" center>
        {t("m.lock.title")}
      </Txt>
      <Button title={t("m.lock.unlock")} onPress={() => void unlock()} />
    </View>
  );
}
