import {
  mkdtempSync,
  mkdirSync,
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, basename } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { crc32 } from "node:zlib";
import { strToU8, strFromU8, unzipSync, zipSync } from "fflate";

import type { BackupData } from "./backupFormat";
import type { SQLiteDatabase } from "expo-sqlite";

const { DatabaseSync } = require("node:sqlite");
const png = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==",
    "base64",
  ),
);
const time = "2026-03-16T08:30:00Z";
const passphrase = "archive test with a portable passphrase";
const scheduledForIso = "2099-03-17T10:00:00Z";
const reminder = { createdAt: time, updatedAt: time, scheduledForIso };

jest.mock("./backupCryptoNative", () => {
  // The host exercises the mobile wire format with Node's system cryptography.
  const { createCipheriv, createDecipheriv, pbkdf2Sync } =
    require("node:crypto") as typeof import("node:crypto");
  function key(passphrase: string, header: Uint8Array) {
    return pbkdf2Sync(
      passphrase,
      header.subarray(16, 32),
      600_000,
      32,
      "sha256",
    );
  }
  return {
    nativeCrypto: {
      async encryptArchive(
        bytes: Uint8Array,
        passphrase: string,
        header: Uint8Array,
      ) {
        const cipher = createCipheriv(
          "aes-256-gcm",
          key(passphrase, header),
          header.subarray(32),
        );
        cipher.setAAD(header);
        return Uint8Array.from(
          Buffer.concat([
            cipher.update(bytes),
            cipher.final(),
            cipher.getAuthTag(),
          ]),
        );
      },
      async decryptArchive(
        bytes: Uint8Array,
        passphrase: string,
        header: Uint8Array,
      ) {
        const decipher = createDecipheriv(
          "aes-256-gcm",
          key(passphrase, header),
          header.subarray(32),
        );
        decipher.setAAD(header);
        decipher.setAuthTag(bytes.subarray(-16));
        return Uint8Array.from(
          Buffer.concat([
            decipher.update(bytes.subarray(0, -16)),
            decipher.final(),
          ]),
        );
      },
    },
  };
});

jest.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  digest: async (_algorithm: string, bytes: Uint8Array) => {
    const { createHash } =
      require("node:crypto") as typeof import("node:crypto");
    return Uint8Array.from(createHash("sha256").update(bytes).digest()).buffer;
  },
  getRandomBytesAsync: async (length: number) => {
    const { randomBytes } =
      require("node:crypto") as typeof import("node:crypto");
    return Uint8Array.from(randomBytes(length));
  },
}));

async function unlock(document: import("./backups").BackupDocument | null) {
  if (document?.protection !== "encrypted")
    throw new Error("Expected a passphrase-protected backup");
  return document.unlock(passphrase);
}

function fixture(): BackupData {
  return {
    ownerPersonId: "owner",
    profileSetupCompleted: true,
    people: [
      {
        id: "owner",
        name: "Alex",
        photoUri: "photos/1.png",
        createdAt: time,
        updatedAt: time,
      },
      {
        id: "friend",
        name: "Sam",
        archivedAt: time,
        createdAt: time,
        updatedAt: time,
      },
    ],
    participantGroups: [
      {
        id: "group",
        name: "Lunch",
        photoUri: "photos/1.png",
        memberPersonIds: ["friend", "owner"],
        usageCount: 2,
        createdAt: time,
        updatedAt: time,
      },
    ],
    records: [
      {
        id: "meal",
        step: 6,
        status: "completed",
        completedAt: time,
        createdAt: time,
        updatedAt: time,
        settlementState: { settledParticipantIds: ["local-friend"] },
        reminders: { splitReminder: reminder, participantDebtReminders: {} },
        values: {
          splitDate: "2026-03-16",
          splitName: "Lunch",
          currency: "EUR",
          payerParticipantId: "local-owner",
          invoicePhotoUri: "photos/1.png",
          tagIds: ["custom-tag"],
          participants: [
            { id: "local-owner", name: "Alex", personId: "owner" },
            { id: "local-friend", name: "Sam", personId: "friend" },
          ],
          items: [
            {
              id: "item",
              name: "Lunch",
              price: "10",
              quantity: 2,
              discount: { type: "fixed", value: "1" },
              splitMode: "even",
              allocations: ["local-owner", "local-friend"].map(
                (participantId) => ({
                  participantId,
                  evenIncluded: true,
                  shares: "1",
                  percent: "50",
                }),
              ),
            },
          ],
        },
      },
      {
        id: "draft",
        step: 1,
        status: "draft",
        createdAt: time,
        updatedAt: time,
        settlementState: { settledParticipantIds: [] },
        reminders: { participantDebtReminders: {} },
        values: {
          currency: "EUR",
          payerParticipantId: "",
          participants: [],
          items: [],
        },
      },
    ],
    settings: {
      language: "pt",
      defaultCurrency: "XYZ",
      balanceFeatureEnabled: true,
      splitListAmountDisplay: "total",
      tags: [
        { id: "custom-tag", label: "Travel", icon: "plane", color: "orange" },
      ],
      customCurrencies: [{ code: "XYZ", name: "Example", symbol: "X" }],
    },
  };
}

describe("portable backups with SQLite and persistent files", () => {
  let base: string;
  let installation: string;
  let failingFile: string | null;
  let failingSql: string | null;
  let closeOpenConnections: (() => void)[];
  let native: {
    pick: jest.Mock;
    share: jest.Mock;
    permission: jest.Mock;
    schedule: jest.Mock;
  };
  let service: typeof import("./backups");
  let format: typeof import("./backupFormat");
  let folderByInstallation: Set<string>;
  let externalFolder: string;
  let folderAccessible: boolean;
  let scheduledVisible: boolean;
  let folderSaveWait: Promise<void> | null;
  let folderSaveStarted: (() => void) | null;
  let beforePhotoRead: (() => void) | undefined;

  function resolve(...parts: (string | { path: string })[]) {
    const [first, ...rest] = parts;
    const root = typeof first === "string" ? fileURLToPath(first) : first.path;
    return join(
      root,
      ...rest.map((part) => (typeof part === "string" ? part : part.path)),
    );
  }

  class TestDirectory {
    path: string;
    constructor(...parts: Parameters<typeof resolve>) {
      this.path = resolve(...parts);
    }
    get uri() {
      return pathToFileURL(this.path + "/").href;
    }
    get exists() {
      return existsSync(this.path);
    }
    delete() {
      rmSync(this.path, { recursive: true });
    }
    create() {
      mkdirSync(this.path, { recursive: true });
    }
    list() {
      return readdirSync(this.path).map((name) => new TestFile(this, name));
    }
  }

  class TestFile {
    path: string;
    constructor(...parts: Parameters<typeof resolve>) {
      this.path = resolve(...parts);
    }
    get uri() {
      return pathToFileURL(this.path).href;
    }
    get name() {
      return basename(this.path);
    }
    get exists() {
      return existsSync(this.path);
    }
    get size() {
      return this.exists ? statSync(this.path).size : 0;
    }
    create() {
      writeFileSync(this.path, "", { flag: "wx" });
    }
    write(bytes: Uint8Array) {
      if (failingFile && this.path.includes(failingFile))
        throw new Error("disk full");
      writeFileSync(this.path, bytes);
    }
    async bytes() {
      if (this.path.includes("person-photos")) beforePhotoRead?.();
      return Uint8Array.from(readFileSync(this.path));
    }
    move(file: TestFile) {
      renameSync(this.path, file.path);
      this.path = file.path;
    }
    delete() {
      rmSync(this.path);
    }
  }

  async function boot() {
    const { initializeSettingsStorage } =
      require("../../storage/settings") as typeof import("../../storage/settings");
    const { initializeRecordsStorage } =
      require("../../storage/records") as typeof import("../../storage/records");
    const { migratePersonIdentity } =
      require("../../storage/personIdentityMigration") as typeof import("../../storage/personIdentityMigration");
    await initializeSettingsStorage();
    await initializeRecordsStorage();
    await migratePersonIdentity();
  }

  function switchInstallation(name: string) {
    closeOpenConnections.splice(0).forEach((close) => close());
    installation = join(base, name);
    mkdirSync(installation, { recursive: true });
    jest.resetModules();
    service = require("./backups");
    format = require("./backupFormat");
  }

  const decodeImage = jest.fn();

  beforeEach(() => {
    decodeImage.mockReset().mockResolvedValue({ release: jest.fn() });
    jest.doMock("expo-image-manipulator", () => ({
      ImageManipulator: {
        manipulate: () => ({ renderAsync: decodeImage, release: jest.fn() }),
      },
    }));
    base = mkdtempSync(join(tmpdir(), "split-bill-backup-"));
    externalFolder = join(base, "shared-documents");
    mkdirSync(externalFolder);
    folderByInstallation = new Set();
    folderAccessible = true;
    scheduledVisible = true;
    folderSaveWait = null;
    folderSaveStarted = null;
    beforePhotoRead = undefined;
    jest.doMock("./backupFolder", () => ({
      backupFolder: {
        choose: async () => {
          folderByInstallation.add(installation);
          return "Split Bill Backups";
        },
        clear: async () => {
          folderByInstallation.delete(installation);
        },
        currentName: async () =>
          folderByInstallation.has(installation) ? "Split Bill Backups" : null,
        list: async () => {
          if (!folderAccessible) throw new Error("Folder access was revoked");
          return readdirSync(externalFolder).map((name) => ({
            name,
            size: statSync(join(externalFolder, name)).size,
            identity: `${name}:${statSync(join(externalFolder, name)).ino}`,
            modifiedAt: statSync(join(externalFolder, name)).mtimeMs,
          }));
        },
        save: async (name: string, uri: string) => {
          if (!folderAccessible) throw new Error("Folder access was revoked");
          folderSaveStarted?.();
          await folderSaveWait;
          writeFileSync(
            join(externalFolder, name),
            readFileSync(fileURLToPath(uri)),
          );
          const info = statSync(join(externalFolder, name));
          return { identity: `${name}:${info.ino}`, modifiedAt: info.mtimeMs, size: info.size };
        },
        copyToCache: async (name: string, uri: string) =>
          writeFileSync(
            fileURLToPath(uri),
            readFileSync(join(externalFolder, name)),
          ),
        delete: async (name: string, identity: string, modifiedAt: number, size: number) => {
          const path = join(externalFolder, name);
          const info = statSync(path);
          if (`${name}:${info.ino}` !== identity || info.mtimeMs !== modifiedAt || info.size !== size)
            throw new Error("Backup has changed");
          rmSync(path);
        },
      },
    }));
    closeOpenConnections = [];
    failingFile = failingSql = null;
    native = {
      pick: jest.fn(),
      share: jest.fn(),
      permission: jest.fn().mockResolvedValue({ granted: false }),
      schedule: jest.fn(async ({ identifier }) => identifier),
    };
    jest.doMock("expo-document-picker", () => ({
      getDocumentAsync: native.pick,
    }));
    jest.doMock("expo-sharing", () => ({
      isAvailableAsync: async () => true,
      shareAsync: native.share,
    }));
    jest.doMock("expo-notifications", () => ({
      getPermissionsAsync: native.permission,
      PermissionStatus: { GRANTED: "granted" },
      scheduleNotificationAsync: native.schedule,
      getAllScheduledNotificationsAsync: async () => !scheduledVisible ? [] : native.schedule.mock.results
        .filter((result) => result.type === "return")
        .map((_, index) => ({ identifier: native.schedule.mock.calls[index][0].identifier })),
      cancelScheduledNotificationAsync: jest.fn(),
      setNotificationChannelAsync: jest.fn(),
      AndroidImportance: { DEFAULT: 3 },
      SchedulableTriggerInputTypes: { DATE: "date" },
    }));
    jest.doMock("expo-file-system", () => ({
      File: TestFile,
      Directory: TestDirectory,
      Paths: {
        get document() {
          return new TestDirectory(pathToFileURL(installation).href);
        },
        get cache() {
          return new TestDirectory(
            pathToFileURL(join(installation, "cache")).href,
          );
        },
      },
    }));
    jest.doMock("expo-sqlite", () => ({
      openDatabaseAsync: async (name: string) => {
        const db = new DatabaseSync(join(installation, name));
        let closed = false;
        const close = () => {
          if (!closed) db.close();
          closed = true;
        };
        closeOpenConnections.push(close);
        return {
          execAsync: async (sql: string) => db.exec(sql),
          closeAsync: async () => close(),
          getFirstAsync: async (sql: string, args: unknown[] = []) =>
            db.prepare(sql).get(...args) ?? null,
          getAllAsync: async (sql: string, args: unknown[] = []) =>
            db.prepare(sql).all(...args),
          runAsync: async (sql: string, args: unknown[] = []) => {
            if (failingSql && sql.includes(failingSql))
              throw new Error("injected SQL failure");
            return db.prepare(sql).run(...args);
          },
        };
      },
    }));
    switchInstallation("source");
  });

  afterEach(() => {
    closeOpenConnections.forEach((close) => close());
    rmSync(base, { recursive: true, force: true });
  });

  // A 1x1 grayscale JPEG, including the complete scan.
  const jpeg = Buffer.from(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AJ//Z",
    "base64",
  );

  function encodeJpeg(photo: Uint8Array) {
    const data = fixture();
    const path = "photos/1.jpg";
    data.people[0].photoUri = path;
    data.participantGroups[0].photoUri = path;
    data.records[0].values.invoicePhotoUri = path;
    return format.encodeBackup({
      data, createdAt: time, kind: "manual",
      photos: new Map([[path, photo]]),
    });
  }

  test("preserves trailing JPEG bytes during a round trip", () => {
    const original = Uint8Array.from([...jpeg, 0x00, 0x01]);
    const archive = format.decodeBackup(encodeJpeg(original));
    expect(archive.photos.get("photos/1.jpg")).toEqual(original);
  });

  test("rejects a JPEG when only its APP1 thumbnail has an end marker", () => {
    const app1 = [0xff, 0xe1, 0, jpeg.length + 2, ...jpeg];
    const truncated = Uint8Array.from([...jpeg.subarray(0, 2), ...app1, ...jpeg.subarray(2, -2)]);
    expect(() => encodeJpeg(truncated)).toThrow("invalid");
  });

  test("rejects a JPEG with a segment length that runs past the scan", () => {
    const invalid = Uint8Array.from(jpeg);
    invalid.set([0xff, 0xff], 4);
    expect(() => encodeJpeg(invalid)).toThrow("invalid");
  });

  test("accepts JPEG scan data with stuffed bytes and restart markers", () => {
    const bytes = Uint8Array.from([
      ...jpeg.subarray(0, -2), 0xff, 0x00, 0xd9, 0xff, 0xd0, 0xff, 0xd9, 0,
    ]);
    expect(format.decodeBackup(encodeJpeg(bytes)).photos.get("photos/1.jpg")).toEqual(bytes);
  });

  test("rejects a JPEG when a stuffed FF is followed by D9 but the end marker is missing", () => {
    const bytes = Uint8Array.from([...jpeg.subarray(0, -2), 0xff, 0x00, 0xd9]);
    expect(() => encodeJpeg(bytes)).toThrow("invalid");
  });

  function encode(data = fixture(), photo = png) {
    return format.encodeBackup({
      data,
      createdAt: time,
      kind: "manual",
      photos: new Map([["photos/1.png", photo]]),
    });
  }

  async function restoreWithUnpaidReminder(data = fixture()) {
    await boot();
    const split = data.records[0];
    split.settlementState.settledParticipantIds = [];
    native.permission.mockResolvedValue({ granted: false });
    await service.restoreBackup(format.decodeBackup(encode(data)), passphrase);
    const { useSplitStore } = require("./store") as typeof import("./store");
    const { reconcileBackupReminders } = require("./backupReminders") as typeof import("./backupReminders");
    useSplitStore.setState({ ready: true });
    await useSplitStore.getState().openRecord(split.id);
    await reconcileBackupReminders("en");
    return { store: useSplitStore.getState(), reconcileBackupReminders, id: split.id };
  }

  test("keeps a paid split's deferred notification canceled after permission returns", async () => {
    const { store, reconcileBackupReminders, id } = await restoreWithUnpaidReminder();
    await store.markBillPaid(id);
    native.permission.mockResolvedValue({ granted: true });
    await reconcileBackupReminders("en");
    expect(native.schedule).not.toHaveBeenCalled();
  }, 30000);

  test("does not export the canceled split reminder while permission is denied", async () => {
    const { store, id } = await restoreWithUnpaidReminder();
    await store.markBillPaid(id);
    const entry = await createManualCopy();
    const backup = await unlock(await service.openBackup(entry));
    const paid = backup.data.records.find((record) => record.id === id);
    expect(paid).toBeDefined();
    expect(paid?.reminders).toEqual({ participantDebtReminders: {} });
  }, 30000);

  test("keeps the pending reminder if payment fails to commit", async () => {
    const { store, reconcileBackupReminders, id } = await restoreWithUnpaidReminder();
    failingSql = "UPDATE backup_reminder_jobs";
    await expect(store.markBillPaid(id)).rejects.toThrow("injected SQL failure");
    failingSql = null;
    const records = require("../../storage/records") as typeof import("../../storage/records");
    expect((await records.getRecordById(id))?.settlementState.settledParticipantIds).toEqual([]);
    native.permission.mockResolvedValue({ granted: true });
    await reconcileBackupReminders("en");
    expect(native.schedule).toHaveBeenCalledTimes(1);
  }, 30000);

  test("paying one split leaves another split's pending job intact", async () => {
    const data = fixture();
    data.records.push({ ...data.records[0], id: "another-meal" });
    const { store, reconcileBackupReminders, id } = await restoreWithUnpaidReminder(data);
    await store.markBillPaid(id);
    native.permission.mockResolvedValue({ granted: true });
    await reconcileBackupReminders("en");
    expect(native.schedule).toHaveBeenCalledTimes(1);
    expect(native.schedule.mock.calls[0][0].content.data.draftId).toBe("another-meal");
  }, 30000);

  async function seedSource() {
    await boot();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
  }

  async function createManualCopy() {
    await service.createBackup(passphrase);
    const exported = (await service.listBackups()).entries.find(
      ({ kind }) => kind === "manual",
    )!;
    return exported;
  }

  test("marks restored notifications with the new installation generation", async () => {
    await seedSource();
    native.permission.mockResolvedValue({ granted: true });
    const reminderService =
      require("./backupReminders") as typeof import("./backupReminders");
    const { readReminderGeneration } = require("../../storage/reminderGeneration") as typeof import("../../storage/reminderGeneration");
    const generation = await readReminderGeneration();
    expect(generation).toBeTruthy();
    await expect(
      reminderService.reconcileBackupReminders("pt"),
    ).resolves.toEqual({ pending: false, changed: true });
    expect(native.schedule).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: expect.stringMatching(/^restore-/),
        content: expect.objectContaining({ data: expect.objectContaining({ reminderGeneration: generation }) }),
      }),
    );
  }, 30000);

  test("shares the encrypted manual archive", async () => {
    await seedSource();
    const exported = await createManualCopy();
    await service.exportBackup(exported);
    expect(native.share).toHaveBeenCalledWith(
      expect.stringContaining(exported.name),
      expect.any(Object),
    );
  }, 30000);

  test("keeps the dataset encrypted at rest", async () => {
    await seedSource();
    const exported = await createManualCopy();
    const sourcePath = join(installation, "backups", exported.name);
    const file = readFileSync(sourcePath);
    expect(file.subarray(0, 4).toString()).toBe("SBKC");
    expect(file.includes(Buffer.from("data.json"))).toBe(false);
  }, 30000);

  test("deduplicates identical photos across directories", async () => {
    await seedSource();
    const exported = await createManualCopy();
    const saved = await unlock(await service.openBackup(exported));
    expect(saved.photos.size).toBe(1);
  }, 30000);

  test("keeps an active reminder when exporting a restored split", async () => {
    await seedSource();
    native.permission.mockResolvedValue({ granted: true });
    const reminderService =
      require("./backupReminders") as typeof import("./backupReminders");
    await reminderService.reconcileBackupReminders("pt");
    const exported = await createManualCopy();
    const saved = await unlock(await service.openBackup(exported));
    expect(
      saved.data.records.find(({ id }) => id === "meal")?.reminders
        .splitReminder,
    ).toEqual(reminder);
  }, 30000);

  async function pickOnFreshInstall() {
    await seedSource();
    const exported = await createManualCopy();
    const sourcePath = join(installation, "backups", exported.name);
    const file = readFileSync(sourcePath);
    switchInstallation("destination");
    await boot();
    const settings =
      require("../../storage/settings") as typeof import("../../storage/settings");
    await settings.saveAppSettings({
      language: "en",
      pdfDownloadDirectoryUri: "content://destination",
    });
    const localPickerCopy = join(
      installation,
      "cache",
      "from-provider.splitbill",
    );
    mkdirSync(dirname(localPickerCopy));
    writeFileSync(localPickerCopy, file);
    native.pick.mockResolvedValue({
      canceled: false,
      assets: [{ uri: pathToFileURL(localPickerCopy).href }],
    });
    const document = await service.pickBackup();
    if (document?.protection !== "encrypted")
      throw new Error("Expected encrypted import");
    return { document, localPickerCopy, exported };
  }

  test("rejects a wrong passphrase for an imported file", async () => {
    const { document } = await pickOnFreshInstall();
    await expect(
      document.unlock("a different passphrase"),
    ).rejects.toMatchObject({ code: "unlockFailed" });
  }, 30000);

  test("cleans up the local picker copy after reading it", async () => {
    const { localPickerCopy } = await pickOnFreshInstall();
    expect(existsSync(localPickerCopy)).toBe(false);
  }, 30000);

  async function startRestore() {
    await boot();
    const imported = format.decodeBackup(encode());
    const { useSplitStore } = require("./store") as typeof import("./store");
    useSplitStore.setState({ ready: true, activeRecordId: "previous-record" });
    const restore = useSplitStore.getState().restoreFromBackup;
    const restoration = restore(imported, passphrase);
    return { restoration, restore, imported, useSplitStore };
  }

  test("blocks split deletion while restoring", async () => {
    const { restoration, useSplitStore } = await startRestore();
    expect(useSplitStore.getState().restoringBackup).toBe(true);
    await expect(useSplitStore.getState().removeRecord("meal")).rejects.toThrow("Backup restore in progress");
    await restoration;
  }, 30000);

  test("rejects a second concurrent restore", async () => {
    const { restoration, restore, imported } = await startRestore();
    await expect(restore(imported, passphrase)).rejects.toThrow(
      "Restore already in progress",
    );
    await restoration;
  }, 30000);

  async function restoreOnFreshInstall() {
    const { document } = await pickOnFreshInstall();
    const imported = await unlock(document);
    native.permission.mockResolvedValue({ granted: false });
    const { useSplitStore } = require("./store") as typeof import("./store");
    useSplitStore.setState({ ready: true, activeRecordId: "previous-record" });
    const restore = useSplitStore.getState().restoreFromBackup;
    const restoration = restore(imported, passphrase);
    const result = await restoration;
    const restored = useSplitStore.getState();
    return { result, restored };
  }

  test("preserves the archive timestamp through the file picker", async () => {
    const { document, exported } = await pickOnFreshInstall();
    const imported = await unlock(document);
    expect(imported.createdAt).toBe(exported.createdAt);
  }, 30000);

  test("reports pending reminders to the destination when permission is denied", async () => {
    const { result } = await restoreOnFreshInstall();
    expect(result).toEqual({ remindersPending: true });
  }, 30000);

  test("clears the previous split selection on a fresh install", async () => {
    const { restored } = await restoreOnFreshInstall();
    expect(restored).toMatchObject({
      restoringBackup: false,
      activeRecordId: null,
      profileSetupCompleted: true,
      records: [],
    });
  }, 30000);

  test("restores portable settings while keeping the destination folder bookmark", async () => {
    const { restored } = await restoreOnFreshInstall();
    expect(restored.settings).toMatchObject({
      language: "pt",
      defaultCurrency: "XYZ",
      pdfDownloadDirectoryUri: "content://destination",
    });
  }, 30000);

  test("restores archived people on a new installation", async () => {
    const { restored } = await restoreOnFreshInstall();
    expect(restored.people[1].archivedAt).toBe(time);
  }, 30000);

  test("restores group membership order", async () => {
    const { restored } = await restoreOnFreshInstall();
    expect(restored.participantGroups[0].memberPersonIds).toEqual([
      "friend",
      "owner",
    ]);
  }, 30000);

  test.each(["person", "group"])("restores the %s avatar into local storage", async (owner) => {
    const { restored } = await restoreOnFreshInstall();
    const uri = owner === "person" ? restored.people[0].photoUri : restored.participantGroups[0].photoUri;
    expect(readFileSync(fileURLToPath(uri!))).toEqual(Buffer.from(png));
  }, 30000);

  test("rebuilds searchable memberships without broken foreign keys", async () => {
    await restoreOnFreshInstall();
    const { getAppDatabase } =
      require("../../storage/database") as typeof import("../../storage/database");
    const db = await getAppDatabase();
    expect(await db.getAllAsync("PRAGMA foreign_key_check")).toEqual([]);
    expect(
      await db.getAllAsync("SELECT * FROM split_person_memberships"),
    ).toHaveLength(2);
  }, 30000);

  test("retains the custom tag link across installations", async () => {
    const { restored } = await restoreOnFreshInstall();
    const records =
      require("../../storage/records") as typeof import("../../storage/records");
    const meal = await records.getRecordById("meal");
    expect(meal?.values.tagIds).toEqual(fixture().records[0].values.tagIds);
    expect(restored.settings.tags).toEqual(fixture().settings.tags);
  }, 30000);

  test("round-trips completed split allocations and settlement on a fresh installation", async () => {
    await restoreOnFreshInstall();
    const records =
      require("../../storage/records") as typeof import("../../storage/records");
    const meal = await records.getRecordById("meal");
    expect(meal).toMatchObject({
      status: "completed",
      settlementState: { settledParticipantIds: ["local-friend"] },
      values: { items: fixture().records[0].values.items },
    });
  }, 30000);

  test("remaps the invoice image to the new document directory", async () => {
    await restoreOnFreshInstall();
    const records =
      require("../../storage/records") as typeof import("../../storage/records");
    const meal = await records.getRecordById("meal");
    expect(
      readFileSync(join(installation, meal!.values.invoicePhotoUri!)),
    ).toEqual(Buffer.from(png));
  }, 30000);

  test("keeps an unfinished split in draft status", async () => {
    await restoreOnFreshInstall();
    const records =
      require("../../storage/records") as typeof import("../../storage/records");
    expect(await records.getRecordById("draft")).toMatchObject({
      status: "draft",
    });
  }, 30000);

  test("re-exports a pending reminder after permission is denied", async () => {
    await seedSource();
    native.permission.mockResolvedValue({ granted: false });
    const destinationReminders =
      require("./backupReminders") as typeof import("./backupReminders");
    await destinationReminders.reconcileBackupReminders("pt");
    const destinationExport = await createManualCopy();
    const pending = await unlock(await service.openBackup(destinationExport));
    expect(
      pending.data.records.find(({ id }) => id === "meal")?.reminders
        .splitReminder,
    ).toEqual(reminder);
  }, 30000);

  test("restores the pre-replacement recovery copy after restart", async () => {
    const { document } = await pickOnFreshInstall();
    await service.restoreBackup(await unlock(document), passphrase);
    switchInstallation("destination");
    const recovery = (await service.listBackups()).entries.find(
      ({ kind }) => kind === "recovery",
    )!;
    expect(recovery.kind).toBe("recovery");
    expect(
      (
        await service.restoreBackup(
          await unlock(await service.openBackup(recovery)),
          passphrase,
        )
      ).settings.language,
    ).toBe("en");
    expect(
      await (
        require("../../storage/records") as typeof import("../../storage/records")
      ).getRecordById("meal"),
    ).toBeNull();
  }, 30000);

  test("removes a local recovery copy from history", async () => {
    await seedSource();
    const recovery = (await service.listBackups()).entries.find(
      ({ kind }) => kind === "recovery",
    )!;
    await service.deleteBackup(recovery);
    expect(
      (await service.listBackups()).entries.some(
        ({ name }) => name === recovery.name,
      ),
    ).toBe(false);
  }, 30000);

  async function prepareReplacement() {
    await boot();
    const { saveAppSettings } =
      require("../../storage/settings") as typeof import("../../storage/settings");
    await saveAppSettings({ defaultCurrency: "USD" });
    return format.decodeBackup(encode());
  }

  async function expectOriginalDataset() {
    const database = require("../../storage/database") as {
      getAppDatabase: () => Promise<SQLiteDatabase>;
    };
    const { readBackupSource } =
      require("../../storage/backup") as typeof import("../../storage/backup");
    const source = await readBackupSource(await database.getAppDatabase());
    expect(source.settings.defaultCurrency).toBe("USD");
    expect(source.records).toEqual([]);
    expect(source.people).toHaveLength(1);
  }

  test("preserves live data on failed recovery creation", async () => {
    const backup = await prepareReplacement();
    failingFile = "recovery";
    await expect(
      service.restoreBackup(backup, passphrase),
    ).rejects.toMatchObject({
      code: "recovery",
    });
    expect((await service.listBackups()).entries).toEqual([]);
    await expectOriginalDataset();
  }, 30000);

  test("preserves live data on failed photo staging", async () => {
    const backup = await prepareReplacement();
    failingFile = "group-photos";
    await expect(service.restoreBackup(backup, passphrase)).rejects.toThrow(
      "disk full",
    );
    expect(readdirSync(join(installation, "person-photos"))).toEqual([]);
    await expectOriginalDataset();
  }, 30000);

  test("preserves live data on failed SQL replacement", async () => {
    const backup = await prepareReplacement();
    failingSql = "INSERT INTO split_records";
    await expect(service.restoreBackup(backup, passphrase)).rejects.toThrow(
      "injected SQL failure",
    );
    expect(readdirSync(join(installation, "person-photos"))).toEqual([]);
    expect(readdirSync(join(installation, "invoice-photos"))).toEqual([]);
    await expectOriginalDataset();
  }, 30000);

  async function saveToFolder() {
    await boot();
    await service.createBackup(passphrase);
    await service.chooseBackupFolder();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    await service.createBackup(passphrase);
    const original = await service.listBackups();
    const saved = original.entries.find(
      ({ kind, location }) => kind === "manual" && location === "folder",
    )!;
    return saved;
  }

  test("combines local and shared history", async () => {
    await saveToFolder();
    const original = await service.listBackups();
    expect(original.entries.map(({ location }) => location).sort()).toEqual([
      "folder",
      "folder",
      "local",
    ]);
  }, 30000);

  test("reports the exact byte count of the shared file", async () => {
    const saved = await saveToFolder();
    expect(readFileSync(join(externalFolder, saved.name)).length).toBe(
      saved.size,
    );
  }, 30000);

  test("shows local history when folder access is revoked", async () => {
    await saveToFolder();
    folderAccessible = false;
    expect(await service.listBackups()).toMatchObject({
      folderUnavailable: true,
      entries: [expect.objectContaining({ location: "local" })],
    });
  }, 30000);

  test("refuses a manual backup when folder access is revoked", async () => {
    await saveToFolder();
    folderAccessible = false;
    await expect(service.createBackup(passphrase)).rejects.toThrow(
      "Folder access was revoked",
    );
  }, 30000);

  test("rediscovers the shared folder after reinstall and reselection", async () => {
    const saved = await saveToFolder();
    switchInstallation("reinstalled");
    await boot();
    expect(await service.listBackups()).toEqual({
      folder: null,
      folderUnavailable: false,
      entries: [],
    });
    await service.chooseBackupFolder();
    expect((await service.listBackups()).entries).toContainEqual(saved);
    const archive = await unlock(await service.openBackup(saved));
    expect(archive.data.settings.language).toBe("pt");
  }, 30000);

  test("shares the exact encrypted folder archive", async () => {
    const saved = await saveToFolder();
    await service.exportBackup(saved);
    expect(native.share).toHaveBeenCalledWith(
      expect.stringContaining(saved.name),
      expect.any(Object),
    );
    const [sharedUri] = native.share.mock.calls[0];
    expect(readFileSync(fileURLToPath(sharedUri))).toEqual(
      readFileSync(join(externalFolder, saved.name)),
    );
  }, 30000);

  test("switching to app storage leaves folder files in place", async () => {
    const saved = await saveToFolder();
    await service.useLocalBackupStorage();
    expect((await service.listBackups()).entries.some((entry) => entry.location === "folder")).toBe(false);
    expect(existsSync(join(externalFolder, saved.name))).toBe(true);
  }, 30000);

  test("deletes only the selected external file", async () => {
    const saved = await saveToFolder();
    writeFileSync(join(externalFolder, "notes.txt"), "unrelated");
    await service.deleteBackup(saved);
    expect(existsSync(join(externalFolder, saved.name))).toBe(false);
    expect(existsSync(join(externalFolder, "notes.txt"))).toBe(true);
  }, 30000);

  test("rejects a future manifest version", async () => {
    const entries = unzipSync(encode());
    const manifest = JSON.parse(strFromU8(entries["manifest.json"]));
    expect(() =>
      format.decodeBackup(
        zipSync({
          ...entries,
          "manifest.json": strToU8(JSON.stringify({ ...manifest, version: 2 })),
        }, { level: 0 }),
      ),
    ).toThrow("version");
  }, 30000);

  test("rejects a changed photo", async () => {
    const entries = unzipSync(encode());
    const originalPhoto = entries["photos/1.png"];
    originalPhoto[originalPhoto.length - 1] ^= 1;
    expect(() => format.decodeBackup(zipSync(entries, { level: 0 }))).toThrow("invalid");
  }, 30000);

  test("rejects a missing photo", async () => {
    const entries = unzipSync(encode());
    delete entries["photos/1.png"];
    expect(() => format.decodeBackup(zipSync(entries, { level: 0 }))).toThrow("invalid");
  }, 30000);

  test("rejects a traversal path", async () => {
    const entries = unzipSync(encode());
    expect(() =>
      format.decodeBackup(zipSync({ ...entries, "../escape": png }, { level: 0 })),
    ).toThrow("invalid");
  }, 30000);

  test("rejects an unknown group member", async () => {
    const data = fixture();
    data.participantGroups[0].memberPersonIds.push("missing");
    expect(() => encode(data)).toThrow("invalid");
  }, 30000);

  test("returns null on picker cancellation", async () => {
    native.pick.mockResolvedValue({ canceled: true, assets: null });
    await expect(service.pickBackup()).resolves.toBeNull();
  }, 30000);

  async function legacyEntry() {
    const name = "split-bill-manual-1773649800000-legacy.splitbill";
    const original = encode();
    const historyDirectory = join(installation, "backups");
    mkdirSync(historyDirectory);
    const originalPath = join(historyDirectory, name);
    writeFileSync(originalPath, original);
    const [backup] = (await service.listBackups()).entries;
    return { backup, originalPath, original };
  }

  test("requires protection before sharing a legacy archive", async () => {
    const { backup } = await legacyEntry();
    expect(await service.openBackup(backup)).toMatchObject({
      protection: "legacy",
    });
    await expect(service.exportBackup(backup)).rejects.toMatchObject({
      code: "passphraseRequired",
    });
    expect(native.share).not.toHaveBeenCalled();
  }, 30000);

  test("preserves the original when protecting a legacy export", async () => {
    const { backup, originalPath, original } = await legacyEntry();
    await service.exportBackup(backup, passphrase);
    expect(readFileSync(originalPath)).toEqual(Buffer.from(original));
  }, 30000);

  test("encrypts a legacy file before sharing", async () => {
    const { backup, original } = await legacyEntry();
    await service.exportBackup(backup, passphrase);
    const exportedPath = fileURLToPath(native.share.mock.calls[0][0]);
    const encrypted = Uint8Array.from(readFileSync(exportedPath));
    const encryption =
      require("./backupEncryption") as typeof import("./backupEncryption");
    expect(await encryption.decryptBackup(encrypted, passphrase)).toEqual(
      original,
    );
  }, 30000);

  test("accepts a rebuilt archive with unchanged data", async () => {
    const bytes = replaceEntry("photos/1.png", png);
    expect(format.decodeBackup(bytes).data).toEqual(fixture());
  }, 30000);

  test("rejects a damaged photo inside an encrypted archive before import", async () => {
    const encryption = require("./backupEncryption") as typeof import("./backupEncryption");
    const archive = replaceEntry("photos/1.png", png.slice(0, 8));
    const path = join(installation, "unreadable.splitbill");
    writeFileSync(path, await encryption.encryptBackup(archive, passphrase));
    native.pick.mockResolvedValue({ canceled: false, assets: [{ uri: pathToFileURL(path).href }] });
    const document = await service.pickBackup();
    if (document?.protection !== "encrypted")
      throw new Error("Expected encrypted import");
    await expect(document.unlock(passphrase)).rejects.toMatchObject({ code: "invalid" });
  }, 30000);

  test("checks a built-in tag reference against an explicitly empty catalog", async () => {
    const data = fixture();
    data.settings.tags = [];
    const { DEFAULT_SPLIT_TAGS } = require("./tags") as typeof import("./tags");
    data.records[0].values.tagIds = [DEFAULT_SPLIT_TAGS[0].id];
    expect(() => encode(data)).toThrow("invalid");
  }, 30000);

  test("does not save a due automatic backup when the stored passphrase is unavailable", async () => {
    await boot();
    const preferences = require("./backupPreferences") as typeof import("./backupPreferences");
    await preferences.updateBackupPreferences({ schedule: "daily" });
    await expect(service.runAutomaticBackup()).rejects.toThrow("passphrase");
    expect((await service.listBackups()).entries).toEqual([]);
  }, 30000);

  test("uses fresh encryption for a repeat export", async () => {
    const { backup } = await legacyEntry();
    await service.exportBackup(backup, passphrase);
    const exportedPath = fileURLToPath(native.share.mock.calls[0][0]);
    const encrypted = Uint8Array.from(readFileSync(exportedPath));
    await service.exportBackup(backup, passphrase);
    const second = readFileSync(fileURLToPath(native.share.mock.calls[1][0]));
    expect(Buffer.from(encrypted)).not.toEqual(second);
  }, 30000);

  test("rejects damaged ciphertext during decryption", async () => {
    const encryption =
      require("./backupEncryption") as typeof import("./backupEncryption");
    const encrypted = await encryption.encryptBackup(encode(), passphrase);
    encrypted[encrypted.length - 1] ^= 1;
    await expect(
      encryption.decryptBackup(encrypted, passphrase),
    ).rejects.toMatchObject({ code: "damaged" });
  }, 30000);

  test.each([
    ["signature only", png.slice(0, 8)],
    ["missing end chunk", png.slice(0, -12)],
    ["corrupt pixel data", Uint8Array.from(png, (byte, i) => i === 43 ? byte ^ 1 : byte)],
  ])("rejects a PNG with %s on creation", (_, bytes) => {
    expect(() => encode(fixture(), bytes)).toThrow("invalid");
  });

  function replaceEntry(path: string, bytes: Uint8Array) {
    // Rebuild both integrity fields so the semantic validation is exercised.
    const entries = unzipSync(encode());
    const manifest = JSON.parse(strFromU8(entries["manifest.json"]));
    const file = manifest.files.find((item: { path: string }) => item.path === path);
    file.bytes = bytes.length;
    file.crc = crc32(bytes);
    entries[path] = Uint8Array.from(bytes);
    entries["manifest.json"] = strToU8(JSON.stringify(manifest));
    return zipSync(entries, { level: 0 });
  }

  test("rejects a signature-only PNG even with correct archive checksums", async () => {
    const archive = replaceEntry("photos/1.png", png.slice(0, 8));
    expect(() => format.decodeBackup(archive)).toThrow("invalid");
  }, 30000);

  test("rejects a split with an unknown tag during creation", async () => {
    const data = fixture();
    data.records[0].values.tagIds = ["unknown"];
    expect(() => encode(data)).toThrow("invalid");
  }, 30000);

  test("rejects an unknown tag in an imported archive with valid checksums", async () => {
    const data = fixture();
    data.records[0].values.tagIds = ["unknown"];
    const archive = replaceEntry("data.json", strToU8(JSON.stringify(data)));
    expect(() => format.decodeBackup(archive)).toThrow("invalid");
  }, 30000);

  test("rejects duplicate tag definitions", async () => {
    const data = fixture();
    data.settings.tags!.push({ ...data.settings.tags![0], label: "Other trip" });
    expect(() => encode(data)).toThrow("invalid");
  }, 30000);

  test("resolves built-in tags for archives without a tag catalog", async () => {
    const data = fixture();
    delete data.settings.tags;
    const { DEFAULT_SPLIT_TAGS } = require("./tags") as typeof import("./tags");
    const builtin = DEFAULT_SPLIT_TAGS[0].id;
    data.records[0].values.tagIds = [builtin];
    expect(format.decodeBackup(encode(data)).data.records[0].values.tagIds).toEqual([builtin]);
  }, 30000);

  test("round-trips the built-in tag link through SQLite", async () => {
    await boot();
    const data = fixture();
    const { DEFAULT_SPLIT_TAGS } = require("./tags") as typeof import("./tags");
    data.settings.tags = DEFAULT_SPLIT_TAGS;
    data.records[0].values.tagIds = [DEFAULT_SPLIT_TAGS[0].id];
    await service.restoreBackup(format.decodeBackup(encode(data)), passphrase);
    const records = require("../../storage/records") as typeof import("../../storage/records");
    expect((await records.getRecordById("meal"))?.values.tagIds).toEqual([DEFAULT_SPLIT_TAGS[0].id]);
  }, 30000);

  test("rejects undecodable images before displaying restore confirmation", async () => {
    const path = join(installation, "unreadable.splitbill");
    writeFileSync(path, encode());
    native.pick.mockResolvedValue({ canceled: false, assets: [{ uri: pathToFileURL(path).href }] });
    decodeImage.mockRejectedValueOnce(new Error("invalid pixels"));
    await expect(service.pickBackup()).rejects.toMatchObject({ code: "invalid" });
    expect(readdirSync(join(installation, "cache"))).toEqual([]);
  }, 30000);

  test("keeps live records and the original photo if a recovery image is truncated", async () => {
    await seedSource();
    const records = require("../../storage/records") as typeof import("../../storage/records");
    const before = await records.getRecordById("meal");
    const path = join(installation, before!.values.invoicePhotoUri!);
    writeFileSync(path, png.slice(0, 8));
    const replacement = fixture();
    replacement.records = [];
    await expect(service.restoreBackup(format.decodeBackup(encode(replacement)), passphrase))
      .rejects.toMatchObject({ code: "recovery" });
    expect(await records.getRecordById("meal")).toEqual(before);
    expect(readFileSync(path)).toEqual(Buffer.from(png.slice(0, 8)));
  }, 30000);

  test("rejects a photo the device cannot decode while creating a manual backup", async () => {
    await seedSource();
    decodeImage.mockRejectedValueOnce(new Error("no decoder"));
    await expect(service.createBackup(passphrase)).rejects.toMatchObject({ code: "missingPhoto" });
    expect((await service.listBackups()).entries.some(({kind}) => kind === "manual")).toBe(false);
  }, 30000);

  test.each([
    ["jpg", [255, 216, 255]],
    ["webp", Array.from(Buffer.from("RIFF1234WEBP"))],
    ["gif", Array.from(Buffer.from("GIF89a"))],
    ["heic", Array.from(Buffer.from("0000ftypheic"))],
    ["avif", Array.from(Buffer.from("0000ftypavif"))],
  ] as const)("rejects a signature-only %s photo", (extension, signature) => {
    const data = fixture();
    const path = `photos/1.${extension}`;
    data.people[0].photoUri = path;
    data.participantGroups[0].photoUri = path;
    data.records[0].values.invoicePhotoUri = path;
    expect(() => format.encodeBackup({
      data, createdAt: time, kind: "manual",
      photos: new Map([[path, Uint8Array.from(signature)]]),
    })).toThrow("invalid");
  });

  test("rejects an oversized archive from the size in its header", async () => {
    const encryption = require("./backupEncryption") as typeof import("./backupEncryption");
    expect(() => encryption.checkEncryptedBackup(new Uint8Array(), format.MAX_BACKUP_BYTES + 1)).toThrow("tooLarge");
  }, 30000);

  test("rejects a repeated tag link on the same split", async () => {
    const data = fixture();
    const tags = data.records[0].values.tagIds!;
    tags.push(tags[0]);
    expect(() => encode(data)).toThrow("invalid");
  }, 30000);

  test("rejects tags that would silently disappear during settings normalization", async () => {
    const data = fixture();
    data.settings.tags!.push({ ...data.settings.tags![0], id: "another" });
    expect(() => encode(data)).toThrow("invalid");
  }, 30000);

  test("recreates a valid participant reminder on a destination installation", async () => {
    await boot();
    const data = fixture();
    data.records[0].reminders.splitReminder = undefined;
    data.records[0].reminders.participantDebtReminders["local-friend"] = reminder;
    data.records[0].settlementState.settledParticipantIds = [];
    await service.restoreBackup(format.decodeBackup(encode(data)), passphrase);
    native.permission.mockResolvedValue({ granted: true });
    const reminders = require("./backupReminders") as typeof import("./backupReminders");
    await expect(reminders.reconcileBackupReminders("en")).resolves.toEqual({ pending: false, changed: true });
    expect(native.schedule).toHaveBeenCalledTimes(1);
    const records = require("../../storage/records") as typeof import("../../storage/records");
    const meal = await records.getRecordById("meal");
    expect(meal?.reminderState?.participantDebtReminders["local-friend"].notificationId)
      .toBe(native.schedule.mock.calls[0][0].identifier);
  }, 30000);

  test("removes a pending job whose split has been deleted", async () => {
    await seedSource();
    const records = require("../../storage/records") as typeof import("../../storage/records");
    await records.deleteRecord("meal");
    native.permission.mockResolvedValue({ granted: true });
    const reminders = require("./backupReminders") as typeof import("./backupReminders");
    await expect(reminders.reconcileBackupReminders("en")).resolves.toEqual({ pending: false, changed: true });
    expect(native.schedule).not.toHaveBeenCalled();
  }, 30000);

  test("cancels the previous notification when replacing the live split", async () => {
    await seedSource();
    native.permission.mockResolvedValue({ granted: true });
    const reminders = require("./backupReminders") as typeof import("./backupReminders");
    await reminders.reconcileBackupReminders("en");
    const oldId = native.schedule.mock.calls[0][0].identifier;
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    await reminders.reconcileBackupReminders("en");
    const { cancelScheduledNotificationAsync } = require("expo-notifications") as typeof import("expo-notifications");
    expect(cancelScheduledNotificationAsync).toHaveBeenCalledWith(oldId);
  }, 30000);

  test.each(["x", " ", "🔒é", passphrase, "x".repeat(1025)])(
    "round-trips an archive with an accepted passphrase",
    async (password) => {
      const encryption =
        require("./backupEncryption") as typeof import("./backupEncryption");
      const original = encode();
      const encrypted = await encryption.encryptBackup(original, password);
      const decrypted = await encryption.decryptBackup(encrypted, password);
      expect(format.decodeBackup(decrypted).data).toEqual(fixture());
    },
    30000,
  );

  async function configureDaily() {
    await boot();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    const preferences =
      require("./backupPreferences") as typeof import("./backupPreferences");
    await preferences.saveBackupPassphrase(passphrase);
    await preferences.updateBackupPreferences({
      schedule: "daily",
      retention: 3,
    });
    return preferences;
  }

  test("serializes simultaneous due checks into a single automatic copy", async () => {
    await configureDaily();
    await Promise.all([
      service.runAutomaticBackup(),
      service.runAutomaticBackup(),
    ]);
    expect(
      (await service.listBackups()).entries.filter(
        (entry) => entry.kind === "automatic",
      ),
    ).toHaveLength(1);
  }, 30000);
  test("skips a job that expires before notifications are enabled", async () => {
    await seedSource();
    native.permission.mockResolvedValue({ granted: true });
    const reminders = require("./backupReminders") as typeof import("./backupReminders");
    jest.useFakeTimers();
    try {
      jest.setSystemTime(Date.parse(scheduledForIso) + 1000);
      await reminders.reconcileBackupReminders("en");
      expect(native.schedule).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
  }, 30000);

  test("retries scheduling a hidden notification when the provider recovers", async () => {
    await seedSource();
    const reminders = require("./backupReminders") as typeof import("./backupReminders");
    native.permission.mockResolvedValue({ granted: true });
    scheduledVisible = false;
    await reminders.reconcileBackupReminders("en");
    scheduledVisible = true;
    await expect(reminders.reconcileBackupReminders("en")).resolves.toEqual({ pending: false, changed: true });
  }, 30000);

  test("finishes a failed job deletion on the next reconciliation", async () => {
    await boot();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    native.permission.mockResolvedValue({ granted: true });
    const reminders = require("./backupReminders") as typeof import("./backupReminders");
    failingSql = "DELETE FROM backup_reminder_jobs WHERE id";
    await reminders.reconcileBackupReminders("en");
    failingSql = null;
    await expect(reminders.reconcileBackupReminders("en")).resolves.toEqual({ pending: false, changed: true });
    expect(native.schedule).toHaveBeenCalledTimes(1);
  }, 30000);


  test("skips a due backup when scheduling is off", async () => {
    const preferences = await configureDaily();
    await preferences.updateBackupPreferences({ schedule: "off" });
    await service.runAutomaticBackup();
    expect((await service.listBackups()).entries.some(({kind}) => kind === "automatic")).toBe(false);
  }, 30000);

  test("a manual backup shifts the next daily deadline", async () => {
    const preferences = await configureDaily();
    await preferences.updateBackupPreferences({ lastSuccess: new Date(Date.now() - 23 * 3600000).toISOString() });
    jest.useFakeTimers();
    try {
      await service.createBackup(passphrase);
      jest.setSystemTime(Date.now() + 2 * 3600000);
      await service.runAutomaticBackup();
      expect((await service.listBackups()).entries.some(({kind}) => kind === "automatic")).toBe(false);
    } finally { jest.useRealTimers(); }
  }, 30000);

  test("a recovery copy leaves the existing daily deadline intact", async () => {
    const preferences = await configureDaily();
    const lastSuccess = new Date(Date.now() - 25 * 3600000).toISOString();
    await preferences.updateBackupPreferences({ lastSuccess });
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    await service.runAutomaticBackup();
    expect((await service.listBackups()).entries.filter(({kind}) => kind === "automatic")).toHaveLength(1);
  }, 30000);

  test.each(["manual", "recovery"])("retention preserves %s backups", async (kind) => {
    await configureDaily();
    await service.createBackup(passphrase);
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date("2030-01-01T10:00:00Z"));
      await service.runAutomaticBackup();
      for (let day = 2; day <= 4; day++) {
        jest.setSystemTime(new Date(`2030-01-0${day}T10:00:00Z`));
        await service.runAutomaticBackup();
      }
      const history = (await service.listBackups()).entries;
      expect(history.some((entry) => entry.kind === kind)).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  }, 30000);

  async function lowerRetention() {
    const preferences = await configureDaily();
    await preferences.updateBackupPreferences({ retention: 10 });
    for (let day = 1; day <= 4; day++) {
      jest.setSystemTime(new Date(`2030-01-0${day}T10:00:00Z`));
      await service.runAutomaticBackup();
    }
    await preferences.updateBackupPreferences({
      retention: 3,
      cleanupPending: false,
    });
  }

  async function automaticCount() {
    return (await service.listBackups()).entries.filter(
      (entry) => entry.kind === "automatic",
    ).length;
  }

  test("leaves old copies alone immediately after lowering retention", async () => {
    jest.useFakeTimers();
    try {
      await lowerRetention();
      await service.runAutomaticBackup();
      expect(await automaticCount()).toBe(4);
    } finally {
      jest.useRealTimers();
    }
  }, 30000);

  test("does not prune when the next automatic write fails", async () => {
    jest.useFakeTimers();
    try {
      await lowerRetention();
      jest.setSystemTime(new Date("2030-01-05T10:00:00Z"));
      failingFile = "automatic";
      await expect(service.runAutomaticBackup()).rejects.toThrow("disk full");
      expect(await automaticCount()).toBe(4);
    } finally {
      jest.useRealTimers();
    }
  }, 30000);

  test("prunes to the lower limit after the next automatic success", async () => {
    jest.useFakeTimers();
    try {
      await lowerRetention();
      jest.setSystemTime(new Date("2030-01-05T10:00:00Z"));
      await service.runAutomaticBackup();
      expect(await automaticCount()).toBe(3);
    } finally {
      jest.useRealTimers();
    }
  }, 30000);

  test.each([
    ["daily", 1, 11, 59, false],
    ["daily", 1, 12, 0, true],
    ["weekly", 7, 11, 59, false],
    ["weekly", 7, 12, 0, true],
    ["monthly", 28, 11, 59, false],
    ["monthly", 28, 12, 0, true],
  ] as const)("checks %s on February %i at %i:%i", (schedule, day, hour, minute, due) => {
    const january = new Date(2030, 0, 31, 12).toISOString();
    const now = new Date(2030, 1, day, hour, minute).getTime();
    expect(service.isAutomaticBackupDue(schedule, january, now)).toBe(due);
  });

  test("is due immediately without an earlier success", async () => {
    expect(service.isAutomaticBackupDue("monthly", null, Date.now())).toBe(
      true,
    );
  }, 30000);

  async function failFolderBackup() {
    await boot();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    const preferences =
      require("./backupPreferences") as typeof import("./backupPreferences");
    await preferences.saveBackupPassphrase(passphrase);
    await preferences.updateBackupPreferences({ schedule: "weekly" });
    await service.chooseBackupFolder();
    folderAccessible = false;
    await expect(service.runAutomaticBackup()).rejects.toThrow();
    return preferences;
  }

  test("reports a failed scheduled backup when the folder is inaccessible", async () => {
    const preferences = await failFolderBackup();
    expect((await preferences.readBackupPreferences()).lastError).toBe(true);
    expect(
      (await service.listBackups()).entries.filter(
        (entry) => entry.kind === "automatic",
      ),
    ).toHaveLength(0);
  }, 30000);

  test("retries on restored access without waiting for another week", async () => {
    const preferences = await failFolderBackup();
    folderAccessible = true;
    await service.runAutomaticBackup();
    expect((await preferences.readBackupPreferences()).lastError).toBe(false);
    expect(
      (await service.listBackups()).entries.filter(
        (entry) => entry.kind === "automatic",
      ),
    ).toHaveLength(1);
  }, 30000);

  test("does not let an archive from another device postpone this device's backup", async () => {
    await boot();
    const preferences = require("./backupPreferences") as typeof import("./backupPreferences");
    await preferences.saveBackupPassphrase(passphrase);
    await preferences.updateBackupPreferences({ schedule: "daily" });
    await service.chooseBackupFolder();
    const other = "split-bill-manual-4102444800000-another-device.splitbill";
    writeFileSync(join(externalFolder, other), "unrelated archive");
    await service.runAutomaticBackup();
    const history = (await service.listBackups()).entries;
    expect(history.some((entry) => entry.name === other)).toBe(true);
    expect(history.some((entry) => entry.kind === "automatic")).toBe(true);
  }, 30000);

  test("does not delete an external backup replaced after history was read", async () => {
    await boot();
    await service.chooseBackupFolder();
    await service.createBackup(passphrase);
    const entry = (await service.listBackups()).entries.find((item) => item.kind === "manual")!;
    const path = join(externalFolder, entry.name);
    writeFileSync(path, "replacement");
    await expect(service.deleteBackup(entry)).rejects.toThrow("changed");
    expect(readFileSync(path, "utf8")).toBe("replacement");
  }, 30000);

  test("does not delete a folder backup without verifiable revision metadata", async () => {
    await boot();
    await service.chooseBackupFolder();
    await service.createBackup(passphrase);
    const entry = (await service.listBackups()).entries.find((item) => item.kind === "manual")!;
    await expect(service.deleteBackup({ ...entry, revision: undefined })).rejects.toThrow("identity");
    expect(existsSync(join(externalFolder, entry.name))).toBe(true);
  }, 30000);

  test.each(["oldest", "newest"])("automatic cleanup preserves a replaced %s backup and keeps running", async (position) => {
    await boot();
    const preferences = require("./backupPreferences") as typeof import("./backupPreferences");
    await preferences.saveBackupPassphrase(passphrase);
    await preferences.updateBackupPreferences({ schedule: "daily", retention: 3 });
    await service.chooseBackupFolder();
    jest.useFakeTimers();
    try {
      for (let day = 1; day <= 3; day++) {
        jest.setSystemTime(new Date(`2030-01-0${day}T10:00:00Z`));
        await service.runAutomaticBackup();
      }
      const entries = (await service.listBackups()).entries.filter((entry) => entry.kind === "automatic");
      const path = join(externalFolder, entries[position === "oldest" ? entries.length - 1 : 0].name);
      writeFileSync(path, "replacement");
      jest.setSystemTime(new Date("2030-01-04T10:00:00Z"));
      await service.runAutomaticBackup();
      jest.setSystemTime(new Date("2030-01-05T10:00:00Z"));
      await service.runAutomaticBackup();
      expect((await service.listBackups()).entries.filter((entry) => entry.kind === "automatic")).toHaveLength(4);
      expect((await preferences.readBackupPreferences()).automaticNames).toHaveLength(3);
      expect(readFileSync(path, "utf8")).toBe("replacement");
    } finally { jest.useRealTimers(); }
  }, 30000);

  test("reads captured group photos before a concurrent edit removes them", async () => {
    await boot();
    const restored = await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    const uri = restored.participantGroups[0].photoUri!;
    const path = fileURLToPath(uri);
    jest.doMock("expo-file-system/legacy", () => ({
      documentDirectory: pathToFileURL(installation + "/").href,
      deleteAsync: async (target: string) => rmSync(fileURLToPath(target)),
    }));
    const { removeGroupPhoto } = require("./groupPhotos") as typeof import("./groupPhotos");
    let removal!: Promise<void>;
    beforePhotoRead = () => {
      removal = removeGroupPhoto(uri);
    };
    await service.createBackup(passphrase);
    await removal;
    jest.dontMock("expo-file-system/legacy");
    expect(existsSync(path)).toBe(false);
    const entry = (await service.listBackups()).entries.find((item) => item.kind === "manual")!;
    expect((await unlock(await service.openBackup(entry))).photos.size).toBe(1);
  }, 30000);

  test("allows a pending reminder to expire while saving the recovery copy", async () => {
    await boot();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    await service.chooseBackupFolder();
    jest.useFakeTimers();
    try {
      jest.setSystemTime(Date.parse(scheduledForIso) - 1000);
      folderSaveStarted = () => jest.setSystemTime(Date.parse(scheduledForIso) + 1000);
      await expect(service.restoreBackup(format.decodeBackup(encode()), passphrase)).resolves.toBeDefined();
    } finally { jest.useRealTimers(); }
  }, 30000);

  test("does not hold the database write queue while a folder provider is stalled", async () => {
    await boot();
    await service.chooseBackupFolder();
    let release!: () => void;
    folderSaveWait = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { folderSaveStarted = resolve; });
    const backup = service.createBackup(passphrase);
    await started;
    const settings = require("../../storage/settings") as typeof import("../../storage/settings");
    await settings.saveAppSettings({ language: "pt" });
    expect((await settings.getAppSettings()).language).toBe("pt");
    release();
    await backup;
  }, 30000);

  test("leaves new live changes intact if they occur while recovery is being saved", async () => {
    await boot();
    const settings = require("../../storage/settings") as typeof import("../../storage/settings");
    await settings.saveAppSettings({ language: "en" });
    await service.chooseBackupFolder();
    let release!: () => void;
    folderSaveWait = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { folderSaveStarted = resolve; });
    const restore = service.restoreBackup(format.decodeBackup(encode()), passphrase);
    await started;
    await settings.saveAppSettings({ language: "pt" });
    release();
    await expect(restore).rejects.toMatchObject({ code: "recovery" });
    expect((await settings.getAppSettings()).language).toBe("pt");
  }, 30000);

  test("retains other devices' automatic backups when applying this device's limit", async () => {
    await boot();
    const preferences = require("./backupPreferences") as typeof import("./backupPreferences");
    await preferences.saveBackupPassphrase(passphrase);
    await preferences.updateBackupPreferences({ schedule: "daily", retention: 3 });
    await service.chooseBackupFolder();
    const other = "split-bill-automatic-4102444800000-another-device.splitbill";
    writeFileSync(join(externalFolder, other), "another device's backup");
    jest.useFakeTimers();
    try {
      for (let day = 1; day <= 4; day++) {
        jest.setSystemTime(new Date(`2030-01-0${day}T10:00:00Z`));
        await service.runAutomaticBackup();
      }
      const history = (await service.listBackups()).entries;
      expect(history.filter((entry) => entry.kind === "automatic")).toHaveLength(4);
      expect(history.some((entry) => entry.name === other)).toBe(true);
    } finally { jest.useRealTimers(); }
  }, 30000);

  test("discards restored debt reminders for settled participants", async () => {
    await boot();
    const data = fixture();
    data.records[0].reminders.splitReminder = undefined;
    data.records[0].reminders.participantDebtReminders["local-friend"] = reminder;
    await service.restoreBackup(format.decodeBackup(encode(data)), passphrase);
    native.permission.mockResolvedValue({ granted: true });
    const reminders = require("./backupReminders") as typeof import("./backupReminders");
    await expect(reminders.reconcileBackupReminders("en")).resolves.toEqual({ pending: false, changed: true });
    expect(native.schedule).not.toHaveBeenCalled();
  }, 30000);

  test("does not export a pending debt reminder for a settled participant", async () => {
    await boot();
    const data = fixture();
    data.records[0].reminders.participantDebtReminders["local-friend"] = reminder;
    await service.restoreBackup(format.decodeBackup(encode(data)), passphrase);
    await service.createBackup(passphrase);
    const entry = (await service.listBackups()).entries.find((item) => item.kind === "manual")!;
    const archived = await unlock(await service.openBackup(entry));
    expect(archived.data.records.find((record) => record.id === "meal")?.reminders.participantDebtReminders).toEqual({});
  }, 30000);

  test("keeps restored reminder jobs pending if no native notification was created", async () => {
    await boot();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    native.permission.mockResolvedValue({ granted: true });
    scheduledVisible = false;
    const reminders = require("./backupReminders") as typeof import("./backupReminders");
    await expect(reminders.reconcileBackupReminders("en")).resolves.toEqual({ pending: true, changed: false });
  }, 30000);

  test("reports a saved reminder even if removing its job fails", async () => {
    await boot();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    native.permission.mockResolvedValue({ granted: true });
    const reminders = require("./backupReminders") as typeof import("./backupReminders");
    failingSql = "DELETE FROM backup_reminder_jobs WHERE id";
    await expect(reminders.reconcileBackupReminders("en")).resolves.toEqual({ pending: true, changed: true });
  }, 30000);

  test("rejects compressed archives before inflating them", () => {
    const compressed = zipSync({ "manifest.json": strToU8("repeated".repeat(1000)) }, { level: 9 });
    expect(() => format.decodeBackup(compressed)).toThrow();
  });

  test("rejects malformed ZIP64 metadata without hanging", () => {
    const bytes = zipSync({ "manifest.json": strToU8("{}") }, { level: 0 });
    const central = Buffer.from(bytes).indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    expect(central).toBeGreaterThanOrEqual(0);
    bytes.fill(0xff, central + 20, central + 24);
    expect(() => format.decodeBackup(bytes)).toThrow();
  });

  test("rejects an empty passphrase", async () => {
    const encryption =
      require("./backupEncryption") as typeof import("./backupEncryption");
    await expect(encryption.encryptBackup(encode(), "")).rejects.toMatchObject({
      code: "weakPassphrase",
    });
  });

  test("flags corruption when opening history", async () => {
    const encryption =
      require("./backupEncryption") as typeof import("./backupEncryption");
    const original = encode();
    const backup = await encryption.encryptBackup(original, passphrase);
    const historyDirectory = join(installation, "backups");
    mkdirSync(historyDirectory, { recursive: true });
    const name = "split-bill-manual-1773649800000-corrupt.splitbill";
    backup[50] ^= 1;
    writeFileSync(join(historyDirectory, name), backup);
    const [entry] = (await service.listBackups()).entries;
    await expect(service.openBackup(entry)).rejects.toMatchObject({
      code: "damaged",
    });
  }, 30000);

  test("blocks sharing a damaged archive", async () => {
    const encryption =
      require("./backupEncryption") as typeof import("./backupEncryption");
    const original = encode();
    const backup = await encryption.encryptBackup(original, passphrase);
    const historyDirectory = join(installation, "backups");
    mkdirSync(historyDirectory, { recursive: true });
    const name = "split-bill-manual-1773649800000-corrupt.splitbill";
    backup[50] ^= 1;
    writeFileSync(join(historyDirectory, name), backup);
    const [entry] = (await service.listBackups()).entries;
    await expect(service.exportBackup(entry)).rejects.toMatchObject({
      code: "damaged",
    });
  }, 30000);

  test.each([
    ["jpg", [255, 216, 255]],
    ["webp", Array.from(Buffer.from("RIFF1234WEBP"))],
    ["gif", Array.from(Buffer.from("GIF89a"))],
    ["heic", Array.from(Buffer.from("0000ftypheic"))],
    ["avif", Array.from(Buffer.from("0000ftypavif"))],
    [null, []],
  ])(
    "detects the media format %s from the actual bytes",
    (extension, bytes) => {
      expect(format.photoExtension(Uint8Array.from(bytes))).toBe(extension);
    },
  );
});
