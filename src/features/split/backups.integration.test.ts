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
import { strToU8, strFromU8, unzipSync, zipSync } from "fflate";

import type { BackupData } from "./backupFormat";
import type { SQLiteDatabase } from "expo-sqlite";

const { DatabaseSync } = require("node:sqlite");
const png = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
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

  beforeEach(() => {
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

  function encode(data = fixture()) {
    return format.encodeBackup({
      data,
      createdAt: time,
      kind: "manual",
      photos: new Map([["photos/1.png", png]]),
    });
  }

  test("exports a complete dataset, imports it on a fresh installation, and can undo the replacement", async () => {
    await boot();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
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
    await service.createBackup(passphrase);
    const exported = (await service.listBackups()).entries.find(
      ({ kind }) => kind === "manual",
    )!;
    await service.exportBackup(exported);
    expect(native.share).toHaveBeenCalledWith(
      expect.stringContaining(exported.name),
      expect.any(Object),
    );
    const sourcePath = join(installation, "backups", exported.name);
    const file = readFileSync(sourcePath);
    expect(file.subarray(0, 4).toString()).toBe("SBKC");
    expect(file.includes(Buffer.from("data.json"))).toBe(false);
    const saved = await unlock(await service.openBackup(exported));
    expect(saved.photos.size).toBe(1);
    expect(
      saved.data.records.find(({ id }) => id === "meal")?.reminders
        .splitReminder,
    ).toEqual(reminder);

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
    await expect(
      document.unlock("a different passphrase"),
    ).rejects.toMatchObject({ code: "unlockFailed" });
    const imported = await unlock(document);
    expect(imported?.createdAt).toBe(exported.createdAt);
    expect(existsSync(localPickerCopy)).toBe(false);
    native.permission.mockResolvedValue({ granted: false });
    const { useSplitStore } = require("./store") as typeof import("./store");
    useSplitStore.setState({ ready: true, activeRecordId: "previous-record" });
    const restore = useSplitStore.getState().restoreFromBackup;
    const restoration = restore(imported, passphrase);
    expect(useSplitStore.getState().restoringBackup).toBe(true);
    await expect(useSplitStore.getState().removeRecord("meal")).rejects.toThrow("Backup restore in progress");
    await expect(restore(imported, passphrase)).rejects.toThrow(
      "Restore already in progress",
    );
    await expect(restoration).resolves.toEqual({ remindersPending: true });
    const restored = useSplitStore.getState();
    expect(restored).toMatchObject({
      restoringBackup: false,
      activeRecordId: null,
      profileSetupCompleted: true,
      records: [],
    });
    expect(restored.settings).toMatchObject({
      language: "pt",
      defaultCurrency: "XYZ",
      pdfDownloadDirectoryUri: "content://destination",
    });
    expect(restored.people[1].archivedAt).toBe(time);
    expect(restored.participantGroups[0].memberPersonIds).toEqual([
      "friend",
      "owner",
    ]);
    expect(readFileSync(fileURLToPath(restored.people[0].photoUri!))).toEqual(
      Buffer.from(png),
    );
    expect(
      readFileSync(fileURLToPath(restored.participantGroups[0].photoUri!)),
    ).toEqual(Buffer.from(png));

    const { getAppDatabase } =
      require("../../storage/database") as typeof import("../../storage/database");
    const db = await getAppDatabase();
    expect(await db.getAllAsync("PRAGMA foreign_key_check")).toEqual([]);
    expect(
      await db.getAllAsync("SELECT * FROM split_person_memberships"),
    ).toHaveLength(2);
    const records =
      require("../../storage/records") as typeof import("../../storage/records");
    const meal = await records.getRecordById("meal");
    expect(meal).toMatchObject({
      status: "completed",
      settlementState: { settledParticipantIds: ["local-friend"] },
      values: { items: fixture().records[0].values.items },
    });
    expect(
      readFileSync(join(installation, meal!.values.invoicePhotoUri!)),
    ).toEqual(Buffer.from(png));
    expect(await records.getRecordById("draft")).toMatchObject({
      status: "draft",
    });
    native.permission.mockResolvedValue({ granted: false });
    const destinationReminders =
      require("./backupReminders") as typeof import("./backupReminders");
    await expect(
      destinationReminders.reconcileBackupReminders("pt"),
    ).resolves.toEqual({ pending: true, changed: false });
    await service.createBackup(passphrase);
    const destinationExport = (await service.listBackups()).entries.find(
      ({ kind }) => kind === "manual",
    )!;
    const pending = await unlock(await service.openBackup(destinationExport));
    expect(
      pending.data.records.find(({ id }) => id === "meal")?.reminders
        .splitReminder,
    ).toEqual(reminder);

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
    await service.deleteBackup(recovery);
    expect(
      (await service.listBackups()).entries.some(
        ({ name }) => name === recovery.name,
      ),
    ).toBe(false);
  }, 30000);

  test("preserves live data if recovery creation, photo staging, or SQL replacement fails", async () => {
    await boot();
    const { saveAppSettings } =
      require("../../storage/settings") as typeof import("../../storage/settings");
    await saveAppSettings({ defaultCurrency: "USD" });
    const backup = format.decodeBackup(encode());
    failingFile = "recovery";
    await expect(
      service.restoreBackup(backup, passphrase),
    ).rejects.toMatchObject({
      code: "recovery",
    });
    expect((await service.listBackups()).entries).toEqual([]);
    failingFile = "group-photos";
    await expect(service.restoreBackup(backup, passphrase)).rejects.toThrow(
      "disk full",
    );
    expect(readdirSync(join(installation, "person-photos"))).toEqual([]);
    failingFile = null;
    failingSql = "INSERT INTO split_records";
    await expect(service.restoreBackup(backup, passphrase)).rejects.toThrow(
      "injected SQL failure",
    );
    expect(readdirSync(join(installation, "person-photos"))).toEqual([]);
    expect(readdirSync(join(installation, "invoice-photos"))).toEqual([]);
    const database = require("../../storage/database") as {
      getAppDatabase: () => Promise<SQLiteDatabase>;
    };
    const { readBackupSource } =
      require("../../storage/backup") as typeof import("../../storage/backup");
    const source = await readBackupSource(await database.getAppDatabase());
    expect(source.settings.defaultCurrency).toBe("USD");
    expect(source.records).toEqual([]);
    expect(source.people).toHaveLength(1);
  }, 30000);

  test("rediscovers the same shared folder after reinstall and keeps existing local history accessible", async () => {
    await boot();
    await service.createBackup(passphrase);
    await expect(service.chooseBackupFolder()).resolves.toBe(
      "Split Bill Backups",
    );
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    await service.createBackup(passphrase);
    writeFileSync(join(externalFolder, "notes.txt"), "unrelated");
    const original = await service.listBackups();
    expect(original.entries.map(({ location }) => location).sort()).toEqual([
      "folder",
      "folder",
      "local",
    ]);
    const saved = original.entries.find(
      ({ kind, location }) => kind === "manual" && location === "folder",
    )!;
    expect(readFileSync(join(externalFolder, saved.name)).length).toBe(
      saved.size,
    );
    folderAccessible = false;
    expect(await service.listBackups()).toMatchObject({
      folderUnavailable: true,
      entries: [expect.objectContaining({ location: "local" })],
    });
    await expect(service.createBackup(passphrase)).rejects.toThrow(
      "Folder access was revoked",
    );
    folderAccessible = true;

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
    await service.exportBackup(saved);
    expect(native.share).toHaveBeenCalledWith(
      expect.stringContaining(saved.name),
      expect.any(Object),
    );
    const [sharedUri] = native.share.mock.calls[0];
    expect(readFileSync(fileURLToPath(sharedUri))).toEqual(
      readFileSync(join(externalFolder, saved.name)),
    );
    await service.useLocalBackupStorage();
    expect((await service.listBackups()).entries).toEqual([]);
    expect(existsSync(join(externalFolder, saved.name))).toBe(true);
    await service.chooseBackupFolder();
    await service.deleteBackup(saved);
    expect(existsSync(join(externalFolder, saved.name))).toBe(false);
    expect(existsSync(join(externalFolder, "notes.txt"))).toBe(true);
  }, 30000);

  test("validates versions, checksums, photo completeness, relationships and picker cancellation", async () => {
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
    const originalPhoto = entries["photos/1.png"];
    originalPhoto[originalPhoto.length - 1] ^= 1;
    expect(() => format.decodeBackup(zipSync(entries, { level: 0 }))).toThrow("invalid");
    delete entries["photos/1.png"];
    expect(() => format.decodeBackup(zipSync(entries, { level: 0 }))).toThrow("invalid");
    expect(() =>
      format.decodeBackup(zipSync({ ...entries, "../escape": png }, { level: 0 })),
    ).toThrow("invalid");
    const data = fixture();
    data.participantGroups[0].memberPersonIds.push("missing");
    expect(() => encode(data)).toThrow("invalid");
    native.pick.mockResolvedValue({ canceled: true, assets: null });
    await expect(service.pickBackup()).resolves.toBeNull();
  });

  test("requires protection to export a legacy backup and rejects tampered ciphertext", async () => {
    const name = "split-bill-manual-1773649800000-legacy.splitbill";
    const original = encode();
    const historyDirectory = join(installation, "backups");
    mkdirSync(historyDirectory);
    const originalPath = join(historyDirectory, name);
    writeFileSync(originalPath, original);
    const [backup] = (await service.listBackups()).entries;
    expect(await service.openBackup(backup)).toMatchObject({
      protection: "legacy",
    });
    await expect(service.exportBackup(backup)).rejects.toMatchObject({
      code: "passphraseRequired",
    });
    expect(native.share).not.toHaveBeenCalled();

    await service.exportBackup(backup, passphrase);
    const exportedPath = fileURLToPath(native.share.mock.calls[0][0]);
    const encrypted = Uint8Array.from(readFileSync(exportedPath));
    const encryption =
      require("./backupEncryption") as typeof import("./backupEncryption");
    expect(await encryption.decryptBackup(encrypted, passphrase)).toEqual(
      original,
    );
    expect(readFileSync(originalPath)).toEqual(Buffer.from(original));
    await service.exportBackup(backup, passphrase);
    const second = readFileSync(fileURLToPath(native.share.mock.calls[1][0]));
    expect(Buffer.from(encrypted)).not.toEqual(second);

    encrypted[encrypted.length - 1] ^= 1;
    await expect(
      encryption.decryptBackup(encrypted, passphrase),
    ).rejects.toMatchObject({ code: "damaged" });
  }, 30000);

  test.each(["x", " ", "🔒é", passphrase, "x".repeat(1025)])(
    "round-trips an archive with an accepted passphrase",
    async (password) => {
      const encryption =
        require("./backupEncryption") as typeof import("./backupEncryption");
      const original = encode();
      const encrypted = await encryption.encryptBackup(original, password);
      expect(await encryption.decryptBackup(encrypted, password)).toEqual(
        original,
      );
      expect(
        format.decodeBackup(await encryption.decryptBackup(encrypted, password))
          .data,
      ).toEqual(fixture());
    },
    30000,
  );

  test("runs scheduled backups once, retains automatic copies, and preserves manual and recovery backups", async () => {
    await boot();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    const preferences =
      require("./backupPreferences") as typeof import("./backupPreferences");
    await preferences.saveBackupPassphrase(passphrase);
    await preferences.updateBackupPreferences({
      schedule: "daily",
      retention: 3,
    });
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date("2030-01-01T10:00:00Z"));
      await Promise.all([
        service.runAutomaticBackup(),
        service.runAutomaticBackup(),
      ]);
      expect(
        (await service.listBackups()).entries.filter(
          (entry) => entry.kind === "automatic",
        ),
      ).toHaveLength(1);
      for (let day = 2; day <= 4; day++) {
        jest.setSystemTime(new Date(`2030-01-0${day}T10:00:00Z`));
        await service.runAutomaticBackup();
      }
      let history = (await service.listBackups()).entries;
      expect(
        history.filter((entry) => entry.kind === "automatic"),
      ).toHaveLength(3);
      expect(history.some((entry) => entry.kind === "recovery")).toBe(true);
      await service.createBackup(passphrase);
      jest.setSystemTime(new Date("2030-01-04T22:00:00Z"));
      await service.runAutomaticBackup();
      history = (await service.listBackups()).entries;
      expect(
        history.filter((entry) => entry.kind === "automatic"),
      ).toHaveLength(3);
      expect(history.some((entry) => entry.kind === "manual")).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  }, 30000);

  test("applies a lower retention limit only after a new automatic backup succeeds", async () => {
    await boot();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    const preferences =
      require("./backupPreferences") as typeof import("./backupPreferences");
    await preferences.saveBackupPassphrase(passphrase);
    await preferences.updateBackupPreferences({
      schedule: "daily",
      retention: 10,
    });
    jest.useFakeTimers();
    try {
      for (let day = 1; day <= 4; day++) {
        jest.setSystemTime(new Date(`2030-01-0${day}T10:00:00Z`));
        await service.runAutomaticBackup();
      }
      await preferences.updateBackupPreferences({
        retention: 3,
        cleanupPending: false,
      });
      await service.runAutomaticBackup();
      expect(
        (await service.listBackups()).entries.filter(
          (entry) => entry.kind === "automatic",
        ),
      ).toHaveLength(4);
      jest.setSystemTime(new Date("2030-01-05T10:00:00Z"));
      failingFile = "automatic";
      await expect(service.runAutomaticBackup()).rejects.toThrow("disk full");
      expect(
        (await service.listBackups()).entries.filter(
          (entry) => entry.kind === "automatic",
        ),
      ).toHaveLength(4);
      failingFile = null;
      await service.runAutomaticBackup();
      expect(
        (await service.listBackups()).entries.filter(
          (entry) => entry.kind === "automatic",
        ),
      ).toHaveLength(3);
    } finally {
      jest.useRealTimers();
    }
  }, 30000);

  test("calculates daily, weekly, and month-end schedules", () => {
    const january = new Date(2030, 0, 31, 12).toISOString();
    expect(
      service.isAutomaticBackupDue(
        "daily",
        january,
        new Date(2030, 1, 1, 11, 59).getTime(),
      ),
    ).toBe(false);
    expect(
      service.isAutomaticBackupDue(
        "daily",
        january,
        new Date(2030, 1, 1, 12).getTime(),
      ),
    ).toBe(true);
    expect(
      service.isAutomaticBackupDue(
        "weekly",
        january,
        new Date(2030, 1, 7, 12).getTime(),
      ),
    ).toBe(true);
    expect(
      service.isAutomaticBackupDue(
        "monthly",
        january,
        new Date(2030, 1, 28, 12).getTime(),
      ),
    ).toBe(true);
    expect(service.isAutomaticBackupDue("monthly", null, Date.now())).toBe(
      true,
    );
  });

  test("keeps a failed automatic backup due when the selected folder is inaccessible", async () => {
    await boot();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    const preferences =
      require("./backupPreferences") as typeof import("./backupPreferences");
    await preferences.saveBackupPassphrase(passphrase);
    await preferences.updateBackupPreferences({ schedule: "weekly" });
    await service.chooseBackupFolder();
    folderAccessible = false;
    await expect(service.runAutomaticBackup()).rejects.toThrow();
    expect((await preferences.readBackupPreferences()).lastError).toBe(true);
    expect(
      (await service.listBackups()).entries.filter(
        (entry) => entry.kind === "automatic",
      ),
    ).toHaveLength(0);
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
    scheduledVisible = true;
    await expect(reminders.reconcileBackupReminders("en")).resolves.toEqual({ pending: false, changed: true });
  }, 30000);

  test("reports a saved reminder even if removing its job fails", async () => {
    await boot();
    await service.restoreBackup(format.decodeBackup(encode()), passphrase);
    native.permission.mockResolvedValue({ granted: true });
    const reminders = require("./backupReminders") as typeof import("./backupReminders");
    failingSql = "DELETE FROM backup_reminder_jobs WHERE id";
    await expect(reminders.reconcileBackupReminders("en")).resolves.toEqual({ pending: true, changed: true });
    failingSql = null;
    await expect(reminders.reconcileBackupReminders("en")).resolves.toEqual({ pending: false, changed: true });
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

  test("detects corruption before asking for a passphrase", async () => {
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
