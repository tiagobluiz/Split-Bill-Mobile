import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import type { TranslationKey } from "../../../../i18n";
import { useTranslation } from "../../../../i18n/provider";
import { FONTS, PALETTE } from "../../../../theme/palette";
import { isValidBackupPassphrase } from "../../backupEncryption";

export function BackupPassphraseForm({
  mode,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  mode: "create" | "unlock" | "recovery" | "export" | "settings";
  busy: boolean;
  error: TranslationKey | null;
  onSubmit: (passphrase: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [passphrase, setPassphrase] = useState("");
  const [repeated, setRepeated] = useState("");
  const creating = mode !== "unlock";
  const valid = creating
    ? isValidBackupPassphrase(passphrase) && passphrase === repeated
    : Boolean(passphrase.length);
  const label = t(`settings.backup.passphrase.${mode}.submit`);

  return (
    <View style={styles.group}>
      <Text style={styles.body}>
        {t(`settings.backup.passphrase.${mode}.description`)}
      </Text>
      <TextInput
        accessibilityLabel={t("settings.backup.passphrase.input")}
        placeholder={t("settings.backup.passphrase.input")}
        placeholderTextColor={PALETTE.onSurfaceVariant}
        style={styles.input}
        value={passphrase}
        onChangeText={setPassphrase}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        editable={!busy}
      />
      {creating && (
        <TextInput
          accessibilityLabel={t("settings.backup.passphrase.repeat")}
          placeholder={t("settings.backup.passphrase.repeat")}
          placeholderTextColor={PALETTE.onSurfaceVariant}
          style={styles.input}
          value={repeated}
          onChangeText={setRepeated}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          editable={!busy}
        />
      )}
      {creating && repeated.length > 0 && passphrase !== repeated && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {t("settings.backup.passphrase.mismatch")}
        </Text>
      )}
      {error && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {t(error)}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={!valid || busy}
        style={[
          styles.button,
          styles.primary,
          (!valid || busy) && styles.disabled,
        ]}
        onPress={() => onSubmit(passphrase)}
      >
        <Text style={styles.primaryText}>
          {busy
            ? t(
                mode === "create"
                  ? "settings.backup.creating"
                  : mode === "unlock"
                    ? "settings.backup.unlocking"
                    : "settings.backup.working",
              )
            : label}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={[styles.button, styles.cancel]}
        onPress={onCancel}
      >
        <Text style={styles.cancelText}>{t("common.cancel")}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 12 },
  body: {
    color: PALETTE.onSurfaceVariant,
    fontFamily: FONTS.body,
    fontSize: 15,
    lineHeight: 21,
  },
  input: {
    borderWidth: 1,
    borderColor: PALETTE.outlineVariant,
    borderRadius: 16,
    minHeight: 50,
    paddingHorizontal: 14,
    color: PALETTE.onSurface,
    fontFamily: FONTS.body,
    fontSize: 16,
  },
  button: {
    minHeight: 48,
    borderRadius: 24,
    padding: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  primary: { backgroundColor: PALETTE.primary },
  cancel: { backgroundColor: "#eeeeee" },
  cancelText: { color: PALETTE.onSurface, fontFamily: FONTS.bodyBold, fontSize: 15 },
  primaryText: {
    color: PALETTE.onPrimary,
    fontFamily: FONTS.bodyBold,
    fontSize: 15,
  },
  disabled: { opacity: 0.55 },
  error: { color: PALETTE.danger, fontFamily: FONTS.body, fontSize: 14 },
});
