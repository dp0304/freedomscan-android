/** Toasts (§12.6): 4 seconds, with an optional action such as Undo. */
import { motion } from "@freedomscan/ui/tokens";
import { useEffect, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";

interface ToastState {
  id: number;
  text: string;
  action?: { label: string; onPress: () => void };
}
let current: ToastState | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(text: string, action?: ToastState["action"]): void {
  current = { id: ++seq, text, ...(action ? { action } : {}) };
  emit();
}

export function ToastHost({ bottom = 96 }: { bottom?: number }) {
  const t = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
  useEffect(() => {
    if (!t) return;
    const id = t.id;
    const h = setTimeout(() => {
      if (current?.id === id) {
        current = null;
        emit();
      }
    }, motion.toastMs);
    return () => clearTimeout(h);
  }, [t]);
  if (!t) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ position: "absolute", left: 16, right: 16, bottom, backgroundColor: "#1F2328", borderRadius: 10, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 }}
    >
      <Text style={{ color: "#fff", fontSize: 15, flex: 1 }}>{t.text}</Text>
      {t.action ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={12}
          onPress={() => {
            t.action?.onPress();
            current = null;
            emit();
          }}
        >
          <Text style={{ color: "#9EC5FF", fontSize: 15, fontWeight: "600" }}>{t.action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
