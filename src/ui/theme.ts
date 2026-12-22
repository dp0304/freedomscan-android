import { camera, layout, radius, semantic, space, typography } from "@freedomscan/ui/tokens";
import { createContext, useContext } from "react";
import { Platform } from "react-native";

export type Colors = { [K in keyof typeof semantic.light]: string };
export type Scheme = "light" | "dark";

export const ThemeContext = createContext<{ scheme: Scheme; c: Colors }>({ scheme: "light", c: semantic.light });
export const useTheme = () => useContext(ThemeContext);
export const colorsFor = (scheme: Scheme): Colors => (scheme === "dark" ? semantic.dark : semantic.light);

export const touchTarget = Platform.OS === "ios" ? layout.touchTarget.ios : layout.touchTarget.android;
export { camera, layout, radius, space, typography };

export type TextVariant = "largeTitle" | "title" | "headline" | "body" | "secondary" | "footnote" | "label";
export function textStyle(v: TextVariant, cjk: boolean) {
  const t = typography[v];
  const lineHeight = cjk && "lineHeightCjk" in t ? t.lineHeightCjk : t.lineHeight;
  return { fontSize: t.size, lineHeight, fontWeight: t.weight as "400" | "500" | "600" | "700" };
}
