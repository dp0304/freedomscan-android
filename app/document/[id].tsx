/** Document page (§8.8.2): pages, share/print/Photos/trash, info panel (type, fields, tags, folder, reminders, versions, text). */
import { DocumentType, TRASH_RETENTION_DAYS, type VersionInfo } from "@freedomscan/schema";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Image, ScrollView, TextInput, useWindowDimensions, View } from "react-native";
import {
  moveDocument,
  moveToTrash,
  pdfPathOf,
  readVersionHistory,
  renameDocument,
  restoreFromTrash,
  updateDocumentMeta,
} from "../../src/lib/library/documents.ts";
import { pagePreviewPath } from "../../src/lib/library/files.ts";
import type { DocumentRecord, FolderRecord, ReminderRecord } from "../../src/lib/library/types.ts";
import { fieldRows, safeFileName, type Labels } from "../../src/lib/pipeline/document.ts";
import { printImages, printPdf, saveToPhotos, shareFile } from "../../src/native/platform.ts";
import { useApp, useSyncStatus } from "../../src/state/app.tsx";
import { SyncBadge } from "../../src/ui/sync-badge.tsx";
import { useLibraryQuery } from "../../src/state/hooks.ts";
import { Badge, Banner, Button, Chip, ChipRow, EmptyState, Row, Screen, Section, Sheet, ToggleRow, Txt } from "../../src/ui/kit.tsx";
import { radius, useTheme } from "../../src/ui/theme.ts";
import { toast } from "../../src/ui/toast.tsx";

type SheetKind = null | "type" | "folder" | "rename" | "tag" | { field: string };

export default function DocumentPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n, library, deps, refresh, syncReminders, settings } = useApp();
  const sync = useSyncStatus();
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const [reveal, setReveal] = useState(false);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [text, setText] = useState("");
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const data = useLibraryQuery(
    async () => {
      if (!library) return null;
      const doc = await library.repo.getDocument(id);
      if (!doc) return { doc: null, versions: [] as VersionInfo[], reminders: [] as ReminderRecord[] };
      const [versions, reminders] = await Promise.all([readVersionHistory(library.files, id), library.repo.listReminders()]);
      return { doc, versions, reminders: reminders.filter((r) => r.documentId === id) };
    },
    [library, id],
    null,
  );
  const doc = data?.doc;
  if (!library || !deps || !data) return <Screen><Txt>{t("m.common.working")}</Txt></Screen>;
  if (!doc) return <Screen><EmptyState title={t("error.notFound")} /></Screen>;

  const labels: Labels = { docType: (ty) => i18n.docType(ty), field: (k) => i18n.field(k, doc.type), date: (d) => i18n.date(d), money: (a, cur) => i18n.money(a, cur) };
  const pageUris = Array.from({ length: doc.pages }, (_, i) => library.files.uri(pagePreviewPath(doc.id, i + 1)));
  const pdfUri = library.files.uri(pdfPathOf(doc));
  const ready = doc.fileStatus === "ready";
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      refresh();
    } catch (e) {
      toast(t("m.common.failed", { reason: e instanceof Error ? e.message : String(e) }));
    }
  };
  const confirmSensitive = (go: () => void) => {
    if (doc.sensitivity !== "sensitive") return go();
    Alert.alert(t("error.shareSensitive"), undefined, [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("error.shareSensitive.shareAnyway"), onPress: go },
    ]);
  };
  const share = () => confirmSensitive(() => void (ready ? shareFile(pdfUri, "application/pdf", doc.title) : shareFile(pageUris[0] as string, "image/jpeg", doc.title)));
  const trash = () =>
    run(async () => {
      await moveToTrash(doc.id, deps);
      void syncReminders();
      toast(t("status.movedToTrash", { days: TRASH_RETENTION_DAYS }), {
        label: t("common.undo"),
        onPress: () => void restoreFromTrash(doc.id, deps).then(() => refresh()),
      });
      router.back();
    });

  return (
    <Screen>
      <Stack.Screen options={{ title: doc.title }} />
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }}>
        {pageUris.map((uri, i) => (
          <View key={uri} style={{ width, paddingHorizontal: 16 }}>
            <Image source={{ uri }} resizeMode="contain" style={{ width: "100%", height: 440, backgroundColor: c.bgSecondary, borderRadius: radius.md }} accessibilityLabel={t("common.pageOf", { page: i + 1, total: doc.pages })} />
          </View>
        ))}
      </ScrollView>
      <Txt v="footnote" color={c.textSecondary} center>
        {t("common.pages", { count: doc.pages })}
      </Txt>
      {!ready ? <Banner text={t("m.doc.pendingPdf")} /> : null}
      <ChipRow>
        <Chip icon="share" label={t("common.share")} onPress={share} />
        <Chip icon="print" label={t("common.print")} onPress={() => void (ready ? printPdf(pdfUri) : printImages(pageUris))} />
        <Chip icon="photos" label={t("m.doc.saveToPhotos")} onPress={() => void saveToPhotos(pageUris, t("app.name")).then((ok) => toast(ok ? t("m.doc.savedToPhotos") : t("m.review.photosFailed")))} />
        <Chip label={t("common.rename")} onPress={() => { setText(doc.title); setSheet("rename"); }} />
        <Chip icon="trash" label={t("m.doc.moveToTrash")} onPress={() => void trash()} />
      </ChipRow>
      <Section title={t("m.doc.info")}>
        <Row title={`${t("m.review.type")}: ${i18n.docType(doc.type)}`} onPress={() => setSheet("type")} chevron />
        <Row
          title={`${t("m.doc.location")}: ${doc.folderPath.split("/").join(" › ")}`}
          subtitle={t("m.doc.scanned", { date: i18n.date(doc.capturedAt) })}
          onPress={async () => {
            setFolders(await library.repo.listFolders());
            setSheet("folder");
          }}
          chevron
        />
        {doc.sensitivity === "sensitive" ? <Badge label={t("sensitivity.sensitive")} /> : null}
        {settings.sync && sync.state !== "off" ? (
          <Row
            title={`${t("m.sync.title")}: ${i18n.storage(settings.sync.kind)}`}
            right={<SyncBadge state={sync.states[doc.id] ?? "local"} />}
            onPress={sync.states[doc.id] === "conflict" ? () => router.push({ pathname: "/conflict/[id]", params: { id: doc.id } }) : undefined}
            chevron={sync.states[doc.id] === "conflict"}
          />
        ) : null}
      </Section>
      <Section title={t("m.review.fields")} action={{ label: reveal ? t("m.review.hide") : t("m.review.reveal"), onPress: () => setReveal(!reveal) }}>
        {fieldRows(doc.meta, labels, { reveal }).map((r) => (
          <Row
            key={r.key}
            title={r.display || "—"}
            subtitle={r.label}
            right={r.needsConfirm ? <Badge tone="warning" label={t("confidence.pleaseConfirm")} /> : null}
            onPress={() => {
              setText(r.value === null ? "" : String(r.value));
              setSheet({ field: r.key });
            }}
          />
        ))}
      </Section>
      <Section title={t("m.doc.tags")}>
        <ChipRow>
          {doc.tags.map((tag) => (
            <Chip key={tag} label={`#${tag} ✕`} onPress={() => void run(() => updateDocumentMeta(doc.id, { tags: doc.tags.filter((x) => x !== tag) }, deps))} />
          ))}
          <Chip icon="plus" label={t("m.doc.addTag")} onPress={() => { setText(""); setSheet("tag"); }} />
        </ChipRow>
      </Section>
      {data.reminders.length > 0 ? (
        <Section title={t("m.doc.reminders")}>
          {data.reminders.map((r) => (
            <ToggleRow
              key={r.id}
              title={t(`reminder.${r.kind}`)}
              desc={`${i18n.date(r.dueDate)} · ${i18n.relativeDays(r.dueDate)}`}
              value={r.enabled}
              onChange={(enabled) =>
                void run(async () => {
                  await library.repo.replaceReminders(doc.id, data.reminders.map((x) => (x.id === r.id ? { ...x, enabled } : x)));
                  await syncReminders();
                })
              }
            />
          ))}
        </Section>
      ) : null}
      <Section title={t("m.doc.versions")}>
        {data.versions
          .slice()
          .reverse()
          .map((v) => (
            <Row
              key={v.number}
              title={`${t("m.doc.version", { number: v.number })}${v.label ? ` · ${v.label === "blank" ? t("exam.blank") : v.label === "original" ? t("exam.original") : v.label}` : ""}`}
              subtitle={`${v.author.device ? t("m.doc.author.meOn", { device: v.author.device }) : t("m.doc.author.me")} · ${i18n.date(v.createdAt)}`}
            />
          ))}
        <Txt v="footnote" color={c.textSecondary}>
          {t("status.originalUnchanged")}
        </Txt>
      </Section>
      <Section title={t("m.doc.text")}>
        <Txt v="secondary" selectable color={doc.text ? c.text : c.textSecondary}>
          {doc.text || t("m.doc.noText")}
        </Txt>
      </Section>

      <Sheet visible={sheet === "type"} onClose={() => setSheet(null)} title={t("m.review.chooseType")}>
        <ChipRow>
          {DocumentType.options.map((ty) => (
            <Chip key={ty} label={i18n.docType(ty)} selected={doc.type === ty} onPress={() => { setSheet(null); void run(() => updateDocumentMeta(doc.id, { type: ty }, deps)); }} />
          ))}
        </ChipRow>
      </Sheet>
      <Sheet visible={sheet === "folder"} onClose={() => setSheet(null)} title={t("m.doc.moveTitle")}>
        {folders.map((f) => (
          <Row
            key={f.id}
            title={f.path.split("/").join(" › ")}
            onPress={() => {
              setSheet(null);
              void run(async () => {
                const moved: DocumentRecord = await moveDocument(doc.id, f, deps);
                toast(t("m.doc.moved", { path: moved.folderPath.split("/").join(" › ") }));
              });
            }}
          />
        ))}
      </Sheet>
      <Sheet
        visible={sheet !== null && sheet !== "type" && sheet !== "folder"}
        onClose={() => setSheet(null)}
        title={sheet === "rename" ? t("m.doc.renameTitle") : sheet === "tag" ? t("m.doc.addTag") : typeof sheet === "object" && sheet ? t("m.review.editField", { field: i18n.field(sheet.field, doc.type) }) : ""}
      >
        <TextInput value={text} onChangeText={setText} autoFocus style={{ borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, padding: 12, fontSize: 17, color: c.text }} />
        <Button
          title={t("common.save")}
          onPress={() => {
            const s = sheet;
            setSheet(null);
            const v = text.trim();
            if (s === "rename" && v) void run(() => renameDocument(doc.id, v, safeFileName(v), deps));
            else if (s === "tag" && v) void run(() => updateDocumentMeta(doc.id, { tags: [...new Set([...doc.tags, v.replace(/^#/, "")])] }, deps));
            else if (typeof s === "object" && s) {
              const fields = doc.meta.fields.map((f) => (f.key === s.field ? { ...f, value: typeof f.value === "number" && v !== "" && !Number.isNaN(Number(v)) ? Number(v) : v, confirmed: true, confidence: 1 } : f));
              if (!fields.some((f) => f.key === s.field)) fields.push({ key: s.field, value: v, confidence: 1, confirmed: true });
              void run(() => updateDocumentMeta(doc.id, { fields, needsReview: false }, deps));
            }
          }}
        />
      </Sheet>
    </Screen>
  );
}
