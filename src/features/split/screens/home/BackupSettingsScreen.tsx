import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  Archive,
  ChevronLeft,
  FileUp,
  Folder,
  Plus,
  RotateCcw,
  Share,
  ShieldCheck,
  Smartphone,
  Trash2,
  TriangleAlert,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StackedFloatingFooter } from "../../../../components/ui";

import { useTranslation } from "../../../../i18n/provider";
import type { TranslationKey } from "../../../../i18n";
import { FONTS, PALETTE } from "../../../../theme/palette";
import { BackupError, type ParsedBackup } from "../../backupFormat";
import {
  chooseBackupFolder,
  createBackup,
  deleteBackup,
  exportBackup,
  listBackups,
  openBackup,
  pickBackup,
  useLocalBackupStorage,
  type BackupDocument,
  type BackupEntry,
} from "../../backups";
import { useSplitStore } from "../../store";
import {
  readBackupPreferences,
  updateBackupPreferences,
  readBackupPassphrase,
  saveBackupPassphrase,
  subscribeBackupPreferences,
  type BackupPreferences,
  type BackupSchedule,
  type BackupRetention,
} from "../../backupPreferences";
import {
  BottomActionSheet,
  type BottomAction,
} from "../shared/BottomActionSheet";
import type { ReactNode } from "react";
import { screenStyles } from "../shared/styles";
import { SettingsSection } from "./SettingsSection";
import { BackupRow, BackupOptionsSection } from "./BackupOptionsSection";
import { BackupConfirmation } from "./BackupConfirmation";
import { BackupPassphraseForm } from "./BackupPassphraseForm";
import { SelectedBackupFolder } from "./SelectedBackupFolder";
import { SplitNoticeModal } from "../shared/modals";
import { DELETE_UNDO_MS, DeleteUndoBanner } from "../shared/DeleteUndoBanner";

type Confirmation =
  | { action: "restore"; backup: ParsedBackup; passphrase: string; firstUse?: boolean }
  | { action: "export"; entry: BackupEntry; firstUse?: never };

type PassphraseRequest =
  | { mode: "create" }
  | { mode: "settings"; schedule?: BackupSchedule }
  | { mode: "unlock"; firstUse: boolean; unlock: (passphrase: string) => Promise<ParsedBackup> }
  | { mode: "recovery"; backup: ParsedBackup }
  | { mode: "export"; entry: BackupEntry };

const backupKey = ({ location, name }: BackupEntry) => `${location}:${name}`;

function selectCustomFolder(folder: string | null | undefined, changeFolder: () => void) {
  if (!folder) changeFolder();
}

function selectedFolderContent(folder: string | null | undefined, changeFolder: () => void) {
  return folder ? <SelectedBackupFolder name={folder} onChange={changeFolder} /> : undefined;
}

function getSheetOptions(
  menu: "schedule" | "retention" | null,
  selected: BackupEntry | null,
  entryActions: (entry: BackupEntry) => BottomAction[],
  schedule: BottomAction[],
  retention: BottomAction[],
  storage: BottomAction[],
) {
  if (selected) return entryActions(selected);
  if (menu === "schedule") return schedule;
  if (menu === "retention") return retention;
  return storage;
}

function BackupButton({
  label,
  onPress,
  variant = "secondary",
  icon,
  disabled,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary";
  icon?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        variant === "primary" && styles.primaryButton,
        disabled && styles.disabled,
      ]}
    >
      {icon}
      <Text
        style={[styles.buttonText, variant === "primary" && styles.primaryText]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function BackupStorageStatus({
  folder,
  folderUnavailable,
}: {
  folder: string | null;
  folderUnavailable: boolean;
}) {
  const { t } = useTranslation();
  const connected = Boolean(folder && !folderUnavailable);
  const Icon = connected ? ShieldCheck : TriangleAlert;
  const color = connected ? PALETTE.success : PALETTE.primary;
  const message = folderUnavailable
    ? "settings.backup.error.folderUnavailable"
    : connected
      ? "settings.backup.folderPreserved"
      : "settings.backup.localWarning";
  return (
    <View style={[styles.storageStatus, styles.divider]}>
      <Icon size={17} color={color} />
      <Text style={[styles.body, styles.storageStatusText, { color }]}>
        {t(message)}
      </Text>
    </View>
  );
}

export function BackupSettingsScreen({ onClose }: { onClose: () => void }) {
  const { t, language } = useTranslation();
  const insets = useSafeAreaInsets();
  const restore = useSplitStore((state) => state.restoreFromBackup);
  const [history, setHistory] = useState<Awaited<
    ReturnType<typeof listBackups>
  > | null>(null);
  const historyRequest = useRef(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<TranslationKey>(
    "settings.backup.working",
  );
  const locked = useRef(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const pendingExport = useRef<{
    entry: BackupEntry;
    passphrase?: string;
  } | null>(null);
  const [passphraseRequest, setPassphraseRequest] =
    useState<PassphraseRequest | null>(null);
  const [passphraseError, setPassphraseError] = useState<TranslationKey | null>(
    null,
  );
  const [storageOpen, setStorageOpen] = useState(false);
  const [settingsMenu, setSettingsMenu] = useState<
    "schedule" | "retention" | null
  >(null);
  const [preferences, setPreferences] = useState<BackupPreferences | null>(
    null,
  );
  const [selectedEntry, setSelectedEntry] = useState<BackupEntry | null>(null);
  const [notice, setNotice] = useState<TranslationKey | null>(null);
  const [importError, setImportError] = useState<TranslationKey | null>(null);
  const [failed, setFailed] = useState(false);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<BackupEntry | null>(null);
  const [deleting, setDeleting] = useState<string[]>([]);
  const queuedDelete = useRef<{
    entry: BackupEntry;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const mounted = useRef(false);
  const visibleEntries = history?.entries.filter(
    (entry) =>
      (!pendingDelete || backupKey(entry) !== backupKey(pendingDelete)) &&
      !deleting.includes(backupKey(entry)),
  );
  const locale = language === "pt" ? "pt-PT" : "en";
  const date = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  const size = (value: number) =>
    new Intl.NumberFormat(locale, {
      style: "unit",
      maximumFractionDigits: 1,
      unit: value >= 1_000_000 ? "megabyte" : "kilobyte",
    }).format(value / (value >= 1_000_000 ? 1_000_000 : 1_000));

  async function refreshHistory() {
    const request = ++historyRequest.current;
    try {
      const next = await listBackups();
      if (request !== historyRequest.current) return;
      setHistory(next);
      setHistoryFailed(false);
    } catch {
      if (request === historyRequest.current) setHistoryFailed(true);
    }
  }

  useEffect(() => {
    mounted.current = true;
    void refreshHistory();
    const refreshPreferences = () => {
      void readBackupPreferences()
        .then(setPreferences)
        .catch(() => {
          setFailed(true);
          setNotice("settings.backup.error.settings");
        });
    };
    refreshPreferences();
    const unsubscribe = subscribeBackupPreferences(() => {
      refreshPreferences();
      void refreshHistory();
    });
    return () => {
      unsubscribe();
      mounted.current = false;
      historyRequest.current += 1;
      void commitPendingDelete();
    };
  }, []);

  function takePendingDelete() {
    const queued = queuedDelete.current;
    if (!queued) return null;
    clearTimeout(queued.timer);
    queuedDelete.current = null;
    if (mounted.current) setPendingDelete(null);
    return queued.entry;
  }

  async function commitPendingDelete() {
    const entry = takePendingDelete();
    if (!entry) return;
    const key = backupKey(entry);
    if (mounted.current) setDeleting((entries) => [...entries, key]);
    try {
      await deleteBackup(entry);
      if (mounted.current) {
        setHistory(
          (current) =>
            current && {
              ...current,
              entries: current.entries.filter(
                (item) => backupKey(item) !== key,
              ),
            },
        );
        await refreshHistory();
      }
    } catch {
      if (mounted.current) {
        setFailed(true);
        setNotice("settings.backup.error.delete");
      }
    } finally {
      if (mounted.current)
        setDeleting((entries) =>
          entries.filter((entryKey) => entryKey !== key),
        );
    }
  }

  function queueDelete(entry: BackupEntry) {
    setSelectedEntry(null);
    setNotice(null);
    void commitPendingDelete();
    setPendingDelete(entry);
    queuedDelete.current = {
      entry,
      timer: setTimeout(() => void commitPendingDelete(), DELETE_UNDO_MS),
    };
  }

  async function run(
    operation: () => Promise<void>,
    fallback: TranslationKey,
    onError?: (message: TranslationKey) => void,
    progressMessage: TranslationKey = "settings.backup.working",
  ) {
    if (locked.current) return;
    locked.current = true;
    setProgress(progressMessage);
    setBusy(true);
    setConfirmation(null);
    setNotice(null);
    setFailed(false);
    try {
      await operation();
    } catch (error) {
      const message: TranslationKey =
        error instanceof BackupError
          ? `settings.backup.error.${error.code}`
          : fallback;
      if (onError) onError(message);
      else {
        setFailed(true);
        setNotice(message);
      }
    } finally {
      await refreshHistory();
      locked.current = false;
      setBusy(false);
    }
  }

  function back() {
    if (locked.current || pendingExport.current) return;
    if (passphraseRequest) setPassphraseRequest(null);
    else if (confirmation) setConfirmation(null);
    else if (selectedEntry) setSelectedEntry(null);
    else if (storageOpen) setStorageOpen(false);
    else if (settingsMenu) setSettingsMenu(null);
    else onClose();
  }

  function requestPassphrase(request: PassphraseRequest) {
    setPassphraseError(null);
    setPassphraseRequest(request);
  }

  async function prepareRestore(document: BackupDocument) {
    const stored = await readBackupPassphrase();
    if (stored) {
      if (document.protection === "legacy") {
        setConfirmation({
          action: "restore",
          backup: document.backup,
          passphrase: stored,
        });
        return;
      }
      try {
        const backup = await document.unlock(stored);
        setConfirmation({ action: "restore", backup, passphrase: stored });
        return;
      } catch (error) {
        if (!(error instanceof BackupError) || error.code !== "unlockFailed")
          throw error;
      }
    }
    requestPassphrase(
      document.protection === "encrypted"
        ? { mode: "unlock", firstUse: !stored, unlock: document.unlock }
        : { mode: "recovery", backup: document.backup },
    );
  }

  function createWithSavedPassphrase() {
    void run(
      async () => {
        const passphrase = await readBackupPassphrase();
        if (!passphrase) {
          requestPassphrase({ mode: "create" });
          return;
        }
        await createBackup(passphrase);
        setNotice("settings.backup.created");
      },
      "settings.backup.error.create",
      undefined,
      "settings.backup.creating",
    );
  }

  function chooseSchedule(schedule: BackupSchedule) {
    setSettingsMenu(null);
    void run(async () => {
      if (schedule !== "off" && !(await readBackupPassphrase())) {
        requestPassphrase({ mode: "settings", schedule });
        return;
      }
      await updateBackupPreferences({ schedule, lastError: false });
    }, "settings.backup.error.settings");
  }

  function closeForExport(entry: BackupEntry, passphrase?: string) {
    pendingExport.current = { entry, passphrase };
    setBusy(true);
    setPassphraseRequest(null);
    setConfirmation(null);
  }

  function submitPassphrase(passphrase: string) {
    if (!passphraseRequest || locked.current || pendingExport.current) return;
    if (passphraseRequest.mode === "export") {
      closeForExport(passphraseRequest.entry, passphrase);
      return;
    }
    setPassphraseError(null);
    void run(
      async () => {
        if (passphraseRequest.mode === "create") {
          await saveBackupPassphrase(passphrase);
          await createBackup(passphrase);
          setNotice("settings.backup.created");
        } else if (passphraseRequest.mode === "settings") {
          await saveBackupPassphrase(passphrase);
          if (passphraseRequest.schedule)
            await updateBackupPreferences({
              schedule: passphraseRequest.schedule,
              lastError: false,
            });
        } else {
          const backup =
            passphraseRequest.mode === "unlock"
              ? await passphraseRequest.unlock(passphrase)
              : passphraseRequest.backup;
          setConfirmation({
            action: "restore", backup, passphrase,
            firstUse: passphraseRequest.mode === "unlock" && passphraseRequest.firstUse,
          });
        }
        setPassphraseRequest(null);
      },
      passphraseRequest.mode === "create"
        ? "settings.backup.error.create"
        : "settings.backup.error.open",
      setPassphraseError,
      passphraseRequest.mode === "create"
        ? "settings.backup.creating"
        : "settings.backup.unlocking",
    );
  }

  function entryDetail(entry: BackupEntry) {
    const formattedSize =
      entry.size === null ? t("settings.backup.unknownSize") : size(entry.size);
    const detail =
      entry.kind === "recovery"
        ? t("settings.backup.recoverySize", { size: formattedSize })
        : entry.kind === "automatic"
          ? t("settings.backup.automaticSize", { size: formattedSize })
          : formattedSize;
    const location =
      entry.location === "folder"
        ? (history?.folder ?? t("settings.backup.inFolder"))
        : t("settings.backup.inApp");
    return `${detail} · ${location}`;
  }

  function entryActions(entry: BackupEntry): BottomAction[] {
    return [
      {
        label: t("settings.backup.restore"),
        disabled: busy,
        icon: <RotateCcw size={22} color={PALETTE.primary} />,
        onPress: () => {
          void run(
            async () => {
              try {
                await prepareRestore(await openBackup(entry));
              } finally {
                setSelectedEntry(null);
              }
            },
            "settings.backup.error.open",
            undefined,
            "settings.backup.opening",
          );
        },
      },
      {
        label: t("settings.backup.export"),
        disabled: busy,
        icon: <Share size={22} color={PALETTE.primary} />,
        onPress: () => {
          setSelectedEntry(null);
          setConfirmation({ action: "export", entry });
        },
      },
      {
        label: t("settings.backup.delete"),
        disabled: busy,
        icon: <Trash2 size={22} color={PALETTE.danger} />,
        tone: "danger",
        onPress: () => queueDelete(entry),
      },
    ];
  }

  const changeFolder = () => {
    setStorageOpen(false);
    void run(async () => {
      await chooseBackupFolder();
    }, "settings.backup.error.folder");
  };
  const storageActions: BottomAction[] = [
    {
      label: t("settings.backup.inApp"),
      description: t("settings.backup.appStorageDescription"),
      icon: <Smartphone size={22} color={PALETTE.primary} />,
      selected: history !== null && !history.folder,
      onPress: () => {
        setStorageOpen(false);
        if (history?.folder)
          void run(useLocalBackupStorage, "settings.backup.error.folder");
      },
    },
    {
      label: t("settings.backup.customFolder"),
      description: t("settings.backup.customFolderDescription"),
      icon: <Folder size={22} color={PALETTE.primary} />,
      selected: Boolean(history?.folder),
      onPress: () => selectCustomFolder(history?.folder, changeFolder),
      content: selectedFolderContent(history?.folder, changeFolder),
    },
  ];

  const scheduleActions: BottomAction[] = (
    ["off", "daily", "weekly", "monthly"] as const
  ).map((schedule) => ({
    label: t(`settings.backup.schedule.${schedule}`),
    selected: preferences?.schedule === schedule,
    onPress: () => chooseSchedule(schedule),
  }));
  const retentionActions: BottomAction[] = (
    [3, 5, 10, "unlimited"] as const
  ).map((retention) => ({
    label:
      retention === "unlimited"
        ? t("settings.backup.unlimited")
        : t("settings.backup.retentionCount", { count: retention }),
    selected: preferences?.retention === retention,
    onPress: () => {
      setSettingsMenu(null);
      void run(async () => {
        await updateBackupPreferences({
          retention: retention as BackupRetention,
          cleanupPending: false,
        });
      }, "settings.backup.error.settings");
    },
  }));

  function confirmBackupAction() {
    if (!confirmation || locked.current || pendingExport.current) return;
    if (confirmation.action === "export") {
      closeForExport(confirmation.entry);
      return;
    }
    void run(
      async () => {
        const currentPassphrase = await readBackupPassphrase();
        const { remindersPending } = await restore(
          confirmation.backup,
          currentPassphrase ?? confirmation.passphrase,
        );
        try {
          if (!(await readBackupPassphrase()))
            await saveBackupPassphrase(confirmation.passphrase);
        } catch {
          setFailed(true);
          setNotice(
            remindersPending
              ? "settings.backup.error.passphraseSaveAndReminders"
              : "settings.backup.error.passphraseSave",
          );
          return;
        }
        setNotice(
          remindersPending
            ? "settings.backup.restoredWithReminderWarning"
            : "settings.backup.restored",
        );
      },
      "settings.backup.error.restore",
      undefined,
      "settings.backup.restoring",
    );
  }

  return (
    <Modal animationType="slide" onRequestClose={back} statusBarTranslucent>
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <ScrollView
          contentContainerStyle={[
            screenStyles.mainTabScrollContent,
            styles.content,
            { paddingBottom: pendingDelete ? 16 : insets.bottom + 24 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.back")}
              disabled={busy}
              onPress={back}
              style={styles.back}
            >
              <ChevronLeft size={20} color={PALETTE.primary} />
              <Text style={styles.buttonText}>{t("settings.title")}</Text>
            </Pressable>
            <Text accessibilityRole="header" style={styles.title}>
              {t("settings.backup.title")}
            </Text>
          </View>

          <SettingsSection title={t("settings.backup.storageSection")}>
            <BackupRow
              icon={Folder}
              title={t("settings.backup.location")}
              detail={history?.folder ?? t("settings.backup.localStorage")}
              disabled={busy || pendingDelete !== null || deleting.length > 0}
              onPress={() => setStorageOpen(true)}
            />
            {history && (
              <BackupStorageStatus
                folder={history.folder}
                folderUnavailable={history.folderUnavailable}
              />
            )}
          </SettingsSection>

          <BackupOptionsSection
            preferences={preferences}
            busy={busy}
            onSchedule={() => setSettingsMenu("schedule")}
            onRetention={() => setSettingsMenu("retention")}
            onPassphrase={() => requestPassphrase({ mode: "settings" })}
          />

          <SettingsSection title={t("settings.backup.importSection")}>
            <BackupRow
              icon={FileUp}
              title={t("settings.backup.import")}
              detail={t("settings.backup.importDescription")}
              disabled={busy}
              onPress={() =>
                void run(
                  async () => {
                    const document = await pickBackup();
                    if (document) await prepareRestore(document);
                  },
                  "settings.backup.error.open",
                  setImportError,
                  "settings.backup.importing",
                )
              }
            />
          </SettingsSection>

          <SettingsSection title={t("settings.backup.history")}>
            {busy && (
              <View
                accessibilityLiveRegion="polite"
                style={[styles.inset, styles.busy]}
              >
                <ActivityIndicator color={PALETTE.primary} />
                <Text style={styles.body}>{t(progress)}</Text>
              </View>
            )}
            {notice && (
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.body, styles.inset, failed && styles.danger]}
              >
                {t(notice)}
              </Text>
            )}
            {historyFailed ? (
              <View style={[styles.inset, styles.panel]}>
                <Text style={styles.body}>
                  {t("settings.backup.error.history")}
                </Text>
                <BackupButton
                  label={t("common.tryAgain")}
                  onPress={() => void refreshHistory()}
                  disabled={busy}
                />
              </View>
            ) : !history ? (
              <ActivityIndicator
                style={styles.inset}
                accessibilityLabel={t(progress)}
                color={PALETTE.primary}
              />
            ) : (
              visibleEntries?.map((entry, index) => (
                <BackupRow
                  key={backupKey(entry)}
                  icon={Archive}
                  title={date(entry.createdAt)}
                  detail={entryDetail(entry)}
                  disabled={busy}
                  divider={index > 0}
                  onPress={() => setSelectedEntry(entry)}
                />
              ))
            )}
            <View
              style={[
                styles.inset,
                styles.panel,
                Boolean(visibleEntries?.length) && styles.divider,
              ]}
            >
              {visibleEntries?.length === 0 && !historyFailed && (
                <View style={styles.empty}>
                  <Archive size={28} color={PALETTE.outline} />
                  <Text style={styles.rowTitle}>
                    {t("settings.backup.empty")}
                  </Text>
                  <Text style={[styles.body, styles.centered]}>
                    {t("settings.backup.emptyDescription")}
                  </Text>
                </View>
              )}
              <BackupButton
                label={t("settings.backup.create")}
                variant="primary"
                disabled={busy}
                icon={<Plus size={18} color={PALETTE.onPrimary} />}
                onPress={createWithSavedPassphrase}
              />
            </View>
          </SettingsSection>
        </ScrollView>
        {pendingDelete && (
          <StackedFloatingFooter>
            <DeleteUndoBanner
              message={t("settings.backup.deleted")}
              title={date(pendingDelete.createdAt)}
              onUndo={() => {
                takePendingDelete();
              }}
            />
          </StackedFloatingFooter>
        )}
        <BottomActionSheet
          visible={
            storageOpen ||
            settingsMenu !== null ||
            selectedEntry !== null ||
            confirmation !== null ||
            passphraseRequest !== null
          }
          title={
            passphraseRequest
              ? t(`settings.backup.passphrase.${passphraseRequest.mode}.title`)
              : confirmation
                ? t(`settings.backup.confirm.${confirmation.action}`)
                : selectedEntry
                  ? date(selectedEntry.createdAt)
                  : settingsMenu === "schedule"
                    ? t("settings.backup.schedule")
                    : settingsMenu === "retention"
                      ? t("settings.backup.retention")
                      : t("settings.backup.location")
          }
          bottomInset={insets.bottom}
          cancelLabel={t("common.cancel")}
          onDismiss={back}
          dismissDisabled={busy}
          avoidKeyboard={passphraseRequest !== null}
          onDismissComplete={() => {
            const request = pendingExport.current;
            if (!request) return;
            pendingExport.current = null;
            void run(
              async () => {
                try {
                  await exportBackup(request.entry, request.passphrase);
                } catch (error) {
                  if (
                    error instanceof BackupError &&
                    error.code === "passphraseRequired"
                  ) {
                    const saved = await readBackupPassphrase();
                    if (saved) await exportBackup(request.entry, saved);
                    else
                      requestPassphrase({
                        mode: "export",
                        entry: request.entry,
                      });
                  } else throw error;
                }
              },
              "settings.backup.error.export",
              undefined,
              "settings.backup.exporting",
            );
          }}
          selectionMode={storageOpen || settingsMenu !== null}
          description={
            storageOpen ? t("settings.backup.locationDescription") : undefined
          }
          options={getSheetOptions(
            settingsMenu,
            selectedEntry,
            entryActions,
            scheduleActions,
            retentionActions,
            storageActions,
          )}
          confirmationContent={
            passphraseRequest ? (
              <BackupPassphraseForm
                key={passphraseRequest.mode}
                mode={passphraseRequest.mode}
                busy={busy}
                error={passphraseError}
                onSubmit={submitPassphrase}
                onCancel={back}
              />
            ) : (
              confirmation && (
                <BackupConfirmation
                  action={confirmation.action}
                  firstUse={confirmation.firstUse}
                  createdAt={
                    confirmation.action === "restore"
                      ? confirmation.backup.createdAt
                      : confirmation.entry.createdAt
                  }
                  onConfirm={confirmBackupAction}
                  onCancel={back}
                />
              )
            )
          }
        />
        {importError && !busy && (
          <SplitNoticeModal
            title={t("settings.backup.importFailed")}
            messages={[t(importError)]}
            dismissLabel={t("common.ok")}
            onDismiss={() => setImportError(null)}
          />
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: PALETTE.surface },
  content: { paddingTop: 8, gap: 20 },
  header: { gap: 8 },
  back: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    minHeight: 44,
  },
  title: {
    color: PALETTE.onSurface,
    fontFamily: FONTS.headlineBlack,
    fontSize: 28,
  },
  rowTitle: {
    color: PALETTE.onSurface,
    fontFamily: FONTS.bodyBold,
    fontSize: 15,
  },
  body: {
    color: PALETTE.onSurfaceVariant,
    fontFamily: FONTS.body,
    fontSize: 15,
    lineHeight: 22,
  },
  inset: { paddingHorizontal: 16, paddingVertical: 12 },
  panel: { gap: 12 },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: PALETTE.outlineVariant,
  },
  storageStatus: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  storageStatusText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  empty: { alignItems: "center", gap: 6, paddingVertical: 4 },
  centered: { textAlign: "center" },
  busy: { flexDirection: "row", alignItems: "center", gap: 12 },
  button: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    backgroundColor: PALETTE.surfaceContainerLow,
  },
  buttonText: {
    color: PALETTE.primary,
    fontFamily: FONTS.bodyBold,
    fontSize: 15,
  },
  primaryButton: {
    backgroundColor: PALETTE.primary,
    minHeight: 48,
    borderRadius: 24,
  },
  primaryText: { color: PALETTE.onPrimary },
  disabled: { opacity: 0.55 },
  danger: { color: PALETTE.danger },
});
