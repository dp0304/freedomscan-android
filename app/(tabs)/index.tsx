/** Home (§7.4, §13.3): search, 4 shortcuts by use, sections by use, recent documents. */
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { buildHomeModel, type HomeDocument, type HomeSection } from "../../src/lib/home.ts";
import type { DocumentRecord } from "../../src/lib/library/types.ts";
import { permissionsAllowed, shouldAskNotifications } from "../../src/lib/onboarding.ts";
import { shortcutTarget } from "../../src/lib/tools.ts";
import { requestNotifications } from "../../src/native/platform.ts";
import { useApp } from "../../src/state/app.tsx";
import { useLibraryQuery } from "../../src/state/hooks.ts";
import { DocRow } from "../../src/ui/doc-row.tsx";
import { Icon } from "../../src/ui/icons.tsx";
import { Banner, Button, Card, Chip, ChipRow, EmptyState, Row, Screen, Section, Txt } from "../../src/ui/kit.tsx";
import { openCamera, openTarget } from "../../src/ui/navigate.ts";
import { radius, touchTarget, useTheme } from "../../src/ui/theme.ts";

const toHome = (d: DocumentRecord): HomeDocument => ({
  id: d.id,
  title: d.title,
  type: d.type,
  folderPath: d.folderPath,
  documentDate: d.documentDate,
  capturedAt: d.capturedAt,
  needsReview: d.needsReview,
});

export default function Home() {
  const { t, i18n, library, settings, update, useProfile, syncReminders } = useApp();
  const { c } = useTheme();
  const data = useLibraryQuery(
    async () => {
      if (!library) return null;
      const [recent, toReview, reminders, pending, count] = await Promise.all([
        library.repo.listDocuments({ sort: "captured_at", limit: 8 }),
        library.repo.listDocuments({ needsReview: true, limit: 12 }),
        library.repo.listReminders({ enabledOnly: true }),
        library.repo.listDocuments({ fileStatus: "pending_pdf" }),
        library.repo.countDocuments(),
      ]);
      return { recent, toReview, reminders, pending: pending.length, count };
    },
    [library],
    null,
  );
  const byId = new Map([...(data?.recent ?? []), ...(data?.toReview ?? [])].map((d) => [d.id, d]));
  const sections: HomeSection[] = data
    ? buildHomeModel({
        uses: settings.onboarding.uses,
        recent: data.recent.map(toHome),
        toReview: data.toReview.map(toHome),
        reminders: data.reminders.map((r) => ({ id: r.id, documentId: r.documentId, title: r.title, dueDate: r.dueDate })),
        mistakesDueToday: 0,
        activePackets: [],
        familyRecent: [],
        today: new Date(),
      })
    : [];
  const o = settings.onboarding;
  const askNotifications =
    permissionsAllowed(o, "notifications") &&
    shouldAskNotifications({ onboarding: o, firstDocumentSavedAt: settings.firstDocumentSavedAt, notificationsAsked: settings.notifications.asked });
  const openDoc = (id: string | null) => id && router.push({ pathname: "/document/[id]", params: { id } });

  return (
    <Screen>
      <Pressable
        accessibilityRole="search"
        accessibilityLabel={t("common.search")}
        onPress={() => router.push("/search")}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: touchTarget, borderRadius: radius.md, backgroundColor: c.bgSecondary, paddingHorizontal: 12 }}
      >
        <Icon name="search" size={20} color={c.textSecondary} />
        <Txt v="secondary" color={c.textSecondary}>
          {t("common.searchPlaceholder")}
        </Txt>
      </Pressable>
      <ChipRow>
        {useProfile.shortcuts.map((s) => (
          <Chip key={s} label={i18n.shortcut(s)} onPress={() => openTarget(shortcutTarget(s, useProfile.cameraDefaultMode), `shortcut.${s}`)} />
        ))}
      </ChipRow>
      {o.basicMode ? <Banner text={t("m.home.basicMode")} /> : null}
      {data && data.pending > 0 ? <Banner text={t("m.home.pendingPdf", { count: data.pending })} /> : null}
      {askNotifications ? (
        <Card>
          <Txt v="headline">{t("onboarding.notifications.ask")}</Txt>
          <Txt v="footnote" color={c.textSecondary}>
            {t("m.ob.notifications.body")}
          </Txt>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button kind="secondary" style={{ flex: 1 }} title={t("common.later")} onPress={() => update((s) => ({ ...s, notifications: { ...s.notifications, asked: true } }))} />
            <Button
              style={{ flex: 1 }}
              title={t("m.ob.notifications.allow")}
              onPress={async () => {
                const granted = await requestNotifications();
                update((s) => ({ ...s, notifications: { asked: true, granted } }));
                if (granted) void syncReminders();
              }}
            />
          </View>
        </Card>
      ) : null}
      {data && data.count === 0 ? (
        <EmptyState icon="scan" title={t("empty.library")}>
          <Button title={t("common.scan")} icon="scan" onPress={() => openCamera(useProfile.cameraDefaultMode)} />
          <Button kind="secondary" title={t("empty.library.importPhotos")} icon="photos" onPress={() => openCamera(useProfile.cameraDefaultMode, { import: "1" })} />
          <Button kind="text" title={t("empty.library.migrate")} onPress={() => router.push({ pathname: "/tools/soon", params: { label: "empty.library.migrate" } })} />
        </EmptyState>
      ) : null}
      {sections.map((s) => {
        switch (s.id) {
          case "review_today":
            return <Row key={s.id} title={t("home.reviewToday", { count: s.count })} chevron />;
          case "expiring":
          case "id_expiring":
            return (
              <Section key={s.id} title={t(s.id === "expiring" ? "home.expiringSoon" : "home.idExpiry")}>
                {s.items.map((r) => (
                  <Row
                    key={r.id}
                    title={r.title}
                    subtitle={t("m.home.expiringRow", { date: i18n.date(r.dueDate, "short"), relative: i18n.relativeDays(r.dueDate) })}
                    onPress={() => openDoc(r.documentId)}
                    chevron
                  />
                ))}
              </Section>
            );
          case "to_review":
            return (
              <Section key={s.id} title={t("home.needsReview", { count: s.items.length })} action={{ label: t("m.home.seeAll"), onPress: () => router.push({ pathname: "/smart/[id]", params: { id: "toSort" } }) }}>
                <ChipRow>
                  {s.items.map((d) => (
                    <Chip key={d.id} label={`${i18n.docType(d.type)} ?`} onPress={() => openDoc(d.id)} />
                  ))}
                </ChipRow>
              </Section>
            );
          case "recent":
          case "recent_handouts":
          case "family_recent":
            if (s.items.length === 0) return null;
            return (
              <Section key={s.id} title={t(s.id === "recent" ? "home.recent" : s.id === "recent_handouts" ? "home.recentHandouts" : "home.familyRecent")}>
                {s.items.map((d) => {
                  const rec = byId.get(d.id);
                  return rec ? <DocRow key={d.id} doc={rec} /> : null;
                })}
              </Section>
            );
          case "active_packets":
            return null;
        }
      })}
    </Screen>
  );
}
