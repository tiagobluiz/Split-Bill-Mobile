package com.miagology.backupfolder

import android.os.Build
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

internal object BackupEncryption {
  private const val iterations = 600_000

  fun process(mode: Int, bytes: ByteArray, passphrase: String, header: ByteArray): ByteArray {
    require(header.size == 44)
    val key = deriveKey(passphrase, header.copyOfRange(16, 32))
    return try {
      Cipher.getInstance("AES/GCM/NoPadding").run {
        init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(128, header.copyOfRange(32, 44)))
        updateAAD(header)
        doFinal(bytes)
      }
    } finally {
      key.fill(0)
    }
  }

  private fun deriveKey(passphrase: String, salt: ByteArray): ByteArray {
    if (Build.VERSION.SDK_INT < 26) return deriveLegacyAndroidKey(passphrase, salt)
    val password = passphrase.toCharArray()
    val spec = PBEKeySpec(password, salt, iterations, 256)
    password.fill('\u0000')
    return try {
      SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
    } finally {
      spec.clearPassword()
    }
  }

  // Android 24 and 25 provide HMAC-SHA256 but lack the PBKDF2 factory.
  // A 32-byte key is exactly one PBKDF2 block with this MAC.
  private fun deriveLegacyAndroidKey(passphrase: String, salt: ByteArray): ByteArray {
    val password = passphrase.toByteArray(Charsets.UTF_8)
    val mac = Mac.getInstance("HmacSHA256")
    try {
      mac.init(SecretKeySpec(password, "HmacSHA256"))
    } finally {
      password.fill(0)
    }
    val block = mac.doFinal(salt + byteArrayOf(0, 0, 0, 1))
    val key = block.copyOf()
    try {
      repeat(iterations - 1) {
        mac.update(block)
        mac.doFinal(block, 0)
        for (index in key.indices) key[index] = (key[index].toInt() xor block[index].toInt()).toByte()
      }
      return key
    } finally {
      block.fill(0)
    }
  }
}
