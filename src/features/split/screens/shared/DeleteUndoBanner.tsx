import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTranslation } from "../../../../i18n/provider";
import { FONTS, PALETTE } from "../../../../theme/palette";
import { screenStyles } from "./styles";

export const DELETE_UNDO_MS = 4000;

export function DeleteUndoBanner({
  message,
  title,
  onUndo,
  undoLabel,
}: {
  message: string;
  title: string;
  onUndo: () => void;
  undoLabel?: string;
}) {
  const { t } = useTranslation();
  return (
    <View style={screenStyles.undoBanner}>
      <View accessibilityLiveRegion="polite" style={styles.copy}>
        <Text style={styles.message}>{message}</Text>
        <Text style={styles.title}>{title}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={undoLabel ?? t("common.undo")}
        style={screenStyles.undoButton}
        onPress={onUndo}
      >
        <Text style={styles.action}>{t("common.undo")}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  copy: { flex: 1, gap: 4 },
  message: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
    color: PALETTE.onPrimary,
  },
  title: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    color: "rgba(255,255,255,0.82)",
  },
  action: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
    color: PALETTE.onPrimary,
    textTransform: "uppercase",
    letterSpacing: 1.6,
  },
});
