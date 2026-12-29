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

it("sets a shared passphrase when enabling automatic backups and reuses it for manual backups", async () => {
  jest.mocked(backups.createBackup).mockResolvedValue();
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
  await waitFor(async () =>
    expect((await readBackupPreferences()).schedule).toBe("weekly"),
  );
  expect(await readBackupPassphrase()).toBe("shared");
  await screen.findByText("Weekly");
  press("Create backup");
  await waitFor(() =>
    expect(backups.createBackup).toHaveBeenCalledWith("shared"),
  );
  expect(screen.queryByText("Protect your backup")).toBeNull();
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

it("uses the saved passphrase to open backups and asks when it does not match", async () => {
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
  expect(unlock).toHaveBeenCalledWith("current");
  enterPassphrase("old");
  press("Unlock backup");
  await screen.findByText("Restore this backup?");
  expect(unlock).toHaveBeenCalledWith("old");
  press("Restore backup");
  await screen.findByText("Backup restored.");
  expect(mockRestore).toHaveBeenCalledWith(imported, "current");
  expect(await readBackupPassphrase()).toBe("current");
});

it("validates before confirmation, lets the user cancel, and reports a reminder warning separately", async () => {
  const unlock = jest
    .fn()
    .mockRejectedValueOnce(new BackupError("unlockFailed"))
    .mockResolvedValue(imported);
  jest
    .mocked(backups.pickBackup)
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new BackupError("version"))
    .mockResolvedValue({ protection: "encrypted", unlock });
  mockRestore.mockResolvedValue({ remindersPending: true });
  render(<BackupSettingsScreen onClose={jest.fn()} />);

  press("Import backup");
  await screen.findByRole("button", { name: "Import backup", disabled: false });
  expect(mockRestore).not.toHaveBeenCalled();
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
  enterPassphrase(passphrase);
  press("Unlock backup");
  await screen.findByText("Your current data will be replaced.");
  expect(screen.getByText(/protect the recovery copy and future backups/)).toBeTruthy();
  expect(screen.getByText("March 16, 2026")).toBeTruthy();
  expect(
    screen.getByText(/automatically create a recovery backup/),
  ).toBeTruthy();
  expect(mockRestore).not.toHaveBeenCalled();
  press("Cancel");
  expect(mockRestore).not.toHaveBeenCalled();
  expect(await readBackupPassphrase()).toBeNull();

  press("Import backup");
  await screen.findByText(
    "Enter the passphrase you used to protect this backup.",
  );
  enterPassphrase(passphrase);
  press("Unlock backup");
  await screen.findByText("Restore this backup?");
  press("Restore backup");
  await screen.findByText(/Backup restored. Some reminders are pending/);
  expect(mockRestore).toHaveBeenCalledWith(imported, passphrase);
  expect(await readBackupPassphrase()).toBe(passphrase);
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

it("shows import and restore progress while each operation is pending", async () => {
  let finishImport!: (document: backups.BackupDocument | null) => void;
  jest.mocked(backups.pickBackup).mockReturnValue(
    new Promise((resolve) => {
      finishImport = resolve;
    }),
  );
  let finishRestore!: (value: { remindersPending: boolean }) => void;
  mockRestore.mockReturnValue(
    new Promise((resolve) => {
      finishRestore = resolve;
    }),
  );
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  press("Import backup");
  expect(screen.getByText("Importing your backup…")).toBeTruthy();
  await act(async () =>
    finishImport({ protection: "encrypted", unlock: async () => imported }),
  );
  await screen.findByText(
    "Enter the passphrase you used to protect this backup.",
  );
  enterPassphrase(passphrase);
  press("Unlock backup");
  await screen.findByText("Restore this backup?");
  press("Restore backup");
  expect(screen.getByText("Restoring your backup…")).toBeTruthy();
  await act(async () => finishRestore({ remindersPending: false }));
  await screen.findByText("Backup restored.");
});

it("uses the confirmation sheet for export and shares only after confirmation", async () => {
  const emptyHistory = { entries: [], folder: null, folderUnavailable: false };
  jest.mocked(backups.listBackups).mockResolvedValueOnce(emptyHistory);
  render(<BackupSettingsScreen onClose={jest.fn()} />);
  await screen.findByText("No backups yet");
  press("Create backup");
  await screen.findByText("Protect your backup");
  enterPassphrase(" ");
  repeatPassphrase(" ");
  expect(
    screen.getByRole("button", {
      name: "Create encrypted backup",
      disabled: false,
    }),
  ).toBeTruthy();
  enterPassphrase("");
  repeatPassphrase("");
  expect(
    screen.getByRole("button", {
      name: "Create encrypted backup",
      disabled: true,
    }),
  ).toBeTruthy();
  enterPassphrase(passphrase);
  repeatPassphrase("different passphrase");
  expect(
    screen.getByRole("button", {
      name: "Create encrypted backup",
      disabled: true,
    }),
  ).toBeTruthy();
  repeatPassphrase(passphrase);
  press("Create encrypted backup");
  await screen.findByText("Backup created.");
  expect(backups.createBackup).toHaveBeenCalledWith(passphrase);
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

it("hides the backup with an Undo action and deletes it only after the split undo window", async () => {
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

it("updates the history when a folder is selected and explains lost access", async () => {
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
  expect(
    screen.getByText(/Backups will be lost if you uninstall/),
  ).toBeTruthy();
  press("Backup location");
  expect(
    screen.getByRole("button", { name: "App storage", selected: true }),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  press("Custom folder");
  await screen.findByText("My backups");
  expect(screen.getByText(/The backup folder is unavailable/)).toBeTruthy();
  expect(screen.queryByText(/preserved after uninstalling/)).toBeNull();
  press("Backup location");
  expect(
    screen.getByRole("button", { name: "Custom folder", selected: true }),
  ).toBeTruthy();
  expect(screen.getByText("Selected folder")).toBeTruthy();
  press("Custom folder");
  expect(backups.chooseBackupFolder).toHaveBeenCalledTimes(1);
  press("Change folder");
  await waitFor(() => expect(backups.chooseBackupFolder).toHaveBeenCalledTimes(2));
  await screen.findByRole("button", { name: "Backup location", disabled: false });
  press("Backup location");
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
