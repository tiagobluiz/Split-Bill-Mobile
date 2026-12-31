import { ChevronRight, Folder } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "../../../../i18n/provider";
import { FONTS, PALETTE } from "../../../../theme/palette";

export function SelectedBackupFolder({ name, onChange }: { name: string; onChange: () => void }) {
  const { t } = useTranslation();
  return (
    <View style={styles.card}>
      <Text style={styles.caption}>{t("settings.backup.folderSelectedLabel")}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t("settings.backup.changeFolder")} onPress={onChange} style={styles.row}>
        <Folder size={20} color={PALETTE.primary} />
        <Text style={styles.name} numberOfLines={1}>{name}</Text>
        <Text style={styles.action}>{t("settings.backup.changeFolder")}</Text>
        <ChevronRight size={18} color={PALETTE.primary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: PALETTE.surfaceContainerLow, borderRadius: 16, padding: 14, gap: 10, marginBottom: 16 },
  caption: { color: PALETTE.onSurfaceVariant, fontFamily: FONTS.body, fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 32 },
  name: { flex: 1, color: PALETTE.onSurface, fontFamily: FONTS.bodyBold, fontSize: 16 },
  action: { color: PALETTE.primary, fontFamily: FONTS.bodySemiBold, fontSize: 14 },
});
