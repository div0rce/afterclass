// What the rules of the room and the feed use of the app's own that needs a phone to compile (Item.swift, API.swift), in the
// same shape.
import Foundation

struct Card: Decodable, Hashable {
    let handle: String
    var look: String?
}

struct ItemArt: Decodable, Hashable { let type: String }

struct Refusal: Error, Equatable {
    let status: Int
    let message: String
}

struct Nothing: Decodable {}
