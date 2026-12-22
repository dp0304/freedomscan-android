/** Documents (§7.2, §8.8.1): folders, smart folders, tags, mistake book, trash. */
import { router, Stack } from "expo-router";
import { useState } from "react";
import { TextInput, View } from "react-native";
import { newId } from "../../src/lib/ids.ts";
import { folderSegment } from "../../src/lib/library/folders.ts";
import { isoDateTimeLocal } from "../../src/lib/time.ts";
import { useApp } from "../../src/state/app.tsx";
import { useLibraryQuery } from "../../src/state/hooks.ts";
import { Icon } from "../../src/ui/icons.tsx";
import { Button, Chip, ChipRow, EmptyState, Row, Screen, Sheet, Txt } from "../../src/ui/kit.tsx";
import { radius, useTheme } from "../../src/ui/theme.ts";
import { toast } from "../../src/ui/toast.tsx";

type Segment = "folders" | "smart" | "tags" | "mistakes";
export const SMART_FOLDERS = ["toSort", "expiring", "receiptsThisYear", "sensitive", "recent", "pendingPdf"] as const;
export const smartLabelKey = (id: string) =>
  id === "toSort" ? "m.docs.filter.toSort" : id === "pendingPdf" ? "m.docs.filter.pendingPdf" : `m.docs.smart.${id}`;

export default function Documents() {
  const { t, library, refresh } = useApp();
  const { c } = useTheme();
  const [seg, setSeg] = useState<Segment>("folders");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const data = useLibraryQuery(
    async () => {
      if (!library) return { folders: [], counts: new Map<string, number>(), tags: [] };
      const [folders, docs, tags] = await Promise.all([library.repo.listFolders(), library.repo.listDocuments(), library.repo.listTags()]);
      const counts = new Map<string, number>();
      for (const f of folders) counts.set(f.path, docs.filter((d) => d.folderPath === f.path || d.folderPath.startsWith(`${f.path}/`)).length);
      return { folders: folders.filter((f) => f.parentId === null), counts, tags };
    },
    [library],
    { folders: [], counts: new Map<string, number>(), tags: [] as { name: string; count: number }[] },
  );

  const createFolder = async () => {
    if (!library || !name.trim()) return;
    const segment = folderSegment(name.trim());
    if (await library.repo.findFolderByPath(segment)) {
      toast(t("m.docs.folderExists"));
      return;
    }
    await library.repo.insertFolder({ id: newId(), parentId: null, name: segment, path: segment, sensitive: false, systemKey: null, shared: false, createdAt: isoDateTimeLocal(new Date()) });
    await library.files.mkdirp(segment);
    setCreating(false);
    setName("");
    refresh();
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerRight: () => <Button kind="text" title={t("common.search")} icon="search" onPress={() => router.push("/search")} /> }} />
      <ChipRow>
        <Chip label={t("m.docs.folders")} selected={seg === "folders"} onPress={() => setSeg("folders")} />
        <Chip label={t("nav.smartFolders")} selected={seg === "smart"} onPress={() => setSeg("smart")} />
        <Chip label={t("nav.tags")} selected={seg === "tags"} onPress={() => setSeg("tags")} />
        <Chip label={t("nav.mistakeBook")} selected={seg === "mistakes"} onPress={() => setSeg("mistakes")} />
      </ChipRow>
      {seg === "folders" ? (
        <View>
          {data.folders.map((f) => (
            <Row
              key={f.id}
              title={f.name}
              subtitle={t("common.documents", { count: data.counts.get(f.path) ?? 0 })}
              left={<Icon name={f.sensitive ? "lock" : "documents"} size={22} color={c.textSecondary} />}
              onPress={() => router.push({ pathname: "/folder", params: { path: f.path } })}
              chevron
            />
          ))}
          <Row title={t("nav.trash")} left={<Icon name="trash" size={22} color={c.textSecondary} />} onPress={() => router.push("/trash")} chevron />
          <Button kind="text" icon="plus" title={t("m.docs.newFolder")} onPress={() => setCreating(true)} style={{ alignSelf: "flex-start" }} />
        </View>
      ) : null}
      {seg === "smart"
        ? SMART_FOLDERS.map((id) => <Row key={id} title={t(smartLabelKey(id))} onPress={() => router.push({ pathname: "/smart/[id]", params: { id } })} chevron />)
        : null}
      {seg === "tags" ? (
        data.tags.length === 0 ? (
          <EmptyState icon="tag" title={t("m.docs.noTags")} />
        ) : (
          data.tags.map((tag) => (
            <Row key={tag.name} title={`#${tag.name}`} subtitle={t("common.documents", { count: tag.count })} onPress={() => router.push({ pathname: "/smart/[id]", params: { id: "tag", tag: tag.name } })} chevron />
          ))
        )
      ) : null}
      {seg === "mistakes" ? <EmptyState title={t("empty.mistakes")} body={t("m.docs.mistakesSoon")} /> : null}
      <Sheet visible={creating} onClose={() => setCreating(false)} title={t("m.docs.newFolder")}>
        <Txt v="footnote" color={c.textSecondary}>
          {t("m.docs.folderName")}
        </Txt>
        <TextInput
          value={name}
          onChangeText={setName}
          autoFocus
          accessibilityLabel={t("m.docs.folderName")}
          onSubmitEditing={() => void createFolder()}
          style={{ borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, padding: 12, fontSize: 17, color: c.text }}
        />
        <Button title={t("common.add")} disabled={!name.trim()} onPress={() => void createFolder()} />
      </Sheet>
    </Screen>
  );
}
