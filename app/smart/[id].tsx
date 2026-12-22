/** Smart folders: saved queries over the local index. */
import { Stack, useLocalSearchParams } from "expo-router";
import { useApp } from "../../src/state/app.tsx";
import { useLibraryQuery } from "../../src/state/hooks.ts";
import { DocRow } from "../../src/ui/doc-row.tsx";
import { EmptyState, Screen } from "../../src/ui/kit.tsx";
import { addDays, isoDate } from "../../src/lib/time.ts";
import type { DocumentRecord } from "../../src/lib/library/types.ts";

export default function Smart() {
  const { id, tag } = useLocalSearchParams<{ id: string; tag?: string }>();
  const { t, library } = useApp();
  const docs = useLibraryQuery(
    async (): Promise<DocumentRecord[]> => {
      if (!library) return [];
      const repo = library.repo;
      const now = new Date();
      switch (id) {
        case "toSort":
          return repo.listDocuments({ needsReview: true });
        case "pendingPdf":
          return repo.listDocuments({ fileStatus: "pending_pdf" });
        case "receiptsThisYear":
          return (await repo.listDocuments({ type: "receipt" })).filter((d) => (d.documentDate ?? d.capturedAt).startsWith(String(now.getFullYear())));
        case "sensitive":
          return (await repo.listDocuments()).filter((d) => d.sensitivity === "sensitive");
        case "recent":
          return (await repo.listDocuments({ sort: "captured_at" })).filter((d) => d.capturedAt.slice(0, 10) >= isoDate(addDays(now, -7)));
        case "expiring": {
          const rs = await repo.listReminders({ enabledOnly: true, fromDate: isoDate(now), toDate: isoDate(addDays(now, 90)) });
          const out: DocumentRecord[] = [];
          for (const docId of new Set(rs.map((r) => r.documentId))) {
            const d = docId ? await repo.getDocument(docId) : null;
            if (d) out.push(d);
          }
          return out;
        }
        case "tag":
          return repo.listDocuments({ tag: tag ?? "" });
        default:
          return [];
      }
    },
    [library, id, tag],
    [],
  );
  const title = id === "tag" ? `#${tag}` : t(id === "toSort" ? "m.docs.filter.toSort" : id === "pendingPdf" ? "m.docs.filter.pendingPdf" : `m.docs.smart.${id}`);
  return (
    <Screen>
      <Stack.Screen options={{ title }} />
      {docs.length === 0 ? <EmptyState title={id === "toSort" ? t("empty.review") : id === "expiring" ? t("empty.reminders") : t("m.docs.folderEmpty")} /> : null}
      {docs.map((d) => (
        <DocRow key={d.id} doc={d} />
      ))}
    </Screen>
  );
}
