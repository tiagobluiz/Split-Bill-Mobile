import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator } from "expo-image-manipulator";
import * as Sharing from "expo-sharing";
import { CryptoDigestAlgorithm, digest } from "expo-crypto";
import { protectBackupPhotos } from "./backupPhotoReads";

import { createId } from "../../domain";
import {
  getInvoicePhotoRelativePath,
  resolveInvoicePhotoUri,
} from "../../lib/invoicePhotoPaths";
import { readBackupSource, replaceBackupData } from "../../storage/backup";
import { withNonRetryingDatabaseTransaction } from "../../storage/database";
import { readAppSettings } from "../../storage/settings";
import { backupFolder } from "./backupFolder";
import { getReminderDebtorIds } from "./reminderDebtors";
import {
  readBackupPassphrase,
  readBackupPreferences,
  updateBackupPreferences,
} from "./backupPreferences";
import {
  validateEncryptedBackup,
  decryptBackup,
  encryptBackup,
  isEncryptedBackup,
} from "./backupEncryption";
import {
  BackupError,
  decodeBackup,
  encodeBackup,
  MAX_BACKUP_BYTES,
  photoExtension,
  type BackupData,
  type BackupKind,
  type ParsedBackup,
} from "./backupFormat";
import {
  portableReminderState,
  queueRestoredReminders,
  readPendingBackupReminders,
} from "./backupReminders";

const backupName =
  /^split-bill-(manual|automatic|recovery)-(\d{13})-[A-Za-z0-9-]+\.splitbill$/;
const ownedPhotoPath =
  /\/(invoice-photos|person-photos|group-photos)\/([A-Za-z0-9][A-Za-z0-9._-]*)$/;
type PhotoDirectory = "invoice-photos" | "person-photos" | "group-photos";
type BackupSource = Awaited<ReturnType<typeof readBackupSource>>;
export type BackupEntry = {
  name: string;
  createdAt: string;
  size: number | null;
  kind: BackupKind;
  location: "local" | "folder";
  revision?: { identity: string; modifiedAt: number; size: number };
};

function historyDirectory() {
  return new Directory(Paths.document, "backups");
}

function historyFile(name: string) {
  if (!backupName.test(name)) throw new BackupError("invalid");
  return new File(historyDirectory(), name);
}

function localBackups() {
  const directory = historyDirectory();
  if (!directory.exists) return [];
  return directory
    .list()
    .flatMap((file) =>
      file instanceof File ? backupEntry(file.name, file.size, "local") : [],
    );
}

function backupEntry(
  name: string,
  size: number | null,
  location: BackupEntry["location"],
): BackupEntry[] {
  const match = backupName.exec(name);
  if (!match) return [];
  return [
    {
      name,
      size,
      location,
      kind: match[1] as BackupKind,
      createdAt: new Date(Number(match[2])).toISOString(),
    },
  ];
}

export async function listBackups() {
  const folder = (await backupFolder?.currentName()) ?? null;
  const entries = localBackups();
  let folderUnavailable = false;
  if (folder && backupFolder) {
    try {
      entries.push(
        ...(await backupFolder.list()).flatMap(({ name, size, identity, modifiedAt }) =>
          backupEntry(name, size ?? null, "folder").map((entry) => ({
            ...entry,
            revision: typeof identity === "string" && typeof modifiedAt === "number" && typeof size === "number"
              ? { identity, modifiedAt, size }
              : undefined,
          })),
        ),
      );
    } catch {
      folderUnavailable = true;
    }
  }
  entries.sort(
    (a, b) =>
      b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name),
  );
  return { entries, folder, folderUnavailable };
}

export async function chooseBackupFolder() {
  return serializeBackup(async () => {
    if (!backupFolder) throw new Error("Folder picker is unavailable");
    return backupFolder.choose();
  });
}

export async function useLocalBackupStorage() {
  await serializeBackup(async () => {
    await backupFolder?.clear();
  });
}

function removeFile(file: File) {
  try {
    if (file.exists) file.delete();
  } catch {
    /* Cleanup can be retried by the OS or a later restore. */
  }
}

async function savePackage(
  backup: Parameters<typeof encodeBackup>[0],
  passphrase: string,
) {
  const archive = encodeBackup(backup);
  const bytes = await encryptBackup(archive, passphrase).finally(() =>
    archive.fill(0),
  );
  const timestamp = String(Date.parse(backup.createdAt)).padStart(13, "0");
  const name = `split-bill-${backup.kind}-${timestamp}-${createId()}.splitbill`;
  const folder = backupFolder;
  if (folder && (await folder.currentName())) {
    const saved = await withCacheFile(name, async (file) => {
      file.create();
      file.write(bytes);
      if (file.size !== bytes.length)
        throw new Error("Incomplete backup write");
      return folder.save(name, file.uri, MAX_BACKUP_BYTES);
    });
    const revision = saved?.identity && typeof saved.modifiedAt === "number" && saved.size === bytes.length
      ? { identity: saved.identity, modifiedAt: saved.modifiedAt, size: saved.size }
      : undefined;
    return { name: `folder:${name}`, revision };
  }
  const directory = historyDirectory();
  directory.create({ idempotent: true, intermediates: true });
  const pending = new File(directory, `${name}.partial`);
  try {
    pending.create();
    pending.write(bytes);
    if (pending.size !== bytes.length)
      throw new Error("Incomplete backup write");
    pending.move(historyFile(name));
    return { name: `local:${name}`, revision: undefined };
  } catch (error) {
    removeFile(pending);
    throw error;
  }
}

async function withCacheFile<T>(
  name: string,
  operation: (file: File) => Promise<T>,
) {
  const directory = new Directory(Paths.cache, `backup-${createId()}`);
  directory.create({ intermediates: true });
  try {
    return await operation(new File(directory, name));
  } finally {
    try {
      directory.delete();
    } catch {
      /* The system can clean the cache later. */
    }
  }
}

function localPhotoUri(uri: string, directory: PhotoDirectory) {
  const match = uri.startsWith("file://") && ownedPhotoPath.exec(uri);
  if (match && match[1] === directory)
    return new File(Paths.document, directory, match[2]).uri;
  return directory === "invoice-photos"
    ? (resolveInvoicePhotoUri(uri, Paths.document.uri) ?? uri)
    : uri;
}

async function readPhoto(uri: string, remainingBytes: number) {
  if (uri.startsWith("data:image/")) {
    const encoded = /^data:image\/[^;]+;base64,([A-Za-z0-9+/=]+)$/.exec(
      uri,
    )?.[1];
    if (!encoded) throw new BackupError("missingPhoto");
    const padding = encoded.endsWith("==") ? 2 : Number(encoded.endsWith("="));
    if ((encoded.length * 3) / 4 - padding > remainingBytes)
      throw new BackupError("tooLarge");
    return Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
  }
  if (!uri.startsWith("file://") && !uri.startsWith("content://"))
    throw new BackupError("missingPhoto");
  const file = new File(uri);
  if (file.size > remainingBytes) throw new BackupError("tooLarge");
  return file.bytes().catch((cause) => {
    throw new BackupError("missingPhoto", { cause });
  });
}

async function packageSource(
  source: BackupSource,
  kind: BackupKind,
  pendingReminders: Awaited<ReturnType<typeof readPendingBackupReminders>>,
) {
  const photos = new Map<string, Uint8Array>();
  const photoIndex = new Map<string, string[]>();
  const paths = new Map<string, string>();
  let photoBytes = 0;
  const attach = async (
    uri: string | null | undefined,
    directory: PhotoDirectory,
  ) => {
    if (!uri) return uri;
    const resolved = localPhotoUri(uri, directory);
    const previous = paths.get(resolved);
    if (previous) return previous;
    const bytes = await readPhoto(resolved, MAX_BACKUP_BYTES);
    const fingerprint = new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, bytes as Uint8Array<ArrayBuffer>)).join(",");
    const candidates = photoIndex.get(fingerprint) ?? [];
    for (const path of candidates) {
      const saved = photos.get(path)!;
      if (saved.length === bytes.length && saved.every((value, index) => value === bytes[index])) {
        paths.set(resolved, path);
        return path;
      }
    }
    photoBytes += bytes.length;
    if (photoBytes > MAX_BACKUP_BYTES) throw new BackupError("tooLarge");
    const extension = photoExtension(bytes);
    if (!extension) throw new BackupError("missingPhoto");
    await checkPhoto(resolved, "missingPhoto");
    const path = `photos/${photos.size + 1}.${extension}`;
    paths.set(resolved, path);
    photos.set(path, bytes);
    candidates.push(path);
    photoIndex.set(fingerprint, candidates);
    return path;
  };
  const people = [];
  const participantGroups = [];
  const records = [];
  for (const person of source.people)
    people.push({
      ...person,
      photoUri: await attach(person.photoUri, "person-photos"),
    });
  for (const group of source.participantGroups)
    participantGroups.push({
      ...group,
      photoUri: await attach(group.photoUri, "group-photos"),
    });
  for (const { reminderState, ...record } of source.records) {
    const active = portableReminderState(reminderState);
    const pending = pendingReminders.get(record.id);
    const debtReminders = {
      ...pending?.participantDebtReminders,
      ...active.participantDebtReminders,
    };
    const debtors = new Set(getReminderDebtorIds(record.values));
    const settled = new Set(record.settlementState?.settledParticipantIds ?? []);
    records.push({
      ...record,
      reminders: {
        splitReminder: active.splitReminder ?? pending?.splitReminder,
        participantDebtReminders: Object.fromEntries(
          record.values.participants.flatMap(({ id }) =>
            debtReminders[id] && debtors.has(id) && !settled.has(id) ? [[id, debtReminders[id]]] : [],
          ),
        ),
      },
      values: {
        ...record.values,
        invoicePhotoUri: await attach(
          record.values.invoicePhotoUri,
          "invoice-photos",
        ),
      },
    });
  }
  return {
    data: { ...source, people, participantGroups, records },
    photos,
    createdAt: new Date().toISOString(),
    kind,
  };
}

async function writeBackup(passphrase: string, kind: "manual" | "automatic") {
  const { archive } = await capturePackage(kind);
  return savePackage(archive, passphrase);
}

function capturePackage(kind: BackupKind, cutoff = Date.now()) {
  return protectBackupPhotos(async () => {
    const snapshot = await captureBackupSource(cutoff);
    const archive = await packageSource(snapshot.source, kind, snapshot.reminders);
    return { snapshot, archive };
  });
}

function captureBackupSource(cutoff = Date.now()) {
  return withNonRetryingDatabaseTransaction(async (db) => ({
    source: await readBackupSource(db),
    reminders: await readPendingBackupReminders(db, cutoff),
  }));
}

function sameSnapshot(a: Awaited<ReturnType<typeof captureBackupSource>>, b: Awaited<ReturnType<typeof captureBackupSource>>) {
  return JSON.stringify(a.source) === JSON.stringify(b.source) &&
    JSON.stringify([...a.reminders]) === JSON.stringify([...b.reminders]);
}

let backupQueue: Promise<unknown> = Promise.resolve();
function serializeBackup<T>(operation: () => Promise<T>): Promise<T> {
  const pending = backupQueue.catch(() => undefined).then(operation);
  backupQueue = pending.catch(() => undefined);
  return pending;
}

export function createBackup(passphrase: string) {
  return serializeBackup(async () => {
    await writeBackup(passphrase, "manual");
    await updateBackupPreferences({
      lastSuccess: new Date().toISOString(),
      lastError: false,
    });
  });
}

export function isAutomaticBackupDue(
  schedule: "daily" | "weekly" | "monthly",
  lastSuccess: string | null,
  now: number,
) {
  if (!lastSuccess) return true;
  const due = new Date(lastSuccess);
  if (schedule === "monthly") {
    const day = due.getDate();
    due.setDate(1);
    due.setMonth(due.getMonth() + 1);
    const lastDay = new Date(
      due.getFullYear(),
      due.getMonth() + 1,
      0,
    ).getDate();
    due.setDate(Math.min(day, lastDay));
  } else due.setDate(due.getDate() + (schedule === "daily" ? 1 : 7));
  return now >= due.getTime();
}

async function cleanAutomaticBackups() {
  const preferences = await readBackupPreferences();
  if (!preferences.cleanupPending) return;
  if (preferences.retention !== "unlimited") {
    const history = await listBackups();
    if (history.folderUnavailable)
      throw new Error("Backup folder is unavailable");
    const owned = new Set(preferences.automaticNames);
    const revisions = { ...preferences.automaticRevisions };
    let retained = 0;
    for (const entry of history.entries) {
      if (entry.kind !== "automatic") continue;
      const key = `${entry.location}:${entry.name}`;
      if (!owned.has(key)) continue;
      const expected = revisions[key];
      const matches = entry.location === "local" || (entry.revision && expected &&
        entry.revision.identity === expected.identity &&
        entry.revision.modifiedAt === expected.modifiedAt &&
        entry.revision.size === expected.size);
      // A replacement belongs to the folder owner, even if it kept the old name.
      if (matches && retained++ < preferences.retention) continue;
      if (matches) await deleteBackup(entry);
      owned.delete(key);
      delete revisions[key];
    }
    await updateBackupPreferences({ automaticNames: [...owned], automaticRevisions: revisions });
  }
  await updateBackupPreferences({ cleanupPending: false, lastError: false });
}

export function runAutomaticBackup() {
  return serializeBackup(async () => {
    const settings = await readBackupPreferences();
    if (settings.schedule === "off") return;
    try {
      // A refused deletion must never prevent the next due recovery point.
      if (!isAutomaticBackupDue(settings.schedule, settings.lastSuccess, Date.now())) {
        await cleanAutomaticBackups();
        return;
      }
      const history = await listBackups();
      if (history.folderUnavailable)
        throw new Error("Backup folder is unavailable");
      const passphrase = await readBackupPassphrase();
      if (!passphrase) throw new Error("Backup passphrase is unavailable");
      const { name, revision } = await writeBackup(passphrase, "automatic");
      const current = await readBackupPreferences();
      await updateBackupPreferences({
        lastSuccess: new Date().toISOString(),
        lastError: false,
        cleanupPending: true,
        automaticNames: [...current.automaticNames, name],
        automaticRevisions: { ...current.automaticRevisions, ...(revision ? { [name]: revision } : {}) },
      });
      await cleanAutomaticBackups();
    } catch (error) {
      await updateBackupPreferences({ lastError: true }).catch(() => undefined);
      throw error;
    }
  });
}

async function readBackupBytes(file: File) {
  if (file.size > MAX_BACKUP_BYTES) throw new BackupError("tooLarge");
  const bytes = await file.bytes();
  if (bytes.length > MAX_BACKUP_BYTES) throw new BackupError("tooLarge");
  return bytes;
}

export type BackupDocument =
  | { protection: "legacy"; backup: ParsedBackup }
  | {
      protection: "encrypted";
      unlock(passphrase: string): Promise<ParsedBackup>;
    };

async function checkPhoto(uri: string, code: "missingPhoto" | "invalid") {
  try {
    const context = ImageManipulator.manipulate(uri);
    try {
      const image = await context.renderAsync();
      image.release();
    } finally {
      context.release();
    }
  } catch (cause) {
    throw new BackupError(code, { cause });
  }
}

async function parseArchive(bytes: Uint8Array) {
  const backup = decodeBackup(bytes);
  // Decode one photo at a time before confirmation, preserving the original bytes.
  for (const [name, photo] of backup.photos) {
    await withCacheFile(name.slice("photos/".length), async (file) => {
      file.create();
      file.write(photo);
      if (file.size !== photo.length) throw new Error("Incomplete photo write");
      await checkPhoto(file.uri, "invalid");
    });
  }
  return backup;
}

async function readPackage(file: File): Promise<BackupDocument> {
  const bytes = await readBackupBytes(file);
  if (!isEncryptedBackup(bytes))
    return { protection: "legacy", backup: await parseArchive(bytes) };
  await validateEncryptedBackup(bytes);
  return {
    protection: "encrypted",
    async unlock(passphrase) {
      const archive = await decryptBackup(bytes, passphrase);
      try {
        return await parseArchive(archive);
      } finally {
        archive.fill(0);
      }
    },
  };
}

export async function pickBackup() {
  const { getDocumentAsync } =
    require("expo-document-picker") as typeof import("expo-document-picker");
  const result = await getDocumentAsync({
    type: "*/*",
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const [asset] = result.assets;
  if (!asset) throw new BackupError("invalid");
  const file = new File(asset.uri);
  try {
    return await readPackage(file);
  } finally {
    if (file.uri.startsWith(Paths.cache.uri.replace(/\/?$/, "/")))
      removeFile(file);
  }
}

async function withHistoryFile<T>(
  entry: BackupEntry,
  operation: (file: File) => Promise<T>,
) {
  if (!backupName.test(entry.name)) throw new BackupError("invalid");
  if (entry.location === "local") return operation(historyFile(entry.name));
  const folder = backupFolder;
  if (!folder) throw new Error("Backup folder is unavailable");
  return withCacheFile(entry.name, async (file) => {
    if (entry.size !== null && entry.size > MAX_BACKUP_BYTES)
      throw new BackupError("tooLarge");
    await folder.copyToCache(entry.name, file.uri, MAX_BACKUP_BYTES);
    return operation(file);
  });
}

export const openBackup = (entry: BackupEntry) =>
  withHistoryFile(entry, readPackage);

export async function deleteBackup(entry: BackupEntry) {
  if (entry.location === "local") historyFile(entry.name).delete();
  else {
    if (!backupFolder || !backupName.test(entry.name))
      throw new BackupError("invalid");
    if (!entry.revision) throw new Error("Backup identity is unavailable");
    const { identity, modifiedAt, size } = entry.revision;
    await backupFolder.delete(entry.name, identity, modifiedAt, size);
  }
}

async function protectForSharing(file: File, passphrase?: string) {
  const bytes = await readBackupBytes(file);
  if (isEncryptedBackup(bytes)) {
    await validateEncryptedBackup(bytes);
    return null;
  }
  try {
    await parseArchive(bytes);
    if (passphrase === undefined) throw new BackupError("passphraseRequired");
    return await encryptBackup(bytes, passphrase);
  } finally {
    bytes.fill(0);
  }
}

export async function exportBackup(entry: BackupEntry, passphrase?: string) {
  if (!(await Sharing.isAvailableAsync())) throw new BackupError("sharing");
  const share = (file: File) =>
    Sharing.shareAsync(file.uri, {
      mimeType: "application/octet-stream",
      UTI: "public.data",
    });
  if (!backupName.test(entry.name)) throw new BackupError("invalid");
  if (entry.size !== null && entry.size > MAX_BACKUP_BYTES)
    throw new BackupError("tooLarge");
  const folder = backupFolder;
  const source = entry.location === "local" ? historyFile(entry.name) : null;
  if (source && !source.exists) throw new BackupError("invalid");
  const encryptedCopy = source && (await protectForSharing(source, passphrase));
  if (source && encryptedCopy === null) {
    await share(source);
    return;
  }
  if (!source && !folder) throw new BackupError("invalid");
  // Android can read the shared file after the chooser returns. Keep encrypted copies in system-managed cache.
  const directory = new Directory(Paths.cache, `backup-share-${createId()}`);
  directory.create({ intermediates: true });
  const file = new File(directory, entry.name);
  try {
    if (!source)
      await folder?.copyToCache(entry.name, file.uri, MAX_BACKUP_BYTES);
    const bytes = source
      ? encryptedCopy
      : await protectForSharing(file, passphrase);
    if (bytes) {
      if (source) file.create();
      file.write(bytes);
      if (file.size !== bytes.length)
        throw new Error("Incomplete backup write");
    }
    await share(file);
  } catch (error) {
    try {
      directory.delete();
    } catch {
      /* The system can clean the cache later. */
    }
    throw error;
  }
}

function stagePhotos(backup: ParsedBackup, staged: File[]): BackupData {
  const paths = new Map<string, string>();
  const place = (
    path: string | null | undefined,
    directory: PhotoDirectory,
  ) => {
    if (!path) return path;
    const key = `${directory}/${path}`;
    const existing = paths.get(key);
    if (existing) return existing;
    const bytes = backup.photos.get(path);
    if (!bytes) throw new BackupError("invalid");
    const extension = path.split(".").pop();
    const folder = new Directory(Paths.document, directory);
    folder.create({ idempotent: true, intermediates: true });
    const filename = `${createId()}.${extension}`;
    const file = new File(folder, filename);
    file.create();
    staged.push(file);
    file.write(bytes);
    if (file.size !== bytes.length) throw new Error("Incomplete photo write");
    const storedUri =
      directory === "invoice-photos"
        ? (getInvoicePhotoRelativePath(file.uri) ?? file.uri)
        : file.uri;
    paths.set(key, storedUri);
    return storedUri;
  };
  const { data } = backup;
  return {
    ...data,
    people: data.people.map((person) => ({
      ...person,
      photoUri: place(person.photoUri, "person-photos"),
    })),
    participantGroups: data.participantGroups.map((group) => ({
      ...group,
      photoUri: place(group.photoUri, "group-photos"),
    })),
    records: data.records.map((record) => ({
      ...record,
      values: {
        ...record.values,
        invoicePhotoUri: place(record.values.invoicePhotoUri, "invoice-photos"),
      },
    })),
  };
}

function removeOldPhotos(source: BackupSource) {
  const removeOwned = (
    uri: string | null | undefined,
    directory: PhotoDirectory,
  ) => {
    if (!uri) return;
    const resolved = localPhotoUri(uri, directory);
    if (
      resolved.startsWith(
        `${Paths.document.uri.replace(/\/?$/, "/")}${directory}/`,
      ) &&
      ownedPhotoPath.test(resolved)
    ) {
      removeFile(new File(resolved));
    }
  };
  for (const person of source.people)
    removeOwned(person.photoUri, "person-photos");
  for (const group of source.participantGroups)
    removeOwned(group.photoUri, "group-photos");
  for (const record of source.records)
    removeOwned(record.values.invoicePhotoUri, "invoice-photos");
}

export function restoreBackup(backup: ParsedBackup, passphrase: string) {
  return serializeBackup(() => restoreBackupSerialized(backup, passphrase));
}

async function restoreBackupSerialized(backup: ParsedBackup, passphrase: string) {
  const staged: File[] = [];
  const cutoff = Date.now();
  const snapshot = await capturePackage("recovery", cutoff)
    .then(async ({ snapshot, archive }) => {
      await savePackage(archive, passphrase);
      return snapshot;
    })
    .catch((cause) => { throw new BackupError("recovery", { cause }); });
  // Verify that the recovery snapshot still matches before replacing data.
  const result = await withNonRetryingDatabaseTransaction(async (db) => {
    const current = { source: await readBackupSource(db), reminders: await readPendingBackupReminders(db, cutoff) };
    if (!sameSnapshot(snapshot, current)) throw new BackupError("recovery");
    const source = current.source;
    const data = stagePhotos(backup, staged);
    await replaceBackupData(db, data);
    await queueRestoredReminders(db, source.records, data);
    const settings = await readAppSettings(db);
    const { ownerPersonId, profileSetupCompleted, people, participantGroups } =
      data;
    return {
      source,
      state: {
        settings,
        ownerPersonId,
        profileSetupCompleted,
        people,
        participantGroups,
      },
    };
  }).catch((error) => {
    staged.forEach(removeFile);
    throw error;
  });
  try {
    removeOldPhotos(result.source);
  } catch {
    /* Photo cleanup must not mask a committed restore. */
  }
  return result.state;
}
