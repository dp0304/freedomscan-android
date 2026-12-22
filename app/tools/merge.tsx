/** Merge documents (§13.6): pages of the chosen documents, in order, become one new document. */
import { embedDocumentMeta, mergePdfs } from "@freedomscan/pdf";
import { router, Stack } from "expo-router";
import { useState } from "react";
import { pdfPathOf, type PageImage } from "../../src/lib/library/documents.ts";
import type { DocumentRecord } from "../../src/lib/library/types.ts";
import { withFallbackAsync } from "../../src/lib/safe.ts";
import { isoDate } from "../../src/lib/time.ts";
import { documentPages, saveToolDocument } from "../../src/native/tool-save.ts";
import { useApp } from "../../src/state/app.tsx";
import { useLibraryQuery } from "../../src/state/hooks.ts";
import { Badge, Banner, Button, EmptyState, Row, Screen, Txt } from "../../src/ui/kit.tsx";

export default function Merge() {
  const app = useApp();
  const { t, library } = app;
  const docs = useLibraryQuery(async () => (library ? library.repo.listDocuments() : []), [library], [] as DocumentRecord[]);
  const [order, setOrder] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string; id?: string } | null>(null);
  const toggle = (id: string) => setOrder((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));

  const merge = async () => {
    if (!library) return;
    setBusy(true);
    setMsg(null);
    try {
      const chosen = order.map((id) => docs.find((d) => d.id === id)).filter((d): d is DocumentRecord => Boolean(d));
      const pages: PageImage[] = [];
      for (const d of chosen) pages.push(...(await documentPages(app, d)));
      const res = await saveToolDocument(app, {
        title: t("m.tools.merge.title", { date: isoDate(new Date()) }),
        type: "other",
        folderKey: "inbox",
        pages,
        source: "import",
        sensitive: chosen.some((d) => d.sensitivity === "sensitive"),
        text: chosen.map((d) => d.text).join("\n\n"),
      });
      // Prefer a real PDF merge (keeps the text layers) when every source PDF exists.
      if (!res.pending && chosen.every((d) => d.fileStatus === "ready")) {
        await withFallbackAsync(
          "pdf.mergePdfs",
          async () => {
            const merged = await mergePdfs(await Promise.all(chosen.map((d) => library.files.read(pdfPathOf(d)))));
            await library.files.write(res.pdfPath as string, await embedDocumentMeta(merged, res.record.meta));
          },
          async () => undefined,
        );
      }
      setOrder([]);
      setMsg({ kind: "success", text: t("status.savedTo", { path: res.destination }), id: res.record.id });
    } catch (e) {
      setMsg({ kind: "error", text: t("m.common.failed", { reason: e instanceof Error ? e.message : String(e) }) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t("tool.merge") }} />
      <Txt>{t("m.tools.merge.hint")}</Txt>
      {msg ? <Banner kind={msg.kind} text={msg.text} action={msg.id ? { label: t("common.open"), onPress: () => router.push({ pathname: "/document/[id]", params: { id: msg.id as string } }) } : undefined} /> : null}
      {docs.length === 0 ? <EmptyState title={t("m.tools.noDocs")} /> : null}
      {docs.map((d) => {
        const n = order.indexOf(d.id);
        return <Row key={d.id} title={d.title} subtitle={t("common.pages", { count: d.pages })} right={n >= 0 ? <Badge tone="success" label={String(n + 1)} /> : null} onPress={() => toggle(d.id)} />;
      })}
      <Button title={t("m.tools.merge.go", { count: order.length })} disabled={order.length < 2} loading={busy} onPress={() => void merge()} />
    </Screen>
  );
}
