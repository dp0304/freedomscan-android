import type { CaptureMode } from "@freedomscan/schema";
import { router } from "expo-router";
import type { ToolTarget } from "../lib/tools.ts";

export function openCamera(mode: CaptureMode, params: Record<string, string> = {}): void {
  router.push({ pathname: "/camera", params: { mode, ...params } });
}

export function openTarget(target: ToolTarget, labelKey: string): void {
  if (target.kind === "camera") openCamera(target.mode);
  else if (target.kind === "route") router.push(target.path as never);
  else router.push({ pathname: "/tools/soon", params: { label: labelKey } });
}
