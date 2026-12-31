import type { PropsWithChildren } from "react";
import { StyleSheet, Text, View } from "react-native";

import { FONTS, PALETTE } from "../../../../theme/palette";

export function SettingsSection({
  title,
  children,
}: PropsWithChildren<{ title: string }>) {
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.label}>
        {title}
      </Text>
      <View style={styles.card}>
        <View style={styles.cardContent}>{children}</View>
      </View>
    </View>
  );
}

export const settingsRowStyle = {
  minHeight: 56,
  paddingHorizontal: 16,
  paddingVertical: 6,
  flexDirection: "row" as const,
  alignItems: "center" as const,
  gap: 12,
};

const styles = StyleSheet.create({
  section: { gap: 10 },
  label: {
    color: PALETTE.onSurfaceVariant,
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  card: {
    backgroundColor: PALETTE.surfaceContainerLowest,
    borderRadius: 18,
    shadowColor: PALETTE.primary,
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 2,
  },
  cardContent: { borderRadius: 18, overflow: "hidden" },
});
