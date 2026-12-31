import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  CalendarClock,
  ChevronRight,
  Folder,
  Layers,
  LockKeyhole,
} from "lucide-react-native";
import { useTranslation } from "../../../../i18n/provider";
import { FONTS, PALETTE } from "../../../../theme/palette";
import type { BackupPreferences } from "../../backupPreferences";
import { SettingsSection, settingsRowStyle } from "./SettingsSection";

export function BackupRow({
  icon: Icon,
  title,
  detail,
  onPress,
  disabled,
  divider,
}: {
  icon: typeof Folder;
  title: string;
  detail: string;
  onPress: () => void;
  disabled: boolean;
  divider?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={detail}
      onPress={onPress}
      disabled={disabled}
      style={[settingsRowStyle, divider && styles.divider]}
    >
      <Icon size={22} color={PALETTE.primary} />
      <View style={styles.rowCopy}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowDetail}>{detail}</Text>
      </View>
      <ChevronRight size={18} color={PALETTE.onSurfaceVariant} />
    </Pressable>
  );
}

export function BackupOptionsSection({
  preferences,
  busy,
  onSchedule,
  onRetention,
  onPassphrase,
}: {
  preferences: BackupPreferences | null;
  busy: boolean;
  onSchedule: () => void;
  onRetention: () => void;
  onPassphrase: () => void;
}) {
  const { t } = useTranslation();
  const retention = preferences?.retention;
  return (
    <SettingsSection title={t("settings.backup.settingsSection")}>
      <BackupRow
        icon={CalendarClock}
        title={t("settings.backup.schedule")}
        detail={t(`settings.backup.schedule.${preferences?.schedule ?? "off"}`)}
        disabled={busy || !preferences}
        onPress={onSchedule}
      />
      <BackupRow
        icon={Layers}
        title={t("settings.backup.retention")}
        detail={
          retention === "unlimited"
            ? t("settings.backup.unlimited")
            : t("settings.backup.retentionCount", { count: retention ?? 5 })
        }
        disabled={busy || !preferences}
        divider
        onPress={onRetention}
      />
      <BackupRow
        icon={LockKeyhole}
        title={t("settings.backup.passphraseSetting")}
        detail={t("settings.backup.passphraseSettingDescription")}
        disabled={busy}
        divider
        onPress={onPassphrase}
      />
      {preferences?.lastError && (
        <Text style={[styles.body, styles.inset, styles.danger]}>
          {t(preferences.schedule === "off" ? "settings.backup.autoDisabledAfterTransfer" : "settings.backup.autoFailed")}
        </Text>
      )}
    </SettingsSection>
  );
}

const styles = StyleSheet.create({
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: PALETTE.outlineVariant,
  },
  rowCopy: { flex: 1, gap: 2 },
  rowTitle: {
    color: PALETTE.onSurface,
    fontFamily: FONTS.bodyBold,
    fontSize: 15,
  },
  rowDetail: {
    color: PALETTE.onSurfaceVariant,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  body: {
    color: PALETTE.onSurfaceVariant,
    fontFamily: FONTS.body,
    fontSize: 15,
    lineHeight: 22,
  },
  inset: { paddingHorizontal: 16, paddingVertical: 12 },
  danger: { color: PALETTE.danger },
});
