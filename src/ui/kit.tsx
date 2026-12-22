/** Small component kit on the shared design tokens (§12.6). Accessible labels, 44/48 pt targets. */
import type { ReactNode } from "react";
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, Switch, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { Icon, type IconName } from "./icons.tsx";
import { layout, radius, textStyle, touchTarget, useTheme, type TextVariant } from "./theme.ts";

let cjk = false;
/** CJK locales get the taller line height (§12.3). */
export function setCjkText(v: boolean): void {
  cjk = v;
}

export function Txt(props: {
  children: ReactNode;
  v?: TextVariant;
  color?: string;
  style?: StyleProp<TextStyle>;
  lines?: number;
  center?: boolean;
  selectable?: boolean;
}) {
  const { c } = useTheme();
  return (
    <Text
      numberOfLines={props.lines}
      selectable={props.selectable}
      style={[textStyle(props.v ?? "body", cjk), { color: props.color ?? c.text }, props.center ? { textAlign: "center" } : null, props.style]}
    >
      {props.children}
    </Text>
  );
}

export function Screen({ children, scroll = true, style }: { children: ReactNode; scroll?: boolean; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  if (!scroll) return <View style={[{ flex: 1, backgroundColor: c.bg }, style]}>{children}</View>;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={[{ padding: 16, paddingBottom: 120, gap: 16 }, style]} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function Button(props: {
  title: string;
  onPress?: () => void;
  kind?: "primary" | "secondary" | "text" | "danger";
  disabled?: boolean;
  loading?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}) {
  const { c } = useTheme();
  const kind = props.kind ?? "primary";
  const disabled = props.disabled || props.loading;
  const bg = disabled && kind !== "text" ? c.bgSecondary : kind === "primary" ? c.primary : kind === "danger" ? c.danger : kind === "secondary" ? c.surface : "transparent";
  const fg = disabled ? c.textDisabled : kind === "primary" || kind === "danger" ? c.onPrimary : kind === "text" ? c.primary : c.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.title}
      accessibilityHint={props.accessibilityHint}
      accessibilityState={{ disabled: Boolean(disabled), busy: Boolean(props.loading) }}
      disabled={disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        {
          minHeight: layout.buttonHeight.mobile,
          minWidth: layout.minButtonWidth,
          borderRadius: radius.md,
          paddingHorizontal: 16,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          gap: 8,
          backgroundColor: pressed && kind === "primary" ? c.primaryPressed : bg,
          borderWidth: kind === "secondary" ? 1 : 0,
          borderColor: c.borderStrong,
          opacity: pressed && kind !== "primary" ? 0.7 : 1,
        },
        props.style,
      ]}
    >
      {props.loading ? <ActivityIndicator color={fg} /> : props.icon ? <Icon name={props.icon} size={20} color={fg} /> : null}
      {props.loading ? null : <Text style={[textStyle("headline", cjk), { color: fg }]}>{props.title}</Text>}
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, icon }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(selected) }}
      onPress={onPress}
      hitSlop={6}
      style={{
        minHeight: layout.chipHeight,
        paddingHorizontal: 12,
        borderRadius: radius.full,
        borderWidth: 1,
        borderColor: selected ? c.primarySubtle : c.borderStrong,
        backgroundColor: selected ? c.primarySubtle : "transparent",
        alignItems: "center",
        justifyContent: "center",
        flexDirection: "row",
        gap: 4,
      }}
    >
      {icon ? <Icon name={icon} size={16} color={selected ? c.primaryPressed : c.textSecondary} /> : null}
      <Text style={[textStyle("secondary", cjk), { color: selected ? c.primaryPressed : c.text }]}>{label}</Text>
    </Pressable>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{children}</View>;
}

export function Row(props: {
  title: string;
  subtitle?: string;
  onPress?: () => void;
  left?: ReactNode;
  right?: ReactNode;
  chevron?: boolean;
  danger?: boolean;
  accessibilityLabel?: string;
  tall?: boolean;
}) {
  const { c } = useTheme();
  const body = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: props.tall ? layout.listRowHeight : Math.max(touchTarget, 52), paddingVertical: 8 }}>
      {props.left}
      <View style={{ flex: 1 }}>
        <Txt v="body" color={props.danger ? c.danger : c.text} lines={2}>
          {props.title}
        </Txt>
        {props.subtitle ? (
          <Txt v="footnote" color={c.textSecondary} lines={2}>
            {props.subtitle}
          </Txt>
        ) : null}
      </View>
      {props.right}
      {props.chevron ? <Icon name="chevron" size={16} color={c.textDisabled} /> : null}
    </View>
  );
  if (!props.onPress) return body;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={props.accessibilityLabel} onPress={props.onPress} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
      {body}
    </Pressable>
  );
}

export function Card({ children, selected, onPress, style, accessibilityLabel }: { children: ReactNode; selected?: boolean; onPress?: () => void; style?: StyleProp<ViewStyle>; accessibilityLabel?: string }) {
  const { c } = useTheme();
  const s: StyleProp<ViewStyle> = [
    { borderRadius: radius.md, borderWidth: selected ? 2 : 1, borderColor: selected ? c.primary : c.border, backgroundColor: c.surface, padding: 16, gap: 6 },
    style,
  ];
  if (!onPress) return <View style={s}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ selected: Boolean(selected) }} onPress={onPress} style={s}>
      {children}
    </Pressable>
  );
}

export function Section({ title, children, action }: { title?: string; children: ReactNode; action?: { label: string; onPress: () => void } }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {title ? (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Txt v="headline" style={{ flex: 1 }} color={c.text}>
            <Text accessibilityRole="header">{title}</Text>
          </Txt>
          {action ? <Button kind="text" title={action.label} onPress={action.onPress} style={{ minWidth: 0, paddingHorizontal: 4 }} /> : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function Divider() {
  const { c } = useTheme();
  return <View style={{ height: 1, backgroundColor: c.border }} />;
}

export function Banner({ kind = "info", text, action }: { kind?: "info" | "success" | "warning" | "error"; text: string; action?: { label: string; onPress: () => void } }) {
  const { c } = useTheme();
  const bg = kind === "success" ? c.successBg : kind === "warning" ? c.warningBg : kind === "error" ? c.dangerBg : c.primarySubtle;
  const fg = kind === "success" ? c.success : kind === "warning" ? c.warning : kind === "error" ? c.danger : c.primary;
  const icon: IconName = kind === "success" ? "check" : kind === "info" ? "info" : "warning";
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: bg, borderRadius: radius.md, padding: 12, flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
      <Icon name={icon} size={20} color={fg} />
      <View style={{ flex: 1, gap: 6 }}>
        <Txt v="secondary" color={c.text}>
          {text}
        </Txt>
        {action ? <Button kind="text" title={action.label} onPress={action.onPress} style={{ alignSelf: "flex-start", minHeight: 32, paddingHorizontal: 0 }} /> : null}
      </View>
    </View>
  );
}

export function EmptyState({ icon = "doc", title, body, children }: { icon?: IconName; title: string; body?: string; children?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: "center", gap: 12, paddingVertical: 32 }}>
      <Icon name={icon} size={layout.emptyIllustration / 2} color={c.textDisabled} />
      <Txt v="headline" center>
        {title}
      </Txt>
      {body ? (
        <Txt v="secondary" color={c.textSecondary} center>
          {body}
        </Txt>
      ) : null}
      <View style={{ gap: 8, alignSelf: "stretch" }}>{children}</View>
    </View>
  );
}

export function ToggleRow({ title, desc, value, onChange, disabled }: { title: string; desc?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Row
      title={title}
      subtitle={desc}
      right={<Switch accessibilityLabel={title} value={value} onValueChange={onChange} disabled={disabled} />}
    />
  );
}

export function Thumb({ uri, width = layout.listThumb.width, height = layout.listThumb.height }: { uri: string | null; width?: number; height?: number }) {
  const { c } = useTheme();
  return (
    <View style={{ width, height, borderRadius: 4, borderWidth: 1, borderColor: c.border, backgroundColor: c.bgSecondary, overflow: "hidden" }}>
      {uri ? <Image source={{ uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
    </View>
  );
}

export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} transparent={false}>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 8 }}>
          <Txt v="title" style={{ flex: 1 }}>
            {title}
          </Txt>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={12} style={{ minWidth: touchTarget, minHeight: touchTarget, alignItems: "center", justifyContent: "center" }}>
            <Icon name="close" size={22} color={c.textSecondary} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 8, paddingBottom: 48 }}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

export function Badge({ label, tone = "neutral" }: { label: string; tone?: "neutral" | "warning" | "success" | "danger" }) {
  const { c } = useTheme();
  const bg = tone === "warning" ? c.warningBg : tone === "success" ? c.successBg : tone === "danger" ? c.dangerBg : c.bgSecondary;
  const fg = tone === "warning" ? c.warning : tone === "success" ? c.success : tone === "danger" ? c.danger : c.textSecondary;
  return (
    <View style={{ backgroundColor: bg, borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 2, alignSelf: "flex-start" }}>
      <Text style={[textStyle("label", cjk), { color: fg }]}>{label}</Text>
    </View>
  );
}
