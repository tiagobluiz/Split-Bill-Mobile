import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";

import { BackupError, type ParsedBackup } from "../../backupFormat";
import * as backups from "../../backups";
import {
  readBackupPassphrase,
  readBackupPreferences,
  saveBackupPassphrase,
  updateBackupPreferences,
} from "../../backupPreferences";
import { BackupSettingsScreen } from "./BackupSettingsScreen";
import { DELETE_UNDO_MS } from "../shared/DeleteUndoBanner";

const mockRestore = jest.fn();
jest.mock("react-native/Libraries/Components/Switch/Switch", () => ({
  default: "Switch",
}));
jest.mock("../../store", () => ({
  useSplitStore: (select: (state: unknown) => unknown) =>
    select({ restoreFromBackup: mockRestore }),
}));
jest.mock("../../backups", () => ({
  chooseBackupFolder: jest.fn(),
  useLocalBackupStorage: jest.fn(),
  listBackups: jest.fn(),
  createBackup: jest.fn(),
  deleteBackup: jest.fn(),
  exportBackup: jest.fn(),
  pickBackup: jest.fn(),
  openBackup: jest.fn(),
}));

const entry: backups.BackupEntry = {
  name: "archive",
  createdAt: "2026-03-16T08:30:00Z",
  size: 1024,
  kind: "manual",
  location: "local",
};
const imported = { createdAt: entry.createdAt, kind: "manual" } as ParsedBackup;
const passphrase = "a long test passphrase";
const press = (name: string | RegExp) =>
  fireEvent.press(screen.getByRole("button", { name }));
const enterPassphrase = (value: string) =>
  fireEvent.changeText(screen.getByLabelText("Backup passphrase"), value);
const repeatPassphrase = (value: string) =>
  fireEvent.changeText(screen.getByLabelText("Repeat passphrase"), value);
const backupRow = /Mar 16, 2026/;

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(backups.listBackups).mockResolvedValue({
    entries: [entry],
    folder: null,
    folderUnavailable: false,
  });
});

async function enableWeeklyBackups() {
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByRole("button", {
    name: "Automatic backups",
    disabled: false,
  });
  press("Automatic backups");
  await screen.findByRole("button", { name: "Weekly" });
  press("Weekly");
  await screen.findByText("Set backup passphrase");
  enterPassphrase("shared");
  repeatPassphrase("shared");
  press("Save passphrase");
}

it("persists the selected schedule after setup", async () => {
  await enableWeeklyBackups();
  await waitFor(async () =>
    expect((await readBackupPreferences()).schedule).toBe("weekly"),
  );
  await screen.findByText("Weekly");
});

it("saves the first shared passphrase during schedule setup", async () => {
  await enableWeeklyBackups();
  await waitFor(async () => expect(await readBackupPassphrase()).toBe("shared"));
});

it("uses the saved passphrase for a manual backup", async () => {
  jest.mocked(backups.createBackup).mockResolvedValue();
  await saveBackupPassphrase("shared");
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByRole("button", { name: "Create backup", disabled: false });
  press("Create backup");
  await waitFor(() =>
    expect(backups.createBackup).toHaveBeenCalledWith("shared"),
  );
  expect(screen.queryByText("Protect your backup")).toBeNull();
});

it("changes the shared passphrase in backup settings", async () => {
  await saveBackupPassphrase("old");
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByRole("button", { name: "Manage passphrase", disabled: false });
  press("Manage passphrase");
  await screen.findByText("Set backup passphrase");
  enterPassphrase("new");
  repeatPassphrase("new");
  press("Save passphrase");
  await waitFor(async () => expect(await readBackupPassphrase()).toBe("new"));
});

async function selectRetention() {
  await updateBackupPreferences({ retention: 5, cleanupPending: true });
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByRole("button", { name: "Keep automatic backups", disabled: false });
  press("Keep automatic backups");
  await screen.findByRole("button", { name: "3 backups" });
  press("3 backups");
}

it("saves the selected automatic retention limit", async () => {
  await selectRetention();
  await waitFor(async () => expect((await readBackupPreferences()).retention).toBe(3));
});

it("defers cleanup from a previous retention choice until the next success", async () => {
  await selectRetention();
  await waitFor(async () => expect((await readBackupPreferences()).cleanupPending).toBe(false));
});

it("restores a history entry using the saved passphrase", async () => {
  await saveBackupPassphrase("current");
  const unlock = jest.fn().mockResolvedValue(imported);
  jest.mocked(backups.openBackup).mockResolvedValue({ protection: "encrypted", unlock });
  mockRestore.mockResolvedValue({ remindersPending: false });
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByRole("button", { name: backupRow });
  press(backupRow);
  press("Restore");
  await screen.findByText("Restore this backup?");
  expect(backups.openBackup).toHaveBeenCalledWith(entry);
  expect(unlock).toHaveBeenCalledWith("current");
  press("Restore backup");
  await screen.findByText("Backup restored.");
  expect(mockRestore).toHaveBeenCalledWith(imported, "current");
});

it("turns off a previously enabled schedule", async () => {
  await updateBackupPreferences({ schedule: "weekly" });
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByRole("button", {
    name: "Automatic backups",
    disabled: false,
  });
  press("Automatic backups");
  await screen.findByRole("button", { name: "Off" });
  press("Off");
  await waitFor(async () => expect((await readBackupPreferences()).schedule).toBe("off"));
});

it("stops a restore if the device passphrase becomes unreadable after confirmation opens", async () => {
  await saveBackupPassphrase("current");
  jest.mocked(backups.pickBackup).mockResolvedValue({
    protection: "encrypted", unlock: jest.fn().mockResolvedValue(imported),
  });
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  press("Import backup");
  await screen.findByText("Restore this backup?");
  const credentials = require("../../backupPreferences") as typeof import("../../backupPreferences");
  const read = jest.spyOn(credentials, "readBackupPassphrase").mockRejectedValueOnce(new Error("locked"));
  try {
    press("Restore backup");
    await screen.findByText(/Could not restore the backup/);
    expect(mockRestore).not.toHaveBeenCalled();
  } finally { read.mockRestore(); }
});

async function importWithPreviousPassphrase() {
  await saveBackupPassphrase("current");
  const unlock = jest
    .fn()
    .mockRejectedValueOnce(new BackupError("unlockFailed"))
    .mockResolvedValue(imported);
  jest
    .mocked(backups.pickBackup)
    .mockResolvedValue({ protection: "encrypted", unlock });
  mockRestore.mockResolvedValue({ remindersPending: false });
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  press("Import backup");
  await screen.findByText(
    "Enter the passphrase you used to protect this backup.",
  );
  return unlock;
}

it("tries the current passphrase before displaying the unlock prompt", async () => {
  const unlock = await importWithPreviousPassphrase();
  expect(unlock).toHaveBeenCalledWith("current");
});

it("allows a previously used passphrase to unlock an earlier backup", async () => {
  const unlock = await importWithPreviousPassphrase();
  enterPassphrase("old");
  press("Unlock backup");
  await screen.findByText("Restore this backup?");
  expect(unlock).toHaveBeenCalledWith("old");
});

it("protects the recovery copy using the current passphrase after rotation", async () => {
  await importWithPreviousPassphrase();
  enterPassphrase("old");
  press("Unlock backup");
  await screen.findByText("Restore this backup?");
  press("Restore backup");
  await screen.findByText("Backup restored.");
  expect(mockRestore).toHaveBeenCalledWith(imported, "current");
});

it("keeps the active passphrase after restoring an older backup", async () => {
  await importWithPreviousPassphrase();
  enterPassphrase("old");
  press("Unlock backup");
  await screen.findByText("Restore this backup?");
  press("Restore backup");
  await screen.findByText("Backup restored.");
  expect(await readBackupPassphrase()).toBe("current");
});

it("leaves data alone on picker cancellation", async () => {
  jest.mocked(backups.pickBackup).mockResolvedValue(null);
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  press("Import backup");
  await screen.findByRole("button", { name: "Import backup", disabled: false });
  expect(mockRestore).not.toHaveBeenCalled();
});

it("closes the newer-version warning without offering confirmation", async () => {
  jest.mocked(backups.pickBackup).mockRejectedValue(new BackupError("version"));
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  press("Import backup");
  await screen.findByText(
    "This backup requires a newer version of Split Bill.",
  );
  expect(screen.getByText("Could not import backup")).toBeTruthy();
  expect(screen.queryByText("Restore this backup?")).toBeNull();
  press("Okay");
  expect(
    screen.queryByText("This backup requires a newer version of Split Bill."),
  ).toBeNull();
});

it("keeps an incorrect passphrase out of restore confirmation", async () => {
  const unlock = jest.fn().mockRejectedValue(new BackupError("unlockFailed"));
  jest
    .mocked(backups.pickBackup)
    .mockResolvedValue({ protection: "encrypted", unlock });
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  press("Import backup");
  await screen.findByText(
    "Enter the passphrase you used to protect this backup.",
  );
  enterPassphrase("incorrect passphrase");
  press("Unlock backup");
  await screen.findByText(
    /Incorrect passphrase, or the backup has been altered/,
  );
  expect(mockRestore).not.toHaveBeenCalled();
  expect(screen.queryByText("Restore this backup?")).toBeNull();
});

async function openImport() {
  jest.mocked(backups.pickBackup).mockResolvedValue({ protection: "encrypted", unlock: async () => imported });
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  press("Import backup");
  await screen.findByText(
    "Enter the passphrase you used to protect this backup.",
  );
}

async function confirmImport() {
  await openImport();
  enterPassphrase(passphrase);
  press("Unlock backup");
  await screen.findByText("Your current data will be replaced.");
}

it("explains how the recovery copy is protected before confirmation", async () => {
  await confirmImport();
  expect(screen.getByText(/protect the recovery copy and future backups/)).toBeTruthy();
  expect(screen.getByText("March 16, 2026")).toBeTruthy();
  expect(
    screen.getByText(/automatically create a recovery backup/),
  ).toBeTruthy();
  expect(mockRestore).not.toHaveBeenCalled();
});

it("leaves live data alone when restore is canceled", async () => {
  await confirmImport();
  press("Cancel");
  expect(mockRestore).not.toHaveBeenCalled();
});

it("does not save a passphrase when restore is canceled", async () => {
  await confirmImport();
  press("Cancel");
  expect(await readBackupPassphrase()).toBeNull();
});

it("shows the reminder warning after a committed restore", async () => {
  mockRestore.mockResolvedValue({ remindersPending: true });
  await confirmImport();
  press("Restore backup");
  await screen.findByText(/Backup restored. Some reminders are pending/);
});

it("reuses the imported passphrase on first successful restore", async () => {
  mockRestore.mockResolvedValue({ remindersPending: false });
  await confirmImport();
  press("Restore backup");
  await waitFor(async () => expect(await readBackupPassphrase()).toBe(passphrase));
});

it("reports a passphrase save failure after a successful restore", async () => {
  mockRestore.mockResolvedValue({ remindersPending: false });
  await confirmImport();
  const credentials = require("../../backupPreferences") as typeof import("../../backupPreferences");
  const write = jest.spyOn(credentials, "saveBackupPassphrase").mockRejectedValueOnce(new Error("locked"));
  try {
    press("Restore backup");
    await screen.findByText(/Backup restored.*passphrase/i);
    expect(mockRestore).toHaveBeenCalledTimes(1);
  } finally { write.mockRestore(); }
});

it("dismisses an invalid-file popup without leaving an error in backup history", async () => {
  jest.mocked(backups.pickBackup).mockRejectedValue(new BackupError("invalid"));
  render(<BackupSettingsScreen onClose={jest.fn()} />);

  press("Import backup");
  const message = "This file is damaged or is not a Split Bill backup.";
  await screen.findByText(message);
  press("Okay");
  expect(screen.queryByText(message)).toBeNull();
  expect(screen.queryByText("Could not import backup")).toBeNull();
  expect(mockRestore).not.toHaveBeenCalled();
});

it("reports a damaged backup before requesting a passphrase", async () => {
  jest.mocked(backups.pickBackup).mockRejectedValue(new BackupError("damaged"));
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  press("Import backup");
  await screen.findByText(
    "This backup file is damaged. Choose another backup.",
  );
  expect(screen.queryByText("Unlock backup")).toBeNull();
  press("Okay");
  expect(
    screen.queryByText("This backup file is damaged. Choose another backup."),
  ).toBeNull();
});

it("shows import progress until the picker closes", async () => {
  let finishImport!: (document: backups.BackupDocument | null) => void;
  jest.mocked(backups.pickBackup).mockReturnValue(
    new Promise((resolve) => {
      finishImport = resolve;
    }),
  );
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  press("Import backup");
  expect(screen.getByText("Importing your backup…")).toBeTruthy();
  await act(async () => finishImport(null));
  expect(screen.queryByText("Importing your backup…")).toBeNull();
});

it("shows restore progress until replacement finishes", async () => {
  let finishRestore!: (value: { remindersPending: boolean }) => void;
  mockRestore.mockReturnValue(
    new Promise((resolve) => {
      finishRestore = resolve;
    }),
  );
  await confirmImport();
  press("Restore backup");
  expect(screen.getByText("Restoring your backup…")).toBeTruthy();
  await act(async () => finishRestore({ remindersPending: false }));
  await screen.findByText("Backup restored.");
});

async function openCreation() {
  const emptyHistory = { entries: [], folder: null, folderUnavailable: false };
  jest.mocked(backups.listBackups).mockResolvedValueOnce(emptyHistory);
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByText("No backups yet");
  press("Create backup");
  await screen.findByText("Protect your backup");
}

it.each([
  ["a space", " ", " ", false],
  ["an empty passphrase", "", "", true],
  ["a mismatched confirmation", "original", "other", true],
] as const)("checks %s when creating a backup", async (_, value, confirmation, disabled) => {
  await openCreation();
  enterPassphrase(value);
  repeatPassphrase(confirmation);
  expect(screen.getByRole("button", { name: "Create encrypted backup", disabled })).toBeTruthy();
});

it("creates the first encrypted backup after matching confirmation", async () => {
  await openCreation();
  enterPassphrase(passphrase);
  repeatPassphrase(passphrase);
  press("Create encrypted backup");
  await screen.findByText("Backup created.");
  expect(backups.createBackup).toHaveBeenCalledWith(passphrase);
});

it("cancels encrypted export without sharing", async () => {
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByRole("button", { name: backupRow });
  press(backupRow);
  press("Export");
  expect(screen.getByText("Export this backup?")).toBeTruthy();
  expect(screen.getByText("March 16, 2026")).toBeTruthy();
  expect(
    screen.getByText("A passphrase is required to open this backup."),
  ).toBeTruthy();
  expect(screen.getByText(/The exported file is encrypted/)).toBeTruthy();
  expect(backups.exportBackup).not.toHaveBeenCalled();
  press("Cancel");
  expect(backups.exportBackup).not.toHaveBeenCalled();
});

it("shares the selected backup after confirmation", async () => {
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByRole("button", { name: backupRow });
  press(backupRow);
  press("Export");
  press("Export backup");
  await waitFor(() =>
    expect(backups.exportBackup).toHaveBeenCalledWith(entry, undefined),
  );
  expect(backups.exportBackup).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Export this backup?")).toBeNull();
  await screen.findByRole("button", { name: backupRow });
});

it("encrypts an older backup for export using the passphrase entered in the prompt", async () => {
  jest
    .mocked(backups.exportBackup)
    .mockRejectedValueOnce(new BackupError("passphraseRequired"));
  render(<BackupSettingsScreen onClose={jest.fn()} />);

  await screen.findByRole("button", { name: backupRow });
  press(backupRow);
  press("Export");
  press("Export backup");
  await screen.findByText("Protect your export");
  enterPassphrase(passphrase);
  repeatPassphrase(passphrase);
  press("Encrypt and export");
  await waitFor(() =>
    expect(backups.exportBackup).toHaveBeenLastCalledWith(entry, passphrase),
  );
});

it("asks for a recovery passphrase before restoring a legacy file", async () => {
  jest
    .mocked(backups.pickBackup)
    .mockResolvedValue({ protection: "legacy", backup: imported });
  mockRestore.mockResolvedValue({ remindersPending: false });
  render(<BackupSettingsScreen onClose={jest.fn()} />);

  press("Import backup");
  await screen.findByText("Protect the recovery backup");
  enterPassphrase(passphrase);
  repeatPassphrase(passphrase);
  press("Continue to restore");
  await screen.findByText("Restore this backup?");
  press("Restore backup");
  await screen.findByText("Backup restored.");
  expect(mockRestore).toHaveBeenCalledWith(imported, passphrase);
});

it("undo cancels the queued deletion", async () => {
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByRole("button", { name: backupRow });
  jest.useFakeTimers();
  try {
    press(backupRow);
    press("Delete");
    expect(screen.getByText("Backup deleted")).toBeTruthy();
    expect(screen.queryByRole("button", { name: backupRow })).toBeNull();
    act(() => jest.advanceTimersByTime(DELETE_UNDO_MS - 1));
    expect(backups.deleteBackup).not.toHaveBeenCalled();
    press("Undo");
    expect(screen.getByRole("button", { name: backupRow })).toBeTruthy();
    act(() => jest.advanceTimersByTime(DELETE_UNDO_MS));
    expect(backups.deleteBackup).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

it("deletes only when the undo timer expires", async () => {
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByRole("button", { name: backupRow });
  jest.useFakeTimers();
  try {
    press(backupRow);
    press("Delete");
    jest.mocked(backups.listBackups).mockResolvedValue({
      entries: [],
      folder: null,
      folderUnavailable: false,
    });
    await act(async () => {
      jest.advanceTimersByTime(DELETE_UNDO_MS);
    });
    expect(backups.deleteBackup).toHaveBeenCalledTimes(1);
    expect(backups.deleteBackup).toHaveBeenCalledWith(entry);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

it("shows the backup again if final deletion fails", async () => {
  jest
    .mocked(backups.deleteBackup)
    .mockRejectedValue(new Error("Folder access was revoked"));
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByRole("button", { name: backupRow });
  jest.useFakeTimers();
  try {
    press(backupRow);
    press("Delete");
    await act(async () => {
      jest.advanceTimersByTime(DELETE_UNDO_MS);
    });
    expect(screen.getByText(/Could not delete the backup/)).toBeTruthy();
    expect(screen.getByRole("button", { name: backupRow })).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});

it("finishes the pending deletion once when the screen closes", async () => {
  const { unmount } = render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByRole("button", { name: backupRow });
  jest.useFakeTimers();
  try {
    press(backupRow);
    press("Delete");
    unmount();
    expect(backups.deleteBackup).toHaveBeenCalledWith(entry);
    act(() => jest.advanceTimersByTime(DELETE_UNDO_MS));
    expect(backups.deleteBackup).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

it("shows the uninstall notice for app storage", async () => {
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByText("Inside Split Bill");
  expect(
    screen.getByText(/Backups will be lost if you uninstall/),
  ).toBeTruthy();
});

it("explains revoked folder access after selection", async () => {
  jest.mocked(backups.chooseBackupFolder).mockImplementation(async () => {
    jest.mocked(backups.listBackups).mockResolvedValue({
      folder: "My backups",
      folderUnavailable: true,
      entries: [entry],
    });
    return "My backups";
  });
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByText("Inside Split Bill");
  press("Backup location");
  expect(
    screen.getByRole("button", { name: "App storage", selected: true }),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  press("Custom folder");
  await screen.findByText("My backups");
  expect(screen.getByText(/The backup folder is unavailable/)).toBeTruthy();
  expect(screen.queryByText(/preserved after uninstalling/)).toBeNull();
});

async function openSelectedFolder() {
  jest.mocked(backups.listBackups).mockResolvedValue({
    folder: "My backups", folderUnavailable: false, entries: [entry],
  });
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByText("My backups");
  press("Backup location");
}

it("keeps the active folder when its selected row is pressed", async () => {
  await openSelectedFolder();
  expect(
    screen.getByRole("button", { name: "Custom folder", selected: true }),
  ).toBeTruthy();
  expect(screen.getByText("Selected folder")).toBeTruthy();
  press("Custom folder");
  expect(backups.chooseBackupFolder).not.toHaveBeenCalled();
});

it("opens the folder picker through Change folder", async () => {
  await openSelectedFolder();
  press("Change folder");
  await waitFor(() => expect(backups.chooseBackupFolder).toHaveBeenCalledTimes(1));
  await screen.findByRole("button", { name: "Backup location", disabled: false });
});

it("switches the selected location back to app storage", async () => {
  await openSelectedFolder();
  press("App storage");
  expect(backups.useLocalBackupStorage).toHaveBeenCalledTimes(1);
  await screen.findByRole("button", {
    name: "Backup location",
    disabled: false,
  });
});

it("shows that backups are saved in the selected folder", async () => {
  jest.mocked(backups.listBackups).mockResolvedValue({
    folder: "My backups",
    folderUnavailable: false,
    entries: [entry],
  });
  render(<BackupSettingsScreen onClose={jest.fn()} />);

  await screen.findByText(
    "Your backups are saved in the selected folder.",
  );
  expect(
    screen.queryByText(/Backups will be lost if you uninstall/),
  ).toBeNull();
});

it("distinguishes backups in app storage from those in the selected folder", async () => {
  jest.mocked(backups.listBackups).mockResolvedValue({
    folder: "My backups",
    folderUnavailable: false,
    entries: [entry, { ...entry, name: "external", location: "folder" }],
  });
  render(<BackupSettingsScreen onClose={jest.fn()} />);

  await screen.findByText("1 kB · My backups");
  expect(screen.getByText("1 kB · App storage")).toBeTruthy();
  expect(screen.queryByText(/· Backup folder/)).toBeNull();
});

it("keeps the selected folder when changing it is canceled", async () => {
  jest.mocked(backups.listBackups).mockResolvedValue({ folder: "My backups", folderUnavailable: false, entries: [entry] });
  jest.mocked(backups.chooseBackupFolder).mockResolvedValue(null);
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByText("My backups");
  press("Backup location");
  press("Change folder");
  await waitFor(() => expect(backups.chooseBackupFolder).toHaveBeenCalledTimes(1));
  await screen.findByText("My backups");
  expect(backups.useLocalBackupStorage).not.toHaveBeenCalled();
});

it("keeps the previous folder and explains how to choose another when selection fails", async () => {
  jest.mocked(backups.listBackups).mockResolvedValue({ folder: "My backups", folderUnavailable: false, entries: [entry] });
  jest.mocked(backups.chooseBackupFolder).mockRejectedValue(new Error("App-owned folder"));
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByText("My backups");
  press("Backup location");
  press("Change folder");
  await screen.findByText("Couldn't use this folder. Please choose another one.");
  expect(screen.getByText("My backups")).toBeTruthy();
  expect(backups.useLocalBackupStorage).not.toHaveBeenCalled();
});
