package com.miagology.backupfolder

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FolderOwnershipTest {
  private val packageName = "com.miagology.splitbill"

  @Test fun detectsAppDirectoriesOnAnyVolume() {
    assertTrue(isOwnedExternalStorageDocument("primary:Android/data/$packageName", packageName))
    assertTrue(isOwnedExternalStorageDocument("1234-5678:android/data/$packageName/files/backups", packageName))
    assertTrue(isOwnedExternalStorageDocument("primary:Android/obb/$packageName", packageName))
  }

  @Test fun allowsUnrelatedDirectories() {
    assertFalse(isOwnedExternalStorageDocument("primary:Documents/Backups", packageName))
    assertFalse(isOwnedExternalStorageDocument("primary:Android/media/$packageName", packageName))
    assertFalse(isOwnedExternalStorageDocument("primary:Android/data/$packageName.other", packageName))
    assertFalse(isOwnedExternalStorageDocument("primary:Android/data", packageName))
  }
}
