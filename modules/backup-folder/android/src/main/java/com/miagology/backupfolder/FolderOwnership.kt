package com.miagology.backupfolder

internal fun isOwnedExternalStorageDocument(id: String, packageName: String): Boolean {
  val parts = id.substringAfter(':', "").split('/').filter { it.isNotEmpty() }
  return parts.size >= 3 && parts[0].equals("Android", ignoreCase = true) &&
    (parts[1].equals("data", ignoreCase = true) || parts[1].equals("obb", ignoreCase = true)) &&
    parts[2].equals(packageName, ignoreCase = true)
}
