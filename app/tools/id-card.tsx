/** ID card front & back on one page, at actual size (§8.7). On device. */
import { ID1_CARD_MM, layoutIdCard } from "@freedomscan/imaging";
import type { PaperSize } from "@freedomscan/schema";
import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { Image } from "react-native";
import { isoDate } from "../../src/lib/time.ts";
import { renderedImageOf } from "../../src/native/capture.ts";
import { printImages, shareFile } from "../../src/native/platform.ts";
import { cacheJpeg, defaultPaper } from "../../src/native/tool-images.ts";
import { saveToolDocument } from "../../src/native/tool-save.ts";
import { useApp, useSession } from "../../src/state/app.tsx";
import { Banner, Button, Chip, ChipRow, Screen, Section, Thumb, Txt } from "../../src/ui/kit.tsx";
import { openCamera } from "../../src/ui/navigate.ts";
import { toast } from "../../src/ui/toast.tsx";

const DPI = 200;
type Sheet = { uri: string; jpeg: Uint8Array; width: number; height: number };

export default function IdCardTool() {
  const app = useApp();
  const { t } = app;
  const session = useSession();
  const pages = session?.purpose === "id_card_tool" ? session.pages : [];
  const ready = pages.length > 0 && pages.every((p) => p.status === "ready");
  const [paper, setPaper] = useState<PaperSize>(defaultPaper);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = t("m.tools.idCard.title", { date: isoDate(new Date()) });

  useEffect(() => {
    if (!ready) {
      setSheet(null);
      return;
    }
    let cancelled = false;
    setBusy(true);
    setError(null);
    (async () => {
      const front = await renderedImageOf(pages[0]!);
      const back = pages[1] ? await renderedImageOf(pages[1]) : null;
      // TODO(native): watermark text needs a TextRenderer (Skia / native text drawing).
      const img = layoutIdCard(front, back, { paper, dpi: DPI });
      const { uri, jpeg } = await cacheJpeg(img, title);
      if (!cancelled) setSheet({ uri, jpeg, width: img.width, height: img.height });
    })()
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !cancelled && setBusy(false));
    return () => {
      cancelled = true;
    };
  }, [ready, pages, paper, title]);

  const save = async () => {
    if (!sheet) return;
    try {
      const res = await saveToolDocument(app, {
        title,
        type: "id_card",
        folderKey: "ids",
        pages: [{ jpeg: sheet.jpeg, width: sheet.width, height: sheet.height, dpi: DPI }],
        source: "camera",
        sensitive: true,
      });
      toast(t("status.savedTo", { path: res.destination }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t("tool.idFrontBack") }} />
      <Txt>{t("m.tools.onDevice")}</Txt>
      <Section title={`${t("m.tools.idCard.front")} / ${t("m.tools.idCard.back")}`}>
        <ChipRow>
          {pages.map((p) => (
            <Thumb key={p.id} uri={p.thumbUri} width={96} height={64} />
          ))}
        </ChipRow>
        <Button title={t("m.tools.idCard.scan")} icon="scan" kind={pages.length ? "secondary" : "primary"} onPress={() => openCamera("id_card", { purpose: "id_card_tool" })} />
      </Section>
      <Section title={t("m.tools.paper")}>
        <ChipRow>
          {(["A4", "Letter"] as const).map((p) => (
            <Chip key={p} label={p} selected={paper === p} onPress={() => setPaper(p)} />
          ))}
        </ChipRow>
        <Txt v="footnote">{t("m.tools.idCard.actualSize", { width: ID1_CARD_MM.width, height: ID1_CARD_MM.height })}</Txt>
      </Section>
      {error ? <Banner kind="error" text={t("m.common.failed", { reason: error })} /> : null}
      {sheet ? (
        <>
          <Image source={{ uri: sheet.uri }} style={{ width: "100%", aspectRatio: sheet.width / sheet.height, borderRadius: 6 }} resizeMode="contain" accessibilityLabel={title} />
          <Button title={t("m.tools.saveToLibrary")} icon="check" onPress={() => void save()} />
          <Button title={t("m.tools.idCard.shareJpg")} icon="share" kind="secondary" onPress={() => void shareFile(sheet.uri, "image/jpeg", title)} />
          <Button title={t("common.print")} icon="print" kind="secondary" onPress={() => void printImages([sheet.uri])} />
        </>
      ) : busy ? (
        <Txt v="secondary">{t("m.common.working")}</Txt>
      ) : null}
    </Screen>
  );
}
