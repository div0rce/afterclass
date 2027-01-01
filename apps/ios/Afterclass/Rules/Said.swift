// How a number is written on screen, and a name inside an address.
import Foundation

extension Int {
    /// "1,250", as the site writes it.
    var said: String { formatted(.number.locale(Locale(identifier: "en_US"))) }

    /// A score on a board: a GPA is kept in hundredths and read as "3.17" (`scoreText` in packages/core/src/platform).
    func said(in unit: String) -> String {
        guard unit == "GPA" else { return said }
        let part = self % 100
        return "\(self / 100).\(part < 10 ? "0" : "")\(part)"
    }
}

extension String {
    /// Safe as one step of an address.
    var escaped: String {
        addingPercentEncoding(withAllowedCharacters: CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))) ?? self
    }
}
