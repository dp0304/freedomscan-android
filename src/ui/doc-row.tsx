import { router } from "expo-router";
import { thumbPath } from "../lib/library/files.ts";
import type { DocumentRecord } from "../lib/library/types.ts";
import { useApp, useSyncStatus } from "../state/app.tsx";
import { SyncBadge } from "./sync-badge.tsx";
import { Badge, Row, Thumb } from "./kit.tsx";
import { View } from "react-native";

export function DocRow({ doc, subtitle }: { doc: DocumentRecord; subtitle?: string }) {
  const { library, i18n, t } = useApp();
  const sync = useSyncStatus();
  const syncState = sync.state === "off" ? null : (sync.states[doc.id] ?? "local");
  const date = doc.documentDate ?? doc.capturedAt.slice(0, 10);
  return (
    <Row
      tall
      title={doc.title}
      subtitle={subtitle ?? `${i18n.date(date, "short")} · ${doc.folderPath}`}
      left={<Thumb uri={library ? library.files.uri(thumbPath(doc.id)) : null} />}
      right={
        <View style={{ gap: 4, alignItems: "flex-end" }}>
          {doc.needsReview ? <Badge tone="warning" label={t("m.docs.filter.toSort")} /> : null}
          {doc.fileStatus === "pending_pdf" ? <Badge label={t("m.docs.filter.pendingPdf")} /> : null}
          {doc.sensitivity === "sensitive" ? <Badge label={t("sensitivity.sensitive")} /> : null}
          {syncState ? <SyncBadge state={syncState} /> : null}
        </View>
      }
      chevron
      onPress={() => router.push({ pathname: "/document/[id]", params: { id: doc.id } })}
    />
  );
}
