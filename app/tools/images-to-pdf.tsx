/** Images → PDF (§13.6), on device. */
import { Stack, router } from "expo-router";
import { useState } from "react";
import { encodeJpeg } from "../../src/lib/codec/jpeg.ts";
import type { PageImage } from "../../src/lib/library/documents.ts";
import { makeThumbnail } from "../../src/lib/pipeline/capture.ts";
import { isoDate } from "../../src/lib/time.ts";
import { loadImage } from "../../src/native/capture.ts";
import { pickImages } from "../../src/native/platform.ts";
import { saveToolDocument } from "../../src/native/tool-save.ts";
import { useApp } from "../../src/state/app.tsx";
import { Banner, Button, Screen, Txt } from "../../src/ui/kit.tsx";

export default function ImagesToPdf() {
  const app = useApp();
  const { t } = app;
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    const picked = await pickImages(true);
    if (picked.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const pages: PageImage[] = [];
      for (const p of picked) {
        const { image } = await loadImage(p, 2000);
        pages.push({ jpeg: encodeJpeg(image, 0.85), width: image.width, height: image.height, dpi: 150, thumbJpeg: encodeJpeg(makeThumbnail(image), 0.7) });
      }
      const res = await saveToolDocument(app, { title: t("m.tools.imagesTitle", { date: isoDate(new Date()) }), type: "other", folderKey: "inbox", pages, source: "photos" });
      setResult({ id: res.record.id, text: res.pending ? `${t("status.savedTo", { path: res.destination })} ${t("m.review.savedPending")}` : t("status.savedTo", { path: res.destination }) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: t("tool.imagesToPdf") }} />
      <Txt>{t("m.tools.onDevice")}</Txt>
      <Button title={t("m.tools.pickImages")} icon="photos" loading={busy} onPress={() => void run()} />
      {error ? <Banner kind="error" text={t("m.common.failed", { reason: error })} /> : null}
      {result ? <Banner kind="success" text={result.text} action={{ label: t("common.open"), onPress: () => router.push({ pathname: "/document/[id]", params: { id: result.id } }) }} /> : null}
    </Screen>
  );
}
