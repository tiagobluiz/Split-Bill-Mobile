import CommonCrypto
import CryptoKit
import Foundation

enum BackupEncryption {
  private enum Failure: Error {
    case invalidHeader
    case keyDerivation
    case invalidCiphertext
  }

  static func encrypt(_ archive: Data, passphrase: String, header: Data) throws -> Data {
    let (key, nonce) = try keyAndNonce(passphrase, header: header)
    let sealed = try AES.GCM.seal(archive, using: key, nonce: nonce, authenticating: header)
    return sealed.ciphertext + sealed.tag
  }

  static func decrypt(_ bytes: Data, passphrase: String, header: Data) throws -> Data {
    guard bytes.count >= 16 else { throw Failure.invalidCiphertext }
    let (key, nonce) = try keyAndNonce(passphrase, header: header)
    let sealed = try AES.GCM.SealedBox(nonce: nonce, ciphertext: bytes.dropLast(16), tag: bytes.suffix(16))
    return try AES.GCM.open(sealed, using: key, authenticating: header)
  }

  private static func keyAndNonce(_ passphrase: String, header: Data) throws -> (SymmetricKey, AES.GCM.Nonce) {
    guard header.count == 44 else { throw Failure.invalidHeader }
    let salt = Array(header.dropFirst(16).prefix(16))
    let nonce = try AES.GCM.Nonce(data: header.suffix(12))
    var key = [UInt8](repeating: 0, count: 32)
    defer { for index in key.indices { key[index] = 0 } }
    let status = passphrase.utf8CString.withUnsafeBufferPointer { password in
      CCKeyDerivationPBKDF(
        CCPBKDFAlgorithm(kCCPBKDF2), password.baseAddress, password.count - 1,
        salt, salt.count, CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), 600_000,
        &key, 32
      )
    }
    guard status == kCCSuccess else { throw Failure.keyDerivation }
    return (SymmetricKey(data: key), nonce)
  }
}
