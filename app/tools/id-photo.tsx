/**
 * ID photo (§8.7, App. E): crop to the official size, replace the background, run the checks.
 * No beautification, ever. Face detection is not wired on device yet, so the face is assumed to be
 * inside the camera outline (TODO(native): Apple Vision / ML Kit face detection).
 */
import { type BackgroundColor, type IdPhotoCheck, layoutPrintSheet, type RgbaImage } from "@freedomscan/imaging";
import { Stack } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Image, View } from "react-native";
import { CHECK_LABEL_KEYS, idPhotoSpecs, makeIdPhoto } from "../../src/lib/idphoto.ts";
import { isoDate } from "../../src/lib/time.ts";
import { loadImage, sourceImageOf } from "../../src/native/capture.ts";
import { pickImages, printImages, shareFile } from "../../src/native/platform.ts";
import { cacheJpeg, deviceCountry } from "../../src/native/tool-images.ts";
import { saveToolDocument } from "../../src/native/tool-save.ts";
import { useApp, useSession } from "../../src/state/app.tsx";
import { Badge, Banner, Button, Chip, ChipRow, Row, Screen, Section, Txt } from "../../src/ui/kit.tsx";
import { openCamera } from "../../src/ui/navigate.ts";
import { toast } from "../../src/ui/toast.tsx";

interface Output {
  photo: RgbaImage;
  uri: string;
  jpeg: Uint8Array;
  width: number;
  height: number;
  checks: IdPhotoCheck[];
}

export default function IdPhotoTool() {
  const app = useApp();
  const { t, i18n } = app;
  const specs = useMemo(() => idPhotoSpecs({ country: deviceCountry(), edition: app.profile.edition }), [app.profile.edition]);
  const [specId, setSpecId] = useState(specs[0]?.id ?? "");
  const spec = specs.find((s) => s.id === specId) ?? specs[0];
  const [bg, setBg] = useState<BackgroundColor>("white");
  const [picked, setPicked] = useState<RgbaImage | null>(null);
  const session = useSession();
  const captured = session?.purpose === "id_photo_tool" ? session.pages.at(-1) : undefined;
  const [out, setOut] = useState<Output | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = spec ? t("m.tools.idPhoto.title", { spec: spec.name, date: isoDate(new Date()) }) : "";

  useEffect(() => {
    if (spec && !spec.backgrounds.includes(bg)) setBg(spec.backgrounds[0] ?? "white");
  }, [spec, bg]);

  useEffect(() => {
    if (!spec || (!picked && captured?.status !== "ready")) return;
    let cancelled = false;
    setBusy(true);
    setError(null);
    (async () => {
      const src = picked ?? (await sourceImageOf(captured!));
      const { photo, checks } = makeIdPhoto(src, spec, bg);
      const { uri, jpeg } = await cacheJpeg(photo, title, 0.92);
      if (!cancelled) setOut({ photo, uri, jpeg, width: photo.width, height: photo.height, checks });
    })()
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !cancelled && setBusy(false));
    return () => {
      cancelled = true;
    };
  }, [picked, captured, spec, bg, title]);

  const pick = async () => {
    const [p] = await pickImages(false);
    if (!p) return;
    try {
      setPicked((await loadImage(p, 1600)).image);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const save = async () => {
    if (!out) return;
    try {
      const res = await saveToolDocument(app, {
        title,
        type: "id_photo",
        folderKey: "id_photos",
        pages: [{ jpeg: out.jpeg, width: out.width, height: out.height, dpi: spec?.dpi ?? 300 }],
        source: picked ? "photos" : "camera",
      });
      toast(t("status.savedTo", { path: res.destination }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const printSheet = async () => {
    if (!out || !spec) return;
    try {
      const sheet = layoutPrintSheet(out.photo, spec, { sheet: "4x6", dpi: 300, cutLines: true });
      const { uri } = await cacheJpeg(sheet, `${title} 4x6`);
      await printImages([uri]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  if (!spec) return <Screen><Banner kind="warning" text={t("m.common.unavailable")} /></Screen>;
  return (
    <Screen>
      <Stack.Screen options={{ title: t("tool.idPhoto") }} />
      <Section title={t("idPhoto.size", { width: spec.widthMm, height: spec.heightMm })}>
        <ChipRow>
          {specs.map((s) => (
            <Chip key={s.id} label={s.name} selected={s.id === spec.id} onPress={() => setSpecId(s.id)} />
          ))}
        </ChipRow>
        <ChipRow>
          {spec.backgrounds.map((b) => (
            <Chip key={b} label={t(`idPhoto.background.${b}`)} selected={b === bg} onPress={() => setBg(b)} />
          ))}
        </ChipRow>
      </Section>
      <ChipRow>
        <Button title={t("m.tools.idPhoto.take")} icon="scan" onPress={() => { setPicked(null); openCamera("id_photo", { purpose: "id_photo_tool" }); }} />
        <Button title={t("m.tools.idPhoto.pick")} icon="photos" kind="secondary" onPress={() => void pick()} />
      </ChipRow>
      <Banner kind="info" text={t("m.tools.idPhoto.noFace")} />
      {error ? <Banner kind="error" text={t("m.common.failed", { reason: error })} /> : null}
      {busy ? <Txt v="secondary">{t("m.common.working")}</Txt> : null}
      {out ? (
        <>
          <View style={{ alignItems: "center" }}>
            <Image source={{ uri: out.uri }} style={{ width: 180, aspectRatio: out.width / out.height }} accessibilityLabel={title} />
          </View>
          <Section title={t("m.tools.idPhoto.checks")}>
            {out.checks.map((c) => (
              <Row
                key={c.id}
                title={t(CHECK_LABEL_KEYS[c.id] ?? c.id)}
                subtitle={c.detail}
                right={<Badge label={c.status === "pass" ? t("idPhoto.pass") : c.status === "warn" ? t("idPhoto.attention") : t("m.tools.idPhoto.unknown")} tone={c.status === "pass" ? "success" : c.status === "warn" ? "warning" : "neutral"} />}
              />
            ))}
          </Section>
          <Txt v="footnote">{t("idPhoto.disclaimer")}</Txt>
          <Section title={t("m.tools.idPhoto.output")}>
            <Button title={t("m.tools.saveToLibrary")} icon="check" onPress={() => void save()} />
            <Button title={t("idPhoto.output.digital")} icon="share" kind="secondary" onPress={() => void shareFile(out.uri, "image/jpeg", title)} />
            <Button title={t("idPhoto.output.print", { paper: "4×6" })} icon="print" kind="secondary" onPress={() => void printSheet()} />
          </Section>
        </>
      ) : null}
    </Screen>
  );
}
