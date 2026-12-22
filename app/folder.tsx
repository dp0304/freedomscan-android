/** A folder: subfolders, then documents grouped by month (§8.8.1). */
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import type { SortKey } from "../src/lib/library/types.ts";
import { useApp } from "../src/state/app.tsx";
import { useLibraryQuery } from "../src/state/hooks.ts";
import { DocRow } from "../src/ui/doc-row.tsx";
import { Icon } from "../src/ui/icons.tsx";
import { Chip, ChipRow, EmptyState, Row, Screen, Section } from "../src/ui/kit.tsx";
import { useTheme } from "../src/ui/theme.ts";

export default function Folder() {
  const { path } = useLocalSearchParams<{ path: string }>();
  const { t, i18n, library } = useApp();
  const { c } = useTheme();
  const [sort, setSort] = useState<SortKey>("document_date");
  const data = useLibraryQuery(
    async () => {
      if (!library) return { subfolders: [], docs: [] };
      const [folders, docs] = await Promise.all([library.repo.listFolders(), library.repo.listDocuments({ folderPath: path, sort })]);
      const self = folders.find((f) => f.path === path);
      return { subfolders: folders.filter((f) => self && f.parentId === self.id), docs };
    },
    [library, path, sort],
    { subfolders: [] as { id: string; name: string; path: string }[], docs: [] as Awaited<ReturnType<NonNullable<typeof library>["repo"]["listDocuments"]>> },
  );
  const groups = new Map<string, typeof data.docs>();
  for (const d of data.docs) {
    const key = sort === "title" ? "" : (d.documentDate ?? d.capturedAt).slice(0, 7);
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  return (
    <Screen>
      <Stack.Screen options={{ title: path.split("/").pop() ?? path }} />
      <ChipRow>
        <Chip label={t("m.docs.sort.documentDate")} selected={sort === "document_date"} onPress={() => setSort("document_date")} />
        <Chip label={t("m.docs.sort.added")} selected={sort === "captured_at"} onPress={() => setSort("captured_at")} />
        <Chip label={t("m.docs.sort.name")} selected={sort === "title"} onPress={() => setSort("title")} />
      </ChipRow>
      <View>
        {data.subfolders.map((f) => (
          <Row key={f.id} title={f.name} left={<Icon name="documents" size={22} color={c.textSecondary} />} onPress={() => router.push({ pathname: "/folder", params: { path: f.path } })} chevron />
        ))}
      </View>
      {data.docs.length === 0 && data.subfolders.length === 0 ? <EmptyState title={t("m.docs.folderEmpty")} /> : null}
      {[...groups.entries()].map(([month, docs]) => (
        <Section key={month || "all"} title={month ? i18n.month(`${month}-01`) : undefined}>
          {docs.map((d) => (
            <DocRow key={d.id} doc={d} />
          ))}
        </Section>
      ))}
    </Screen>
  );
}
