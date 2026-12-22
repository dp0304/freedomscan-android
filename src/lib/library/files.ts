/**
 * The library on disk (§7.3, §8.9.2): human-readable folders with plain PDFs, plus the
 * `.freedomscan/` system folder (index, thumbnails, versions, settings, trash, README).
 * `FileStore` abstracts the device file system (expo-file-system in src/native/files.ts);
 * `MemoryFileStore` backs the unit tests.
 */
import { SYSTEM_DIR, SYSTEM_DIR_README, SYSTEM_SUBDIRS, type Locale } from "@freedomscan/schema";

export interface DirEntry {
  name: string;
  isDirectory: boolean;
}

export interface FileStore {
  /** URI of the library root, e.g. file:///…/Documents/Freedomscan */
  readonly rootUri: string;
  /** URI of a path relative to the root (for <Image>, sharing, printing). */
  uri(rel: string): string;
  exists(rel: string): Promise<boolean>;
  read(rel: string): Promise<Uint8Array>;
  readText(rel: string): Promise<string>;
  /** Creates parent directories as needed; overwrites. */
  write(rel: string, data: Uint8Array | string): Promise<void>;
  mkdirp(rel: string): Promise<void>;
  list(rel: string): Promise<DirEntry[]>;
  move(fromRel: string, toRel: string): Promise<void>;
  copy(fromRel: string, toRel: string): Promise<void>;
  /** File or directory (recursive). Missing paths are ignored. */
  remove(rel: string): Promise<void>;
  size(rel: string): Promise<number>;
}

export function normalizePath(p: string): string {
  return p
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== ".")
    .join("/");
}

export function joinPath(...parts: (string | null | undefined)[]): string {
  return normalizePath(parts.filter((p): p is string => typeof p === "string" && p.length > 0).join("/"));
}

export function parentPath(p: string): string {
  const n = normalizePath(p);
  const i = n.lastIndexOf("/");
  return i < 0 ? "" : n.slice(0, i);
}

export function baseName(p: string): string {
  const n = normalizePath(p);
  const i = n.lastIndexOf("/");
  return i < 0 ? n : n.slice(i + 1);
}

/** "x.pdf" → "x (2).pdf" when taken (App. B). Local twin of core.uniqueFileName. */
export function localUniqueFileName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((t) => t.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 2; ; i++) {
    const candidate = `${stem} (${i})${ext}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

// ---------------------------------------------------------------------------
// System folder layout (§7.3)
// ---------------------------------------------------------------------------

export const systemPaths = {
  dir: SYSTEM_DIR,
  readme: `${SYSTEM_DIR}/README.txt`,
  index: SYSTEM_SUBDIRS.index,
  thumbnails: SYSTEM_SUBDIRS.thumbnails,
  versions: SYSTEM_SUBDIRS.versions,
  settings: SYSTEM_SUBDIRS.settings,
  trash: SYSTEM_SUBDIRS.trash,
  /** Documents waiting for @freedomscan/pdf (page images + document.json). */
  pending: `${SYSTEM_DIR}/pending`,
} as const;

export const thumbPath = (docId: string) => `${systemPaths.thumbnails}/${docId}/thumb.jpg`;
/** Full page image used by the in-app viewer (RN has no built-in PDF view). */
export const pagePreviewPath = (docId: string, page: number) => `${systemPaths.thumbnails}/${docId}/p${page}.jpg`;
export const versionFilePath = (docId: string, n: number) => `${systemPaths.versions}/${docId}/${n}.pdf`;
export const pendingMetaPath = (docId: string) => `${systemPaths.pending}/${docId}/document.json`;

export function systemReadme(locale: Locale): string {
  return SYSTEM_DIR_README[locale] ?? SYSTEM_DIR_README.en;
}

/** Create `.freedomscan/` with its README and subfolders. Idempotent. */
export async function initLibraryLayout(files: FileStore, locale: Locale): Promise<void> {
  for (const dir of [systemPaths.index, systemPaths.thumbnails, systemPaths.versions, systemPaths.settings, systemPaths.trash]) {
    await files.mkdirp(dir);
  }
  if (!(await files.exists(systemPaths.readme))) {
    await files.write(systemPaths.readme, `${systemReadme(locale)}\n`);
  }
}

/** Library root folder name: "Freedomscan", "自由掃描" (zh-Hant) or "自由扫描" (zh-Hans) (§4.1, §7.3). */
export function libraryRootName(locale: Locale, brand: { latin: string; zhHant: string; zhHans: string }): string {
  if (locale === "zh-Hant") return brand.zhHant;
  if (locale === "zh-Hans") return brand.zhHans;
  return brand.latin;
}

// ---------------------------------------------------------------------------
// In-memory implementation (tests)
// ---------------------------------------------------------------------------

export class MemoryFileStore implements FileStore {
  readonly rootUri: string;
  private files = new Map<string, Uint8Array>();
  private dirs = new Set<string>([""]);

  constructor(rootUri = "memory:///library") {
    this.rootUri = rootUri;
  }

  uri(rel: string): string {
    return `${this.rootUri}/${normalizePath(rel)}`;
  }
  async exists(rel: string): Promise<boolean> {
    const p = normalizePath(rel);
    return this.files.has(p) || this.dirs.has(p);
  }
  async read(rel: string): Promise<Uint8Array> {
    const f = this.files.get(normalizePath(rel));
    if (!f) throw new Error(`ENOENT: ${rel}`);
    return f.slice();
  }
  async readText(rel: string): Promise<string> {
    return new TextDecoder().decode(await this.read(rel));
  }
  async write(rel: string, data: Uint8Array | string): Promise<void> {
    const p = normalizePath(rel);
    await this.mkdirp(parentPath(p));
    this.files.set(p, typeof data === "string" ? new TextEncoder().encode(data) : data.slice());
  }
  async mkdirp(rel: string): Promise<void> {
    const parts = normalizePath(rel).split("/").filter(Boolean);
    for (let i = 1; i <= parts.length; i++) this.dirs.add(parts.slice(0, i).join("/"));
  }
  async list(rel: string): Promise<DirEntry[]> {
    const p = normalizePath(rel);
    const prefix = p ? `${p}/` : "";
    const out = new Map<string, boolean>();
    for (const d of this.dirs) {
      if (d.startsWith(prefix) && d !== p) {
        const rest = d.slice(prefix.length);
        if (rest && !rest.includes("/")) out.set(rest, true);
      }
    }
    for (const f of this.files.keys()) {
      if (f.startsWith(prefix)) {
        const rest = f.slice(prefix.length);
        if (!rest.includes("/")) out.set(rest, false);
      }
    }
    return [...out].map(([name, isDirectory]) => ({ name, isDirectory })).sort((a, b) => (a.name < b.name ? -1 : 1));
  }
  async move(fromRel: string, toRel: string): Promise<void> {
    await this.copy(fromRel, toRel);
    await this.remove(fromRel);
  }
  async copy(fromRel: string, toRel: string): Promise<void> {
    await this.write(toRel, await this.read(fromRel));
  }
  async remove(rel: string): Promise<void> {
    const p = normalizePath(rel);
    this.files.delete(p);
    for (const f of [...this.files.keys()]) if (f.startsWith(`${p}/`)) this.files.delete(f);
    for (const d of [...this.dirs]) if (d === p || d.startsWith(`${p}/`)) this.dirs.delete(d);
  }
  async size(rel: string): Promise<number> {
    return this.files.get(normalizePath(rel))?.length ?? 0;
  }
  /** Test helper: every file path. */
  allFiles(): string[] {
    return [...this.files.keys()].sort();
  }
}
