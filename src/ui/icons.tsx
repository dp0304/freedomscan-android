/** Icons: SF Symbols on iOS, Material Symbols on Android (§12.5), via expo-symbols. */
import { SymbolView } from "expo-symbols";
import type { ComponentProps } from "react";

type Name = ComponentProps<typeof SymbolView>["name"];

export const ICONS = {
  home: { ios: "house", android: "home" },
  documents: { ios: "folder", android: "folder" },
  scan: { ios: "viewfinder", android: "document_scanner" },
  tools: { ios: "wrench.and.screwdriver", android: "build" },
  me: { ios: "person.crop.circle", android: "account_circle" },
  search: { ios: "magnifyingglass", android: "search" },
  chevron: { ios: "chevron.right", android: "chevron_right" },
  close: { ios: "xmark", android: "close" },
  flashAuto: { ios: "bolt.badge.automatic", android: "flash_auto" },
  flashOn: { ios: "bolt.fill", android: "flash_on" },
  flashOff: { ios: "bolt.slash", android: "flash_off" },
  photos: { ios: "photo.on.rectangle", android: "photo_library" },
  check: { ios: "checkmark.circle.fill", android: "check_circle" },
  warning: { ios: "exclamationmark.triangle", android: "warning" },
  info: { ios: "info.circle", android: "info" },
  trash: { ios: "trash", android: "delete" },
  share: { ios: "square.and.arrow.up", android: "share" },
  print: { ios: "printer", android: "print" },
  rotate: { ios: "rotate.right", android: "rotate_right" },
  crop: { ios: "crop", android: "crop" },
  left: { ios: "chevron.left", android: "chevron_left" },
  right: { ios: "chevron.right", android: "chevron_right" },
  plus: { ios: "plus", android: "add" },
  lock: { ios: "lock", android: "lock" },
  doc: { ios: "doc.text", android: "description" },
  tag: { ios: "tag", android: "sell" },
  clock: { ios: "clock", android: "schedule" },
  sparkle: { ios: "sparkles", android: "auto_awesome" },
} as const satisfies Record<string, Name>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 24, color }: { name: IconName; size?: number; color: string }) {
  return <SymbolView name={ICONS[name]} size={size} tintColor={color} accessibilityElementsHidden importantForAccessibility="no" />;
}
