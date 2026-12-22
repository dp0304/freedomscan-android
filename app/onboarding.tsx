/** First run (§8.1, §13.1, §13.2, §13.16). Driven by the pure state machine in src/lib/onboarding.ts. */
import type { StorageProviderInfo } from "@freedomscan/regions";
import { UseCase, type StorageKind } from "@freedomscan/schema";
import { useCameraPermissions } from "expo-camera";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { canGoBack } from "../src/lib/onboarding.ts";
import { storageNeedsAccount, storageOptions } from "../src/lib/region.ts";
import { openSystemSettings, platform } from "../src/native/platform.ts";
import { useApp } from "../src/state/app.tsx";
import { Icon } from "../src/ui/icons.tsx";
import { Banner, Button, Card, Screen, Sheet, Txt } from "../src/ui/kit.tsx";
import { useTheme } from "../src/ui/theme.ts";

export default function Onboarding() {
  const { settings, onboard, t } = useApp();
  const { c } = useTheme();
  const o = settings.onboarding;

  useEffect(() => {
    if (o.step === "done") router.replace("/(tabs)");
  }, [o.step]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      {canGoBack(o) ? (
        <View style={{ paddingHorizontal: 8 }}>
          <Button kind="text" title={`‹ ${t("common.back")}`} onPress={() => onboard({ type: "BACK" })} style={{ alignSelf: "flex-start" }} />
        </View>
      ) : null}
      {o.step === "consent" ? <Consent /> : null}
      {o.step === "welcome" ? <Welcome /> : null}
      {o.step === "uses" ? <Uses /> : null}
      {o.step === "storage" ? <Storage /> : null}
      {o.step === "camera" ? <CameraStep /> : null}
      {o.step === "firstScan" ? <FirstScan /> : null}
    </SafeAreaView>
  );
}

function Consent() {
  const { t, onboard, profile } = useApp();
  const { c } = useTheme();
  const at = () => new Date().toISOString();
  return (
    <Screen>
      <Txt v="title">{t("consent.title")}</Txt>
      <Txt>{t("consent.intro")}</Txt>
      {(["consent.camera", "consent.photos", "consent.sensitive"] as const).map((k) => (
        <Txt key={k} v="secondary" color={c.textSecondary}>
          {`· ${t(k)}`}
        </Txt>
      ))}
      <View style={{ flexDirection: "row", gap: 16 }}>
        <Button kind="text" title={`《${t("consent.userAgreement")}》`} onPress={() => void Linking.openURL(profile.legal.termsUrl)} />
        <Button kind="text" title={`《${t("consent.privacyPolicy")}》`} onPress={() => void Linking.openURL(profile.legal.privacyPolicyUrl)} />
      </View>
      <Txt v="footnote" color={c.textSecondary}>
        {t("consent.basicMode")}
      </Txt>
      {/* Agree and disagree are equally prominent (§12.6). */}
      <View style={{ flexDirection: "row", gap: 12 }}>
        <Button kind="secondary" style={{ flex: 1 }} title={t("consent.disagree")} onPress={() => onboard({ type: "DISAGREE", at: at() })} />
        <Button kind="secondary" style={{ flex: 1 }} title={t("consent.agree")} onPress={() => onboard({ type: "AGREE", at: at() })} />
      </View>
    </Screen>
  );
}

function Welcome() {
  const { t, onboard } = useApp();
  const { c } = useTheme();
  return (
    <Screen style={{ paddingTop: 48 }}>
      <Txt v="largeTitle">{t("app.name")}</Txt>
      {(["onboarding.promise.free", "onboarding.promise.yourPlace", "onboarding.promise.aiConsent"] as const).map((k) => (
        <View key={k} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <Icon name="check" size={22} color={c.success} />
          <Txt style={{ flex: 1 }}>{t(k)}</Txt>
        </View>
      ))}
      <Button title={t("common.start")} onPress={() => onboard({ type: "START" })} />
      <Txt v="footnote" color={c.textSecondary} center>
        {t("onboarding.noAccountNeeded")}
      </Txt>
    </Screen>
  );
}

function Uses() {
  const { t, onboard, settings } = useApp();
  const { c } = useTheme();
  const selected = settings.onboarding.uses;
  return (
    <Screen>
      <Txt v="title">{t("onboarding.useQuestion")}</Txt>
      <Txt v="secondary" color={c.textSecondary}>
        {t("onboarding.useQuestion.hint")}
      </Txt>
      {UseCase.options.map((u) => (
        <Card key={u} selected={selected.includes(u)} onPress={() => onboard({ type: "TOGGLE_USE", use: u })} accessibilityLabel={t(`use.${u}`)}>
          <Txt v="headline">{t(`use.${u}`)}</Txt>
          <Txt v="footnote" color={c.textSecondary}>
            {t(`use.${u}.desc`)}
          </Txt>
        </Card>
      ))}
      <Txt v="footnote" color={c.textSecondary}>
        {t("onboarding.useSkipHint")}
      </Txt>
      <View style={{ flexDirection: "row", gap: 12 }}>
        <Button kind="secondary" style={{ flex: 1 }} title={t("common.skip")} onPress={() => onboard({ type: "SKIP_USES" })} />
        <Button style={{ flex: 1 }} title={t("common.next")} disabled={selected.length === 0} onPress={() => onboard({ type: "CONFIRM_USES" })} />
      </View>
    </Screen>
  );
}

export function StorageCard({ info, selected, onPress }: { info: StorageProviderInfo; selected: boolean; onPress: () => void }) {
  const { t } = useApp();
  const { c } = useTheme();
  const avail = (v: string) => t(`storage.availability.${v}`);
  const bestFor = info.kind === "device" ? "device" : info.kind === "freedomscan_cloud" ? "cloud" : info.kind === "webdav" ? "nas" : info.advanced ? "technical" : "drive";
  return (
    <Card selected={selected} onPress={onPress} accessibilityLabel={t(`storage.${info.kind}`)}>
      <Txt v="headline">{t(`storage.${info.kind}`)}</Txt>
      <Txt v="footnote" color={c.textSecondary}>
        {`${t(info.visibilityKey)} · ${t("storage.web")} ${avail(info.web)} · ${t("storage.remoteAi")} ${avail(info.remoteAi)}`}
      </Txt>
      <Txt v="footnote" color={c.textSecondary}>
        {t(`storage.bestFor.${bestFor}`)}
        {info.appleOnly ? ` · ${t("storage.appleOnly")}` : ""}
      </Txt>
    </Card>
  );
}

function Storage() {
  const { t, onboard, profile } = useApp();
  const { c } = useTheme();
  const [choice, setChoice] = useState<StorageKind | null>(null); // nothing preselected (decision #3)
  const [help, setHelp] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const groups = storageOptions(profile, platform);
  const chosen = [...groups.main, ...groups.advanced].find((s) => s.kind === choice);
  return (
    <Screen>
      <Txt v="title">{t("storage.title")}</Txt>
      <Txt v="secondary" color={c.textSecondary}>
        {t("storage.subtitle")}
      </Txt>
      {groups.main.map((s) => (
        <StorageCard key={s.kind} info={s} selected={choice === s.kind} onPress={() => setChoice(s.kind)} />
      ))}
      {groups.advanced.length > 0 ? (
        <Button kind="text" title={`${t("storage.advanced")} ${advanced ? "▴" : "▾"}`} onPress={() => setAdvanced(!advanced)} style={{ alignSelf: "flex-start" }} />
      ) : null}
      {advanced ? groups.advanced.map((s) => <StorageCard key={s.kind} info={s} selected={choice === s.kind} onPress={() => setChoice(s.kind)} />) : null}
      {chosen && storageNeedsAccount(profile, chosen.kind) ? <Banner text={t("m.ob.storage.needsAccount", { name: t(`storage.${chosen.kind}`) })} /> : null}
      <Button title={t("m.common.continue")} disabled={!choice} onPress={() => choice && onboard({ type: "CHOOSE_STORAGE", kind: choice })} />
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Button kind="text" title={`${t("storage.help.title")} ›`} onPress={() => setHelp(true)} />
        <Button kind="text" title={t("storage.chooseLater")} onPress={() => onboard({ type: "STORAGE_LATER" })} accessibilityHint={t("storage.chooseLater.desc")} />
      </View>
      <Sheet visible={help} onClose={() => setHelp(false)} title={t("storage.help.title")}>
        {(["storage.help.existingDrive", "storage.help.thisPhoneOnly", "storage.help.easiest"] as const).map((k) => (
          <Txt key={k}>{`· ${t(k)}`}</Txt>
        ))}
      </Sheet>
    </Screen>
  );
}

function CameraStep() {
  const { t, onboard, settings } = useApp();
  const { c } = useTheme();
  const [perm, request] = useCameraPermissions();
  const denied = settings.onboarding.camera === "denied" || (perm ? !perm.granted && !perm.canAskAgain : false);
  return (
    <Screen style={{ paddingTop: 48 }}>
      <Icon name="scan" size={48} color={c.primary} />
      <Txt v="title">{t("onboarding.camera.title")}</Txt>
      <Txt color={c.textSecondary}>{t("onboarding.camera.reason")}</Txt>
      {denied ? <Banner kind="warning" text={t("m.ob.camera.denied")} action={{ label: t("m.common.openSettings"), onPress: openSystemSettings }} /> : null}
      <Button
        title={t("m.ob.camera.allow")}
        onPress={async () => {
          const r = await request();
          onboard({ type: "CAMERA_RESULT", granted: r.granted });
        }}
      />
      <Button kind="text" title={t("m.common.notNow")} onPress={() => onboard({ type: "SKIP_CAMERA" })} />
    </Screen>
  );
}

function FirstScan() {
  const { t, onboard, useProfile, i18n } = useApp();
  const { c } = useTheme();
  const mode = useProfile.cameraDefaultMode;
  return (
    <Screen style={{ paddingTop: 48 }}>
      <Txt v="title">{t("m.ob.firstScan.title")}</Txt>
      <Txt color={c.textSecondary}>{t("m.ob.firstScan.body", { mode: i18n.mode(mode) })}</Txt>
      <Button title={t("m.ob.firstScan.go")} icon="scan" onPress={() => router.push({ pathname: "/camera", params: { mode } })} />
      <Button kind="text" title={t("m.ob.firstScan.skip")} onPress={() => onboard({ type: "SKIP_FIRST_SCAN" })} />
    </Screen>
  );
}
