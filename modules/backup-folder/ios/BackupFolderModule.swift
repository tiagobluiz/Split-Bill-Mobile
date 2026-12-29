import ExpoModulesCore
import Foundation
import UIKit
import UniformTypeIdentifiers

public final class BackupFolderModule: Module {
  private let storageKey = "SplitBill.BackupFolder"
  private let files = FileManager.default
  private let entryKeys: Set<URLResourceKey> = [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey, .fileResourceIdentifierKey, .contentModificationDateKey]
  private var pickerDelegate: FolderPickerDelegate?

  public func definition() -> ModuleDefinition {
    Name("BackupFolder")

    AsyncFunction("encryptArchive") { (bytes: Data, passphrase: String, header: Data) in
      try BackupEncryption.encrypt(bytes, passphrase: passphrase, header: header)
    }
    AsyncFunction("decryptArchive") { (bytes: Data, passphrase: String, header: Data) in
      try BackupEncryption.decrypt(bytes, passphrase: passphrase, header: header)
    }

    AsyncFunction("choose") { (promise: Promise) in
      guard self.pickerDelegate == nil,
        let controller = self.appContext?.utilities?.currentViewController() else {
        promise.reject(FolderError.unavailable)
        return
      }
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
      let delegate = FolderPickerDelegate { url in
        self.pickerDelegate = nil
        guard let url else { promise.resolve(nil); return }
        do { promise.resolve(try self.remember(url)) }
        catch { promise.reject(error) }
      }
      self.pickerDelegate = delegate
      picker.delegate = delegate
      picker.presentationController?.delegate = delegate
      controller.present(picker, animated: true)
    }.runOnQueue(.main)

    AsyncFunction("currentName") { self.preferences?["name"] as? String }
    AsyncFunction("clear") { UserDefaults.standard.removeObject(forKey: self.storageKey) }

    AsyncFunction("list") { () -> [[String: Any]] in
      try self.withFolder { folder in
        try self.coordinated(folder, writing: false) { directory in
          try self.files.contentsOfDirectory(at: directory, includingPropertiesForKeys: Array(self.entryKeys), options: [.skipsHiddenFiles])
            .compactMap { url -> [String: Any]? in
              guard self.isArchiveName(url.lastPathComponent), let info = try? url.resourceValues(forKeys: self.entryKeys),
                info.isRegularFile == true, info.isSymbolicLink != true else { return nil }
              var entry: [String: Any] = ["name": url.lastPathComponent]
              if let size = info.fileSize { entry["size"] = size }
              if let identifier = info.fileResourceIdentifier { entry["identity"] = String(describing: identifier) }
              if let modified = info.contentModificationDate { entry["modifiedAt"] = modified.timeIntervalSince1970 * 1000 }
              return entry
            }
        }
      }
    }

    AsyncFunction("save") { (name: String, sourceUri: URL, limit: Int) -> [String: Any] in
      let source = try self.cacheFile(sourceUri)
      let size = try self.regularFile(source).fileSize ?? 0
      guard size > 0, size <= limit, self.isArchiveName(name) else { throw FolderError.invalidFile }
      return try self.withFolder { folder in
        try self.coordinated(folder, writing: true) { directory in
          let destination = directory.appendingPathComponent(name)
          let pending = directory.appendingPathComponent(".\(UUID().uuidString).partial")
          defer { try? self.files.removeItem(at: pending) }
          try self.files.copyItem(at: source, to: pending)
          try self.files.moveItem(at: pending, to: destination)
          guard let info = try? self.regularFile(destination), let identifier = info.fileResourceIdentifier,
            let modified = info.contentModificationDate, info.fileSize == size else { return [:] }
          return ["identity": String(describing: identifier), "modifiedAt": modified.timeIntervalSince1970 * 1000, "size": size]
        }
      }
    }

    AsyncFunction("copyToCache") { (name: String, destinationUri: URL, limit: Int) in
      let destination = try self.cacheFile(destinationUri)
      try self.withArchive(name, writing: false) { source in
        let expected = try self.regularFile(source).fileSize
        if let expected, expected > limit { throw FolderError.invalidFile }
        try self.copyToCache(source, destination, limit: limit)
      }
    }

    AsyncFunction("delete") { (name: String, identity: String, modifiedAt: Double, size: Double) in
      try self.withArchive(name, writing: true, options: .forDeleting) { url in
        let info = try self.regularFile(url)
        guard let identifier = info.fileResourceIdentifier, let modified = info.contentModificationDate,
          let currentSize = info.fileSize, String(describing: identifier) == identity,
          modified.timeIntervalSince1970 * 1000 == modifiedAt, Double(currentSize) == size else { throw FolderError.invalidFile }
        try self.files.removeItem(at: url)
      }
    }
  }

  private var preferences: [String: Any]? { UserDefaults.standard.dictionary(forKey: storageKey) }

  private func remember(_ url: URL) throws -> String {
    guard url.startAccessingSecurityScopedResource() else { throw FolderError.unavailable }
    defer { url.stopAccessingSecurityScopedResource() }
    guard !isAppOwnedFolder(url) else { throw FolderError.unavailable }
    let name = url.lastPathComponent
    guard try url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory == true else { throw FolderError.unavailable }
    let bookmark = try url.bookmarkData(options: [.minimalBookmark], includingResourceValuesForKeys: nil, relativeTo: nil)
    UserDefaults.standard.set(["name": name, "bookmark": bookmark], forKey: storageKey)
    return name
  }

  private func withFolder<T>(_ operation: (URL) throws -> T) throws -> T {
    guard let bookmark = preferences?["bookmark"] as? Data else { throw FolderError.unavailable }
    var stale = false
    let url = try URL(resolvingBookmarkData: bookmark, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
    guard url.startAccessingSecurityScopedResource() else { throw FolderError.unavailable }
    defer { url.stopAccessingSecurityScopedResource() }
    guard !isAppOwnedFolder(url) else { throw FolderError.unavailable }
    if stale {
      let replacement = try url.bookmarkData(options: [.minimalBookmark], includingResourceValuesForKeys: nil, relativeTo: nil)
      UserDefaults.standard.set(["name": url.lastPathComponent, "bookmark": replacement], forKey: storageKey)
    }
    return try operation(url)
  }

  private func isAppOwnedFolder(_ url: URL) -> Bool {
    guard url.isFileURL else { return false }
    let path = url.resolvingSymlinksInPath().standardizedFileURL.path
    let home = URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true)
      .resolvingSymlinksInPath().standardizedFileURL.path
    return path == home || path.hasPrefix(home + "/")
  }

  private func withArchive<T>(_ name: String, writing: Bool, options: NSFileCoordinator.WritingOptions = [], operation: (URL) throws -> T) throws -> T {
    guard isArchiveName(name) else { throw FolderError.invalidFile }
    return try withFolder { folder in
      try coordinated(folder.appendingPathComponent(name), writing: writing, options: options, operation)
    }
  }

  private func coordinated<T>(_ url: URL, writing: Bool, options: NSFileCoordinator.WritingOptions = [], _ operation: (URL) throws -> T) throws -> T {
    let coordinator = NSFileCoordinator(filePresenter: nil)
    var error: NSError?
    var result: Result<T, Error>?
    if writing {
      coordinator.coordinate(writingItemAt: url, options: options, error: &error) { url in
        result = Result { try operation(url) }
      }
    } else {
      coordinator.coordinate(readingItemAt: url, options: [], error: &error) { url in
        result = Result { try operation(url) }
      }
    }
    if let error { throw error }
    guard let result else { throw FolderError.unavailable }
    return try result.get()
  }

  private func cacheFile(_ url: URL) throws -> URL {
    let cache = try files.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: false)
    let resolved = url.resolvingSymlinksInPath().standardizedFileURL
    guard url.isFileURL, resolved.path.hasPrefix(cache.resolvingSymlinksInPath().path + "/") else {
      throw FolderError.invalidFile
    }
    return resolved
  }

  private func regularFile(_ url: URL) throws -> URLResourceValues {
    let info = try url.resourceValues(forKeys: entryKeys)
    guard info.isRegularFile == true, info.isSymbolicLink != true else { throw FolderError.invalidFile }
    return info
  }

  private func copyToCache(_ source: URL, _ destination: URL, limit: Int) throws {
    guard !files.fileExists(atPath: destination.path), files.createFile(atPath: destination.path, contents: nil) else {
      throw FolderError.invalidFile
    }
    do {
      let input = try FileHandle(forReadingFrom: source)
      defer { try? input.close() }
      let output = try FileHandle(forWritingTo: destination)
      defer { try? output.close() }
      var total = 0
      while let chunk = try input.read(upToCount: 64 * 1024), !chunk.isEmpty {
        total += chunk.count
        guard total <= limit else { throw FolderError.invalidFile }
        try output.write(contentsOf: chunk)
      }
      try output.synchronize()
    } catch {
      try? files.removeItem(at: destination)
      throw error
    }
  }

  private func isArchiveName(_ name: String) -> Bool {
    name.range(of: #"\Asplit-bill-(manual|automatic|recovery)-[0-9]{13}-[A-Za-z0-9-]+\.splitbill\z"#, options: .regularExpression) != nil
  }
}

private enum FolderError: Error { case unavailable, invalidFile }

private final class FolderPickerDelegate: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
  private var completion: ((URL?) -> Void)?

  init(completion: @escaping (URL?) -> Void) { self.completion = completion }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { finish(urls.first) }
  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { finish(nil) }
  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { finish(nil) }

  private func finish(_ url: URL?) {
    let callback = completion
    completion = nil
    callback?(url)
  }
}
