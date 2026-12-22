/** Save a document produced by a tool (merge, images → PDF, ID card, ID photo) into the library. */
import { syncController } from "./sync.ts";
import type { DefaultFolderKey, DocumentType, SourceKind } from "@freedomscan/schema";
import { basicMeta } from "../lib/basic-meta.ts";
import { destinationPath } from "../lib/destination.ts";
import { jpegDimensions } from "../lib/codec/jpeg.ts";
import { saveDocument, type PageImage, type SaveResult } from "../lib/library/documents.ts";
import { pagePreviewPath } from "../lib/library/files.ts";
import { ensureFolder } from "../lib/library/folders.ts";
import type { DocumentRecord } from "../lib/library/types.ts";
import { safeFileName } from "../lib/pipeline/document.ts";
import type { AppContextValue } from "../state/app.tsx";
import { deviceName } from "./platform.ts";

export async function saveToolDocument(
  app: AppContextValue,
  input: { title: string; type: DocumentType; folderKey: DefaultFolderKey; pages: PageImage[]; source: SourceKind; sensitive?: boolean; text?: string },
): Promise<SaveResult & { destination: string }> {
  const { library, deps, namer, i18n } = app;
  if (!library || !deps) throw new Error("library is not open");
  const now = new Date();
  const folder = await ensureFolder(library.repo, library.files, input.folderKey, namer, { year: now.getFullYear(), now });
  const meta = basicMeta({ title: input.title, type: input.type, region: app.region, source: input.source, device: deviceName, pages: input.pages.length, now, sensitive: input.sensitive });
  const res = await saveDocument(
    { meta, fileName: safeFileName(input.title), folder, pages: input.pages, text: input.text ?? "", needsReview: false, mode: null },
    deps,
  );
  app.refresh();
  void syncController.syncNow(); // after each capture (no-op when sync is off)
  return { ...res, destination: destinationPath(i18n.storage("device"), library.rootName, folder.path, i18n.t("m.common.pathSeparator")) };
}

/** A library document's stored page images, ready to become pages of a new document. */
export async function documentPages(app: AppContextValue, doc: DocumentRecord): Promise<PageImage[]> {
  if (!app.library) return [];
  const out: PageImage[] = [];
  for (let i = 1; i <= doc.pages; i++) {
    const jpeg = await app.library.files.read(pagePreviewPath(doc.id, i));
    const dims = jpegDimensions(jpeg) ?? { width: 1240, height: 1754 };
    const info = doc.meta.pageInfo?.[i - 1];
    out.push({ jpeg, width: dims.width, height: dims.height, dpi: info?.widthPt ? Math.round(dims.width / (info.widthPt / 72)) : 150 });
  }
  return out;
}
