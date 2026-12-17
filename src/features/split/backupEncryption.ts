import {
  CryptoDigestAlgorithm,
  digest,
  getRandomBytesAsync,
} from "expo-crypto";

import { nativeCrypto } from "./backupCryptoNative";
import { BackupError, MAX_BACKUP_BYTES } from "./backupFormat";

// V1: 8-byte magic, version byte, 7 reserved bytes, 16-byte salt, 12-byte nonce,
// followed by AES-256-GCM ciphertext, its 16-byte tag, and a SHA-256 checksum. The native bridge
// derives the key with 600,000 rounds of PBKDF2-HMAC-SHA256.
const magic = Uint8Array.of(83, 66, 75, 67, 82, 89, 80, 84); // SBKCRYPT
const version = 1;
const saltOffset = 16;
const nonceOffset = saltOffset + 16;
const headerBytes = nonceOffset + 12;
const tagBytes = 16;
const checksumBytes = 32;
export function isValidBackupPassphrase(passphrase: string) {
  return passphrase.length > 0;
}

export function isEncryptedBackup(bytes: Uint8Array) {
  return magic.every((byte, index) => bytes[index] === byte);
}

export function checkEncryptedBackup(prefix: Uint8Array, size = prefix.length) {
  if (size > MAX_BACKUP_BYTES) throw new BackupError("tooLarge");
  if (!isEncryptedBackup(prefix) || prefix.length <= magic.length)
    throw new BackupError("invalid");
  if (prefix[magic.length] !== version) throw new BackupError("version");
  if (size <= headerBytes + tagBytes + checksumBytes)
    throw new BackupError("invalid");
}

export async function validateEncryptedBackup(bytes: Uint8Array) {
  checkEncryptedBackup(bytes);
  const content = bytes.subarray(0, bytes.length - checksumBytes);
  const expected = new Uint8Array(
    await digest(
      CryptoDigestAlgorithm.SHA256,
      content as Uint8Array<ArrayBuffer>,
    ),
  );
  const actual = bytes.subarray(content.length);
  if (!expected.every((byte, index) => byte === actual[index]))
    throw new BackupError("damaged");
}

export async function encryptBackup(archive: Uint8Array, passphrase: string) {
  if (!isValidBackupPassphrase(passphrase))
    throw new BackupError("weakPassphrase");
  const size = headerBytes + archive.length + tagBytes + checksumBytes;
  if (size > MAX_BACKUP_BYTES) throw new BackupError("tooLarge");
  if (!nativeCrypto) throw new Error("Backup cryptography is unavailable");
  const header = new Uint8Array(headerBytes);
  header.set(magic);
  header[magic.length] = version;
  header.set(await getRandomBytesAsync(headerBytes - saltOffset), saltOffset);
  const ciphertext = await nativeCrypto.encryptArchive(
    archive,
    passphrase.normalize("NFC"),
    header,
  );
  const result = new Uint8Array(size);
  result.set(header);
  result.set(ciphertext, headerBytes);
  const checksum = await digest(
    CryptoDigestAlgorithm.SHA256,
    result.subarray(0, size - checksumBytes),
  );
  result.set(new Uint8Array(checksum), size - checksumBytes);
  return result;
}

export async function decryptBackup(bytes: Uint8Array, passphrase: string) {
  await validateEncryptedBackup(bytes);
  if (!nativeCrypto) throw new Error("Backup cryptography is unavailable");
  const normalized = passphrase.normalize("NFC");
  if (!normalized) throw new BackupError("unlockFailed");
  try {
    return await nativeCrypto.decryptArchive(
      bytes.subarray(headerBytes, bytes.length - checksumBytes),
      normalized,
      bytes.subarray(0, headerBytes),
    );
  } catch (cause) {
    throw new BackupError("unlockFailed", { cause });
  }
}
