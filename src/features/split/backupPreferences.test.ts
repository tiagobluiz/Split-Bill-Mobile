import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import {
  readBackupPassphrase,
  saveBackupPassphrase,
} from "./backupPreferences";

const original = "🔒é ".repeat(900);

it("round-trips Unicode across secure storage chunks", async () => {
  await saveBackupPassphrase(original);
  expect(await readBackupPassphrase()).toBe(original);
});

it("retains the working passphrase if its replacement fails", async () => {
  await saveBackupPassphrase(original);
  const write = jest
    .spyOn(SecureStore, "setItemAsync")
    .mockRejectedValueOnce(new Error("storage unavailable"));
  try {
    await expect(saveBackupPassphrase("replacement")).rejects.toThrow(
      "storage unavailable",
    );
  } finally {
    write.mockRestore();
  }
  expect(await readBackupPassphrase()).toBe(original);
});

it("replaces a multi-part passphrase with a shorter value", async () => {
  await saveBackupPassphrase(original);
  await saveBackupPassphrase("replacement");
  expect(await readBackupPassphrase()).toBe("replacement");
});

it("ignores secure values left behind after local storage is erased", async () => {
  await saveBackupPassphrase(original);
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
