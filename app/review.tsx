/** Review (§8.3, §13.5): pages, filter, name, type, folder, fields with confidence, destination. */
import type { OcrPage } from "@freedomscan/core";
import type { FilterMode } from "@freedomscan/imaging";
import { DocumentType, MODES_SAVE_TO_PHOTOS_BY_DEFAULT } from "@freedomscan/schema";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Image, Pressable, ScrollView, TextInput, View } from "react-native";
import { destinationPath } from "../src/lib/destination.ts";
import type { FolderRecord } from "../src/lib/library/types.ts";
import { previewTargetPath } from "../src/lib/library/folders.ts";
import { nextRotation } from "../src/lib/pipeline/capture.ts";
import {
  analyzeDocument,
  confirmField,
  confirmType,
  draftNeedsReview,
  editField,
  fieldRows,
  renameDraft,
  setDocumentType,
  setFolderOverride,
  typeLevel,
  type Labels,
  type ReviewDraft,
} from "../src/lib/pipeline/document.ts";
import { MockOcrEngine, SampleOcrEngine } from "../src/lib/pipeline/ocr.ts";
import { sessionStore, type SessionPage } from "../src/lib/session.ts";
import { forgetPage, renderSessionPage } from "../src/native/capture.ts";
import { deviceName } from "../src/native/platform.ts";
import { currentStorageKind, saveSession } from "../src/native/save-flow.ts";
import { useApp, useSession } from "../src/state/app.tsx";
import { Badge, Banner, Button, Chip, ChipRow, EmptyState, Row, Screen, Section, Sheet, ToggleRow, Txt } from "../src/ui/kit.tsx";
import { openCamera } from "../src/ui/navigate.ts";
import { radius, useTheme } from "../src/ui/theme.ts";
import { toast } from "../src/ui/toast.tsx";

const FILTERS: FilterMode[] = ["auto", "color", "grayscale", "bw"];

export default function Review() {
  const app = useApp();
  const { t, i18n, settings, library, locale, region, namer } = app;
  const { c } = useTheme();
  const params = useLocalSearchParams<{ autosave?: string }>();
  const session = useSession();
  const pages = session?.pages ?? [];
  const [selected, setSelected] = useState(0);
  const [draft, setDraft] = useState<ReviewDraft | null>(null);
  const [ocr, setOcr] = useState<OcrPage[]>([]);
  const [copyToPhotos, setCopyToPhotos] = useState(session ? MODES_SAVE_TO_PHOTOS_BY_DEFAULT.has(session.mode) : false);
  const [saving, setSaving] = useState(false);
  const [target, setTarget] = useState("");
  const [sheet, setSheet] = useState<null | "type" | "folder" | { field: string }>(null);
  const [fieldText, setFieldText] = useState("");
  const [reveal, setReveal] = useState(false);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const labels: Labels = useMemo(
    () => ({
      docType: (ty) => i18n.docType(ty),
      field: (k) => i18n.field(k, draft?.meta.type),
      date: (d) => i18n.date(d),
      money: (a, cur) => i18n.money(a, cur),
    }),
    [i18n, draft?.meta.type],
  );
  const engine = useMemo(() => (settings.sampleOcr ? new SampleOcrEngine() : new MockOcrEngine()), [settings.sampleOcr]);
  const allReady = pages.length > 0 && pages.every((p) => p.status === "ready");

  // OCR + analysis once all pages are rendered (TODO(native): Apple Vision / ML Kit OCR engine).
  useEffect(() => {
    if (!session || !allReady || draft) return;
    void (async () => {
      const results = await Promise.all(
        pages.map((p, i) => engine.recognize({ page: i + 1, mode: session.mode, uri: p.outputUri ?? undefined, width: p.outputWidth, height: p.outputHeight, languages: [locale] })),
      );
      setOcr(results);
      setDraft(analyzeDocument({ pages: results, mode: session.mode, locale, region, device: deviceName, now: new Date(), labels }));
    })();
  }, [allReady]);

  useEffect(() => {
    if (!draft || !library) return;
    void previewTargetPath(
      library.repo,
      { folderOverride: draft.folderOverride, folderKey: draft.folderKey, type: draft.meta.type, documentDate: draft.meta.documentDate ?? null },
      namer,
      new Date().getFullYear(),
    ).then(setTarget);
  }, [draft?.folderOverride, draft?.folderKey, draft?.meta.type, library]);

  const save = async () => {
    if (!session || !draft || saving) return;
    setSaving(true);
    try {
      const out = await saveSession(app, session, draft, ocr, { copyToPhotos });
      sessionStore.clear();
      toast(out.pending ? `${t("status.savedTo", { path: out.destination })} ${t("m.review.savedPending")}` : t("status.savedTo", { path: out.destination }));
      if (out.photos === "failed") toast(t("m.review.photosFailed"));
      router.replace("/(tabs)");
    } catch (e) {
      toast(t("m.common.failed", { reason: e instanceof Error ? e.message : String(e) }));
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (params.autosave === "1" && draft && library && !saving) void save();
  }, [draft !== null, library !== null]);

  if (!session || pages.length === 0) {
    return (
      <Screen>
        <EmptyState title={t("m.tools.noDocs")}>
          <Button title={t("common.scan")} onPress={() => openCamera(app.useProfile.cameraDefaultMode)} />
        </EmptyState>
      </Screen>
    );
  }

  const page = pages[Math.min(selected, pages.length - 1)] as SessionPage;
  const update = async (p: SessionPage, patch: Partial<SessionPage>) => {
    sessionStore.updatePage(p.id, { ...patch, status: "processing" });
    const rendered = await renderSessionPage({ ...p, ...patch }, session.mode);
    sessionStore.replacePage(p.id, rendered);
  };
  const setFilter = (f: FilterMode) => {
    for (const p of pages) void update(p, { filter: f });
  };
  const rows = draft ? fieldRows(draft.meta, labels, { reveal }) : [];
  const typeUnsure = draft ? typeLevel(draft) !== "high" && !draft.typeConfirmed : false;
  const sensitive = draft?.meta.sensitivity === "sensitive";
  const noText = ocr.length > 0 && ocr.every((p) => p.lines.length === 0);

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: t("status.reviewPages", { count: pages.length }),
          headerRight: () => <Button kind="text" title={t("common.save")} loading={saving} disabled={!draft || !allReady} onPress={() => void save()} />,
        }}
      />
      <ScrollView horizontal contentContainerStyle={{ gap: 8 }} showsHorizontalScrollIndicator={false}>
        {pages.map((p, i) => (
          <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={t("m.camera.thumbnail", { n: i + 1 })} accessibilityState={{ selected: i === selected }} onPress={() => setSelected(i)}>
            <Image source={p.thumbUri ? { uri: p.thumbUri } : undefined} style={{ width: 60, height: 80, borderRadius: 6, borderWidth: i === selected ? 2 : 1, borderColor: i === selected ? c.primary : c.border, backgroundColor: c.bgSecondary }} />
          </Pressable>
        ))}
        <Pressable accessibilityRole="button" accessibilityLabel={t("m.review.addPage")} onPress={() => router.replace({ pathname: "/camera", params: { mode: session.mode } })} style={{ width: 60, height: 80, borderRadius: 6, borderWidth: 1, borderStyle: "dashed", borderColor: c.borderStrong, alignItems: "center", justifyContent: "center" }}>
          <Txt v="title" color={c.textSecondary}>
            +
          </Txt>
        </Pressable>
      </ScrollView>
      <View style={{ alignItems: "center", backgroundColor: c.bgSecondary, borderRadius: radius.md, padding: 8 }}>
        {page.outputUri ? (
          <Image source={{ uri: page.outputUri }} style={{ width: "100%", aspectRatio: page.outputWidth / Math.max(1, page.outputHeight), maxHeight: 420 }} resizeMode="contain" accessibilityLabel={t("m.camera.thumbnail", { n: selected + 1 })} />
        ) : (
          <Txt>{t("m.camera.processing")}</Txt>
        )}
      </View>
      <ChipRow>
        <Chip label={t("m.crop.rotate")} icon="rotate" onPress={() => void update(page, { rotation: nextRotation(page.rotation) })} />
        <Chip label={t("m.crop.title")} icon="crop" onPress={() => router.push({ pathname: "/crop", params: { page: page.id } })} />
        <Chip label={t("m.review.moveEarlier")} onPress={() => { sessionStore.movePage(page.id, -1); setSelected(Math.max(0, selected - 1)); }} />
        <Chip label={t("m.review.moveLater")} onPress={() => { sessionStore.movePage(page.id, 1); setSelected(Math.min(pages.length - 1, selected + 1)); }} />
        <Chip label={t("common.retake")} onPress={() => router.replace({ pathname: "/camera", params: { mode: session.mode, retake: page.id } })} />
        {pages.length > 1 ? <Chip label={t("m.review.deletePage")} icon="trash" onPress={() => { forgetPage(page.id); sessionStore.removePage(page.id); setSelected(0); }} /> : null}
      </ChipRow>
      {page.suggestRetake ? <Banner kind="warning" text={t("error.blurry")} action={{ label: t("common.retake"), onPress: () => router.replace({ pathname: "/camera", params: { mode: session.mode, retake: page.id } }) }} /> : null}
      <Section title={t("m.review.filter")}>
        <ChipRow>
          {FILTERS.map((f) => (
            <Chip key={f} label={t(`m.filter.${f}`)} selected={page.filter === f} onPress={() => setFilter(f)} />
          ))}
        </ChipRow>
      </Section>
      {!draft ? (
        <Banner text={t("m.review.analyzing")} />
      ) : (
        <>
          {noText ? <Banner text={t("m.review.ocrUnavailable")} /> : null}
          {draftNeedsReview(draft) && !noText ? <Banner kind="warning" text={t("error.lowConfidence")} /> : null}
          {session.mode === "business_card" ? <Banner text={t("m.review.businessCardSoon")} /> : null}
          <Section title={t("m.review.name")}>
            <TextInput
              value={draft.fileName}
              onChangeText={(v) => setDraft(renameDraft(draft, v))}
              accessibilityLabel={t("m.review.name")}
              style={{ borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, padding: 12, fontSize: 17, color: c.text }}
            />
          </Section>
          <Row
            title={`${t("m.review.type")}: ${i18n.docType(draft.meta.type)}`}
            right={typeUnsure ? <Badge tone="warning" label={t("confidence.pleaseConfirm")} /> : null}
            onPress={() => setSheet("type")}
            chevron
          />
          <Row title={`${t("m.review.folder")}: ${target.split("/").join(" › ")}`} right={<Txt color={c.primary}>{t("common.change")}</Txt>} onPress={async () => {
            if (library) setFolders(await library.repo.listFolders());
            setSheet("folder");
          }} />
          <Section title={t("m.review.fields")} action={rows.some((r) => r.sensitive) ? { label: reveal ? t("m.review.hide") : t("m.review.reveal"), onPress: () => setReveal(!reveal) } : undefined}>
            {rows.length === 0 ? <Txt v="secondary" color={c.textSecondary}>{t("m.review.noFields")}</Txt> : null}
            {rows.map((r) => (
              <Row
                key={r.key}
                title={r.display || "—"}
                subtitle={r.label}
                right={r.needsConfirm ? <Badge tone="warning" label={t("confidence.pleaseConfirm")} /> : <Badge tone="success" label="✓" />}
                onPress={() => {
                  setFieldText(r.value === null ? "" : String(r.value));
                  setSheet({ field: r.key });
                }}
                accessibilityLabel={`${r.label}: ${r.display}${r.needsConfirm ? `, ${t("confidence.pleaseConfirm")}` : ""}`}
              />
            ))}
          </Section>
          {sensitive ? <Txt v="footnote" color={c.textSecondary}>{t("m.review.sensitiveNote")}</Txt> : null}
          <ToggleRow title={t("storage.saveCopyToPhotos")} value={copyToPhotos} onChange={setCopyToPhotos} />
          <Txt v="secondary" color={c.textSecondary}>
            {t("status.willSaveTo", { path: library ? destinationPath(i18n.storage(currentStorageKind(app)), library.rootName, target, t("m.common.pathSeparator")) : "…" })}
          </Txt>
          <Button title={t("common.save")} loading={saving} disabled={!allReady} onPress={() => void save()} />
        </>
      )}
      <Sheet visible={sheet === "type"} onClose={() => setSheet(null)} title={t("m.review.chooseType")}>
        <ChipRow>
          {DocumentType.options.map((ty) => (
            <Chip
              key={ty}
              label={i18n.docType(ty)}
              selected={draft?.meta.type === ty}
              onPress={() => {
                if (draft) setDraft(confirmType(draft.meta.type === ty ? draft : setDocumentType(draft, ty)));
                setSheet(null);
              }}
            />
          ))}
        </ChipRow>
      </Sheet>
      <Sheet visible={sheet === "folder"} onClose={() => setSheet(null)} title={t("m.review.chooseFolder")}>
        {folders.map((f) => (
          <Row
            key={f.id}
            title={f.path.split("/").join(" › ")}
            onPress={() => {
              if (draft) setDraft(setFolderOverride(draft, f.path));
              setSheet(null);
            }}
          />
        ))}
      </Sheet>
      <Sheet visible={typeof sheet === "object" && sheet !== null} onClose={() => setSheet(null)} title={t("m.review.editField", { field: typeof sheet === "object" && sheet ? i18n.field(sheet.field, draft?.meta.type) : "" })}>
        <TextInput
          value={fieldText}
          onChangeText={setFieldText}
          autoFocus
          style={{ borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, padding: 12, fontSize: 17, color: c.text }}
        />
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button
            kind="secondary"
            style={{ flex: 1 }}
            title={t("common.confirm")}
            onPress={() => {
              if (draft && typeof sheet === "object" && sheet) setDraft(confirmField(draft, sheet.field));
              setSheet(null);
            }}
          />
          <Button
            style={{ flex: 1 }}
            title={t("common.save")}
            onPress={() => {
              if (draft && typeof sheet === "object" && sheet) {
                const old = draft.meta.fields.find((f) => f.key === sheet.field)?.value;
                const value = typeof old === "number" && fieldText.trim() !== "" && !Number.isNaN(Number(fieldText)) ? Number(fieldText) : fieldText;
                setDraft(editField(draft, sheet.field, value));
              }
              setSheet(null);
            }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
