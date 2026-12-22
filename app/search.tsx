/** Local search over titles, OCR text, tags and fields (§8.8.4). `type:receipt` filters by type. */
import { DocumentType } from "@freedomscan/schema";
import { Stack } from "expo-router";
import { useState } from "react";
import { TextInput } from "react-native";
import { useApp } from "../src/state/app.tsx";
import { useLibraryQuery } from "../src/state/hooks.ts";
import { DocRow } from "../src/ui/doc-row.tsx";
import { EmptyState, Screen, Txt } from "../src/ui/kit.tsx";
import { radius, useTheme } from "../src/ui/theme.ts";
import type { DocumentRecord } from "../src/lib/library/types.ts";

export function parseLocalQuery(q: string): { terms: string[]; types: DocumentType[] } {
  const terms: string[] = [];
  const types: DocumentType[] = [];
  for (const raw of q.trim().split(/\s+/).filter(Boolean)) {
    const m = /^type:(.+)$/i.exec(raw);
    const parsed = m ? DocumentType.safeParse(m[1]?.toLowerCase()) : null;
    if (parsed?.success) types.push(parsed.data);
    else terms.push(raw);
  }
  return { terms, types };
}

export default function Search() {
  const { t, library } = useApp();
  const { c } = useTheme();
  const [q, setQ] = useState("");
  const results = useLibraryQuery(
    async (): Promise<DocumentRecord[] | null> => {
      if (!library || !q.trim()) return null;
      const { terms, types } = parseLocalQuery(q);
      if (terms.length === 0 && types.length > 0) return (await library.repo.listDocuments()).filter((d) => types.includes(d.type));
      return library.repo.searchDocuments({ terms, ...(types.length ? { types } : {}), limit: 100 });
    },
    [library, q],
    null,
  );
  return (
    <Screen>
      <Stack.Screen options={{ title: t("common.search") }} />
      <TextInput
        value={q}
        onChangeText={setQ}
        autoFocus
        placeholder={t("common.searchPlaceholder")}
        placeholderTextColor={c.textDisabled}
        accessibilityLabel={t("common.search")}
        returnKeyType="search"
        style={{ borderRadius: radius.md, backgroundColor: c.bgSecondary, padding: 12, fontSize: 17, color: c.text }}
      />
      {results === null ? (
        <Txt v="footnote" color={c.textSecondary}>
          {t("m.search.hint")}
        </Txt>
      ) : results.length === 0 ? (
        <EmptyState icon="search" title={t("empty.search")} body={t("m.search.semanticSoon")} />
      ) : (
        <>
          <Txt v="footnote" color={c.textSecondary}>
            {t("m.search.results", { count: results.length })}
          </Txt>
          {results.map((d) => (
            <DocRow key={d.id} doc={d} />
          ))}
        </>
      )}
    </Screen>
  );
}
