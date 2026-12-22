/** Connect a credential-based storage target (WebDAV, 堅果雲, S3, Freedomscan Cloud, self-hosted). */
import type { StorageKind } from "@freedomscan/schema";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { TextInput } from "react-native";
import { newId } from "../../src/lib/ids.ts";
import { accountLabel, credentialFields, isCredentialKind, normalizeCredentials, syncRootPath, withServerUrl } from "../../src/lib/sync/targets.ts";
import { buildProvider, saveCredentials, testConnection } from "../../src/native/sync.ts";
import { useApp } from "../../src/state/app.tsx";
import { Banner, Button, Screen, Section, Txt } from "../../src/ui/kit.tsx";
import { radius, useTheme } from "../../src/ui/theme.ts";
import { toast } from "../../src/ui/toast.tsx";

export default function Connect() {
  const { kind: raw } = useLocalSearchParams<{ kind?: string }>();
  const { t, i18n, update, profile, library } = useApp();
  const { c } = useTheme();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kind = (raw ?? "") as StorageKind;
  if (!isCredentialKind(kind) || !library) return <Screen><Banner kind="warning" text={t("m.common.unavailable")} /></Screen>;
  const fields = credentialFields(kind);
  const name = i18n.storage(kind);
  const rootPath = syncRootPath(library.rootName);

  const connect = async () => {
    const { credentials, missing } = normalizeCredentials(kind, values);
    if (missing.length) {
      setError(t("m.sync.missing", { fields: fields.filter((f) => missing.includes(f.key)).map((f) => t(f.label)).join(", ") }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const full = withServerUrl(kind, credentials, profile.domains.api);
      await testConnection(buildProvider({ kind, rootPath }, full), rootPath);
      const targetId = newId();
      await saveCredentials(targetId, full);
      update((s) => ({
        ...s,
        onboarding: { ...s.onboarding, storage: kind, storageChosenLater: false },
        sync: { targetId, kind, rootPath, accountLabel: accountLabel(kind, full), connectedAt: new Date().toISOString(), lastSyncAt: null, adopted: false },
      }));
      toast(t("m.sync.connected"));
      router.back();
    } catch (e) {
      setError(t("m.sync.connectFailed", { reason: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t("m.sync.connectTitle", { name }) }} />
      {kind === "jianguoyun" ? <Banner kind="info" text={t("m.sync.jianguoyunHint")} /> : null}
      {fields.map((f) => (
        <Section key={f.key} title={t(f.label)}>
          <TextInput
            value={values[f.key] ?? ""}
            onChangeText={(v) => setValues((o) => ({ ...o, [f.key]: v }))}
            secureTextEntry={f.secret}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType={f.keyboard === "url" ? "url" : f.keyboard === "email" ? "email-address" : "default"}
            placeholder={f.placeholder}
            placeholderTextColor={c.textDisabled}
            accessibilityLabel={t(f.label)}
            style={{ borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, padding: 12, fontSize: 17, color: c.text }}
          />
        </Section>
      ))}
      <Txt v="footnote">{t("m.sync.folderNote", { root: rootPath.slice(1) })}</Txt>
      <Txt v="footnote">{t("m.sync.keychainNote")}</Txt>
      {error ? <Banner kind="error" text={error} /> : null}
      <Button title={t("m.sync.connect")} loading={busy} onPress={() => void connect()} />
    </Screen>
  );
}
