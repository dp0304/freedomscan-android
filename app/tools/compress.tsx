/** Compress to a target size (§8.4): re-encodes page images on device, keeps the text layer. */
import { compressPdf } from "@freedomscan/pdf";
import { COMPRESS_TARGETS_BYTES } from "@freedomscan/schema";
import { Stack } from "expo-router";
import { useState } from "react";
import { jsImageCodec } from "../../src/lib/codec/jpeg.ts";
import { pdfPathOf } from "../../src/lib/library/documents.ts";
import type { DocumentRecord } from "../../src/lib/library/types.ts";
import { writeCacheFile } from "../../src/native/files.ts";
import { shareFile } from "../../src/native/platform.ts";
import { previewRasterizer } from "../../src/native/tool-images.ts";
import { useApp } from "../../src/state/app.tsx";
import { useLibraryQuery } from "../../src/state/hooks.ts";
import { Banner, Button, Chip, ChipRow, EmptyState, Row, Screen, Section, Txt } from "../../src/ui/kit.tsx";
import { Icon } from "../../src/ui/icons.tsx";
import { useTheme } from "../../src/ui/theme.ts";

type Outcome = { kind: "success" | "warning" | "error"; text: string; uri?: string };

export default function Compress() {
  const app = useApp();
  const { t, i18n, library } = app;
  const { c } = useTheme();
  const docs = useLibraryQuery(async () => (library ? (await library.repo.listDocuments()).filter((d) => d.fileStatus === "ready") : []), [library], [] as DocumentRecord[]);
  const [docId, setDocId] = useState<string | null>(null);
  const [target, setTarget] = useState<number>(COMPRESS_TARGETS_BYTES[1]);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<Outcome | null>(null);
  const doc = docs.find((d) => d.id === docId) ?? null;

  const run = async () => {
    if (!library || !doc) return;
    setBusy(true);
    setOut(null);
    try {
      const pdf = await library.files.read(pdfPathOf(doc));
      if (pdf.byteLength <= target) {
        setOut({ kind: "success", text: t("m.tools.compress.alreadySmall", { target: i18n.bytes(target) }) });
        return;
      }
      const res = await compressPdf(pdf, { maxBytes: target }, { codec: jsImageCodec, rasterizer: previewRasterizer(library.files, doc) });
      const uri = await writeCacheFile(res.pdf, "compressed", doc.fileName);
      const sizes = t("m.tools.compress.result", { before: i18n.bytes(pdf.byteLength), after: i18n.bytes(res.bytes) });
      setOut(
        res.achieved
          ? { kind: "success", text: sizes, uri }
          : { kind: "warning", text: `${sizes}\n${t("m.tools.compress.notReached", { target: i18n.bytes(target), size: i18n.bytes(res.bytes) })}`, uri },
      );
    } catch (e) {
      setOut({ kind: "error", text: t("m.common.failed", { reason: e instanceof Error ? e.message : String(e) }) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t("tool.compressToSize") }} />
      <Txt>{t("m.tools.onDevice")}</Txt>
      <Section title={t("m.tools.compress.target")}>
        <ChipRow>
          {COMPRESS_TARGETS_BYTES.map((b) => (
            <Chip key={b} label={i18n.bytes(b)} selected={b === target} onPress={() => setTarget(b)} />
          ))}
        </ChipRow>
      </Section>
      {out ? (
        <Banner kind={out.kind} text={out.text} action={out.uri ? { label: t("common.share"), onPress: () => void shareFile(out.uri as string, "application/pdf", doc?.title) } : undefined} />
      ) : null}
      <Button title={t("m.tools.compress.go")} disabled={!doc} loading={busy} onPress={() => void run()} />
      <Section title={t("m.tools.pickDoc")}>
        {docs.length === 0 ? <EmptyState title={t("m.tools.noDocs")} /> : null}
        {docs.map((d) => (
          <Row key={d.id} title={d.title} subtitle={i18n.bytes(d.sizeBytes)} right={d.id === docId ? <Icon name="check" color={c.primary} /> : null} onPress={() => setDocId(d.id)} />
        ))}
      </Section>
    </Screen>
  );
}
