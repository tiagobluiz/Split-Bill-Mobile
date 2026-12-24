import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import {
  readBackupPassphrase,
  saveBackupPassphrase,
} from "./backupPreferences";

test("stores and replaces long Unicode passphrases without losing a working value on failure", async () => {
  const original = "🔒é ".repeat(900);
  await saveBackupPassphrase(original);
  expect(await readBackupPassphrase()).toBe(original);
  const write = jest
    .spyOn(SecureStore, "setItemAsync")
    .mockRejectedValueOnce(new Error("storage unavailable"));
  await expect(saveBackupPassphrase("replacement")).rejects.toThrow(
    "storage unavailable",
  );
  write.mockRestore();
  expect(await readBackupPassphrase()).toBe(original);
  await saveBackupPassphrase("replacement");
  expect(await readBackupPassphrase()).toBe("replacement");
  await AsyncStorage.clear();
  expect(await readBackupPassphrase()).toBeNull();
});

test("disables restored device-local settings when the secure installation marker is missing", async () => {
  const storage = AsyncStorage;
  const secure = SecureStore as typeof SecureStore & { __reset(): void };
  jest.resetModules();
  jest.doMock("@react-native-async-storage/async-storage", () => ({
    __esModule: true,
    default: storage,
  }));
  jest.doMock("expo-secure-store", () => secure);
  let preferences =
    require("./backupPreferences") as typeof import("./backupPreferences");
  await preferences.saveBackupPassphrase("original");
  await preferences.updateBackupPreferences({
    schedule: "weekly",
    retention: 3,
  });
  secure.__reset();
  jest.resetModules();
  preferences =
    require("./backupPreferences") as typeof import("./backupPreferences");
  expect(await preferences.readBackupPreferences()).toMatchObject({
    schedule: "off",
    retention: 5,
    lastError: true,
  });
  expect(await preferences.readBackupPassphrase()).toBeNull();
});
