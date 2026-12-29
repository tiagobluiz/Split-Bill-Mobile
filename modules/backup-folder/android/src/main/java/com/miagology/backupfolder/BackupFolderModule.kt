package com.miagology.backupfolder

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import javax.crypto.Cipher

private const val ACCESS = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
private val archiveName = Regex("split-bill-(manual|automatic|recovery)-[0-9]{13}-[A-Za-z0-9-]+\\.splitbill")

private class FolderPicker : AppContextActivityResultContract<String, Uri?> {
  override fun createIntent(context: Context, input: String): Intent =
    Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
      ACCESS or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
    ).apply {
      if (android.os.Build.VERSION.SDK_INT >= 26 && input.isNotEmpty()) {
        putExtra(DocumentsContract.EXTRA_INITIAL_URI, Uri.parse(input))
      }
    }

  override fun parseResult(input: String, resultCode: Int, intent: Intent?): Uri? =
    if (resultCode == Activity.RESULT_OK && intent != null && (intent.flags and ACCESS) == ACCESS) {
      intent.data
    } else if (resultCode == Activity.RESULT_OK) {
      throw IllegalStateException("The selected folder does not grant read and write access")
    } else null
}

class BackupFolderModule : Module() {
  private lateinit var picker: AppContextActivityResultLauncher<String, Uri?>
  private val context get() = requireNotNull(appContext.reactContext)
  private val resolver get() = context.contentResolver
  private val settings get() = context.getSharedPreferences("split-bill-backup-folder", Context.MODE_PRIVATE)

  override fun definition() = ModuleDefinition {
    Name("BackupFolder")
    AsyncFunction("encryptArchive") { bytes: ByteArray, passphrase: String, header: ByteArray ->
      BackupEncryption.process(Cipher.ENCRYPT_MODE, bytes, passphrase, header)
    }
    AsyncFunction("decryptArchive") { bytes: ByteArray, passphrase: String, header: ByteArray ->
      BackupEncryption.process(Cipher.DECRYPT_MODE, bytes, passphrase, header)
    }

    RegisterActivityContracts { picker = registerForActivityResult(FolderPicker()) }

    AsyncFunction("choose") Coroutine { ->
      val previous = selected()
      val uri = picker.launch(previous?.toString() ?: "") ?: return@Coroutine null
      require(!isAppOwnedFolder(uri)) { "Choose a folder outside Split Bill's app storage" }
      val existingGrant = resolver.persistedUriPermissions.any { it.uri == uri }
      resolver.takePersistableUriPermission(uri, ACCESS)
      val name = try {
        val name = folderName(uri)
        check(settings.edit().putString("uri", uri.toString()).putString("name", name).commit())
        name
      } catch (error: Exception) {
        if (!existingGrant) release(uri)
        throw error
      }
      name
    }

    AsyncFunction("currentName") { settings.getString("name", null) }
    AsyncFunction("clear") {
      // Another feature, such as PDF export, may use the same OS permission.
      check(settings.edit().clear().commit())
    }
    AsyncFunction("list") {
      entries(requireFolder()).map { mapOf("name" to it.name, "size" to it.size, "identity" to it.uri.toString(), "modifiedAt" to it.modifiedAt) }
    }
    AsyncFunction("save") { name: String, sourceUri: String, limit: Int ->
      require(archiveName.matches(name))
      val source = cacheFile(sourceUri)
      require(source.isFile && source.length() in 1..limit.toLong())
      val folder = requireFolder()
      check(entries(folder).none { it.name == name })
      val temporary = requireNotNull(DocumentsContract.createDocument(
        resolver, document(folder), "application/octet-stream", "$name.partial"
      ))
      var published: Uri? = null
      try {
        val count = source.inputStream().use { input ->
          requireNotNull(resolver.openOutputStream(temporary, "w")).use { output ->
            transfer(input, output, limit)
          }
        }
        check(count == source.length())
        published = requireNotNull(DocumentsContract.renameDocument(resolver, temporary, name))
        val saved = entries(folder).single { it.uri == published && it.name == name }
        check(saved.size == null || saved.size == count)
        mapOf("identity" to saved.uri.toString(), "modifiedAt" to saved.modifiedAt, "size" to saved.size)
      } catch (error: Exception) {
        runCatching { DocumentsContract.deleteDocument(resolver, published ?: temporary) }
        throw error
      }
    }
    AsyncFunction("copyToCache") { name: String, destinationUri: String, limit: Int ->
      val source = entry(name)
      require(source.size == null || source.size <= limit)
      val destination = cacheFile(destinationUri)
      check(destination.createNewFile())
      try {
        val count = requireNotNull(resolver.openInputStream(source.uri)).use { input ->
          destination.outputStream().use { output -> transfer(input, output, limit) }
        }
        check(source.size == null || source.size == count)
      } catch (error: Exception) {
        destination.delete()
        throw error
      }
    }
    AsyncFunction("delete") { name: String, identity: String, modifiedAt: Double, size: Double ->
      val current = entry(name)
      check(current.uri.toString() == identity && current.modifiedAt != null && current.size != null &&
        current.modifiedAt == modifiedAt.toLong() && current.size == size.toLong())
      check(DocumentsContract.deleteDocument(resolver, current.uri))
    }
  }

  private fun selected(): Uri? = settings.getString("uri", null)?.let(Uri::parse)

  private fun requireFolder(): Uri {
    val uri = checkNotNull(selected())
    check(!isAppOwnedFolder(uri))
    check(resolver.persistedUriPermissions.any { it.uri == uri && it.isReadPermission && it.isWritePermission })
    return uri
  }

  private fun isAppOwnedFolder(uri: Uri): Boolean {
    val authority = uri.authority ?: return false
    val provider = context.packageManager.resolveContentProvider(authority, 0)
    if (provider?.packageName == context.packageName) return true
    if (authority != "com.android.externalstorage.documents") return false
    val id = runCatching { DocumentsContract.getTreeDocumentId(uri) }.getOrNull() ?: return false
    return isOwnedExternalStorageDocument(id, context.packageName)
  }

  private fun release(uri: Uri) {
    runCatching { resolver.releasePersistableUriPermission(uri, ACCESS) }
  }

  private fun document(tree: Uri): Uri =
    DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))

  private fun folderName(tree: Uri): String {
    val fields = arrayOf(Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE)
    requireNotNull(resolver.query(document(tree), fields, null, null, null)).use {
      check(it.moveToFirst() && it.getString(1) == Document.MIME_TYPE_DIR)
      return it.getString(0)
    }
  }

  private data class Entry(val uri: Uri, val name: String, val size: Long?, val modifiedAt: Long?)

  private fun entries(tree: Uri): List<Entry> {
    val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
    val fields = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_SIZE, Document.COLUMN_MIME_TYPE, Document.COLUMN_LAST_MODIFIED)
    return requireNotNull(resolver.query(children, fields, null, null, null)).use { cursor ->
      buildList {
        while (cursor.moveToNext()) {
          val name = cursor.getString(1) ?: continue
          if (cursor.getString(3) != Document.MIME_TYPE_DIR && archiveName.matches(name)) {
            val uri = DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0))
            add(Entry(uri, name, if (cursor.isNull(2)) null else cursor.getLong(2), if (cursor.isNull(4)) null else cursor.getLong(4)))
          }
        }
      }
    }
  }

  private fun entry(name: String): Entry = entries(requireFolder()).single { it.name == name }

  private fun cacheFile(value: String): File {
    val uri = Uri.parse(value)
    require(uri.scheme == "file")
    val path = File(requireNotNull(uri.path)).canonicalFile
    require(path.toPath().startsWith(context.cacheDir.canonicalFile.toPath()))
    return path
  }

  private fun transfer(input: InputStream, output: OutputStream, limit: Int): Long {
    val buffer = ByteArray(64 * 1024)
    var total = 0L
    while (true) {
      val bytes = input.read(buffer)
      if (bytes < 0) break
      total += bytes
      require(total <= limit)
      output.write(buffer, 0, bytes)
    }
    return total
  }
}
