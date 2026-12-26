// How a number is written on screen, and a name inside an address.
import Foundation

extension Int {
    /// "1,250", as the site writes it.
    var said: String { formatted(.number.locale(Locale(identifier: "en_US"))) }
}

extension String {
    /// Safe as one step of an address.
    var escaped: String {
        addingPercentEncoding(withAllowedCharacters: CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))) ?? self
    }
}
