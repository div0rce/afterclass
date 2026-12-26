// What every check is made of (docs/IOS.md §4).
import Foundation

var failed = 0
func check(_ what: String, _ ok: Bool) {
    print(ok ? "ok    \(what)" : "FAIL  \(what)")
    if !ok { failed += 1 }
}

func read<T: Decodable>(_ path: String) -> T {
    do { return try JSONDecoder().decode(T.self, from: Data(contentsOf: URL(fileURLWithPath: path))) } catch {
        print("FAIL  \(path) can't be read: \(error)")
        exit(1)
    }
}
