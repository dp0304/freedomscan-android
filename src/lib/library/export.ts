/** "Export everything" (§7.3): every user file in the library (system folder excluded) as ZIP entries. */
import { SYSTEM_DIR } from "@freedomscan/schema";
import { joinPath, type FileStore } from "./files.ts";

export interface ExportEntry {
  path: string;
  bytes: Uint8Array;
}

export async function collectLibraryFiles(files: FileStore, opts: { includeSystem?: boolean; maxBytes?: number } = {}): Promise<{ entries: ExportEntry[]; truncated: boolean }> {
  const entries: ExportEntry[] = [];
  let total = 0;
  let truncated = false;
  const walk = async (dir: string): Promise<void> => {
    for (const e of await files.list(dir)) {
      const rel = joinPath(dir, e.name);
      if (!opts.includeSystem && dir === "" && e.name === SYSTEM_DIR) continue;
      if (e.isDirectory) {
        await walk(rel);
        continue;
      }
      const bytes = await files.read(rel);
      if (opts.maxBytes !== undefined && total + bytes.byteLength > opts.maxBytes) {
        truncated = true;
        continue;
      }
      total += bytes.byteLength;
      entries.push({ path: rel, bytes });
    }
  };
  await walk("");
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { entries, truncated };
}
