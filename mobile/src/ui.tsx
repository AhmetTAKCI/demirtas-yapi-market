import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";

export const C = { bg: "#f1f5f9", card: "#ffffff", ink: "#0f172a", muted: "#64748b", line: "#e2e8f0", red: "#b91c1c", amber: "#92400e", green: "#15803d", accent: "#ea580c" };

// Hermes'in Türkçe sayı biçimine güvenmeden: 1234.5 -> "1.234,50"
export function money(value: string | number): string {
  const n = Number(value);
  const [whole, cents] = Math.abs(n).toFixed(2).split(".");
  return `${n < 0 ? "-" : ""}${whole.replace(/\B(?=(\d{3})+$)/g, ".")},${cents} ₺`;
}

export function Button({ title, onPress, disabled, tone = "dark", busy }: { title: string; onPress: () => void; disabled?: boolean; tone?: "dark" | "light"; busy?: boolean }) {
  const light = tone === "light";
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [s.button, light && s.buttonLight, (disabled || busy) && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}
    >
      {busy ? <ActivityIndicator color={light ? C.ink : "#fff"} /> : <Text style={[s.buttonText, light && { color: C.ink }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...props }: { label: string } & TextInputProps) {
  return (
    <View style={{ gap: 4, flex: props.style ? 1 : undefined }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor="#94a3b8" accessibilityLabel={label} {...props} style={s.input} />
    </View>
  );
}

export const Card = ({ children, tone }: { children: ReactNode; tone?: "red" | "amber" }) => (
  <View style={[s.card, tone === "red" && { backgroundColor: "#fef2f2", borderColor: "#fecaca" }, tone === "amber" && { backgroundColor: "#fffbeb", borderColor: "#fde68a" }]}>{children}</View>
);

export const Line = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
    <Text style={{ color: C.muted }}>{label}</Text>
    <Text style={{ color: C.ink, fontWeight: strong ? "700" : "500" }}>{value}</Text>
  </View>
);

export const s = StyleSheet.create({
  button: { backgroundColor: C.ink, borderRadius: 8, minHeight: 48, paddingHorizontal: 16, alignItems: "center", justifyContent: "center" },
  buttonLight: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#cbd5e1" },
  buttonText: { color: "#fff", fontWeight: "600", fontSize: 15 },
  label: { fontSize: 12, color: C.muted, fontWeight: "500" },
  input: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 8, minHeight: 46, paddingHorizontal: 12, fontSize: 16, color: C.ink },
  card: { backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.line, padding: 14, gap: 6 },
  h1: { fontSize: 20, fontWeight: "700", color: C.ink },
  h2: { fontSize: 16, fontWeight: "600", color: C.ink },
  muted: { color: C.muted, fontSize: 13 },
});
