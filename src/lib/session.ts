/**
 * The capture session: pages taken in the camera until they are saved (or discarded) in review.
 * A tiny observable store (useSyncExternalStore-friendly), no React dependency.
 */
import type { CaptureMode } from "@freedomscan/schema";
import type { FilterMode, Quad } from "@freedomscan/imaging";
import type { CameraHint } from "./camera.ts";
import type { Rotation } from "./pipeline/capture.ts";

export type PageStatus = "processing" | "ready" | "error";

export interface SessionPage {
  id: string;
  /** Downscaled source JPEG (cache dir). */
  sourceUri: string;
  sourceWidth: number;
  sourceHeight: number;
  quad: Quad;
  detected: boolean;
  filter: FilterMode;
  rotation: Rotation;
  /** Rendered (warped + filtered) page JPEG. */
  outputUri: string | null;
  outputWidth: number;
  outputHeight: number;
  thumbUri: string | null;
  hint: CameraHint | null;
  suggestRetake: boolean;
  status: PageStatus;
  error?: string;
}

export type SessionPurpose = "library" | "id_card_tool" | "id_photo_tool";

export interface CaptureSession {
  id: string;
  mode: CaptureMode;
  purpose: SessionPurpose;
  source: "camera" | "photos";
  startedAt: string;
  pages: SessionPage[];
}

type Listener = () => void;

export class SessionStore {
  private session: CaptureSession | null = null;
  private listeners = new Set<Listener>();

  get = (): CaptureSession | null => this.session;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(next: CaptureSession | null): void {
    this.session = next;
    for (const l of this.listeners) l();
  }

  start(init: Omit<CaptureSession, "pages">): CaptureSession {
    const s = { ...init, pages: [] };
    this.set(s);
    return s;
  }

  setMode(mode: CaptureMode): void {
    if (this.session) this.set({ ...this.session, mode });
  }

  addPage(page: SessionPage): void {
    if (!this.session) return;
    this.set({ ...this.session, pages: [...this.session.pages, page] });
  }

  replacePage(id: string, page: SessionPage): void {
    if (!this.session) return;
    this.set({ ...this.session, pages: this.session.pages.map((p) => (p.id === id ? page : p)) });
  }

  updatePage(id: string, patch: Partial<SessionPage>): void {
    if (!this.session) return;
    this.set({ ...this.session, pages: this.session.pages.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  }

  removePage(id: string): void {
    if (!this.session) return;
    this.set({ ...this.session, pages: this.session.pages.filter((p) => p.id !== id) });
  }

  /** Move a page by `delta` positions (clamped). */
  movePage(id: string, delta: number): void {
    if (!this.session) return;
    const pages = [...this.session.pages];
    const from = pages.findIndex((p) => p.id === id);
    if (from < 0) return;
    const to = Math.max(0, Math.min(pages.length - 1, from + delta));
    if (to === from) return;
    const [page] = pages.splice(from, 1);
    pages.splice(to, 0, page as SessionPage);
    this.set({ ...this.session, pages });
  }

  clear(): void {
    this.set(null);
  }
}

export const sessionStore = new SessionStore();
