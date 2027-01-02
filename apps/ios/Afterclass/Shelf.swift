// What the app and its widgets share on this phone (docs/IOS.md §6): the last answers and the room's pictures, in a
// folder only the two of them can open, and the player's session, in the Keychain. The app puts the session there and
// takes it away again; a widget only reads it.
import Foundation
import Security

enum Shelf {
    /// The app group, by bundle id, so a test build and the real app share nothing. Empty in a build that is not signed.
    static let group = (Bundle.main.object(forInfoDictionaryKey: "AfterclassGroup") as? String) ?? ""

    private static let folder: URL? = {
        guard !group.isEmpty, let home = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else { return nil }
        let folder = home.appendingPathComponent("Library/Caches/Glance", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }()

    static func read(_ name: String) -> Data? { folder.flatMap { try? Data(contentsOf: $0.appendingPathComponent(name)) } }

    static func has(_ name: String) -> Bool { folder.map { FileManager.default.fileExists(atPath: $0.appendingPathComponent(name).path) } ?? false }

    /// Readable on the lock screen, once the phone has been unlocked since it was started.
    static func keep(_ data: Data, _ name: String) {
        guard let folder else { return }
        try? data.write(to: folder.appendingPathComponent(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    static func drop(_ name: String) {
        if let folder { try? FileManager.default.removeItem(at: folder.appendingPathComponent(name)) }
    }

    /// Everything kept about a player who is no longer the one playing.
    static func clear() {
        guard let folder, let all = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) else { return }
        for file in all { try? FileManager.default.removeItem(at: file) }
    }

    // MARK: The session

    private static var item: [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "glance", kSecAttrAccount: "session", kSecAttrAccessGroup: group, kSecUseDataProtectionKeychain: true]
    }

    static func crumbs() -> [Glance.Crumb] {
        var found: CFTypeRef?
        let ask = item.merging([kSecReturnData: true, kSecMatchLimit: kSecMatchLimitOne]) { $1 }
        guard !group.isEmpty, SecItemCopyMatching(ask as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return [] }
        return (try? JSONDecoder().decode([Glance.Crumb].self, from: data)) ?? []
    }

    /// Never in a backup, and never on another phone.
    static func hand(_ crumbs: [Glance.Crumb]) {
        guard !group.isEmpty else { return }
        SecItemDelete(item as CFDictionary)
        guard !crumbs.isEmpty, let data = try? JSONEncoder().encode(crumbs) else { return }
        SecItemAdd(item.merging([kSecValueData: data, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 } as CFDictionary, nil)
    }
}
