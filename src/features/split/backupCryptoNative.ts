import { requireOptionalNativeModule } from "expo-modules-core";

type BackupCryptoModule = {
  encryptArchive(
    archive: Uint8Array,
    passphrase: string,
    header: Uint8Array,
  ): Promise<Uint8Array>;
  decryptArchive(
    ciphertext: Uint8Array,
    passphrase: string,
    header: Uint8Array,
  ): Promise<Uint8Array>;
};

export const nativeCrypto =
  requireOptionalNativeModule<BackupCryptoModule>("BackupFolder");
