import type { SyncState } from "@freedomscan/schema";
import { useApp } from "../state/app.tsx";
import { Badge } from "./kit.tsx";

const TONE: Record<SyncState, "neutral" | "warning" | "success" | "danger"> = {
  local: "neutral",
  syncing: "neutral",
  synced: "success",
  offline: "neutral",
  conflict: "warning",
  failed: "danger",
};

/** Per-document sync state (§14.3): local / syncing / synced / offline / conflict / failed. */
export function SyncBadge({ state }: { state: SyncState }) {
  const { t } = useApp();
  return <Badge tone={TONE[state]} label={t(`sync.${state}`)} />;
}
