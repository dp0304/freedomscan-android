/** Conflict (§8.9.3, §14.3): both versions are kept; "Keep both" is the default. */
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { moveToTrash } from "../../src/lib/library/documents.ts";
import type { DocumentRecord } from "../../src/lib/library/types.ts";
import { syncController } from "../../src/native/sync.ts";
import { useApp } from "../../src/state/app.tsx";
import { useLibraryQuery } from "../../src/state/hooks.ts";
import { DocRow } from "../../src/ui/doc-row.tsx";
import { Banner, Button, EmptyState, Screen, Section, Txt } from "../../src/ui/kit.tsx";

interface Pair {
  original: DocumentRecord;
  copy: DocumentRecord;
}

export default function Conflict() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const app = useApp();
  const { t, i18n, library, deps, settings } = app;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pair = useLibraryQuery(
    async (): Promise<Pair | null> => {
      if (!library || !id) return null;
      const p = await syncController.conflictPair(id);
      if (!p) return null;
      const [original, copy] = await Promise.all([library.repo.getDocument(p.original), library.repo.getDocument(p.copy)]);
      return original && copy ? { original, copy } : null;
    },
    [library, id],
    null,
  );
  const otherName = settings.sync ? i18n.storage(settings.sync.kind) : "";

  const resolve = async (trash: DocumentRecord | null) => {
    if (!pair || !deps) return;
    setBusy(true);
    setError(null);
    try {
      if (trash) await moveToTrash(trash.id, deps);
      const keep = trash?.id === pair.original.id ? pair.copy : pair.original;
      await syncController.resolveConflict(keep.id);
      app.refresh();
      void syncController.syncNow();
      router.back();
    } catch (e) {
      setError(t("m.common.failed", { reason: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t("m.sync.conflict.title") }} />
      {!pair ? (
        <EmptyState icon="check" title={t("m.sync.conflict.none")} />
      ) : (
        <>
          <Txt>{t("m.sync.conflict.body")}</Txt>
          <Section title={t("m.sync.conflict.thisDevice")}>
            <DocRow doc={pair.original} />
          </Section>
          <Section title={t("m.sync.conflict.other", { name: otherName })}>
            <DocRow doc={pair.copy} />
          </Section>
          {error ? <Banner kind="error" text={error} /> : null}
          <Button title={t("m.sync.conflict.keepBoth")} icon="check" loading={busy} onPress={() => void resolve(null)} />
          <Button title={t("m.sync.conflict.keepThis")} kind="secondary" disabled={busy} onPress={() => void resolve(pair.copy)} />
          <Button title={t("m.sync.conflict.keepOther")} kind="secondary" disabled={busy} onPress={() => void resolve(pair.original)} />
          <Txt v="footnote">{t("m.sync.conflict.trashNote")}</Txt>
        </>
      )}
    </Screen>
  );
}
