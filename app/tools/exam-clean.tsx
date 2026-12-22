/** Exam paper cleaning (§8.6): remove handwriting on device; keep Original and Blank as versions. */
import { removeHandwriting, type RgbaImage } from "@freedomscan/imaging";
import { Stack } from "expo-router";
import { useState } from "react";
import { Image } from "react-native";
import { encodeJpeg } from "../../src/lib/codec/jpeg.ts";
import { saveNewVersion, type PageImage } from "../../src/lib/library/documents.ts";
import type { DocumentRecord } from "../../src/lib/library/types.ts";
import { makeThumbnail } from "../../src/lib/pipeline/capture.ts";
import { printImages } from "../../src/native/platform.ts";
import { cacheJpeg, previewDpi, readPagePreview } from "../../src/native/tool-images.ts";
import { useApp } from "../../src/state/app.tsx";
import { useLibraryQuery } from "../../src/state/hooks.ts";
import { Banner, Button, Chip, ChipRow, EmptyState, Row, Screen, Section, Txt } from "../../src/ui/kit.tsx";
import { Icon } from "../../src/ui/icons.tsx";
import { useTheme } from "../../src/ui/theme.ts";
import { toast } from "../../src/ui/toast.tsx";

type Mode = "all" | "answers_only";
interface Result {
  docId: string;
  blank: { uri: string; img: RgbaImage; dpi: number }[];
  originalUri: string;
}

export default function ExamClean() {
  const app = useApp();
  const { t, library, deps } = app;
  const { c } = useTheme();
  const docs = useLibraryQuery(async () => (library ? library.repo.listDocuments({ type: "exam_paper" }) : []), [library], [] as DocumentRecord[]);
  const [docId, setDocId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [showBlank, setShowBlank] = useState(true);
  const doc = docs.find((d) => d.id === docId) ?? null;

  const run = async () => {
    if (!library || !doc) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const blank: Result["blank"] = [];
      let originalUri = "";
      for (let i = 0; i < doc.pages; i++) {
        const src = await readPagePreview(library.files, doc, i);
        if (i === 0) originalUri = (await cacheJpeg(src, `${doc.title} original`)).uri;
        const { image } = removeHandwriting(src, { mode });
        const { uri } = await cacheJpeg(image, `${doc.title} blank p${i + 1}`);
        blank.push({ uri, img: image, dpi: Math.round(previewDpi(doc, i, src.width)) });
      }
      setResult({ docId: doc.id, blank, originalUri });
      setShowBlank(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const keep = async () => {
    if (!result || !deps) return;
    try {
      const pages: PageImage[] = result.blank.map((p) => ({
        jpeg: encodeJpeg(p.img, 0.85),
        width: p.img.width,
        height: p.img.height,
        dpi: p.dpi,
        thumbJpeg: encodeJpeg(makeThumbnail(p.img), 0.7),
      }));
      await saveNewVersion(result.docId, pages, { author: { kind: "user" }, label: t("exam.blank"), reason: mode }, deps);
      app.refresh();
      toast(t("m.tools.exam.saved"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t("tool.examClean") }} />
      <Txt>{t("m.tools.onDevice")}</Txt>
      <Section title={t("m.tools.exam.mode")}>
        <ChipRow>
          <Chip label={t("exam.removeAll")} selected={mode === "all"} onPress={() => setMode("all")} />
          <Chip label={t("exam.removeAnswersOnly")} selected={mode === "answers_only"} onPress={() => setMode("answers_only")} />
        </ChipRow>
        <Txt v="footnote">{t("m.tools.exam.brushSoon")}</Txt>
      </Section>
      <Section title={t("m.tools.exam.pick")}>
        {docs.length === 0 ? <EmptyState title={t("m.tools.exam.none")} /> : null}
        {docs.map((d) => (
          <Row key={d.id} title={d.title} subtitle={t("common.pages", { count: d.pages })} right={d.id === docId ? <Icon name="check" color={c.primary} /> : null} onPress={() => setDocId(d.id)} />
        ))}
      </Section>
      <Button title={t("exam.blank")} icon="sparkle" disabled={!doc} loading={busy} onPress={() => void run()} />
      {error ? <Banner kind="error" text={t("m.common.failed", { reason: error })} /> : null}
      {result ? (
        <>
          <ChipRow>
            <Chip label={t("exam.original")} selected={!showBlank} onPress={() => setShowBlank(false)} />
            <Chip label={t("exam.blank")} selected={showBlank} onPress={() => setShowBlank(true)} />
          </ChipRow>
          <Image
            source={{ uri: showBlank ? result.blank[0]!.uri : result.originalUri }}
            style={{ width: "100%", aspectRatio: result.blank[0]!.img.width / result.blank[0]!.img.height }}
            resizeMode="contain"
            accessibilityLabel={t(showBlank ? "exam.blank" : "exam.original")}
          />
          <Button title={t("common.save")} icon="check" onPress={() => void keep()} />
          <Button title={t("m.tools.exam.printBlank")} icon="print" kind="secondary" onPress={() => void printImages(result.blank.map((p) => p.uri))} />
        </>
      ) : null}
    </Screen>
  );
}
