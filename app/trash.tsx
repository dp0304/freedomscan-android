/** Trash (§8.8.5): kept for 30 days, restore or delete forever. */
import { TRASH_RETENTION_DAYS } from "@freedomscan/schema";
import { Stack } from "expo-router";
import { Alert, View } from "react-native";
import { daysLeftInTrash, restoreFromTrash } from "../src/lib/library/documents.ts";
import { systemPaths } from "../src/lib/library/files.ts";
import { useApp } from "../src/state/app.tsx";
import { useLibraryQuery } from "../src/state/hooks.ts";
import { Button, EmptyState, Row, Screen } from "../src/ui/kit.tsx";
import { toast } from "../src/ui/toast.tsx";

export default function Trash() {
  const { t, library, deps, refresh } = useApp();
  const docs = useLibraryQuery(async () => (library ? library.repo.listDocuments({ trashed: true }) : []), [library], []);
  const now = new Date();
  return (
    <Screen>
      <Stack.Screen options={{ title: t("nav.trash") }} />
      {docs.length === 0 ? <EmptyState icon="trash" title={t("empty.trash", { days: TRASH_RETENTION_DAYS })} /> : null}
      {docs.map((d) => (
        <View key={d.id}>
          <Row title={d.title} subtitle={t("m.trash.daysLeft", { count: d.trashedAt ? daysLeftInTrash(d.trashedAt, now) : TRASH_RETENTION_DAYS })} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button
              kind="secondary"
              style={{ flex: 1 }}
              title={t("common.restore")}
              onPress={async () => {
                if (!deps) return;
                await restoreFromTrash(d.id, deps);
                toast(t("status.restored"));
                refresh();
              }}
            />
            <Button
              kind="danger"
              style={{ flex: 1 }}
              title={t("m.trash.deleteForever")}
              onPress={() =>
                Alert.alert(t("m.trash.deleteForever"), t("m.trash.deleteForever.confirm", { title: d.title }), [
                  { text: t("common.cancel"), style: "cancel" },
                  {
                    text: t("common.delete"),
                    style: "destructive",
                    onPress: async () => {
                      if (!library) return;
                      for (const dir of [systemPaths.trash, systemPaths.thumbnails, systemPaths.versions, systemPaths.pending]) await library.files.remove(`${dir}/${d.id}`);
                      await library.repo.deleteDocument(d.id);
                      refresh();
                    },
                  },
                ])
              }
            />
          </View>
        </View>
      ))}
    </Screen>
  );
}
