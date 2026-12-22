/** Storage (§7): where documents live, usage, export, sidecars. Cloud options connect with accounts. */
import { DEFAULT_VERSION_RETENTION, type StorageKind } from "@freedomscan/schema";
import { createZip } from "@freedomscan/sync";
import { router, Stack } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";
import { rebuildPendingPdfs } from "../../src/lib/library/documents.ts";
import { collectLibraryFiles } from "../../src/lib/library/export.ts";
import type { DocumentRecord } from "../../src/lib/library/types.ts";
import { storageOptions } from "../../src/lib/region.ts";
import { isCredentialKind } from "../../src/lib/sync/targets.ts";
import { syncController } from "../../src/native/sync.ts";
import { SyncBadge } from "../../src/ui/sync-badge.tsx";
import { isoDate } from "../../src/lib/time.ts";
import { writeCacheFile } from "../../src/native/files.ts";
import { platform, shareFile } from "../../src/native/platform.ts";
import { useApp, useSyncStatus } from "../../src/state/app.tsx";
import { useLibraryQuery } from "../../src/state/hooks.ts";
import { Banner, Button, Row, Screen, Section, ToggleRow, Txt } from "../../src/ui/kit.tsx";
import { toast } from "../../src/ui/toast.tsx";
import { StorageCard } from "../onboarding.tsx";

const EXPORT_MAX_BYTES = 512 * 1024 ** 2;

export default function StorageScreen() {
  const app = useApp();
  const { t, i18n, settings, update, profile, library, deps } = app;
  const current: StorageKind = settings.onboarding.storage ?? "device";
  const groups = storageOptions(profile, platform);
  const docs = useLibraryQuery(async () => (library ? library.repo.listDocuments() : []), [library], [] as DocumentRecord[]);
  const used = docs.reduce((n, d) => n + d.sizeBytes, 0);
  const [busy, setBusy] = useState<"export" | "rebuild" | null>(null);

  const sync = useSyncStatus();
  const target = settings.sync;
  const remember = (kind: StorageKind) => update((s) => ({ ...s, onboarding: { ...s.onboarding, storage: kind, storageChosenLater: false } }));

  const disconnect = () => {
    if (!target) return;
    Alert.alert(t("m.sync.disconnect"), t("m.sync.disconnectConfirm", { name: i18n.storage(target.kind) }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("m.sync.disconnect"),
        style: "destructive",
        onPress: () => {
          void syncController.disconnect(target).then(() => update((s) => ({ ...s, sync: null, onboarding: { ...s.onboarding, storage: "device" } })));
        },
      },
    ]);
  };

  const choose = (kind: StorageKind) => {
    if (kind === current && (kind === "device" || target?.kind === kind)) return;
    if (kind === "device") return target ? disconnect() : remember(kind);
    if (isCredentialKind(kind)) return router.push({ pathname: "/me/connect", params: { kind } });
    // OAuth drives and iCloud: remembered, not connected yet (TODO: expo-auth-session / native iCloud).
    remember(kind);
    toast(t("m.sync.oauthSoon", { name: i18n.storage(kind) }));
  };

  const exportAll = async () => {
    if (!library) return;
    setBusy("export");
    try {
      const { entries, truncated } = await collectLibraryFiles(library.files, { maxBytes: EXPORT_MAX_BYTES });
      const zip = await createZip(entries);
      const uri = await writeCacheFile(zip, "export", `${library.rootName} ${isoDate(new Date())}.zip`);
      if (truncated) toast(t("m.storage.exportTruncated", { size: i18n.bytes(EXPORT_MAX_BYTES) }));
      await shareFile(uri, "application/zip", t("storage.exportAll"));
    } catch (e) {
      toast(t("m.common.failed", { reason: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  };

  const rebuild = async () => {
    if (!deps) return;
    setBusy("rebuild");
    try {
      const r = await rebuildPendingPdfs(deps);
      app.refresh();
      toast(t("m.storage.rebuildResult", { count: r.rebuilt }));
    } catch (e) {
      toast(t("m.common.failed", { reason: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t("nav.storage") }} />
      <Section title={t("m.storage.where")}>
        {current !== "device" && target?.kind !== current ? <Banner kind="info" text={t("m.storage.chosenNotConnected", { name: i18n.storage(current) })} /> : null}
        <Txt v="secondary">
          {platform === "ios"
            ? t("m.storage.deviceLocationIos", { app: profile.brand.latin, root: library?.rootName ?? "" })
            : t("m.storage.deviceLocationAndroid")}
        </Txt>
        <Txt v="footnote">{t("m.storage.used", { size: i18n.bytes(used), count: docs.length })}</Txt>
        {[...groups.main, ...groups.advanced].map((info) => (
          <StorageCard key={info.kind} info={info} selected={info.kind === current} onPress={() => choose(info.kind)} />
        ))}
      </Section>
      {target ? (
        <Section title={t("m.sync.title")}>
          {!library?.persistentIndex ? <Banner kind="warning" text={t("m.sync.indexUnavailable")} /> : null}
          <Row
            title={target.accountLabel ? `${i18n.storage(target.kind)} · ${target.accountLabel}` : i18n.storage(target.kind)}
            subtitle={sync.lastSyncAt ? t("sync.syncedAgo", { time: i18n.relativeDays(sync.lastSyncAt) }) : t("m.sync.never")}
            right={sync.state !== "off" ? <SyncBadge state={sync.running ? "syncing" : sync.state} /> : null}
          />
          {sync.counts.local + sync.counts.failed + sync.counts.offline > 0 ? (
            <Txt v="footnote">{t("sync.pending", { count: sync.counts.local + sync.counts.failed + sync.counts.offline })}</Txt>
          ) : null}
          {sync.error ? <Banner kind="error" text={t("m.sync.connectFailed", { reason: sync.error })} /> : null}
          {Object.entries(sync.states)
            .filter(([, st]) => st === "conflict")
            .slice(0, 1)
            .map(([id]) => (
              <Banner
                key={id}
                kind="warning"
                text={t("m.sync.conflicts", { count: sync.counts.conflict })}
                action={{ label: t("common.open"), onPress: () => router.push({ pathname: "/conflict/[id]", params: { id } }) }}
              />
            ))}
          <Button title={t("m.sync.now")} icon="rotate" loading={sync.running} onPress={() => void syncController.syncNow()} />
          <Button title={t("m.sync.disconnect")} kind="text" onPress={disconnect} />
        </Section>
      ) : null}
      <Section>
        <ToggleRow title={t("storage.sidecars")} value={settings.writeSidecars} onChange={(v) => update((s) => ({ ...s, writeSidecars: v }))} />
        <Row title={t("storage.remoteAccess.title")} subtitle={t("m.storage.remoteAccessSoon")} />
        <Txt v="footnote">{t("storage.versionRetention", { count: DEFAULT_VERSION_RETENTION.keepLast, days: DEFAULT_VERSION_RETENTION.maxAgeDays })}</Txt>
      </Section>
      <Section>
        <Button title={busy === "export" ? t("m.storage.exporting") : t("storage.exportAll")} icon="share" loading={busy === "export"} disabled={!library} onPress={() => void exportAll()} />
        <Button title={t("m.storage.rebuildPdfs")} kind="secondary" loading={busy === "rebuild"} disabled={!deps} onPress={() => void rebuild()} />
        <Row title={t("m.storage.migrate")} subtitle={t("m.storage.migrateSoon")} />
      </Section>
    </Screen>
  );
}
