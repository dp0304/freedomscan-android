/** Me (§7.2): profile cards, family, storage, AI connections, plan, settings, home settings. */
import { router } from "expo-router";
import { View } from "react-native";
import { appVersion } from "../../src/native/platform.ts";
import { useApp } from "../../src/state/app.tsx";
import { Icon } from "../../src/ui/icons.tsx";
import { Card, Row, Screen, Txt } from "../../src/ui/kit.tsx";
import { useTheme } from "../../src/ui/theme.ts";

export default function Me() {
  const { t, profile } = useApp();
  const { c } = useTheme();
  const soon = (title: string, body: string) => () => router.push({ pathname: "/me/soon", params: { title, body } });
  return (
    <ScreenWithRows>
      <Card>
        <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <Icon name="me" size={40} color={c.textSecondary} />
          <View style={{ flex: 1 }}>
            <Txt v="headline">{t("m.me.notSignedIn")}</Txt>
            <Txt v="footnote" color={c.textSecondary}>
              {t(profile.edition === "cn" ? "m.me.edition.cn" : "m.me.edition.intl")}
            </Txt>
          </View>
        </View>
        <Txt v="footnote" color={c.textSecondary}>
          {t("m.me.accountSoon")}
        </Txt>
      </Card>
      <View>
        <Row title={t("nav.profileCards")} onPress={soon("nav.profileCards", "m.me.profileCardsSoon")} chevron />
        <Row title={t("nav.family")} onPress={soon("nav.family", "m.me.familySoon")} chevron />
        <Row title={t("nav.storage")} onPress={() => router.push("/me/storage")} chevron />
        <Row title={t("nav.aiConnections")} onPress={soon("nav.aiConnections", "m.me.aiSoon")} chevron />
        <Row title={t("nav.plan")} onPress={() => router.push("/me/plans")} chevron />
        <Row title={t("nav.settings")} onPress={() => router.push("/me/settings")} chevron />
        <Row title={t("nav.homeSettings")} onPress={() => router.push("/me/home-settings")} chevron />
        <Row title={t("nav.trash")} onPress={() => router.push("/trash")} chevron />
      </View>
      <Txt v="footnote" color={c.textSecondary}>
        {`${t("m.me.aboutBody")} ${t("m.me.version", { version: appVersion })}`}
      </Txt>
    </ScreenWithRows>
  );
}

function ScreenWithRows({ children }: { children: React.ReactNode }) {
  return <Screen>{children}</Screen>;
}
