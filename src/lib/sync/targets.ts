/**
 * Which storage targets the app can sync with today, and what each one needs (§7, §8.9).
 * Credential-based targets work now; OAuth drives need expo-auth-session + client ids (coming soon).
 * iCloud / device are the native file layer, not a sync target.
 */
import type { StorageKind } from "@freedomscan/schema";

export const CREDENTIAL_KINDS = ["webdav", "jianguoyun", "s3", "freedomscan_cloud", "self_hosted"] as const;
export type CredentialKind = (typeof CREDENTIAL_KINDS)[number];

export function isCredentialKind(kind: StorageKind): kind is CredentialKind {
  return (CREDENTIAL_KINDS as readonly string[]).includes(kind);
}

export interface CredentialField {
  key: string;
  /** i18n key (m.sync.field.*). */
  label: string;
  secret?: boolean;
  optional?: boolean;
  placeholder?: string;
  keyboard?: "url" | "email" | "default";
}

const USER: CredentialField = { key: "username", label: "m.sync.field.username", keyboard: "email" };
const PASS: CredentialField = { key: "password", label: "m.sync.field.password", secret: true };
const TOKEN: CredentialField = { key: "accessToken", label: "m.sync.field.accessToken", secret: true };

export function credentialFields(kind: CredentialKind): CredentialField[] {
  switch (kind) {
    case "webdav":
      return [{ key: "url", label: "m.sync.field.url", keyboard: "url", placeholder: "https://nas.example.com/remote.php/dav/files/me/" }, USER, PASS];
    case "jianguoyun":
      return [USER, { ...PASS, label: "m.sync.field.appPassword" }];
    case "s3":
      return [
        { key: "endpoint", label: "m.sync.field.endpoint", keyboard: "url", optional: true, placeholder: "https://<account>.r2.cloudflarestorage.com" },
        { key: "region", label: "m.sync.field.region", optional: true, placeholder: "us-east-1" },
        { key: "bucket", label: "m.sync.field.bucket" },
        { key: "accessKeyId", label: "m.sync.field.accessKeyId" },
        { key: "secretAccessKey", label: "m.sync.field.secretAccessKey", secret: true },
      ];
    case "freedomscan_cloud":
      return [TOKEN];
    case "self_hosted":
      return [{ key: "baseUrl", label: "m.sync.field.serverUrl", keyboard: "url", placeholder: "https://scan.example.com" }, TOKEN];
  }
}

export type Credentials = Record<string, string | undefined>;

/** Trimmed values; empty optional fields dropped. Returns the keys that are missing. */
export function normalizeCredentials(kind: CredentialKind, input: Credentials): { credentials: Credentials; missing: string[] } {
  const credentials: Credentials = {};
  const missing: string[] = [];
  for (const f of credentialFields(kind)) {
    const v = (input[f.key] ?? "").trim();
    if (v) credentials[f.key] = v;
    else if (!f.optional) missing.push(f.key);
  }
  if (kind === "s3" && credentials.endpoint) credentials.forcePathStyle = "true";
  return { credentials, missing };
}

/** Freedomscan Cloud needs the edition's API base URL; self-hosted brings its own. */
export function withServerUrl(kind: CredentialKind, credentials: Credentials, apiDomain: string): Credentials {
  if (kind !== "freedomscan_cloud") return credentials;
  return { ...credentials, baseUrl: apiDomain.startsWith("http") ? apiDomain : `https://${apiDomain}` };
}

/** Shown under the target name: "dp@example.com · dav.jianguoyun.com". */
export function accountLabel(kind: CredentialKind, c: Credentials): string {
  const host = (u?: string) => {
    if (!u) return "";
    const m = /^[a-z]+:\/\/([^/]+)/i.exec(u);
    return m ? (m[1] as string) : u;
  };
  switch (kind) {
    case "webdav":
      return [c.username, host(c.url)].filter(Boolean).join(" · ");
    case "jianguoyun":
      return c.username ?? "";
    case "s3":
      return [c.bucket, host(c.endpoint) || c.region].filter(Boolean).join(" · ");
    case "self_hosted":
      return host(c.baseUrl);
    case "freedomscan_cloud":
      return "";
  }
}

/** The library folder inside the drive: "/Freedomscan", "/自由掃描", … (same name as on device). */
export const syncRootPath = (rootName: string) => `/${rootName}`;

/** Sync only PDFs dropped into the drive folder (the mobile library has no image documents). */
export const pdfOnly = (entry: { name?: string; path?: string }) => /\.pdf$/i.test(entry.name ?? entry.path ?? "");
