/**
 * Default folders (§7.3): created per use case at first run, named in the UI language of that
 * moment and tracked by key afterwards (renaming is safe). Folders a document type needs but
 * the user's uses did not create (e.g. a receipt scanned by a student) are created on demand.
 */
import {
  ALWAYS_CREATED_FOLDERS,
  SENSITIVE_FOLDER_KEYS,
  USE_CASE_FOLDERS,
  type DefaultFolderKey,
  type DefaultFolderSpec,
  type DocumentType,
  type UseCase,
} from "@freedomscan/schema";
import { planDefaultFolders as corePlanDefaultFolders, type PlannedFolder } from "@freedomscan/core";
import { newId } from "../ids.ts";
import { withFallback } from "../safe.ts";
import { isoDateTimeLocal } from "../time.ts";
import { joinPath, type FileStore } from "./files.ts";
import type { FolderRecord, LibraryRepository } from "./types.ts";

export type { PlannedFolder };

/** Every known default-folder spec (first definition wins), plus keys no use case creates. */
const ALL_SPECS: Map<DefaultFolderKey, DefaultFolderSpec> = (() => {
  const m = new Map<DefaultFolderKey, DefaultFolderSpec>();
  const add = (s: DefaultFolderSpec) => {
    if (!m.has(s.key)) m.set(s.key, s);
  };
  ALWAYS_CREATED_FOLDERS.forEach(add);
  (Object.keys(USE_CASE_FOLDERS) as UseCase[]).forEach((u) => USE_CASE_FOLDERS[u].forEach(add));
  add({ key: "family_artwork", parent: "family_shared", shared: true });
  add({ key: "applicants" });
  return m;
})();

export function folderSpec(key: DefaultFolderKey): DefaultFolderSpec {
  return ALL_SPECS.get(key) ?? { key };
}

/** Local twin of core.planDefaultFolders: inbox + archive + each use's folders, parents first. */
export function localPlanDefaultFolders(uses: readonly UseCase[]): PlannedFolder[] {
  const specs: DefaultFolderSpec[] = [...ALWAYS_CREATED_FOLDERS, ...uses.flatMap((u) => USE_CASE_FOLDERS[u])];
  const seen = new Set<DefaultFolderKey>();
  const out: PlannedFolder[] = [];
  const push = (s: DefaultFolderSpec) => {
    if (seen.has(s.key)) return;
    if (s.parent && !seen.has(s.parent)) push(folderSpec(s.parent));
    seen.add(s.key);
    out.push({
      key: s.key,
      parent: s.parent ?? null,
      sensitive: Boolean(s.sensitive) || SENSITIVE_FOLDER_KEYS.has(s.key),
      shared: Boolean(s.shared),
      isYear: Boolean(s.isYear),
    });
  };
  specs.forEach(push);
  return out;
}

export function planFolders(uses: readonly UseCase[], year: number): PlannedFolder[] {
  return withFallback(
    "core.planDefaultFolders",
    () => corePlanDefaultFolders([...uses], { year }),
    () => localPlanDefaultFolders(uses),
  );
}

export interface FolderNamer {
  folder(key: DefaultFolderKey): string;
}

/** Make a folder name safe as a path segment on every drive. */
export function folderSegment(name: string): string {
  const s = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  return s.length > 0 ? s : "Folder";
}

/** Find or create the folder for `key` (parents first). */
export async function ensureFolder(
  repo: LibraryRepository,
  files: FileStore,
  key: DefaultFolderKey,
  namer: FolderNamer,
  opts: { year: number; now?: Date },
): Promise<FolderRecord> {
  const existing = await repo.findFolderByKey(key);
  if (existing) {
    await files.mkdirp(existing.path);
    return existing;
  }
  const spec = folderSpec(key);
  const parent = spec.parent ? await ensureFolder(repo, files, spec.parent, namer, opts) : null;
  const name = folderSegment(spec.isYear ? String(opts.year) : namer.folder(key));
  return createFolderAt(repo, files, {
    parent,
    name,
    sensitive: Boolean(spec.sensitive) || SENSITIVE_FOLDER_KEYS.has(key) || Boolean(parent?.sensitive),
    systemKey: key,
    shared: Boolean(spec.shared),
    now: opts.now,
  });
}

/** Find or create a plain child folder (e.g. Receipts/2026). */
export async function ensureChildFolder(
  repo: LibraryRepository,
  files: FileStore,
  parent: FolderRecord,
  name: string,
  now?: Date,
): Promise<FolderRecord> {
  const path = joinPath(parent.path, folderSegment(name));
  const existing = await repo.findFolderByPath(path);
  if (existing) return existing;
  return createFolderAt(repo, files, { parent, name, sensitive: parent.sensitive, systemKey: null, shared: parent.shared, now });
}

async function createFolderAt(
  repo: LibraryRepository,
  files: FileStore,
  f: {
    parent: FolderRecord | null;
    name: string;
    sensitive: boolean;
    systemKey: DefaultFolderKey | null;
    shared: boolean;
    now?: Date | undefined;
  },
): Promise<FolderRecord> {
  const name = folderSegment(f.name);
  const path = joinPath(f.parent?.path, name);
  const byPath = await repo.findFolderByPath(path);
  if (byPath) return byPath;
  const now = f.now ?? new Date();
  const rec: FolderRecord = {
    id: newId(now),
    parentId: f.parent?.id ?? null,
    name,
    path,
    sensitive: f.sensitive,
    systemKey: f.systemKey,
    shared: f.shared,
    createdAt: isoDateTimeLocal(now),
  };
  await files.mkdirp(path);
  await repo.insertFolder(rec);
  return rec;
}

/** First run: create the planned folders for the chosen uses. */
export async function ensureDefaultFolders(
  repo: LibraryRepository,
  files: FileStore,
  uses: readonly UseCase[],
  namer: FolderNamer,
  opts: { year: number; now?: Date },
): Promise<FolderRecord[]> {
  const out: FolderRecord[] = [];
  for (const planned of planFolders(uses, opts.year)) {
    out.push(await ensureFolder(repo, files, planned.key, namer, opts));
  }
  return out;
}

/** Types filed into a per-year subfolder (§8.2.2 receipts: Finance/Receipts/{year}). */
export function yearSubfolderFor(type: DocumentType): boolean {
  return type === "receipt";
}

/** Resolve where a document goes: hand-picked path > type default folder (+year) > inbox. */
export async function resolveTargetFolder(
  repo: LibraryRepository,
  files: FileStore,
  input: { folderOverride: string | null; folderKey: DefaultFolderKey | null; type: DocumentType; documentDate: string | null },
  namer: FolderNamer,
  opts: { year: number; now?: Date },
): Promise<FolderRecord> {
  if (input.folderOverride !== null) {
    const picked = await repo.findFolderByPath(input.folderOverride);
    if (picked) return picked;
  }
  const base = await ensureFolder(repo, files, input.folderKey ?? "inbox", namer, opts);
  if (input.folderKey && yearSubfolderFor(input.type)) {
    const year = input.documentDate?.slice(0, 4) ?? String(opts.year);
    return ensureChildFolder(repo, files, base, year, opts.now);
  }
  return base;
}

/**
 * Display path without creating anything (review screen "Folder: Finance › Receipts › 2026").
 * Returns the existing path or the path that `resolveTargetFolder` would create.
 */
export async function previewTargetPath(
  repo: LibraryRepository,
  input: { folderOverride: string | null; folderKey: DefaultFolderKey | null; type: DocumentType; documentDate: string | null },
  namer: FolderNamer,
  year: number,
): Promise<string> {
  if (input.folderOverride !== null) return input.folderOverride;
  const key = input.folderKey ?? "inbox";
  const chain: DefaultFolderKey[] = [];
  for (let k: DefaultFolderKey | undefined = key; k; k = folderSpec(k).parent) chain.unshift(k);
  let path = "";
  for (const k of chain) {
    const existing = await repo.findFolderByKey(k);
    path = existing ? existing.path : joinPath(path, folderSegment(folderSpec(k).isYear ? String(year) : namer.folder(k)));
  }
  if (input.folderKey && yearSubfolderFor(input.type)) path = joinPath(path, input.documentDate?.slice(0, 4) ?? String(year));
  return path;
}
