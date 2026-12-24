import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

export type BackupSchedule = "off" | "daily" | "weekly" | "monthly";
export type BackupRetention = 3 | 5 | 10 | "unlimited";
export type BackupPreferences = {
  schedule: BackupSchedule;
  retention: BackupRetention;
  lastSuccess: string | null;
  lastError: boolean;
  cleanupPending: boolean;
  automaticNames: string[];
  automaticRevisions: Record<string, { identity: string; modifiedAt: number; size: number }>;
};

const preferencesKey = "@split-bill/backup-preferences";
const passphraseKey = "split-bill-backup-passphrase";
const installationKey = "split-bill-backup-installation";
const secureOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
const defaults: BackupPreferences = {
  schedule: "off",
  retention: 5,
  lastSuccess: null,
  lastError: false,
  cleanupPending: false,
  automaticNames: [],
  automaticRevisions: {},
};
const listeners = new Set<() => void>();
let writes: Promise<unknown> = Promise.resolve();
let installation: Promise<void> | null = null;

function ensureLocalInstallation(): Promise<void> {
  if (!installation) {
    installation = (async () => {
      const local = await AsyncStorage.getItem(installationKey);
      const secure = await SecureStore.getItemAsync(
        installationKey,
        secureOptions,
      );
      if (local && local === secure) return;
      const previousSettings = await AsyncStorage.getItem(preferencesKey);
      let wasEnabled = false;
      if (local && previousSettings) {
        try {
          const parsed = JSON.parse(
            previousSettings,
          ) as Partial<BackupPreferences>;
          wasEnabled =
            parsed.schedule !== undefined && parsed.schedule !== "off";
        } catch {
          wasEnabled = true;
        }
      }
      await AsyncStorage.removeItem(preferencesKey);
      await AsyncStorage.removeItem(passphraseKey);
      if (wasEnabled) {
        await AsyncStorage.setItem(
          preferencesKey,
          JSON.stringify({ ...defaults, lastError: true }),
        );
      }
      const marker = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      await SecureStore.setItemAsync(installationKey, marker, secureOptions);
      await AsyncStorage.setItem(installationKey, marker);
    })().catch((error) => {
      installation = null;
      throw error;
    });
  }
  return installation;
}

export function subscribeBackupPreferences(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function readBackupPreferences(): Promise<BackupPreferences> {
  await ensureLocalInstallation();
  const value = await AsyncStorage.getItem(preferencesKey);
  if (!value) return { ...defaults };
  const parsed = JSON.parse(value) as Partial<BackupPreferences>;
  return {
    schedule: ["off", "daily", "weekly", "monthly"].includes(
      parsed.schedule ?? "",
    )
      ? parsed.schedule!
      : "off",
    retention: [3, 5, 10, "unlimited"].includes(parsed.retention ?? 0)
      ? parsed.retention!
      : 5,
    lastSuccess:
      typeof parsed.lastSuccess === "string" &&
      Number.isFinite(Date.parse(parsed.lastSuccess))
        ? parsed.lastSuccess
        : null,
    lastError: parsed.lastError === true,
    cleanupPending: parsed.cleanupPending === true,
    automaticNames: Array.isArray(parsed.automaticNames)
      ? parsed.automaticNames.filter((name): name is string => typeof name === "string")
      : [],
    automaticRevisions: parsed.automaticRevisions && typeof parsed.automaticRevisions === "object" && !Array.isArray(parsed.automaticRevisions)
      ? parsed.automaticRevisions : {},
  };
}

export function updateBackupPreferences(change: Partial<BackupPreferences>) {
  const pending = writes
    .catch(() => undefined)
    .then(async () => {
      const next = { ...(await readBackupPreferences()), ...change };
      await AsyncStorage.setItem(preferencesKey, JSON.stringify(next));
      listeners.forEach((listener) => listener());
      return next;
    });
  writes = pending;
  return pending;
}

type SecretPointer = { id: string; count: number };

let secretQueue: Promise<unknown> = Promise.resolve();
function serializeSecret<T>(operation: () => Promise<T>): Promise<T> {
  const pending = secretQueue.catch(() => undefined).then(operation);
  secretQueue = pending.catch(() => undefined);
  return pending;
}

async function readPointer(): Promise<SecretPointer | null> {
  await ensureLocalInstallation();
  // The pointer is installation-local. iOS Keychain values can survive an uninstall.
  const raw = await AsyncStorage.getItem(passphraseKey);
  if (!raw) return null;
  const pointer = JSON.parse(raw) as SecretPointer;
  if (
    !/^[a-z0-9-]+$/.test(pointer.id) ||
    !Number.isSafeInteger(pointer.count) ||
    pointer.count < 1
  )
    throw new Error("Backup passphrase is unavailable");
  return pointer;
}

export function readBackupPassphrase(): Promise<string | null> {
  return serializeSecret(async () => {
    const pointer = await readPointer();
    if (!pointer) return null;
    const chunks: string[] = [];
    for (let i = 0; i < pointer.count; i++) {
      const chunk = await SecureStore.getItemAsync(
        `${passphraseKey}-${pointer.id}-${i}`,
        secureOptions,
      );
      if (chunk === null) throw new Error("Backup passphrase is unavailable");
      chunks.push(chunk);
    }
    return chunks.join("");
  });
}

export function saveBackupPassphrase(passphrase: string) {
  return serializeSecret(async () => {
    if (!passphrase.length) throw new Error("Backup passphrase is required");
    const previous = await readPointer();
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const characters = Array.from(passphrase);
    const chunks: string[] = [];
    for (let i = 0; i < characters.length; i += 200)
      chunks.push(characters.slice(i, i + 200).join(""));
    try {
      for (let i = 0; i < chunks.length; i++)
        await SecureStore.setItemAsync(
          `${passphraseKey}-${id}-${i}`,
          chunks[i],
          secureOptions,
        );
      await AsyncStorage.setItem(
        passphraseKey,
        JSON.stringify({ id, count: chunks.length }),
      );
    } catch (error) {
      await Promise.allSettled(
        chunks.map((_, i) =>
          SecureStore.deleteItemAsync(
            `${passphraseKey}-${id}-${i}`,
            secureOptions,
          ),
        ),
      );
      throw error;
    }
    if (previous)
      await Promise.allSettled(
        Array.from({ length: previous.count }, (_, i) =>
          SecureStore.deleteItemAsync(
            `${passphraseKey}-${previous.id}-${i}`,
            secureOptions,
          ),
        ),
      );
    listeners.forEach((listener) => listener());
  });
}
