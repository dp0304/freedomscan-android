/**
 * Camera (§8.2.1, §12.6, §13.4): always dark; corner frame, hint pill, 72 pt shutter, mode dial,
 * thumbnails and "Done (n)". Pages are processed on device (src/native/capture.ts).
 * TODO(native): live edge overlay + auto-capture when stable (VisionKit / ML Kit), voice guidance.
 */
import type { CaptureMode } from "@freedomscan/schema";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { guideAspect, MODE_DIAL_ORDER, modeSpec, nextFlash, type FlashSetting } from "../src/lib/camera.ts";
import { isCaptureMode } from "../src/lib/home.ts";
import { shortId } from "../src/lib/ids.ts";
import { permissionsAllowed } from "../src/lib/onboarding.ts";
import { sessionStore, type SessionPurpose } from "../src/lib/session.ts";
import { isoDateTimeLocal } from "../src/lib/time.ts";
import { capturePage, forgetAllPages, type PhotoInput } from "../src/native/capture.ts";
import { openSystemSettings, pickImages } from "../src/native/platform.ts";
import { useApp, useSession } from "../src/state/app.tsx";
import { Icon } from "../src/ui/icons.tsx";
import { camera as cam, layout, touchTarget } from "../src/ui/theme.ts";

export default function CameraScreen() {
  const params = useLocalSearchParams<{ mode?: string; import?: string; purpose?: string; retake?: string }>();
  const { t, i18n, useProfile, settings } = useApp();
  const [perm, requestPerm] = useCameraPermissions();
  const session = useSession();
  const ref = useRef<CameraView>(null);
  const [flash, setFlash] = useState<FlashSetting>("auto");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const purpose = (params.purpose as SessionPurpose | undefined) ?? "library";
  const requested = isCaptureMode(params.mode) ? params.mode : useProfile.cameraDefaultMode;
  const mode: CaptureMode = session?.mode ?? requested;
  const spec = modeSpec(mode);
  const pages = session?.pages ?? [];
  const allowed = permissionsAllowed(settings.onboarding, "camera");

  useEffect(() => {
    const s = sessionStore.get();
    if (!s || s.purpose !== purpose) {
      forgetAllPages();
      sessionStore.start({ id: shortId(), mode: requested, purpose, source: "camera", startedAt: isoDateTimeLocal(new Date()) });
    }
    if (params.import === "1") void importPhotos();
  }, []);

  const finish = () => {
    if (purpose === "id_photo_tool") router.back();
    else if (purpose === "id_card_tool") router.back();
    else router.replace({ pathname: "/review", params: settings.afterCapture === "save" ? { autosave: "1" } : {} });
  };

  const addPhotos = async (photos: PhotoInput[]) => {
    setBusy(true);
    try {
      for (const p of photos) {
        const page = await capturePage(p, sessionStore.get()?.mode ?? mode);
        if (params.retake) sessionStore.replacePage(params.retake, page);
        else sessionStore.addPage(page);
      }
      const count = sessionStore.get()?.pages.length ?? 0;
      if (params.retake) router.replace("/review");
      else if (purpose === "id_photo_tool" || (purpose === "id_card_tool" && count >= 2)) finish();
    } catch (e) {
      Alert.alert(t("error.generic"), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const shoot = async () => {
    if (!ref.current || busy) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    const photo = await ref.current.takePictureAsync({ quality: 0.9, shutterSound: true });
    if (photo) await addPhotos([{ uri: photo.uri, width: photo.width, height: photo.height }]);
  };

  async function importPhotos() {
    const picked = await pickImages(purpose === "library");
    if (picked.length) await addPhotos(picked);
  }

  const close = () => {
    if (pages.length === 0 || purpose !== "library") {
      router.back();
      return;
    }
    Alert.alert(t("m.review.discard.title"), t("m.review.discard.body", { count: pages.length }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("m.review.discard.confirm"),
        style: "destructive",
        onPress: () => {
          sessionStore.clear();
          forgetAllPages();
          router.back();
        },
      },
    ]);
  };

  const last = pages[pages.length - 1];
  const hint =
    busy
      ? t("m.camera.processing")
      : last?.hint
        ? t(last.hint.key)
        : spec.guide === "portrait"
          ? t("m.camera.hint.idPhoto")
          : spec.sides?.length === 2 && pages.length % 2 === 1
            ? t("m.camera.hint.flip")
            : null;

  if (!allowed || !perm?.granted) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: cam.background, padding: 24, gap: 16, justifyContent: "center" }}>
        <Text style={{ color: "#fff", fontSize: 22, fontWeight: "600" }}>{t("m.camera.permission.title")}</Text>
        <Text style={{ color: "#ddd", fontSize: 15 }}>{t("onboarding.camera.reason")}</Text>
        {perm && !perm.granted && !perm.canAskAgain ? <Text style={{ color: "#ddd", fontSize: 15 }}>{t("m.camera.permission.denied")}</Text> : null}
        <DarkButton label={perm && !perm.canAskAgain ? t("m.common.openSettings") : t("m.ob.camera.allow")} onPress={() => (perm && !perm.canAskAgain ? openSystemSettings() : void requestPerm())} />
        <DarkButton label={t("m.camera.import")} onPress={() => void importPhotos()} />
        <DarkButton label={t("common.close")} onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  const aspect = guideAspect(spec.guide);
  return (
    <View style={{ flex: 1, backgroundColor: cam.background }}>
      <CameraView ref={ref} style={{ flex: 1 }} facing={spec.facing} flash={flash} onCameraReady={() => setReady(true)} animateShutter />
      <SafeAreaView style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} pointerEvents="box-none">
        <View style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12 }}>
          <IconButton label={t(`m.camera.flash.${flash}`)} icon={flash === "auto" ? "flashAuto" : flash === "on" ? "flashOn" : "flashOff"} onPress={() => setFlash(nextFlash(flash))} />
          <IconButton label={t("m.camera.close")} icon="close" onPress={close} />
        </View>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }} pointerEvents="none">
          <CornerFrame aspect={aspect} />
          {hint ? (
            <View accessibilityLiveRegion="polite" style={{ marginTop: 16, backgroundColor: cam.hintPillBg, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
              <Text style={{ color: cam.hintPillText, fontSize: 15 }}>{hint}</Text>
            </View>
          ) : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, gap: 16 }} style={{ flexGrow: 0, marginBottom: 8 }}>
          {MODE_DIAL_ORDER.map((m) => (
            <Pressable
              key={m}
              accessibilityRole="button"
              accessibilityState={{ selected: m === mode }}
              onPress={() => sessionStore.setMode(m)}
              style={{ minHeight: touchTarget, justifyContent: "center", borderBottomWidth: 2, borderBottomColor: m === mode ? cam.frameLocked : "transparent" }}
            >
              <Text style={{ color: m === mode ? "#fff" : "#bbb", fontSize: 15, fontWeight: m === mode ? "600" : "400" }}>{i18n.mode(m)}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12 }}>
          <View style={{ flex: 1, flexDirection: "row", gap: 6 }}>
            {pages.length === 0 ? (
              <IconButton label={t("m.camera.import")} icon="photos" onPress={() => void importPhotos()} />
            ) : (
              pages.slice(-3).map((p, i) => (
                <Image
                  key={p.id}
                  accessibilityLabel={t("m.camera.thumbnail", { n: pages.length - Math.min(3, pages.length) + i + 1 })}
                  source={p.thumbUri ? { uri: p.thumbUri } : undefined}
                  style={{ width: 36, height: 48, borderRadius: 4, borderWidth: 1, borderColor: "#fff", backgroundColor: "#333" }}
                />
              ))
            )}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("m.camera.shutter")}
            disabled={!ready || busy}
            onPress={() => void shoot()}
            style={({ pressed }) => ({
              width: layout.shutter,
              height: layout.shutter,
              borderRadius: layout.shutter / 2,
              borderWidth: 4,
              borderColor: cam.shutter,
              alignItems: "center",
              justifyContent: "center",
              opacity: pressed || busy ? 0.6 : 1,
            })}
          >
            {busy ? <ActivityIndicator color="#fff" /> : <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: cam.shutter }} />}
          </Pressable>
          <View style={{ flex: 1, alignItems: "flex-end" }}>
            {pages.length > 0 && purpose === "library" ? (
              <Pressable accessibilityRole="button" onPress={finish} style={{ minHeight: touchTarget, justifyContent: "center", paddingHorizontal: 8 }}>
                <Text style={{ color: "#fff", fontSize: 17, fontWeight: "600" }}>{t("common.doneCount", { count: pages.length })}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

function CornerFrame({ aspect }: { aspect: number }) {
  const w = 280;
  const h = Math.min(420, w / aspect);
  const arm = 28;
  const s = { position: "absolute" as const, width: arm, height: arm, borderColor: cam.frameIdle };
  return (
    <View style={{ width: w, height: h }}>
      <View style={[s, { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3 }]} />
      <View style={[s, { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3 }]} />
      <View style={[s, { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3 }]} />
      <View style={[s, { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3 }]} />
    </View>
  );
}

function IconButton({ label, icon, onPress }: { label: string; icon: "close" | "flashAuto" | "flashOn" | "flashOff" | "photos"; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={{ minWidth: touchTarget, minHeight: touchTarget, alignItems: "center", justifyContent: "center" }}>
      <Icon name={icon} size={24} color="#fff" />
    </Pressable>
  );
}

function DarkButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: "#555", alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#fff", fontSize: 17, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}
