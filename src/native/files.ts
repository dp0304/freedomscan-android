/** FileStore over expo-file-system (SDK 58 File/Directory API), rooted at Documents/<library root>. */
import { Directory, File, Paths } from "expo-file-system";
import { normalizePath, parentPath, type DirEntry, type FileStore } from "../lib/library/files.ts";

export class ExpoFileStore implements FileStore {
  readonly rootUri: string;
  private readonly root: Directory;

  constructor(rootName: string) {
    this.root = new Directory(Paths.document, rootName);
    this.root.create({ intermediates: true, idempotent: true });
    this.rootUri = this.root.uri;
  }

  private segs(rel: string): string[] {
    const n = normalizePath(rel);
    return n ? n.split("/") : [];
  }
  private file(rel: string): File {
    return new File(this.root, ...this.segs(rel));
  }
  private dir(rel: string): Directory {
    const s = this.segs(rel);
    return s.length ? new Directory(this.root, ...s) : this.root;
  }
  private info(rel: string): { exists: boolean; isDirectory: boolean | null } {
    return Paths.info(this.file(rel).uri);
  }

  uri(rel: string): string {
    return this.segs(rel).length ? this.file(rel).uri : this.rootUri;
  }
  async exists(rel: string): Promise<boolean> {
    return this.info(rel).exists;
  }
  async read(rel: string): Promise<Uint8Array> {
    return this.file(rel).bytes();
  }
  async readText(rel: string): Promise<string> {
    return this.file(rel).text();
  }
  async write(rel: string, data: Uint8Array | string): Promise<void> {
    await this.mkdirp(parentPath(rel));
    const f = this.file(rel);
    if (!f.exists) f.create({ intermediates: true });
    await f.write(data);
  }
  async mkdirp(rel: string): Promise<void> {
    this.dir(rel).create({ intermediates: true, idempotent: true });
  }
  async list(rel: string): Promise<DirEntry[]> {
    const d = this.dir(rel);
    if (!d.exists) return [];
    return d.list().map((e) => ({ name: e.name, isDirectory: e instanceof Directory }));
  }
  async move(fromRel: string, toRel: string): Promise<void> {
    await this.mkdirp(parentPath(toRel));
    if (this.info(fromRel).isDirectory) await this.dir(fromRel).move(this.dir(toRel));
    else await this.file(fromRel).move(this.file(toRel));
  }
  async copy(fromRel: string, toRel: string): Promise<void> {
    await this.mkdirp(parentPath(toRel));
    if (this.info(fromRel).isDirectory) await this.dir(fromRel).copy(this.dir(toRel));
    else await this.file(fromRel).copy(this.file(toRel));
  }
  async remove(rel: string): Promise<void> {
    const i = this.info(rel);
    if (!i.exists) return;
    if (i.isDirectory) this.dir(rel).delete();
    else this.file(rel).delete();
  }
  async size(rel: string): Promise<number> {
    const f = this.file(rel);
    return f.exists ? (f.size ?? 0) : 0;
  }
}

/** Scratch files (captures, renders, exports) in the cache directory. */
export function cacheFile(...segments: string[]): File {
  const dir = new Directory(Paths.cache, "freedomscan", ...segments.slice(0, -1));
  dir.create({ intermediates: true, idempotent: true });
  return new File(dir, segments[segments.length - 1] as string);
}

export async function writeCacheFile(data: Uint8Array | string, ...segments: string[]): Promise<string> {
  const f = cacheFile(...segments);
  if (!f.exists) f.create({ intermediates: true });
  await f.write(data);
  return f.uri;
}

export async function readUri(uri: string): Promise<Uint8Array> {
  return new File(uri).bytes();
}

export function clearCacheDir(...segments: string[]): void {
  const d = new Directory(Paths.cache, "freedomscan", ...segments);
  if (d.exists) d.delete();
}
