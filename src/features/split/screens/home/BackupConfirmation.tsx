import { Pressable, StyleSheet, Text, View } from "react-native";
import { FileArchive, TriangleAlert } from "lucide-react-native";

import { useTranslation } from "../../../../i18n/provider";
import { FONTS, PALETTE } from "../../../../theme/palette";

export function BackupConfirmation({
  action,
  firstUse,
  createdAt,
  onConfirm,
  onCancel,
}: {
  action: "restore" | "export";
  firstUse?: boolean;
  createdAt: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t, language } = useTranslation();
  const locale = language === "pt" ? "pt-PT" : "en";
  const timestamp = new Date(createdAt);
  const day = new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(
    timestamp,
  );
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(
    timestamp,
  );
  const restoring = action === "restore";
  const confirmLabel = t(
    restoring
      ? "settings.backup.confirmRestore"
      : "settings.backup.confirmExport",
  );

  return (
    <View style={styles.content}>
      <View style={styles.backup}>
        <FileArchive size={26} color={PALETTE.primary} />
        <View style={styles.copy}>
          <Text style={styles.date}>{day}</Text>
          <Text style={styles.detail}>{time}</Text>
        </View>
      </View>
      <View style={styles.warning}>
        <TriangleAlert size={19} color={PALETTE.primary} />
        <View style={styles.copy}>
          <Text style={styles.warningTitle}>
            {t(
              restoring
                ? "settings.backup.replaceWarning"
                : "settings.backup.exportWarning",
            )}
          </Text>
          <Text style={styles.detail}>
            {t(
              restoring
                ? firstUse ? "settings.backup.recoveryFirstUse" : "settings.backup.recoveryDescription"
                : "settings.backup.privateData",
            )}
          </Text>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={onConfirm}
        style={[styles.button, styles.primary, restoring && styles.danger]}
      >
        <Text style={[styles.label, styles.primaryLabel]}>{confirmLabel}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={onCancel}
        style={[styles.button, styles.cancel]}
      >
        <Text style={styles.label}>{t("common.cancel")}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16 },
  backup: {
    backgroundColor: PALETTE.surfaceContainerLow,
    borderRadius: 16,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  copy: { flex: 1, gap: 6 },
  date: { color: PALETTE.onSurface, fontFamily: FONTS.bodyBold, fontSize: 17 },
  detail: {
    color: PALETTE.onSurfaceVariant,
    fontFamily: FONTS.body,
    fontSize: 15,
    lineHeight: 21,
  },
  warning: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  warningTitle: {
    color: PALETTE.onSurface,
    fontFamily: FONTS.bodyBold,
    fontSize: 15,
    lineHeight: 21,
  },
  button: {
    minHeight: 54,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    padding: 12,
  },
  primary: { backgroundColor: PALETTE.primary },
  danger: { backgroundColor: PALETTE.danger },
  cancel: { backgroundColor: "rgba(29, 27, 24, 0.08)" },
  label: {
    color: PALETTE.onSurface,
    fontFamily: FONTS.bodyBold,
    fontSize: 16,
    textAlign: "center",
  },
  primaryLabel: { color: PALETTE.onPrimary },
});
