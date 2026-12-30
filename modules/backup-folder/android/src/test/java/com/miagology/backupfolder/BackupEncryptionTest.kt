package com.miagology.backupfolder

import java.util.Base64
import javax.crypto.Cipher
import org.junit.Assert.assertArrayEquals
import org.junit.Test

class BackupEncryptionTest {
  // Independent Node crypto fixture for the V1 bridge, with a non-ASCII passphrase.
  private val header = "SBKCRYPT".toByteArray() + byteArrayOf(1, 0, 0, 0, 0, 0, 0, 0) +
    ByteArray(28) { (it + 1).toByte() }
  private val plaintext = "Portable archive".toByteArray()
  private val passphrase = "passé🔒"
  private val sealedBytes = Base64.getDecoder().decode("M0muzDZMMa1Af3TwF4R/vQVbpeukIdBjsY9Yr9iZngU=")

  @Test fun opensPortableArchive() {
    val actual = BackupEncryption.process(Cipher.DECRYPT_MODE, sealedBytes, passphrase, header)
    assertArrayEquals(plaintext, actual)
  }

  @Test fun emitsPortableArchive() {
    val actual = BackupEncryption.process(Cipher.ENCRYPT_MODE, plaintext, passphrase, header)
    assertArrayEquals(sealedBytes, actual)
  }
}
