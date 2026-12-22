/** Review → library: folder, PDF (or pending images), reminders, optional copy to Photos (§8.3 step 10). */
import { syncController } from "./sync.ts";
import type { OcrPage } from "@freedomscan/core";
import type { StorageKind } from "@freedomscan/schema";
import { destinationPath } from "../lib/destination.ts";
import { saveDocument, type SaveResult } from "../lib/library/documents.ts";
import { resolveTargetFolder } from "../lib/library/folders.ts";
import { effectiveStorage } from "../lib/onboarding.ts";
import { draftNeedsReview, ocrPlainText, type ReviewDraft } from "../lib/pipeline/document.ts";
import type { CaptureSession } from "../lib/session.ts";
import { isoDateTimeLocal } from "../lib/time.ts";
import type { AppContextValue } from "../state/app.tsx";
import { forgetAllPages, pageImagesFor } from "./capture.ts";
import { saveToPhotos } from "./platform.ts";

export interface SaveOutcome extends SaveResult {
  destination: string;
  photos: "saved" | "failed" | "skipped";
}

/** Documents are on this device until a cloud provider is connected (accounts arrive with sync). */
export function currentStorageKind(app: Pick<AppContextValue, "settings">): StorageKind {
  void effectiveStorage(app.settings.onboarding);
  return "device";
}

export async function saveSession(
  app: AppContextValue,
  session: CaptureSession,
  draft: ReviewDraft,
  ocr: OcrPage[],
  opts: { copyToPhotos: boolean },
): Promise<SaveOutcome> {
  const { library, deps, namer, i18n } = app;
  if (!library || !deps) throw new Error("library is not open");
  const now = new Date();
  const folder = await resolveTargetFolder(
    library.repo,
    library.files,
    { folderOverride: draft.folderOverride, folderKey: draft.folderKey, type: draft.meta.type, documentDate: draft.meta.documentDate ?? null },
    namer,
    { year: now.getFullYear(), now },
  );
  const ready = session.pages.filter((p) => p.status === "ready" && p.outputUri);
  const pages = await pageImagesFor(ready, session.mode, ocr);
  const res = await saveDocument(
    {
      meta: draft.meta,
      fileName: draft.fileName,
      folder,
      pages,
      text: ocrPlainText(ocr),
      needsReview: draftNeedsReview(draft),
      mode: session.mode,
    },
    deps,
  );
  let photos: SaveOutcome["photos"] = "skipped";
  if (opts.copyToPhotos) {
    photos = (await saveToPhotos(ready.map((p) => p.outputUri as string), i18n.t("app.name"))) ? "saved" : "failed";
  }
  app.update((s) => ({ ...s, firstDocumentSavedAt: s.firstDocumentSavedAt ?? isoDateTimeLocal(now) }));
  if (app.settings.onboarding.step === "firstScan") app.onboard({ type: "FIRST_SCAN_SAVED" });
  void app.syncReminders();
  app.refresh();
  void syncController.syncNow(); // after each capture (no-op when sync is off)
  forgetAllPages();
  const destination = destinationPath(i18n.storage(currentStorageKind(app)), library.rootName, folder.path, i18n.t("m.common.pathSeparator"));
  return { ...res, destination, photos };
}
