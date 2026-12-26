// The one line a sponsor's slot holds, as the server answers it (POST /api/v1/slots/{slot}, docs/SPONSORS.md §1).
// `SlotTicket.swift` draws it.
import Foundation

/// A sponsor's line, always labeled, or one of ours.
struct SlotLine: Decodable, Equatable {
    struct Answer: Decodable { let line: SlotLine }
    enum Kind: String, Decodable { case sponsor, house }

    let kind: Kind
    let id: String
    let text: String
    let href: String
    var sponsor, image, coupon, cta: String?

    var tag: String { kind == .sponsor ? "Sponsored" : "From Afterclass" }
    var key: String { kind == .sponsor ? "Visit" : cta ?? "Open" }
}
